import { parseConfig } from "../src/config.ts";
import { godotStyleProfile } from "../src/godot-style.ts";
import { compareGitQuality } from "../src/quality-delta.ts";
import { formatQualityDelta } from "../src/quality-summary.ts";
const usage =
  "Usage: quality-delta --language typescript|godot --project PATH --config TRUSTED_FILE --base SHA --head SHA [--godot-style editor-first-v1] [--format json|markdown] [--limit 0..20]";
if (import.meta.main) {
  try {
    if (
      !Deno.args.length || (Deno.args.length === 1 && Deno.args[0] === "--help")
    ) {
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
          "--base",
          "--head",
          "--godot-style",
          "--format",
          "--limit",
        ].includes(k) ||
        !v || v.startsWith("--") || flags.has(k)
      ) throw Error("Invalid arguments");
      flags.set(k, v);
    }
    const language = flags.get("--language");
    const project = flags.get("--project"), file = flags.get("--config");
    const base = flags.get("--base"), head = flags.get("--head");
    const style = flags.get("--godot-style"),
      format = flags.get("--format") ?? "json";
    const limitText = flags.get("--limit") ?? "10";
    if (
      (language !== "typescript" && language !== "godot") || !project ||
      !file ||
      !base || !head || !/^[a-f0-9]{40}$/.test(base) ||
      !/^[a-f0-9]{40}$/.test(head) ||
      (style !== undefined &&
        (style !== godotStyleProfile || language !== "godot")) ||
      (format !== "json" && format !== "markdown") ||
      !/^(?:[0-9]|1[0-9]|20)$/.test(limitText)
    ) {
      throw Error("Invalid arguments");
    }
    const config = parseConfig(JSON.parse(await Deno.readTextFile(file)));
    const delta = await compareGitQuality(
      project,
      base,
      head,
      config,
      language,
      style,
    );
    // Exact commit IDs only; no mutable refs or worktree content can enter.
    if (delta.base.revision !== base || delta.head.revision !== head) {
      throw Error("Revision mismatch");
    }
    const output = formatQualityDelta(delta, format, Number(limitText));
    const bytes = new TextEncoder().encode(output);
    for (let offset = 0; offset < bytes.length;) {
      offset += await Deno.stdout.write(bytes.subarray(offset));
    }
  } catch {
    // Invalid path/config/blob text can contain attacker-controlled strings.
    // Avoid reflecting any exception in PR logs or workflow commands.
    console.error(
      "Quality delta failed. Check exact commit IDs, trusted configuration, scope, and local Git objects.",
    );
    console.error(usage);
    Deno.exit(2);
  }
}
