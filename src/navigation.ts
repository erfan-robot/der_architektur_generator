import type { Graph, SymbolNode } from "./graph.ts";

// This query schema is opt-in. It never mutates or republishes the graph.
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const utf8 = (text: string) => new TextEncoder().encode(text).length;
const qualified = (symbol: SymbolNode) => symbol.path + "#" + symbol.name;
const leaf = (symbol: SymbolNode) => symbol.name.split(".").at(-1)!;
export type NavigationOptions = {
  command: "find" | "inspect";
  query: string;
  match: "exact" | "contains";
  revision: string;
  budget: number;
  limit: number;
};

function matches(
  symbols: SymbolNode[],
  query: string,
  match: "exact" | "contains",
) {
  const rank = (s: SymbolNode) =>
    s.id === query
      ? 0
      : qualified(s) === query
      ? 1
      : s.name === query
      ? 2
      : leaf(s) === query
      ? 3
      : match === "contains" && s.name.startsWith(query)
      ? 4
      : match === "contains" && s.name.includes(query)
      ? 5
      : 6;
  const ranked = symbols.map((symbol) => ({ symbol, rank: rank(symbol) }));
  // Exact canonical IDs and path-qualified names must take precedence over names.
  const best = ranked.reduce((best, item) => Math.min(best, item.rank), 6);
  return ranked.filter((s) =>
    s.rank < 6 && (best <= 1 ? s.rank === best : true)
  ).sort((a, b) => a.rank - b.rank || order(a.symbol.id, b.symbol.id))
    .map((s) => s.symbol);
}

export function navigateSymbols(graph: Graph, options: NavigationOptions) {
  const { command, query, match, revision, budget, limit } = options;
  if (!query || !query.trim() || utf8(query) > 1024) {
    throw Error("Query must be nonempty and at most 1024 UTF-8 bytes");
  }
  if (!Number.isSafeInteger(budget) || budget < 1024 || budget > 1048576) {
    throw Error("Navigation budget must be 1024–1048576 bytes");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw Error("Navigation limit must be 1–1000");
  }
  if (command === "inspect" && match !== "exact") {
    throw Error("Inspect requires an exact ID or name");
  }
  if (!graph.symbols || !graph.calls || !graph.symbolSites) {
    throw Error("Navigation requires a TypeScript graph with symbol sites");
  }
  const found = matches(graph.symbols, query, match);
  const target = command === "inspect" && found.length === 1
    ? found[0]
    : undefined;
  const calls = target
    ? graph.calls.filter((c) => c.from === target.id || c.to === target.id)
    : [];
  // Legacy named-import sites have path/name rather than declaration ID.
  // Never attribute an overloaded/duplicate declaration's use to one ID.
  const named = target
    ? graph.symbolSites.filter((s) =>
      s.targetPath === target.path && s.symbol === target.name
    )
    : [];
  const uniqueNamed = target &&
    graph.symbols.filter((s) =>
        s.path === target.path && s.name === target.name
      ).length === 1;
  const sites = uniqueNamed ? named : [];
  const result = {
    schemaVersion: 1,
    command,
    revision,
    query,
    match,
    budget,
    limit,
    status: found.length === 0
      ? "not-found"
      : match === "exact" && found.length > 1
      ? "ambiguous"
      : "matched",
    counts: { matches: found.length, calls: calls.length, sites: sites.length },
    omitted: {
      matches: found.length,
      calls: calls.length,
      sites: sites.length,
    },
    unresolved: {
      graph: graph.unresolved?.length ?? 0,
      namedImports: graph.unresolvedSymbolSites?.length ?? 0,
      ambiguousNamedSites: uniqueNamed ? 0 : named.length,
    },
    limitations:
      "Static scoped declarations and resolved calls; uses are named-import sites only. Unresolved counts are graph-wide, not attributable to this query. Dynamic/external/unsupported references may be missing; absence is not proof.",
    matches: [] as SymbolNode[],
    calls: [] as typeof calls,
    sites: [] as typeof sites,
  };
  // Include the CLI newline in the byte budget. Never truncate an entry.
  const size = () => utf8(JSON.stringify(result)) + 1;
  if (size() > budget) throw Error("Budget too small for navigation manifest");
  const add = <T>(
    key: "matches" | "calls" | "sites",
    input: T[],
    output: T[],
  ) => {
    for (const item of input.slice(0, limit)) {
      result.omitted[key]--;
      output.push(item);
      if (size() > budget) {
        output.pop();
        result.omitted[key]++;
        break;
      }
    }
  };
  add("matches", found, result.matches);
  // Prioritize definition and direct call evidence ahead of other named uses.
  // If the definition itself cannot fit, do not emit its detached references.
  if (target && result.matches.length) {
    add("calls", calls, result.calls);
    add("sites", sites, result.sites);
  }
  return result;
}
