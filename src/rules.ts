/** Advisory architecture rules. Applicability is only what the caller states. */
export type ArchitectureRule = {
  id: string;
  title: string;
  tags: string[];
  appliesWhen: { anyOf: string[]; noneOf: string[] };
  result: string;
  check?: string;
};
export type RuleProfile = {
  name: string;
  conditions: string[];
  tags: string[];
};
export type RuleLibrary = {
  schemaVersion: 1;
  rules: ArchitectureRule[];
  profiles: RuleProfile[];
};
export type RuleQuery = {
  profile?: string;
  conditions?: string[];
  tags?: string[];
};
export type RuleReport = {
  schemaVersion: 1;
  mode: "list" | "select";
  advisory: true;
  selection: { profile: string | null; conditions: string[]; tags: string[] };
  rules: ArchitectureRule[];
};

const token = /^(?=.{1,64}$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function object(
  value: unknown,
  allowed: string[],
  label: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw Error(label + " must be an object");
  }
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw Error(label + " contains an unsupported field");
  }
  return value as Record<string, unknown>;
}
function array(value: unknown, max: number, label: string): unknown[] {
  if (!Array.isArray(value) || value.length > max) {
    throw Error(label + " must be an array of at most " + max + " entries");
  }
  return value;
}
function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !token.test(value)) {
    throw Error(
      "Invalid " + label + " (use lowercase words joined by hyphens)",
    );
  }
  return value;
}
function identifiers(value: unknown, label: string): string[] {
  const result = array(value, 32, label).map((v) => identifier(v, label));
  if (new Set(result).size !== result.length) {
    throw Error("Duplicate entry in " + label);
  }
  return result.sort(order);
}
function text(value: unknown, label: string, max: number): string {
  if (
    typeof value !== "string" || !value.trim() || value.length > max ||
    // deno-lint-ignore no-control-regex
    /[\u0000-\u001f\u007f\u2028\u2029]/.test(value)
  ) throw Error("Invalid " + label + " (one line, 1-" + max + " characters)");
  return value;
}
function unique<T>(items: T[], key: (item: T) => string, label: string) {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(key(item))) {
      throw Error("Duplicate " + label + ": " + key(item));
    }
    seen.add(key(item));
  }
}
function vocabulary(rules: ArchitectureRule[]) {
  return {
    tags: new Set(rules.flatMap((r) => r.tags)),
    conditions: new Set(
      rules.flatMap((r) => [...r.appliesWhen.anyOf, ...r.appliesWhen.noneOf]),
    ),
  };
}
function requireKnown(values: string[], known: Set<string>, label: string) {
  for (const value of values) {
    if (!known.has(value)) {
      throw Error("Unknown " + label + ": " + identifier(value, label));
    }
  }
}

export function parseRuleLibrary(value: unknown): RuleLibrary {
  const raw = object(value, ["schemaVersion", "rules", "profiles"], "library");
  if (raw.schemaVersion !== 1) throw Error("Unsupported schemaVersion");
  const rules = array(raw.rules, 256, "rules").map(
    (item, i): ArchitectureRule => {
      const label = "rule " + i;
      const r = object(
        item,
        ["id", "title", "tags", "appliesWhen", "result", "check"],
        label,
      );
      const when = object(
        r.appliesWhen,
        ["anyOf", "noneOf"],
        label + " appliesWhen",
      );
      const anyOf = identifiers(when.anyOf, label + " anyOf");
      const noneOf = identifiers(
        when.noneOf === undefined ? [] : when.noneOf,
        label + " noneOf",
      );
      if (!anyOf.length) throw Error(label + " needs at least one condition");
      if (anyOf.some((c) => noneOf.includes(c))) {
        throw Error(label + " both requires and excludes a condition");
      }
      return {
        id: identifier(r.id, label + " id"),
        title: text(r.title, label + " title", 120),
        tags: identifiers(r.tags, label + " tags"),
        appliesWhen: { anyOf, noneOf },
        result: text(r.result, label + " result", 600),
        ...(r.check === undefined
          ? {}
          : { check: text(r.check, label + " check", 600) }),
      };
    },
  ).sort((a, b) => order(a.id, b.id));
  unique(rules, (r) => r.id, "rule id");
  const known = vocabulary(rules);
  const profiles = array(
    raw.profiles === undefined ? [] : raw.profiles,
    64,
    "profiles",
  ).map((item, i): RuleProfile => {
    const label = "profile " + i;
    const p = object(item, ["name", "conditions", "tags"], label);
    const conditions = identifiers(p.conditions, label + " conditions");
    const tags = identifiers(
      p.tags === undefined ? [] : p.tags,
      label + " tags",
    );
    if (!conditions.length) {
      throw Error(label + " needs at least one condition");
    }
    requireKnown(conditions, known.conditions, "condition");
    requireKnown(tags, known.tags, "tag");
    return {
      name: identifier(p.name, label + " name"),
      conditions,
      tags,
    };
  }).sort((a, b) => order(a.name, b.name));
  unique(profiles, (p) => p.name, "profile name");
  return { schemaVersion: 1, rules, profiles };
}

