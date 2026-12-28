import {
  type ArchitectureConfig,
  moduleForPath,
  scopedGodotPath,
} from "./config.ts";
export type Source = { path: string; text: string };
export type FileNode = {
  path: string;
  module: string;
  className: string | null;
  base: string | null;
};
export type Edge = {
  from: string;
  to: string;
  kind:
    | "extends"
    | "symbol"
    | "resource"
    | "import"
    | "type-import"
    | "reexport"
    | "dynamic-import"
    | "call";
};
export type SymbolNode = {
  id: string;
  path: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
};
export type SymbolCall = {
  from: string;
  to: string;
  path: string;
  line: number;
};
/** Opt-in private context metadata; never included in the default graph. */
export type SymbolSite = {
  path: string;
  targetPath: string;
  viaPath: string;
  symbol: string;
  local: string;
  typeOnly: boolean;
  kind: "import" | "call" | "reference";
  owner: string;
  startLine: number;
  endLine: number;
};
export type UnresolvedSymbolSite = {
  path: string;
  startLine: number;
  endLine: number;
  reason: "unsupported-import-form" | "unresolved-named-import";
};
export type Graph = {
  symbolSites?: SymbolSite[];
  unresolvedSymbolSites?: UnresolvedSymbolSite[];
  language?: "typescript";
  moduleResolution?: {
    config: string | null;
    inlineEntries: number;
    localScopes: number;
    ignoredExternalMap: boolean;
    ignoredScopes: number;
  };
  symbols?: SymbolNode[];
  calls?: SymbolCall[];
  unresolved?: {
    path: string;
    line: number;
    kind: string;
    specifier?: string;
  }[];
  files: FileNode[];
  edges: Edge[];
  missingScopedReferences: { from: string; to: string }[];
};
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
// Lexical GDScript scan: skip comments and entire string literals (including
// triple strings). Only direct class tokens and exact res:// literals count.
// This is an evidence map, not a parser or an inferred dynamic call graph.
function tokens(text: string): { value: string; string: boolean }[] {
  const pattern =
    /#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_][A-Za-z0-9_]*/g;
  return Array.from(text.matchAll(pattern)).flatMap<
    { value: string; string: boolean }
  >(([value]) => {
    if (value.startsWith("#")) return [];
    if (value.startsWith('"""') || value.startsWith("'''")) return [];
    if (value.startsWith('"') || value.startsWith("'")) {
      return [{ value: value.slice(1, -1), string: true }];
    }
    return [{ value, string: false }];
  });
}

