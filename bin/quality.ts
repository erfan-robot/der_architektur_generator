import { buildGraph, parseConfig, readGitSources } from "../mod.ts";
import {
  godotQualityAdapter,
  type Language,
  makeQualityReport,
} from "../src/quality.ts";
import {
  godotStyleProfile,
  godotStyleQualityAdapter,
} from "../src/godot-style.ts";
import { writeQualityReport } from "../src/quality-render.ts";
const usage =
  "Usage: quality --language typescript|godot --project PATH --config FILE [--ref HEAD] [--out dist/quality] [--godot-style editor-first-v1]";
if (import.meta.main) {
  try {
    if (!Deno.args.length || Deno.args[0] === "--help") {
      console.log(usage);
      Deno.exit(0);
    }
    const flags = new Map<string, string>();
    for (let i = 0; i < Deno.args.length; i += 2) {
      const [k, v] = Deno.args.slice(i, i + 2);
      if (
        ![
          "--language",
          "--project",
          "--config",
          "--ref",
          "--out",
          "--godot-style",
        ].includes(
          k,
        ) || !v || v.startsWith("--") || flags.has(k)
      ) throw Error("Invalid or repeated flag");
      flags.set(k, v);
    }
    const language = flags.get("--language") as Language,
      project = flags.get("--project"),
      file = flags.get("--config");
    if (
      !["typescript", "godot"].includes(language) || !project || !file
    ) throw Error("Language, project and config required");
    const style = flags.get("--godot-style");
    if (
      style !== undefined &&
      (language !== "godot" || style !== godotStyleProfile)
    ) {
      throw Error("Unsupported Godot quality style profile");
    }
    const config = parseConfig(JSON.parse(await Deno.readTextFile(file)));
    const { revision, sources, denoConfig } = await readGitSources(
      project,
      flags.get("--ref") ?? "HEAD",
      config,
      language,
    );
    const { graph, adapter } = language === "typescript"
      ? await (async () => {
        const { analyzeTypeScript } = await import(
          "../src/typescript/analyze.ts"
        );
        const { typescriptQualityAdapter } = await import(
          "../src/typescript/quality.ts"
        );
        const graph = analyzeTypeScript(sources, config, denoConfig);
        const syntax = new Set(
          graph.unresolved?.filter((r) => r.kind.startsWith("syntax-")).map(
            (r) => r.path,
          ) ?? [],
        );
        const { serverQualityAdapter } = await import(
          "../src/typescript/server-quality.ts"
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
          adapter: style
            ? godotStyleQualityAdapter(sources, graph, config)
            : godotQualityAdapter(sources),
        };
      })();
    const report = await makeQualityReport(
      config.name,
      revision,
      graph,
      adapter,
    );
    await writeQualityReport(
      flags.get("--out") ?? "dist/quality",
      report,
      config.repositoryUrl,
    );
    console.log(
      JSON.stringify(
        {
          revision,
          language,
          counts: report.counts,
          coverage: report.coverage,
        },
        null,
        2,
      ),
    );
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    console.error(usage);
    Deno.exit(2);
  }
}
