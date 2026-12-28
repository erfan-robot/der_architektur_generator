import type { Edge, Graph } from "./graph.ts";

type WitnessEdge = {
  from: string;
  to: string;
  kind: Edge["kind"] | "named-import" | "named-reference" | "named-call";
  path?: string;
  line?: number;
};

type ImpactEntry = {
  node: string;
  path: string;
  distance: number;
  witness: WitnessEdge[];
};

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const testFile = (path: string) =>
  /(?:^|\/)(?:test(?:_[^/]+)?|[^/]+[._-](?:test|spec))\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/
    .test(path);

export function reverseImpact(
  graph: Graph,
  options: { query: string; revision: string; budget: number; limit: number },
) {
  const { query, revision, budget, limit } = options;
  const bytes = (s: string) => new TextEncoder().encode(s).length;
  if (!query || !query.trim() || bytes(query) > 1024) {
    throw Error("Query must be nonempty and at most 1024 UTF-8 bytes");
  }
  if (!Number.isSafeInteger(budget) || budget < 1024 || budget > 1048576) {
    throw Error("Impact budget must be 1024–1048576 bytes");
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) {
    throw Error("Impact limit must be 1–1000");
  }
  if (!graph.symbols || !graph.calls || !graph.symbolSites) {
    throw Error("Impact requires a TypeScript graph with symbol sites");
  }
  const filePaths = new Set(graph.files.map((f) => f.path));
  const symbolById = new Map(graph.symbols.map((s) => [s.id, s]));
  const known = (node: string) => filePaths.has(node) || symbolById.has(node);
  const sourcePath = (node: string) => symbolById.get(node)?.path ?? node;
  const mode = filePaths.has(query)
    ? "file"
    : symbolById.has(query)
    ? "symbol"
    : "not-found";
  const reverse = new Map<string, WitnessEdge[]>();
  const add = (edge: WitnessEdge) => {
    if (!known(edge.from) || !known(edge.to)) {
      throw Error("Invalid graph witness");
    }
    if (!reverse.has(edge.to)) reverse.set(edge.to, []);
    reverse.get(edge.to)!.push(edge);
  };
  let ambiguousNamedSites = 0;
  let unmodeledNamedSites = 0;
  if (mode === "file") {
    for (const e of graph.edges) add(e);
  } else if (mode === "symbol") {
    for (const c of graph.calls) {
      add({ ...c, kind: "call" });
    }
    const names = new Map<string, string[]>();
    for (const s of graph.symbols) {
      const key = s.path + "#" + s.name;
      if (!names.has(key)) names.set(key, []);
      names.get(key)!.push(s.id);
    }
    for (const s of graph.symbolSites) {
      const ids = names.get(s.targetPath + "#" + s.symbol);
      if (!ids?.length) {
        unmodeledNamedSites++;
        continue; // not a modeled declaration
      }
      if (ids.length !== 1) {
        ambiguousNamedSites++;
        continue;
      }
      add({
        from: s.owner,
        to: ids[0],
        kind: `named-${s.kind}`,
        path: s.path,
        line: s.startLine,
      });
    }
  }
  // Prefer direct compiler calls when both a call and a named-site edge reach
  // the same predecessor. Tie breaks are independent of input array order.
  for (const incoming of reverse.values()) {
    incoming.sort((a, b) =>
      order(a.from, b.from) || order(a.kind, b.kind) ||
      (a.line ?? 0) - (b.line ?? 0) ||
      order(JSON.stringify(a), JSON.stringify(b))
    );
  }
  const distance = new Map<string, number>();
  const parent = new Map<string, WitnessEdge>();
  const queue: string[] = [];
  if (mode !== "not-found") {
    queue.push(query);
    distance.set(query, 0);
  }
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const node = queue[cursor];
    for (const edge of reverse.get(node) ?? []) {
      if (distance.has(edge.from)) continue;
      distance.set(edge.from, distance.get(node)! + 1);
      parent.set(edge.from, edge);
      queue.push(edge.from);
    }
  }
  const reached = queue.slice(1).sort((a, b) =>
    distance.get(a)! - distance.get(b)! || order(a, b)
  );
  // Candidate tests are distinct scoped files with recognized test names,
  // not every helper in a tests directory or a guarantee of test coverage.
  const testsByPath = new Map<string, string>();
  for (const node of reached) {
    const p = sourcePath(node);
    if (testFile(p) && !testsByPath.has(p)) testsByPath.set(p, node);
  }
  const testNodes = [...testsByPath.values()];
  const result = {
    schemaVersion: 1,
    command: "impact",
    revision,
    query,
    mode,
    budget,
    limit,
    counts: { dependents: reached.length, candidateTests: testNodes.length },
    omitted: { dependents: reached.length, candidateTests: testNodes.length },
    unresolved: {
      graph: graph.unresolved?.length ?? 0,
      nonliteralDynamic:
        graph.unresolved?.filter((u) => u.kind === "nonliteral-dynamic-import")
          .length ?? 0,
      missingScoped: graph.missingScopedReferences.length,
      namedImports: graph.unresolvedSymbolSites?.length ?? 0,
      ambiguousNamedSites,
      unmodeledNamedSites,
    },
    limitations:
      "Static search aid, incomplete dynamic/external/unsupported references. File mode follows file edges; symbol mode follows resolved calls and unambiguous named uses without promoting to file dependencies. Test names are candidates, not proof; run the full project suite.",
    dependents: [] as ImpactEntry[],
    candidateTests: [] as ImpactEntry[],
  };
  const makeEntry = (node: string): ImpactEntry | undefined => {
    const witness: WitnessEdge[] = [];
    let cursor = node;
    // A long witness alone may exceed the budget; avoid constructing or
    // serializing arbitrarily large paths just to discard them.
    let used = 0;
    while (cursor !== query) {
      const edge = parent.get(cursor)!;
      used += bytes(JSON.stringify(edge)) + 1;
      if (used > budget) return undefined;
      witness.push(edge);
      cursor = edge.to;
    }
    return {
      node,
      path: sourcePath(node),
      distance: distance.get(node)!,
      witness,
    };
  };
  const size = () => bytes(JSON.stringify(result)) + 1;
  if (size() > budget) throw Error("Budget too small for impact manifest");
  const append = (key: "dependents" | "candidateTests", nodes: string[]) => {
    for (const node of nodes.slice(0, limit)) {
      const entry = makeEntry(node);
      if (!entry) break;
      result[key].push(entry);
      result.omitted[key]--;
      if (size() > budget) {
        result[key].pop();
        result.omitted[key]++;
        break;
      }
    }
  };
  // Preserve candidate tests under small budgets before listing other paths.
  append("candidateTests", testNodes);
  append("dependents", reached);
  return result;
}