export function buildGraph(
  inputs: Source[],
  config: ArchitectureConfig,
): Graph {
  const source = inputs.filter(({ path }) => scopedGodotPath(path, config))
    .sort((a, b) => order(a.path, b.path));
  const byPath = new Map<string, FileNode>();
  const byClass = new Map<string, string>();
  const byTokens = new Map<string, ReturnType<typeof tokens>>();
  for (const { path, text } of source) {
    if (byPath.has(path)) throw new Error("Duplicate source path");
    const ts = path.endsWith(".gd") ? tokens(text) : [];
    byTokens.set(path, ts);
    const next = (key: string) => {
      const index = ts.findIndex((t) => !t.string && t.value === key);
      const token = ts[index + 1];
      return index >= 0 && token && !token.string ? token.value : null;
    };
    const f = {
      path,
      module: moduleForPath(path, config)!,
      className: next("class_name"),
      base: next("extends"),
    };
    byPath.set(path, f);
    if (f.className) {
      if (byClass.has(f.className)) {
        throw new Error("Duplicate class_name: " + f.className);
      }
      byClass.set(f.className, path);
    }
  }
  const edges = new Map<string, Edge>();
  const missing = new Map<string, { from: string; to: string }>();
  const resource = (from: string, to: string) => {
    if (scopedGodotPath(to, config) && !byPath.has(to)) {
      missing.set(from + "\0" + to, { from, to });
    }
    add(from, to, "resource");
  };
  const add = (from: string, to: string | undefined, kind: Edge["kind"]) => {
    if (!to || from === to || !byPath.has(to)) return;
    edges.set([from, to, kind].join("\0"), { from, to, kind });
  };
  for (const { path, text } of source) {
    const file = byPath.get(path)!;
    if (file.base) add(path, byClass.get(file.base), "extends");
    const ts = byTokens.get(path)!;
    if (path.endsWith(".gd")) {
      for (const t of ts) {
        if (t.string) {
          if (t.value.startsWith("res://")) {
            resource(path, t.value.slice(6));
          }
        } else if (t.value !== file.base) {
          add(path, byClass.get(t.value), "symbol");
        }
      }
    } else {
      for (
        const m of text.matchAll(
          /^\[ext_resource[^\n]*\bpath="res:\/\/([^"]+)"[^\n]*\]$/gm,
        )
      ) {
        resource(path, m[1]);
      }
    }
  }
  return {
    files: [...byPath.values()],
    missingScopedReferences: [...missing.values()].sort((a, b) =>
      order(a.from, b.from) || order(a.to, b.to)
    ),
    edges: [...edges.values()].sort((a, b) =>
      order(a.from, b.from) || order(a.to, b.to) || order(a.kind, b.kind)
    ),
  };
}
export function moduleTopology(graph: Graph) {
  const groups = [...new Set(graph.files.map((f) => f.module))].sort(order);
  if (groups.length > 256) {
    throw Error("Architecture scope exceeds 256 modules");
  }
  const owner = new Map(graph.files.map((f) => [f.path, f.module]));
  const direct: Record<string, string[]> = Object.fromEntries(
    groups.map((g) => [g, []]),
  );
  let crossFileEdges = 0;
  for (const e of graph.edges) {
    const from = owner.get(e.from), to = owner.get(e.to);
    if (!from || !to || from === to) continue;
    crossFileEdges++;
    if (!direct[from].includes(to)) direct[from].push(to);
  }
  for (const g of groups) direct[g].sort(order);
  const closure: Record<string, string[]> = Object.create(null);
  const cycles: string[] = [];
  for (const g of groups) {
    const found = new Set<string>();
    const pending = [...direct[g]];
    while (pending.length) {
      const n = pending.pop()!;
      if (found.has(n)) continue;
      found.add(n);
      pending.push(...direct[n]);
    }
    if (found.has(g)) cycles.push(g);
    found.delete(g);
    closure[g] = [...found].sort(order);
  }
  return {
    groups,
    direct,
    closure,
    cycles,
    crossFileEdges,
    uniqueModuleEdges: groups.reduce((sum, g) => sum + direct[g].length, 0),
  };
}

export function validateGraph(
  graph: Graph,
  config: ArchitectureConfig,
): string[] {
  const topology = moduleTopology(graph), errors: string[] = [];
  if (!graph.files.length) {
    errors.push("No source files in configured roots");
  }
  for (const ref of graph.missingScopedReferences) {
    errors.push(
      (graph.language === "typescript"
        ? "Unresolved scoped reference: "
        : "Unresolved scoped resource: ") + ref.from + " -> " + ref.to,
    );
  }
  if (config.policy) {
    const expected = Object.keys(config.policy).sort(order);
    if (JSON.stringify(topology.groups) !== JSON.stringify(expected)) {
      errors.push("Module set differs from explicit policy");
    }
    for (const [from, targets] of Object.entries(topology.direct)) {
      for (const to of targets) {
        if (
          !Object.hasOwn(config.policy, from) ||
          !config.policy[from].includes(to)
        ) errors.push("Prohibited module dependency: " + from + " -> " + to);
      }
    }
  }
  if (config.requireAcyclic && topology.cycles.length) {
    errors.push("Cyclic modules: " + topology.cycles.join(", "));
  }
  return errors;
}
