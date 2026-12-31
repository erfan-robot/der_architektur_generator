import {
  formatRuleReport,
  parseRuleLibrary,
  queryRules,
} from "../src/rules.ts";

const usage = `Usage:
  rules list   [--tag T]... [--library FILE] [--format json|markdown]
  rules select (--profile NAME | --when CONDITION...) [--tag T]... [--library FILE] [--format json|markdown]`;

async function run(args: string[]): Promise<string> {
  const [mode, ...rest] = args;
  if (mode !== "list" && mode !== "select") throw Error("Unknown command");
  const single = new Map<string, string>();
  const conditions: string[] = [], tags: string[] = [];
  for (let i = 0; i < rest.length; i += 2) {
    const [flag, value] = rest.slice(i, i + 2);
    if (!value || value.startsWith("--")) throw Error("Missing flag value");
    if (flag === "--when") conditions.push(value);
    else if (flag === "--tag") tags.push(value);
    else if (
      ["--profile", "--library", "--format"].includes(flag) &&
      !single.has(flag)
    ) single.set(flag, value);
    else throw Error("Unknown or repeated flag");
  }
  const format = single.get("--format") ?? "json";
  if (format !== "json" && format !== "markdown") {
    throw Error("Format must be json or markdown");
  }
  const file = single.get("--library") ??
    new URL("../rules/library.json", import.meta.url);
  let data: unknown;
  try {
    data = JSON.parse(await Deno.readTextFile(file));
  } catch {
    // Parser messages can echo file content; keep them out of logs.
    throw Error("Cannot read the rule library as JSON");
  }
  return formatRuleReport(
    queryRules(parseRuleLibrary(data), mode, {
      profile: single.get("--profile"),
      conditions,
      tags,
    }),
    format,
  );
}

if (import.meta.main) {
  if (!Deno.args.length || Deno.args.join(" ") === "--help") {
    console.log(usage);
  } else {
    try {
      const bytes = new TextEncoder().encode(await run(Deno.args));
      for (let offset = 0; offset < bytes.length;) {
        offset += await Deno.stdout.write(bytes.subarray(offset));
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Rules failed");
      console.error(usage);
      Deno.exit(2);
    }
  }
}
