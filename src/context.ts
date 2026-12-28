import type { Graph, Source } from "./graph.ts";
const bytes = (s: string) => new TextEncoder().encode(s).length;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
export function buildContext(
  graph: Graph,
  sources: Source[],
  seeds: string[],
  revision: string,
  budget: number,
) {
  if (
    !Number.isSafeInteger(budget) || budget < 1024 || budget > 16 * 1024 * 1024
  ) throw Error("Context budget must be 1024–16777216 bytes");
  const source = new Map(sources.map((s) => [s.path, s.text]));
  const known = new Set(graph.files.map((f) => f.path));
  if (!seeds.length || seeds.some((s) => !known.has(s) || !source.has(s))) {
    throw Error("Seeds must be exact scoped source paths");
  }
  if ([...known].some((p) => !source.has(p))) {
    throw Error("Source snapshot incomplete");
  }
  const dependencies = new Map<string, Set<string>>();
  const callers = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (!known.has(edge.from) || !known.has(edge.to)) {
      throw Error("Graph contains invalid file reference");
    }
    if (!dependencies.has(edge.from)) dependencies.set(edge.from, new Set());
    dependencies.get(edge.from)!.add(edge.to);
    if (!callers.has(edge.to)) callers.set(edge.to, new Set());
    callers.get(edge.to)!.add(edge.from);
  }
  const seedList = [...new Set(seeds)].sort(order);
  const candidates: string[] = [];
  const selected = new Set<string>();
  const append = (paths: string[]) => {
    for (const path of paths) {
      if (!selected.has(path)) {
        selected.add(path);
        candidates.push(path);
      }
    }
  };
  const expand = (from: number) => {
    for (let i = from; i < candidates.length; i++) {
      append([...(dependencies.get(candidates[i]) ?? [])].sort(order));
    }
  };
  append(seedList);
  // Immediate callers and dependencies are the most useful next files. Do
  // not let a broad transitive dependency closure consume their budget first.
  append(
    [
      ...new Set(
        seedList.flatMap((
          p,
        ) => [...(callers.get(p) ?? []), ...(dependencies.get(p) ?? [])]),
      ),
    ].sort(order),
  );
  expand(0);
  const included: { path: string; text: string }[] = [];
  const omitted = [...candidates];
  const unrelated = [...known].filter((p) => !selected.has(p)).sort(order);
  const pack = {
    schemaVersion: 1,
    revision,
    budget,
    seeds: seedList,
    files: included,
    omitted,
    unrelated,
    limitations:
      "Static scoped graph; unknown dependencies may require further exploration.",
  };
  const size = () => bytes(JSON.stringify(pack));
  if (size() > budget) throw Error("Budget too small for context manifest");
  for (const path of candidates) {
    const idx = omitted.indexOf(path);
    omitted.splice(idx, 1);
    included.push({ path, text: source.get(path)! });
    if (size() > budget) {
      included.pop();
      omitted.splice(idx, 0, path);
    }
  }
  if (seedList.some((p) => !included.some((f) => f.path === p))) {
    throw Error("Budget insufficient to include requested seed files");
  }
  return pack;
}
