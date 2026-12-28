import type { Graph, Source, SymbolSite } from "./graph.ts";

// This is a separate opt-in schema; the existing full-file pack is untouched.
type Range = { startLine: number; endLine: number };
type Section = Range & { text: string; references: Omit<SymbolSite, "path">[] };
type FullFile = { path: string; kind: "full"; text: string };
type ExcerptFile = {
  path: string;
  kind: "excerpt";
  sections: Section[];
  omittedSections: number;
  reason: "excerpt-only" | "section-budget";
};
type Omitted = { path: string; reason: "budget" | "unresolved-symbol-sites" };
const bytes = (s: string) => new TextEncoder().encode(s).length;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const rank = (s: Pick<SymbolSite, "kind">) =>
  s.kind === "import" ? 0 : s.kind === "call" ? 1 : 2;

function sectionsFor(text: string, sites: SymbolSite[]): Section[] {
  const lines = text.split(/\r\n|\n|\r/);
  const ranges = sites.map((s) => {
    if (
      !Number.isSafeInteger(s.startLine) || !Number.isSafeInteger(s.endLine) ||
      s.startLine < 1 || s.endLine < s.startLine || s.endLine > lines.length
    ) {
      throw Error("Invalid symbol source range");
    }
    return {
      startLine: Math.max(1, s.startLine - 2),
      endLine: Math.min(lines.length, s.endLine + 2),
    };
  }).sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  const merged: Range[] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r.startLine <= last.endLine + 1) {
      last.endLine = Math.max(last.endLine, r.endLine);
    } else merged.push({ ...r });
  }
  return merged.map((r) => ({
    ...r,
    // Preserve all source characters within each line; line ranges are inclusive.
    text: lines.slice(r.startLine - 1, r.endLine).join("\n"),
    references: sites.filter(
      (s) => s.startLine >= r.startLine && s.endLine <= r.endLine,
    ).sort((a, b) =>
      a.startLine - b.startLine || a.endLine - b.endLine ||
      rank(a) - rank(b) || order(JSON.stringify(a), JSON.stringify(b))
    )
      .map(({ path: _path, ...site }) => site),
  }));
}

