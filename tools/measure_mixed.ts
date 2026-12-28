// Reproducible, bounded Ragdoll retrieval trial; no project execution or raw
// source is written into the report. Pass a local clone at the fixture revision.
import { parseConfig, readGitSources, validateGraph } from "../mod.ts";
import {
  analyzeTypeScript,
  compilerVersion,
} from "../src/typescript/analyze.ts";
import { buildContext } from "../src/context.ts";
const project = Deno.args[0];
if (!project) {
  throw Error(
    "Usage: deno task semantic:measure:mixed <local Ragdoll Git root>",
  );
}
const root = new URL("../", import.meta.url);
const fixture = JSON.parse(
  await Deno.readTextFile(
    new URL("docs/evidence/ragdoll-mixed-targets.json", root),
  ),
) as {
  revision: string;
  witnesses: { from: string; to: string }[];
  contextTasks: { seed: string; required: string[] }[];
  budgets: number[];
};
const config = parseConfig(
  JSON.parse(
    await Deno.readTextFile(
      new URL("fixtures/ragdoll-mixed-layout.json", root),
    ),
  ),
);
const started = performance.now();
const { revision, sources, denoConfig } = await readGitSources(
  project,
  fixture.revision,
  config,
  "typescript",
);
const readMs = performance.now() - started;
const startGraph = performance.now();
const graph = analyzeTypeScript(sources, config, denoConfig);
const graphMs = performance.now() - startGraph;
const links = new Set(graph.edges.map((e) => e.from + "\0" + e.to));
const missing = fixture.witnesses.filter((w) =>
  !links.has(w.from + "\0" + w.to)
);
const bytes = (s: string) => new TextEncoder().encode(s).length;
const contexts = fixture.contextTasks.flatMap((t) =>
  fixture.budgets.map((budget) => {
    const started = performance.now();
    const pack = buildContext(graph, sources, [t.seed], revision, budget);
    const elapsed = performance.now() - started;
    const included = new Set(pack.files.map((f) => f.path));
    return {
      seed: t.seed,
      budget,
      wireBytes: bytes(JSON.stringify(pack)),
      selectedFiles: included.size,
      required: t.required.length,
      covered: t.required.filter((f) => included.has(f)).length,
      missing: t.required.filter((f) => !included.has(f)),
      omitted: pack.omitted.length,
      contextMs: Math.round(elapsed * 100) / 100,
    };
  })
);
console.log(JSON.stringify(
  {
    revision,
    compilerVersion,
    files: graph.files.length,
    edges: graph.edges.length,
    calls: graph.calls?.length,
    unresolved: graph.unresolved?.length,
    missingScopedReferences: graph.missingScopedReferences.length,
    resolution: graph.moduleResolution,
    diagnostics: validateGraph(graph, config),
    witnesses: {
      required: fixture.witnesses.length,
      covered: fixture.witnesses.length - missing.length,
      missing,
    },
    fullSourceWireBytes: bytes(JSON.stringify(sources)),
    readMs: Math.round(readMs * 100) / 100,
    graphMs: Math.round(graphMs * 100) / 100,
    contexts,
  },
  null,
  2,
));
if (missing.length || validateGraph(graph, config).length) Deno.exit(1);
