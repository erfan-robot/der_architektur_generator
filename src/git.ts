import {
  type ArchitectureConfig,
  moduleForPath,
  scopedGodotPath,
  scopedTypeScriptPath,
} from "./config.ts";
import type { Source } from "./graph.ts";

// Read only immutable, explicitly scoped blobs. No worktree loads, no
// checkout, no Git network or credential operation, no symlink following.
const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();
const maxFile = 1_048_576;
const maxTotal = 32 * 1_048_576;
async function git(
  project: string,
  args: string[],
  input?: string,
): Promise<Uint8Array> {
  const child = new Deno.Command("git", {
    args: ["-C", project, "--no-replace-objects", ...args],
    stdin: input === undefined ? "null" : "piped",
    stdout: "piped",
    stderr: "piped",
    env: {
      GIT_OPTIONAL_LOCKS: "0",
      GIT_NO_LAZY_FETCH: "1",
      GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  }).spawn();
  if (input !== undefined) {
    const writer = child.stdin.getWriter();
    const writing = (async () => {
      try {
        await writer.write(encoder.encode(input));
      } finally {
        await writer.close();
      }
    })();
    const [r] = await Promise.all([child.output(), writing]);
    if (!r.success) throw Error("Git read failed: " + args[0]);
    return r.stdout;
  }
  const r = await child.output();
  if (!r.success) throw Error("Git read failed: " + args[0]);
  return r.stdout;
}

export type DenoConfigSnapshot = {
  path: "deno.json" | "deno.jsonc";
  text: string;
};

async function readDenoConfig(
  project: string,
  revision: string,
): Promise<DenoConfigSnapshot | undefined> {
  const tree = decoder.decode(
    await git(project, [
      "ls-tree",
      "-z",
      revision,
      "--",
      "deno.json",
      "deno.jsonc",
    ]),
  );
  const entries = tree.split("\0").filter(Boolean);
  if (!entries.length) return undefined;
  if (entries.length !== 1) {
    throw Error("Ambiguous committed root Deno configuration");
  }
  const match = /^(100644|100755) blob ([a-f0-9]{40})\t(deno\.jsonc?)$/.exec(
    entries[0],
  );
  if (!match) throw Error("Non-regular root Deno configuration");
  const size = Number(
    decoder.decode(await git(project, ["cat-file", "-s", match[2]])).trim(),
  );
  if (!Number.isSafeInteger(size) || size < 0 || size > maxFile) {
    throw Error("Oversized root Deno configuration");
  }
  const data = await git(project, ["cat-file", "blob", match[2]]);
  if (data.length !== size) throw Error("Deno configuration blob mismatch");
  return {
    path: match[3] as DenoConfigSnapshot["path"],
    text: decoder.decode(data),
  };
}

export async function readGitSources(
  project: string,
  ref: string,
  config: ArchitectureConfig,
  language: "godot" | "typescript" = "godot",
): Promise<
  { revision: string; sources: Source[]; denoConfig?: DenoConfigSnapshot }
> {
  if (!ref || ref.startsWith("-") || /[\u0000-\u001f]/.test(ref)) {
    throw Error("Invalid Git ref");
  }
  const path = await Deno.realPath(project);
  const root = await Deno.realPath(
    decoder.decode(await git(path, ["rev-parse", "--show-toplevel"])).trim(),
  );
  if (root !== path) throw Error("--project must be the Git repository root");
  const revision = decoder.decode(
    await git(path, [
      "rev-parse",
      "--verify",
      "--end-of-options",
      ref + "^{commit}",
    ]),
  ).trim();
  if (!/^[a-f0-9]{40}$/.test(revision)) {
    throw Error("Only SHA-1 Git commit IDs are supported in this release");
  }
  const denoConfig = language === "typescript"
    ? await readDenoConfig(path, revision)
    : undefined;
  if (config.serverArchitecture && language !== "typescript") {
    throw Error(
      "Server architecture profile supports TypeScript/JavaScript projects",
    );
  }
  const tree = decoder.decode(
    await git(path, [
      "ls-tree",
      "-r",
      "-z",
      revision,
      "--",
      ...config.roots.map((r) => r.path),
      ...(config.serverArchitecture?.productionRoots ?? []),
    ]),
  );
  const records: { path: string; oid: string; size?: number }[] = [];
  for (const entry of tree.split("\0").filter(Boolean)) {
    const match = /^(\d+) (\w+) ([a-f0-9]{40})\t(.*)$/s.exec(entry);
    if (!match) throw Error("Invalid Git tree entry");
    const [, mode, type, oid, file] = match;
    if (
      !(language === "godot"
        ? /\.(?:gd|tscn|tres)$/
        : /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/)
        .test(file)
    ) continue;
    if (
      !(language === "godot" ? scopedGodotPath : scopedTypeScriptPath)(
        file,
        config,
      )
    ) {
      throw Error("Unsupported scoped source path: " + file);
    }
    if (
      config.serverArchitecture &&
      config.serverArchitecture.productionRoots.some((p) =>
        file.startsWith(p + "/")
      )
    ) {
      const module = moduleForPath(file, config);
      const role = module && config.serverArchitecture.roles[module];
      if (!role || role === "test" || role === "tool") {
        throw Error("Production source lacks production role: " + file);
      }
    }
    if (type !== "blob" || !["100644", "100755"].includes(mode)) {
      throw Error("Non-regular scoped source: " + file);
    }
    records.push({ path: file, oid });
  }
  records.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  if (records.length > 5000) throw Error("Scope exceeds 5000 source files");
  if (records.length === 0) {
    return { revision, sources: [], ...(denoConfig ? { denoConfig } : {}) };
  }
  const query = records.map((r) => r.oid).join("\n") + "\n";
  const sizes = decoder.decode(
    await git(path, [
      "cat-file",
      "--batch-check=%(objectname) %(objecttype) %(objectsize)",
    ], query),
  ).trimEnd().split("\n");
  if (sizes.length !== records.length) {
    throw Error("Git blob size response mismatch");
  }
  let sum = 0;
  records.forEach((r, i) => {
    const parts = sizes[i].split(" ");
    const size = Number(parts[2]);
    if (
      parts.length !== 3 || parts[0] !== r.oid || parts[1] !== "blob" ||
      !Number.isSafeInteger(size) || size < 0 || size > maxFile
    ) throw Error("Invalid or oversized blob: " + r.path);
    r.size = size;
    sum += size;
  });
  if (sum > maxTotal) throw Error("Scope exceeds 32 MiB of source");
  const data = await git(path, ["cat-file", "--batch"], query);
  let offset = 0;
  const sources: Source[] = [];
  for (const r of records) {
    const nl = data.indexOf(10, offset);
    if (nl < 0) throw Error("Truncated Git blob header");
    const header = decoder.decode(data.subarray(offset, nl)).split(" ");
    if (
      header.length !== 3 || header[0] !== r.oid || header[1] !== "blob" ||
      Number(header[2]) !== r.size
    ) throw Error("Git blob content mismatch");
    const end = nl + 1 + r.size!;
    if (end >= data.length || data[end] !== 10) {
      throw Error("Truncated Git blob");
    }
    sources.push({
      path: r.path,
      text: decoder.decode(data.subarray(nl + 1, end)),
    });
    offset = end + 1;
  }
  if (offset !== data.length) throw Error("Unexpected Git blob output");
  return { revision, sources, ...(denoConfig ? { denoConfig } : {}) };
}
