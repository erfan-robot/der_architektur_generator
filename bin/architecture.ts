import {
  buildGraph,
  generateArtifacts,
  moduleTopology,
  parseConfig,
  readGitSources,
  validateGraph,
  writeArtifacts,
} from "../mod.ts";
const usage =
  "Usage: architecture generate|check --project PATH --config FILE [--ref HEAD] [--out dist/architecture]\nReads only an exact Git commit and explicitly configured Godot folders. 'generate' writes diagrams and JSON; 'check' prints diagnostics and fails on configured violations.";
if (import.meta.main) {
  try {
    const [command, ...args] = Deno.args;
    if (!command || command === "--help" || command === "help") {
      console.log(usage);
      Deno.exit(0);
    }
    if (command !== "generate" && command !== "check") {
      throw Error("Unknown command");
    }
    const flags = new Map<string, string>();
    for (let i = 0; i < args.length; i += 2) {
      const key = args[i], value = args[i + 1];
      if (
        !["--project", "--config", "--ref", "--out"].includes(key) || !value ||
        value.startsWith("--") || flags.has(key)
      ) throw Error("Invalid or repeated flag");
      flags.set(key, value);
    }
    const project = flags.get("--project"), configFile = flags.get("--config");
    if (!project || !configFile) {
      throw Error("--project and --config are required");
    }
    if (command === "check" && flags.has("--out")) {
      throw Error("--out is only for generate");
    }
    const config = parseConfig(JSON.parse(await Deno.readTextFile(configFile)));
    const { revision, sources } = await readGitSources(
      project,
      flags.get("--ref") ?? "HEAD",
      config,
    );
    const graph = buildGraph(sources, config),
      diagnostics = validateGraph(graph, config);
    if (command === "generate") {
      await writeArtifacts(
        flags.get("--out") ?? "dist/architecture",
        generateArtifacts(graph, revision, config),
      );
    }
    console.log(
      JSON.stringify(
        {
          revision,
          files: graph.files.length,
          staticReferences: graph.edges.length,
          topology: moduleTopology(graph),
          diagnostics,
        },
        null,
        2,
      ),
    );
    if (command === "check" && diagnostics.length) Deno.exit(1);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    console.error(usage);
    Deno.exit(2);
  }
}