/**
 * `list` shows the catalogue (tag filter only). `select` additionally applies
 * the conditions from the profile and the query. All requested tags must match.
 */
export function queryRules(
  library: RuleLibrary,
  mode: "list" | "select",
  query: RuleQuery = {},
): RuleReport {
  let profile: RuleProfile | undefined;
  if (query.profile !== undefined) {
    profile = library.profiles.find((p) => p.name === query.profile);
    if (!profile) throw Error("Unknown profile");
  }
  if (mode === "list" && (profile || query.conditions?.length)) {
    throw Error("list accepts tags only; use select for applicability");
  }
  const merge = (a: string[] = [], b: string[] = []) =>
    [...new Set([...a, ...b])].sort(order);
  const conditions = merge(profile?.conditions, query.conditions);
  const tags = merge(profile?.tags, query.tags);
  if (mode === "select" && !conditions.length) {
    throw Error("select needs a profile or at least one condition");
  }
  const known = vocabulary(library.rules);
  requireKnown(conditions, known.conditions, "condition");
  requireKnown(tags, known.tags, "tag");
  const rules = library.rules.filter((r) =>
    tags.every((t) => r.tags.includes(t)) &&
    (mode === "list" ||
      (r.appliesWhen.anyOf.some((c) => conditions.includes(c)) &&
        !r.appliesWhen.noneOf.some((c) => conditions.includes(c))))
  );
  return {
    schemaVersion: 1,
    mode,
    advisory: true,
    selection: { profile: profile?.name ?? null, conditions, tags },
    rules,
  };
}

const escape = (value: string) => value.replace(/[\\`*_[\]<>#|&~]/g, "\\$&");

export function formatRuleReport(
  report: RuleReport,
  format: "json" | "markdown",
): string {
  if (format === "json") return JSON.stringify(report, null, 2) + "\n";
  const { profile, conditions, tags } = report.selection;
  const list = (values: string[]) => values.join(", ") || "none";
  const lines = [
    "# Architecture rules (advisory)",
    "",
    `Mode: ${report.mode}; profile: ${profile ?? "none"}; conditions: ${
      list(conditions)
    }; tags: ${list(tags)}`,
  ];
  if (!report.rules.length) lines.push("", "No matching rules.");
  for (const r of report.rules) {
    lines.push(
      "",
      `## ${r.id}: ${escape(r.title)}`,
      "",
      `- Applies when any of: ${list(r.appliesWhen.anyOf)}; never with: ${
        list(r.appliesWhen.noneOf)
      }`,
      `- Tags: ${list(r.tags)}`,
      `- Desired result: ${escape(r.result)}`,
    );
    if (r.check !== undefined) {
      lines.push(`- Possible check: ${escape(r.check)}`);
    }
  }
  return lines.join("\n") + "\n";
}
