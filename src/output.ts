import type { ArchitectureConfig } from "./config.ts";
import { type Graph, moduleTopology, validateGraph } from "./graph.ts";
import {
  renderFilePuml,
  renderModulePuml,
  renderModuleSvg,
} from "./diagrams.ts";
import { renderHtml } from "./render.ts";

export const artifactNames = [
  "architecture.html",
  "architecture.json",
  "architecture.svg",
  "files.puml",
  "modules.puml",
] as const;
type ArtifactName = typeof artifactNames[number];
export type Artifacts = Record<ArtifactName, string>;
const marker = ".architecture-output.json";
export function generateArtifacts(
  graph: Graph,
  revision: string,
  config: ArchitectureConfig,
): Artifacts {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("Invalid revision");
  const topology = moduleTopology(graph),
    diagnostics = validateGraph(graph, config);
  const json = JSON.stringify(
    {
      schemaVersion: 1,
      project: config.name,
      revision,
      scope: config.roots,
      ...(config.serverArchitecture
        ? { serverArchitecture: config.serverArchitecture }
        : {}),
      graph,
      topology,
      diagnostics,
      limits: graph.language === "typescript"
        ? "Scoped TypeScript/JavaScript compiler analysis; committed inline local Deno maps only. HTML references, external modules/maps, nonliteral dynamic imports and runtime dispatch are incomplete. Not a complete typecheck."
        : "Lexical static Godot references only; dynamic/engine/vendor dependencies not resolved.",
    },
    null,
    2,
  ) + "\n";
  return {
    "architecture.html": renderHtml(graph, revision, config, diagnostics),
    "architecture.json": json,
    "architecture.svg": renderModuleSvg(graph, topology, false),
    "files.puml": renderFilePuml(graph, revision),
    "modules.puml": renderModulePuml(graph, topology, revision),
  };
}
const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
const encoder = new TextEncoder();
async function atomicWrite(dir: string, name: string, content: string) {
  const temp = await Deno.makeTempFile({ dir, prefix: ".arch-tmp-" });
  try {
    await Deno.writeTextFile(temp, content);
    await Deno.rename(temp, dir + "/" + name);
  } finally {
    try {
      await Deno.remove(temp);
    } catch (e) {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    }
  }
}
// Only overwrite unmodified files from a previous successful generator run.
// Empty, dedicated output directory required on first generation.
export async function writeArtifacts(
  out: string,
  artifacts: Artifacts,
): Promise<void> {
  await writeCheckedArtifacts(out, artifacts, artifactNames, marker);
}

// Shared safe output mechanism. Callers provide only fixed tool-owned names.
export async function writeCheckedArtifacts(
  out: string,
  artifacts: Readonly<Record<string, string>>,
  names: readonly string[],
  outputMarker: string,
): Promise<void> {
  if (
    !names.every((n) => /^[a-z][a-z.-]+$/.test(n)) ||
    !/^\.[a-z][a-z.-]+$/.test(outputMarker) ||
    new Set(names).size !== names.length ||
    Object.keys(artifacts).length !== names.length ||
    names.some((n) => !Object.hasOwn(artifacts, n))
  ) throw Error("Invalid artifact set");
  await Deno.mkdir(out, { recursive: true });
  const stat = await Deno.lstat(out);
  if (!stat.isDirectory || stat.isSymlink) {
    throw Error("Output must be a regular directory");
  }
  const entries = [];
  for await (const entry of Deno.readDir(out)) {
    if (
      !entry.isFile || entry.isSymlink ||
      ![...names, outputMarker].includes(entry.name)
    ) throw Error("Unexpected output item: " + entry.name);
    entries.push(entry.name);
  }
  if (entries.length) {
    if (
      entries.length !== names.length + 1 || !entries.includes(outputMarker)
    ) {
      throw Error(
        "Output directory is not a complete previous generator result",
      );
    }
    const previous = JSON.parse(
      await Deno.readTextFile(out + "/" + outputMarker),
    );
    if (
      previous?.tool !== "der_architektur_generator" ||
      previous?.schemaVersion !== 1 || !previous.files ||
      Object.keys(previous.files).length !== names.length
    ) throw Error("Invalid previous output marker");
    for (const n of names) {
      if (
        !Object.hasOwn(previous.files, n) ||
        !/^[a-f0-9]{64}$/.test(previous.files[n])
      ) throw Error("Invalid previous artifact checksum");
      if (
        await hash(await Deno.readFile(out + "/" + n)) !== previous.files[n]
      ) {
        throw Error(
          "Generated file was modified; choose a fresh output folder: " + n,
        );
      }
    }
  }
  const checksums = Object.fromEntries(
    await Promise.all(
      names.map(
        async (n) => [n, await hash(encoder.encode(artifacts[n]))],
      ),
    ),
  );
  for (const n of names) await atomicWrite(out, n, artifacts[n]);
  await atomicWrite(
    out,
    outputMarker,
    JSON.stringify(
      { tool: "der_architektur_generator", schemaVersion: 1, files: checksums },
      null,
      2,
    ) + "\n",
  );
}
