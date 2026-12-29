import type { ArchitectureConfig } from "./config.ts";
import {
  type GodotStyleProfile,
  godotStyleProfile,
  godotStyleQualityAdapter,
} from "./godot-style.ts";
import { readGitSources } from "./git.ts";
import { buildGraph, type Source } from "./graph.ts";
import {
  type Finding,
  godotQualityAdapter,
  type Language,
  makeQualityReport,
  type QualityReport,
} from "./quality.ts";

type Snapshot = { report: QualityReport; sources: readonly Source[] };
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return "{" + Object.entries(value).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => order(a, b))
      .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") +
      "}";
  }
  return JSON.stringify(value);
};

async function hash(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical(value)),
  );
  return Array.from(
    new Uint8Array(digest),
    (n) => n.toString(16).padStart(2, "0"),
  )
    .join("");
}

// Matching is deliberately path-local and content-based rather than by absolute
// line. No source text is returned. Duplicate anchors are matched as multisets.
function index(snapshot: Snapshot) {
  const lines = new Map(
    snapshot.sources.map((s) => [s.path, s.text.split(/\r\n|\r|\n/)]),
  );
  const groups = new Map<string, Finding[]>();
  const unanchored: Finding[] = [];
  for (const finding of snapshot.report.findings) {
    const loc = finding.location;
    let identity: unknown;
    if ("module" in loc) identity = ["module", loc.module];
    else if (loc.line === undefined) identity = ["file", loc.path];
    else {
      const line = lines.get(loc.path)?.[loc.line - 1];
      if (line === undefined) {
        unanchored.push(finding);
        continue;
      }
      identity = ["line", loc.path, line.trim()];
    }
    const key = canonical([finding.category, finding.rule, identity]);
    const group = groups.get(key) ?? [];
    group.push(finding);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => order(canonical(a), canonical(b)));
  }
  return { groups, unanchored };
}

export async function compareQualitySnapshots(
  base: Snapshot,
  head: Snapshot,
  config: ArchitectureConfig,
  reasons: readonly string[] = [],
) {
  const b = base.report, h = head.report;
  if (
    b.language !== h.language || b.project !== h.project ||
    b.project !== config.name || canonical(b.limits) !== canonical(h.limits)
  ) {
    throw Error("Incompatible quality reports");
  }
  const policyIdentity = await hash({
    config,
    language: b.language,
    limits: b.limits,
    checks: b.coverage.map(({ check, note }) => ({ check, note })),
    matchingVersion: 1,
  });
  const a = index(base), z = index(head);
  const partial = [...reasons];
  for (const [label, report] of [["base", b], ["head", h]] as const) {
    if (report.omittedFindings) partial.push(label + ": findings truncated");
    for (const coverage of report.coverage) {
      if (coverage.status !== "complete") {
        partial.push(label + ": " + coverage.check + " " + coverage.status);
      }
    }
  }
  if (
    canonical(b.coverage.map(({ check, note }) => ({ check, note }))) !==
      canonical(h.coverage.map(({ check, note }) => ({ check, note })))
  ) {
    partial.push("Analyzer coverage definitions differ");
  }
  if (a.unanchored.length || z.unanchored.length) {
    partial.push("Unanchored findings");
  }
  const existing: { base: Finding; head: Finding }[] = [];
  const added: Finding[] = [], fixed: Finding[] = [];
  const keySet = new Set([...a.groups.keys(), ...z.groups.keys()]);
  for (const key of [...keySet].sort(order)) {
    const before = a.groups.get(key) ?? [], after = z.groups.get(key) ?? [];
    const n = Math.min(before.length, after.length);
    for (let i = 0; i < n; i++) {
      existing.push({ base: before[i], head: after[i] });
    }
    fixed.push(...before.slice(n));
    added.push(...after.slice(n));
  }
  // With incomplete coverage these are only observed candidates. Never expose
  // a definitive zero or "fixed" claim when the opposite side was unobserved.
  return {
    schemaVersion: 1,
    language: b.language,
    project: b.project,
    policyIdentity,
    base: {
      revision: b.revision,
      coverage: b.coverage,
      omittedFindings: b.omittedFindings,
    },
    head: {
      revision: h.revision,
      coverage: h.coverage,
      omittedFindings: h.omittedFindings,
    },
    status: partial.length ? "partial" as const : "complete" as const,
    partialReasons: [...new Set(partial)].sort(order),
    observed: {
      added,
      fixed,
      existing,
      unanchored: { base: a.unanchored, head: z.unanchored },
    },
  };
}

export async function compareGitQuality(
  project: string,
  baseRef: string,
  headRef: string,
  config: ArchitectureConfig,
  language: Language,
  godotStyle?: GodotStyleProfile,
) {
  if (
    godotStyle !== undefined &&
    (language !== "godot" || godotStyle !== godotStyleProfile)
  ) throw Error("Unsupported Godot quality style profile");
  const snapshot = async (ref: string) => {
    const { revision, sources, denoConfig } = await readGitSources(
      project,
      ref,
      config,
      language,
    );
    const { graph, adapter } = language === "typescript"
      ? await (async () => {
        const { analyzeTypeScript } = await import("./typescript/analyze.ts");
        const { typescriptQualityAdapter } = await import(
          "./typescript/quality.ts"
        );
        const graph = analyzeTypeScript(sources, config, denoConfig);
        const syntax = new Set(
          graph.unresolved?.filter((r) => r.kind.startsWith("syntax-")).map((
            r,
          ) => r.path) ?? [],
        );
        const { serverQualityAdapter } = await import(
          "./typescript/server-quality.ts"
        );
        return {
          graph,
          adapter: serverQualityAdapter(
            typescriptQualityAdapter(sources, syntax),
            sources,
            graph,
            config,
          ),
        };
      })()
      : (() => {
        const graph = buildGraph(sources, config);
        return {
          graph,
          adapter: godotStyle
            ? godotStyleQualityAdapter(sources, graph, config)
            : godotQualityAdapter(sources),
        };
      })();
    return {
      report: await makeQualityReport(config.name, revision, graph, adapter),
      sources,
      denoConfig,
      incompleteGraph: graph.missingScopedReferences.length > 0 ||
        !!graph.unresolved?.some((r) =>
          r.kind !== "unresolved-call" && !r.kind.startsWith("syntax-")
        ),
    };
  };
  const base = await snapshot(baseRef), head = await snapshot(headRef);
  return await compareQualitySnapshots(
    base,
    head,
    config,
    [
      ...(canonical(base.denoConfig ?? null) ===
          canonical(head.denoConfig ?? null)
        ? []
        : ["Committed root Deno configuration changed"]),
      ...(base.incompleteGraph
        ? ["base: unresolved dependency references"]
        : []),
      ...(head.incompleteGraph
        ? ["head: unresolved dependency references"]
        : []),
    ],
  );
}
