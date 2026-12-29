import { type Graph, moduleTopology, type Source } from "./graph.ts";
export type Language = "typescript" | "godot";
export type Finding = Readonly<{
  rule: string;
  category: "lint" | "complexity" | "structure";
  location: { path: string; line?: number; column?: number } | {
    module: string;
  };
  value?: number;
  limit?: number;
}>;
export interface Coverage {
  check: string;
  scannedFiles: number;
  applicableFiles: number;
  status: "complete" | "partial" | "not-supported";
  note: string;
}
export interface AnalyzerResult {
  findings: Finding[];
  coverage: Coverage[];
  functionsExamined: number;
}
export interface QualityAdapter {
  language: Language;
  analyze(): Promise<AnalyzerResult>;
}
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const key = (f: Finding) =>
  "path" in f.location
    ? `${f.location.path}:${String(f.location.line ?? 0).padStart(8, "0")}:${
      String(f.location.column ?? 0).padStart(8, "0")
    }`
    : `module:${f.location.module}`;
export const maxFindings = 2500;
export const limits = {
  functionSpan: 80,
  fileSpan: 400,
  branchEstimate: 12,
  moduleFanOut: 5,
} as const;
export async function makeQualityReport(
  project: string,
  revision: string,
  graph: Graph,
  adapter: QualityAdapter,
) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("Invalid revision");
  const topology = moduleTopology(graph);
  const modules = topology.groups.map((module) => ({
    module,
    files: graph.files.filter((f) => f.module === module).length,
    incoming:
      topology.groups.filter((g) => topology.direct[g].includes(module)).length,
    outgoing: topology.direct[module].length,
    cyclic: topology.cycles.includes(module),
  }));
  const structure: Finding[] = [];
  for (const m of modules) {
    if (m.cyclic) {
      structure.push({
        rule: "module-cycle",
        category: "structure",
        location: { module: m.module },
      });
    }
    if (m.outgoing >= limits.moduleFanOut) {
      structure.push({
        rule: "module-fanout",
        category: "structure",
        location: { module: m.module },
        value: m.outgoing,
        limit: limits.moduleFanOut,
      });
    }
  }
  const result = await adapter.analyze();
  const found = [...structure, ...result.findings].sort((a, b) =>
    order(a.category, b.category) || order(key(a), key(b)) ||
    order(a.rule, b.rule)
  );
  const counts = { lint: 0, complexity: 0, structure: 0 };
  for (const f of found) counts[f.category]++;
  return {
    schemaVersion: 1,
    project,
    revision,
    language: adapter.language,
    limits,
    files: graph.files.length,
    functionsExamined: result.functionsExamined,
    modules,
    coverage: [{
      check: "Scoped dependency graph",
      scannedFiles: graph.files.length,
      applicableFiles: graph.files.length,
      status: graph.files.length ? "complete" : "partial",
      note:
        "Static scoped references only; dynamic/external dependencies are incomplete.",
    } as Coverage, ...result.coverage],
    counts,
    totalFindings: found.length,
    omittedFindings: Math.max(0, found.length - maxFindings),
    findings: found.slice(0, maxFindings),
  };
}
export type QualityReport = Awaited<ReturnType<typeof makeQualityReport>>;
export function fileSpanFindings(sources: readonly Source[]): Finding[] {
  return sources.flatMap((source) => {
    const lines = source.text.length === 0
      ? 0
      : source.text.split(/\r\n|\r|\n/).length -
        (/[\r\n]$/.test(source.text) ? 1 : 0);
    return lines > limits.fileSpan
      ? [{
        rule: "file-span",
        category: "complexity",
        location: { path: source.path },
        value: lines,
        limit: limits.fileSpan,
      }]
      : [];
  });
}
export function godotQualityAdapter(
  sources: readonly Source[],
): QualityAdapter {
  const scripts = sources.filter((s) => s.path.endsWith(".gd")),
    scriptCount = scripts.length;
  return {
    language: "godot",
    async analyze() {
      return {
        findings: fileSpanFindings(scripts),
        functionsExamined: 0,
        coverage: [{
          check: "GDScript file span",
          scannedFiles: scriptCount,
          applicableFiles: scriptCount,
          status: scriptCount ? "complete" : "partial",
          note:
            "Physical script lines only (including comments and blanks); excludes .tscn and .tres resources.",
        }, {
          check: "GDScript lint",
          scannedFiles: 0,
          applicableFiles: scriptCount,
          status: "not-supported",
          note:
            "A GDScript-specific analyzer is not integrated; absence of findings is not a clean bill of health.",
        }, {
          check: "GDScript function metrics",
          scannedFiles: 0,
          applicableFiles: scriptCount,
          status: "not-supported",
          note: "Function complexity requires a language-specific parser.",
        }],
      };
    },
  };
}
