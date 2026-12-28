import { parseConfig, readGitSources } from "../mod.ts";
import {
  analyzeTypeScript,
  compilerVersion,
} from "../src/typescript/analyze.ts";
import { buildContext } from "../src/context.ts";
const targets = JSON.parse(
  await Deno.readTextFile("docs/evidence/plantool-context-targets.json"),
) as {
  revision: string;
  tasks: { question: string; seed: string; required: string[] }[];
  budgets: number[];
};
const conf = parseConfig(
  JSON.parse(
    await Deno.readTextFile("fixtures/plantool-typescript-layout.json"),
  ),
);
const start = performance.now();
const { revision, sources, denoConfig } = await readGitSources(
  "tools/plantool",
  targets.revision,
  conf,
  "typescript",
);
const readMs = performance.now() - start, t = performance.now();
const graph = analyzeTypeScript(sources, conf, denoConfig);
const graphMs = performance.now() - t;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const fullBytes = bytes(JSON.stringify(sources));
const runs = targets.tasks.flatMap((task) =>
  targets.budgets.map((budget) => {
    const t = performance.now();
    try {
      const pack = buildContext(graph, sources, [task.seed], revision, budget);
      const elapsed = performance.now() - t;
      const included = new Set(pack.files.map((f) => f.path));
      return {
        seed: task.seed,
        budget,
        wireBytes: bytes(JSON.stringify(pack)),
        selectedFiles: included.size,
        required: task.required.length,
        covered: task.required.filter((p) => included.has(p)).length,
        missing: task.required.filter((p) => !included.has(p)),
        omitted: pack.omitted.length,
        unrelated: pack.unrelated.length,
        contextMs: Math.round(elapsed * 100) / 100,
      };
    } catch (e) {
      return { seed: task.seed, budget, error: String(e) };
    }
  })
);
console.log(JSON.stringify(
  {
    revision,
    compilerVersion,
    files: sources.length,
    fullBytes,
    edges: graph.edges.length,
    symbols: graph.symbols?.length,
    calls: graph.calls?.length,
    unresolved: graph.unresolved?.length,
    readMs: Math.round(readMs * 100) / 100,
    graphMs: Math.round(graphMs * 100) / 100,
    runs,
  },
  null,
  2,
));
