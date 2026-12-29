import {
  generateArtifacts,
  parseConfig,
  readGitSources,
  validateGraph,
  writeArtifacts,
} from "../mod.ts";
import {
  analyzeTypeScript,
  compilerVersion,
} from "../src/typescript/analyze.ts";
import { buildContext } from "../src/context.ts";
import { buildSymbolContext } from "../src/symbol-context.ts";
import { navigateSymbols } from "../src/navigation.ts";
import { reverseImpact } from "../src/impact.ts";
const usage =
  "Usage: semantic generate|check|context|find|inspect|impact --project PATH --config FILE [--ref HEAD] [--out DIR] [--seed PATH ... --budget BYTES --mode full|symbol] [--query ID_OR_NAME --match exact|contains --budget BYTES --limit N]";
if (import.meta.main) {
  try {
    const [command, ...args] = Deno.args;
    if (!command || command === "--help") {
      console.log(usage);
      Deno.exit(0);
    }
    if (
      !["generate", "check", "context", "find", "inspect", "impact"].includes(
        command,
      )
    ) {
      throw Error("Unknown command");
    }
    const navigation = command === "find" || command === "inspect" ||
      command === "impact";
    const flags = new Map<string, string>(), seeds: string[] = [];
    for (let i = 0; i < args.length; i += 2) {
      const k = args[i], v = args[i + 1];
      if (!v || v.startsWith("--")) throw Error("Missing flag value");
      if (k === "--seed" && command === "context") {
        seeds.push(v);
        continue;
      }
      if (
        ![
          "--project",
          "--config",
          "--ref",
          ...(command === "generate"
            ? ["--out"]
            : command === "context"
            ? ["--budget", "--mode"]
            : navigation
            ? [
              "--query",
              "--budget",
              "--limit",
              ...(command === "find" ? ["--match"] : []),
            ]
            : []),
        ].includes(k) || flags.has(k)
      ) throw Error("Invalid or repeated flag");
      flags.set(k, v);
    }
    const project = flags.get("--project"), file = flags.get("--config");
    if (!project || !file) throw Error("Project and config required");
    const config = parseConfig(JSON.parse(await Deno.readTextFile(file)));
    const { revision, sources, denoConfig } = await readGitSources(
      project,
      flags.get("--ref") ?? "HEAD",
      config,
      "typescript",
    );
    const mode = flags.get("--mode") ?? "full";
    if (mode !== "full" && mode !== "symbol") {
      throw Error("Invalid context mode");
    }
    const graph = analyzeTypeScript(sources, config, denoConfig, {
      symbolSites: navigation || command === "context" && mode === "symbol",
    });
    if (command === "impact") {
      console.log(
        JSON.stringify(
          reverseImpact(graph, {
            query: flags.get("--query") ?? "",
            revision,
            budget: Number(flags.get("--budget") ?? 24000),
            limit: Number(flags.get("--limit") ?? 50),
          }),
        ),
      );
    } else if (command === "find" || command === "inspect") {
      const match = flags.get("--match") ?? "exact";
      if (match !== "exact" && match !== "contains") {
        throw Error("Invalid match mode");
      }
      console.log(JSON.stringify(navigateSymbols(graph, {
        command,
        query: flags.get("--query") ?? "",
        match,
        revision,
        limit: Number(flags.get("--limit") ?? 50),
        budget: Number(flags.get("--budget") ?? 24000),
      })));
    } else if (command === "context") {
      console.log(
        JSON.stringify(
          (mode === "symbol" ? buildSymbolContext : buildContext)(
            graph,
            sources,
            seeds,
            revision,
            Number(flags.get("--budget") ?? 24000),
          ),
        ),
      );
    } else {
      const diagnostics = validateGraph(graph, config);
      if (command === "generate") {
        await writeArtifacts(
          flags.get("--out") ?? "dist/typescript-architecture",
          generateArtifacts(graph, revision, config),
        );
      }
      console.log(
        JSON.stringify(
          { revision, compilerVersion, graph, diagnostics },
          null,
          2,
        ),
      );
      if (
        command === "check" &&
        (diagnostics.length ||
          graph.unresolved?.some((r) => r.kind.startsWith("syntax-")))
      ) Deno.exit(1);
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    console.error(usage);
    Deno.exit(2);
  }
}
