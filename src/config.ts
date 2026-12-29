import {
  serverPolicy,
  type ServerProfile,
  serverProfileVersion,
  type ServerRole,
  serverRoles,
} from "./server-profile.ts";
export type RootSpec =
  | { path: string; mode: "module" | "file"; module: string }
  | { path: string; mode: "children" };

export type ArchitectureConfig = {
  schemaVersion: 1;
  name: string;
  roots: RootSpec[];
  descriptions: Record<string, string>;
  policy?: Record<string, string[]>;
  serverArchitecture?: ServerProfile;
  requireAcyclic: boolean;
  repositoryUrl?: string;
};

const safeName = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const safePath = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(label + " must be an object");
  }
  return value as Record<string, unknown>;
}
function onlyKeys(
  value: Record<string, unknown>,
  allowed: string[],
  label: string,
) {
  if (Object.keys(value).some((k) => !allowed.includes(k))) {
    throw new Error(label + " contains an unsupported field");
  }
}
function name(value: unknown, label: string): string {
  if (
    typeof value !== "string" || !safeName.test(value) ||
    ["constructor", "prototype", "__proto__"].includes(value)
  ) throw new Error("Invalid " + label);
  return value;
}
function human(value: unknown, label: string, max: number): string {
  if (
    typeof value !== "string" || value.length < 1 || value.length > max ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) throw new Error("Invalid " + label);
  return value;
}
export function parseConfig(value: unknown): ArchitectureConfig {
  const raw = record(value, "config");
  onlyKeys(raw, [
    "schemaVersion",
    "name",
    "roots",
    "descriptions",
    "policy",
    "serverArchitecture",
    "requireAcyclic",
    "repositoryUrl",
  ], "config");
  if (raw.schemaVersion !== 1) throw new Error("Unsupported schemaVersion");
  const title = human(raw.name, "project name", 120);
  if (
    !Array.isArray(raw.roots) || raw.roots.length < 1 || raw.roots.length > 64
  ) throw new Error("roots must contain 1–64 explicit folders");
  const roots: RootSpec[] = raw.roots.map<RootSpec>((item, i) => {
    const r = record(item, "root " + i);
    onlyKeys(r, ["path", "mode", "module"], "root");
    if (
      typeof r.path !== "string" ||
      !(r.mode === "file"
        ? /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|gd|tscn|tres)$/
          .test(r.path)
        : safePath.test(r.path))
    ) {
      throw new Error("Root must be a safe project-relative folder");
    }
    if (r.mode === "module" || r.mode === "file") {
      return {
        path: r.path,
        mode: r.mode,
        module: name(r.module, "module name"),
      };
    }
    if (r.mode === "children" && r.module === undefined) {
      return { path: r.path, mode: "children" };
    }
    throw new Error("Root mode must be module or children");
  }).sort((a, b) => order(a.path, b.path));
  for (let i = 0; i < roots.length; i++) {
    for (let j = i + 1; j < roots.length; j++) {
      if (
        roots[j].path === roots[i].path ||
        roots[j].path.startsWith(roots[i].path + "/")
      ) {
        throw new Error("Overlapping roots");
      }
    }
  }
  const descriptions = Object.fromEntries(
    Object.entries(record(raw.descriptions ?? {}, "descriptions")).map((
      [k, v],
    ) => [name(k, "description key"), human(v, "description", 400)]).sort((
      a,
      b,
    ) => order(a[0], b[0])),
  );
  let policy: Record<string, string[]> | undefined;
  if (raw.policy !== undefined) {
    const rules = record(raw.policy, "policy");
    const parsedPolicy: Record<string, string[]> = Object.fromEntries(
      Object.entries(rules).map(([k, v]): [string, string[]] => {
        const from = name(k, "policy module");
        if (!Array.isArray(v)) throw new Error("Policy targets must be arrays");
        const targets = v.map((x) => name(x, "policy target")).sort(order);
        if (
          new Set(targets).size !== targets.length || targets.includes(from)
        ) throw new Error("Duplicate or self policy target");
        return [from, targets];
      }).sort((a, b) => order(String(a[0]), String(b[0]))),
    );
    for (const to of Object.values(parsedPolicy).flat()) {
      if (!Object.hasOwn(parsedPolicy, to)) {
        throw new Error("Policy target is not declared: " + to);
      }
    }
    policy = parsedPolicy;
  }
  let serverArchitecture: ServerProfile | undefined;
  if (raw.serverArchitecture !== undefined) {
    if (policy !== undefined) {
      throw Error("Choose explicit policy or serverArchitecture, not both");
    }
    const profile = record(raw.serverArchitecture, "serverArchitecture");
    onlyKeys(
      profile,
      ["profile", "roles", "productionRoots"],
      "serverArchitecture",
    );
    if (profile.profile !== serverProfileVersion) {
      throw Error("Unsupported server architecture profile");
    }
    const entries = Object.entries(record(profile.roles, "server roles"));
    if (!entries.length || entries.length > 64) {
      throw Error("Declare 1–64 server module roles");
    }
    const roles = Object.fromEntries(
      entries.map(([k, v]): [string, ServerRole] => {
        if (!(serverRoles as readonly unknown[]).includes(v)) {
          throw Error("Unknown server role");
        }
        return [name(k, "server module"), v as ServerRole];
      }).sort(([a], [b]) => order(a, b)),
    );
    if (
      !Array.isArray(profile.productionRoots) ||
      !profile.productionRoots.length || profile.productionRoots.length > 32
    ) throw Error("Declare server production roots");
    const productionRoots = profile.productionRoots.map((p) => {
      if (typeof p !== "string" || !safePath.test(p)) {
        throw Error("Invalid production root");
      }
      return p;
    }).sort(order);
    if (new Set(productionRoots).size !== productionRoots.length) {
      throw Error("Duplicate production root");
    }
    serverArchitecture = {
      profile: serverProfileVersion,
      roles,
      productionRoots,
    };
    for (const root of roots) {
      if (root.mode !== "children" && !Object.hasOwn(roles, root.module)) {
        throw Error("Missing server role for " + root.module);
      }
      if (
        root.mode !== "children" &&
        ["test", "tool"].includes(roles[root.module]) &&
        productionRoots.some((p) =>
          root.path === p || root.path.startsWith(p + "/") ||
          p.startsWith(root.path + "/")
        )
      ) {
        throw Error("Test/tool module intersects production root");
      }
    }
    policy = serverPolicy(serverArchitecture);
  }
  if (
    raw.requireAcyclic !== undefined && typeof raw.requireAcyclic !== "boolean"
  ) throw new Error("requireAcyclic must be boolean");
  let repositoryUrl: string | undefined;
  if (raw.repositoryUrl !== undefined) {
    if (
      typeof raw.repositoryUrl !== "string" ||
      !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(
        raw.repositoryUrl,
      )
    ) {
      throw new Error(
        "repositoryUrl must be an explicit GitHub repository HTTPS URL",
      );
    }
    repositoryUrl = raw.repositoryUrl;
  }
  return {
    schemaVersion: 1,
    name: title,
    roots,
    descriptions,
    policy,
    ...(serverArchitecture ? { serverArchitecture } : {}),
    requireAcyclic: raw.requireAcyclic === true ||
      serverArchitecture !== undefined,
    repositoryUrl,
  };
}
export function moduleForPath(
  path: string,
  config: ArchitectureConfig,
): string | null {
  for (const root of config.roots) {
    if (root.mode === "file") {
      if (path === root.path) return root.module;
      continue;
    }
    if (!path.startsWith(root.path + "/")) continue;
    const rest = path.slice(root.path.length + 1);
    if (root.mode === "module") return root.module;
    const parts = rest.split("/");
    if (parts.length < 2) {
      throw new Error("A children root needs a feature subfolder: " + path);
    }
    return name(parts[0], "feature folder");
  }
  return null;
}
export function scopedGodotPath(
  path: string,
  config: ArchitectureConfig,
): boolean {
  return /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:gd|tscn|tres)$/.test(
    path,
  ) && moduleForPath(path, config) !== null;
}

export function scopedTypeScriptPath(
  path: string,
  config: ArchitectureConfig,
): boolean {
  return /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
    .test(
      path,
    ) && moduleForPath(path, config) !== null;
}