export function buildSymbolContext(
  graph: Graph,
  sources: Source[],
  seeds: string[],
  revision: string,
  budget: number,
) {
  if (
    !Number.isSafeInteger(budget) || budget < 1024 || budget > 16 * 1024 * 1024
  ) throw Error("Context budget must be 1024–16777216 bytes");
  if (!graph.symbolSites) {
    throw Error("Symbol sites must be captured explicitly");
  }
  const source = new Map(sources.map((s) => [s.path, s.text]));
  const known = new Set(graph.files.map((f) => f.path));
  if (
    source.size !== sources.length || known.size !== graph.files.length ||
    [...known].some((p) => !source.has(p))
  ) {
    throw Error("Source snapshot incomplete or duplicated");
  }
  const seedList = [...new Set(seeds)].sort(order);
  if (!seedList.length || seedList.some((p) => !known.has(p))) {
    throw Error("Seeds must be exact scoped source paths");
  }
  const seedSet = new Set(seedList);
  const dep = new Map<string, Set<string>>();
  const callers = new Set<string>();
  const directDeps = new Map<string, number>();
  for (const edge of graph.edges) {
    if (!known.has(edge.from) || !known.has(edge.to)) {
      throw Error("Graph contains invalid file reference");
    }
    if (!dep.has(edge.from)) dep.set(edge.from, new Set());
    dep.get(edge.from)!.add(edge.to);
    if (seedSet.has(edge.to) && !seedSet.has(edge.from)) callers.add(edge.from);
    if (seedSet.has(edge.from) && !seedSet.has(edge.to)) {
      // Type contracts and test dependencies ahead of other direct dependencies.
      const priority = edge.kind === "type-import"
        ? 0
        : /(?:^|\/)(?:test|tests)\/|\.(?:test|spec)\./.test(edge.to)
        ? 1
        : 2;
      directDeps.set(edge.to, Math.min(directDeps.get(edge.to) ?? 2, priority));
    }
  }
  const grouped = new Map<string, SymbolSite[]>();
  for (const s of graph.symbolSites) {
    if (
      !known.has(s.path) || !known.has(s.targetPath) || !known.has(s.viaPath)
    ) {
      throw Error("Symbol site points outside the scoped graph");
    }
    if (
      seedSet.has(s.path) ||
      !(seedSet.has(s.targetPath) || seedSet.has(s.viaPath))
    ) continue;
    if (!grouped.has(s.path)) grouped.set(s.path, []);
    grouped.get(s.path)!.push(s);
    callers.add(s.path);
  }
  const direct = [...new Set([...callers, ...directDeps.keys()])].sort(order);
  const pending = [...seedList, ...direct];
  const selected = new Set(pending);
  for (let i = 0; i < pending.length; i++) {
    for (const d of [...(dep.get(pending[i]) ?? [])].sort(order)) {
      if (!selected.has(d)) {
        selected.add(d);
        pending.push(d);
      }
    }
  }
  const full: FullFile[] = [];
  const excerpts: ExcerptFile[] = [];
  const omitted: Omitted[] = pending.map((path) => ({
    path,
    reason: callers.has(path) && !grouped.has(path)
      ? "unresolved-symbol-sites"
      : "budget",
  }));
  const pack = {
    schemaVersion: 2,
    mode: "symbol",
    revision,
    budget,
    seeds: seedList,
    files: full,
    excerpts,
    omitted,
    unrelated: [...known].filter((p) => !selected.has(p)).sort(order),
    limitations:
      "Static named-import symbol sites only. Excerpts do not establish exhaustive dynamic references; unresolved callers may need manual review. Full files are exact, excerpts normalize line separators.",
  };
  const size = () => bytes(JSON.stringify(pack));
  if (size() > budget) throw Error("Budget too small for context manifest");
  const removeOmitted = (path: string) => {
    const index = omitted.findIndex((o) => o.path === path);
    if (index < 0) throw Error("Context candidate already represented");
    return { index, item: omitted.splice(index, 1)[0] };
  };
  const tryFull = (path: string) => {
    const { index, item } = removeOmitted(path);
    full.push({ path, kind: "full", text: source.get(path)! });
    if (size() <= budget) return true;
    full.pop();
    omitted.splice(index, 0, item);
    return false;
  };
  for (const seed of seedList) {
    if (!tryFull(seed)) {
      throw Error("Budget insufficient to include requested seed files");
    }
  }
  // Give every direct caller a turn before expanding any transitives. Within
  // a caller import and call witnesses precede other identifier usages.
  const priority = (s: Section) => Math.min(...s.references.map(rank));
  const groups = [...grouped.keys()].sort(order).map((path) => ({
    path,
    sections: sectionsFor(source.get(path)!, grouped.get(path)!).sort(
      (a, b) => priority(a) - priority(b) || a.startLine - b.startLine,
    ),
  }));
  const present = new Map<string, ExcerptFile>();
  const rounds = Math.max(0, ...groups.map((g) => g.sections.length));
  for (let i = 0; i < rounds; i++) {
    for (const { path, sections } of groups) {
      const section = sections[i];
      if (!section) continue;
      const prior = present.get(path);
      if (!prior) {
        const { index, item } = removeOmitted(path);
        const e: ExcerptFile = {
          path,
          kind: "excerpt",
          sections: [section],
          omittedSections: sections.length - 1,
          reason: sections.length === 1 ? "excerpt-only" : "section-budget",
        };
        excerpts.push(e);
        if (size() <= budget) present.set(path, e);
        else {
          excerpts.pop();
          omitted.splice(index, 0, item);
        }
      } else {
        const prev = prior.sections.slice();
        prior.sections.push(section);
        prior.sections.sort((a, b) => a.startLine - b.startLine);
        prior.omittedSections--;
        prior.reason = prior.omittedSections === 0
          ? "excerpt-only"
          : "section-budget";
        if (size() > budget) {
          prior.sections = prev;
          prior.omittedSections++;
          prior.reason = "section-budget";
        }
      }
    }
  }
  const remainingDirect = direct.filter((p) =>
    omitted.some((o) => o.path === p)
  );
  remainingDirect.sort((a, b) =>
    (directDeps.get(a) ?? 3) - (directDeps.get(b) ?? 3) || order(a, b)
  );
  const tried = new Set([...seedList, ...remainingDirect, ...grouped.keys()]);
  for (const p of remainingDirect) tryFull(p);
  for (const p of pending) {
    if (!tried.has(p) && omitted.some((o) => o.path === p)) tryFull(p);
  }
  // Final explicit invariant: no metadata is written outside the byte check.
  if (size() > budget) throw Error("Internal context budget error");
  return pack;
}
