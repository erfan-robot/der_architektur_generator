import { parseConfig } from "../mod.ts";
import { analyzeTypeScript } from "../src/typescript/analyze.ts";
import { buildContext } from "../src/context.ts";
const config = parseConfig({
  schemaVersion: 1,
  name: "Fixture",
  roots: [{ path: "fixtures/typescript", mode: "children" }],
  requireAcyclic: true,
});
const prefix = "fixtures/typescript/";
const names = [
  "core/types.ts",
  "core/math.ts",
  "core/mod.ts",
  "actor/player.ts",
  "app/main.ts",
  "unused/format.ts",
];
const sources = await Promise.all(
  names.map(async (n) => ({
    path: prefix + n,
    text: await Deno.readTextFile(new URL("../" + prefix + n, import.meta.url)),
  })),
);
function assert(value: unknown, message: string) {
  if (!value) throw Error(message);
}
Deno.test("relative imports, reexports, type links, method and aliased function calls", () => {
  const graph = analyzeTypeScript(sources, config);
  const has = (from: string, to: string, kind: string) =>
    graph.edges.some((e) =>
      e.from === prefix + from && e.to === prefix + to && e.kind === kind
    );
  assert(has("app/main.ts", "actor/player.ts", "import"), "import absent");
  assert(has("actor/player.ts", "core/mod.ts", "import"), "barrel absent");
  assert(has("core/mod.ts", "core/math.ts", "reexport"), "reexport absent");
  assert(
    has("core/math.ts", "core/types.ts", "type-import"),
    "type import absent",
  );
  assert(
    has("app/main.ts", "core/math.ts", "dynamic-import"),
    "literal dynamic absent",
  );
  assert(
    graph.calls?.some((c) =>
      c.from.includes("#movePlayer@") && c.to.includes("#Player.move@")
    ),
    "method call absent",
  );
  assert(
    graph.calls?.some((c) =>
      c.from.includes("#Player.move@") && c.to.includes("#translate@")
    ),
    "aliased call absent",
  );
  assert(
    graph.symbols?.some((s) => s.kind === "interface" && s.name === "Position"),
    "interface absent",
  );
  assert(
    graph.unresolved?.some((r) => r.kind === "nonliteral-dynamic-import"),
    "unknown dynamic not reported",
  );
  assert(
    JSON.stringify(graph) ===
      JSON.stringify(analyzeTypeScript([...sources].reverse(), config)),
    "nondeterministic",
  );
});
Deno.test("bounded context includes transitive sources, callers, and omissions", () => {
  const graph = analyzeTypeScript(sources, config);
  const pack = buildContext(
    graph,
    sources,
    [prefix + "actor/player.ts"],
    "a".repeat(40),
    10000,
  );
  assert(
    pack.files.length === 5 &&
      pack.unrelated.includes(prefix + "unused/format.ts"),
    "incorrect closure",
  );
  const limited = buildContext(
    graph,
    sources,
    [prefix + "actor/player.ts"],
    "a".repeat(40),
    1024,
  );
  assert(
    new TextEncoder().encode(JSON.stringify(limited)).length <= 1024,
    "over budget",
  );
  assert(limited.omitted.length > 0, "budget omission not recorded");
});
Deno.test("never resolve external package or unscoped file, flag missing scoped source", () => {
  const graph = analyzeTypeScript([{
    path: prefix + "app/main.ts",
    text:
      'import "../core/missing.ts"; import "npm:example"; import("../../secret.ts"); const s = "../core/types.ts";',
  }], config);
  assert(graph.edges.length === 0, "external edge");
  assert(
    graph.missingScopedReferences.length === 1,
    "missing scoped reference not flagged",
  );
  assert(graph.unresolved?.length === 3, "unknown references unreported");
});

Deno.test("explicit file roots resolve top-level barrel and scoped imports", () => {
  const config = parseConfig({
    schemaVersion: 1,
    name: "Root files",
    roots: [{ path: "mod.ts", mode: "file", module: "core" }, {
      path: "src",
      mode: "module",
      module: "core",
    }, { path: "bin", mode: "module", module: "cli" }],
  });
  const graph = analyzeTypeScript([
    { path: "mod.ts", text: 'export { greet } from "./src/greet.ts";' },
    {
      path: "src/greet.ts",
      text: 'export function greet():string { return "hello"; }',
    },
    { path: "bin/main.ts", text: 'import {greet} from "../mod.ts"; greet();' },
    { path: "excluded.ts", text: "export const secret = 1;" },
  ], config);
  assert(graph.files.length === 3, "incorrect scope");
  assert(
    graph.edges.some((e) =>
      e.from === "bin/main.ts" && e.to === "src/greet.ts" && e.kind === "call"
    ),
    "barrel not resolved",
  );
});
