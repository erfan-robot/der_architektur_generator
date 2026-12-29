import { parseConfig } from "../mod.ts";
import { analyzeTypeScript } from "../src/typescript/analyze.ts";
import { buildContext } from "../src/context.ts";
import { buildSymbolContext } from "../src/symbol-context.ts";
import { navigateSymbols } from "../src/navigation.ts";
import { reverseImpact } from "../src/impact.ts";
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

Deno.test("mixed JS/TS resolves Deno exact, prefix and scoped aliases before physical paths", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Mixed",
    roots: [{ path: "src", mode: "module", module: "lab" }, {
      path: "tests",
      mode: "module",
      module: "tests",
    }],
  });
  const mixed = [
    {
      path: "src/main.mjs",
      text:
        'import { step } from "./actor/step.mjs"; import { math } from "@lib/math.js"; export function run(){return step()+math();}',
    },
    {
      path: "src/actor/step.ts",
      text: "export function step(): number { return 1; }",
    },
    {
      path: "src/actor/step.mjs",
      text: "export function step(){ return 99; }",
    },
    { path: "src/lib/math.js", text: "export function math(){return 2;}" },
    {
      path: "tests/run.mjs",
      text:
        'import { run } from "../src/main.mjs"; import { math } from "@lib/math.js"; run(); math();',
    },
    { path: "tests/math.js", text: "export function math(){return 3;}" },
    {
      path: "src/external.mjs",
      text:
        'import "@remote"; import "@missing"; import "@private"; import "@invalid/../private.ts"; import "./missing.js";',
    },
    { path: "private.ts", text: 'export const secret = "MUST_NOT_READ";' },
  ];
  const configSnapshot = {
    path: "deno.jsonc" as const,
    text: `{ // comments are supported
    "imports": {"./src/actor/step.mjs":"./src/actor/step.ts","@lib/":"./src/lib/", "@remote":"npm:private-package", "@missing":"./src/missing.ts", "@private":"./private.ts", "@invalid/":"./src/lib/",},
    "scopes": {"./tests/":{"@lib/":"./tests/"}},
  }`,
  };
  const graph = analyzeTypeScript(mixed, conf, configSnapshot);
  const edge = (from: string, to: string, kind: string) =>
    graph.edges.some((e) => e.from === from && e.to === to && e.kind === kind);
  assert(graph.files.length === 7, "incorrect mixed source scope");
  assert(
    edge("src/main.mjs", "src/actor/step.ts", "import"),
    "Deno exact alias missing",
  );
  assert(
    !edge("src/main.mjs", "src/actor/step.mjs", "import"),
    "physical module incorrectly overrides alias",
  );
  assert(
    edge("src/main.mjs", "src/actor/step.ts", "call"),
    "cross-language call missing",
  );
  assert(
    edge("src/main.mjs", "src/lib/math.js", "import"),
    "bare prefix missing",
  );
  assert(
    edge("tests/run.mjs", "tests/math.js", "import"),
    "scoped prefix missing",
  );
  assert(edge("tests/run.mjs", "src/main.mjs", "call"), "JS caller missing");
  assert(
    graph.missingScopedReferences.some((e) => e.to === "src/missing.ts"),
    "missing alias target not reported",
  );
  assert(
    !graph.files.some((f) => f.path === "private.ts") &&
      !JSON.stringify(graph).includes("private-package") &&
      !JSON.stringify(graph).includes("MUST_NOT_READ"),
    "private/external material leaked",
  );
  assert(
    graph.unresolved?.some((r) =>
      r.path === "src/external.mjs" && r.kind === "unresolved-import"
    ),
    "unresolved target hidden",
  );
  assert(
    JSON.stringify(graph) ===
      JSON.stringify(
        analyzeTypeScript([...mixed].reverse(), conf, configSnapshot),
      ),
    "mixed graph nondeterministic",
  );
  const pack = buildContext(
    graph,
    mixed,
    ["src/actor/step.ts"],
    "b".repeat(40),
    64000,
  );
  assert(
    pack.files.some((f) => f.path === "src/main.mjs"),
    "reverse JS caller missing from context",
  );
});

Deno.test("external import map configuration is explicitly incomplete, not read or guessed", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Unknown map",
    roots: [{ path: "src", mode: "module", module: "src" }],
  });
  const graph = analyzeTypeScript(
    [{ path: "src/a.js", text: 'import {b} from "./b.ts"; b();' }, {
      path: "src/b.ts",
      text: "export function b(){}",
    }],
    conf,
    { path: "deno.json", text: '{"importMap":"./do-not-load.json"}' },
  );
  assert(
    graph.moduleResolution?.ignoredExternalMap === true,
    "external map not marked",
  );
  assert(graph.edges.length === 0, "guessed external map resolution");
  assert(
    !JSON.stringify(graph).includes("do-not-load"),
    "external config name leaked",
  );
});

Deno.test("limited context prioritizes direct callers over large transitive dependencies", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Priority",
    roots: [{ path: "src", mode: "module", module: "src" }],
  });
  const mixed = [{
    path: "src/seed.ts",
    text: 'import {d} from "./a.ts"; export function seed(){d();}',
  }, {
    path: "src/a.ts",
    text: 'import {b} from "./huge.ts"; export function d(){b();}',
  }, {
    path: "src/huge.ts",
    text: "export function b(){} // " + "x".repeat(1500),
  }, {
    path: "src/z-caller.mjs",
    text: 'import { seed } from "./seed.ts"; seed();',
  }];
  const graph = analyzeTypeScript(mixed, conf);
  const pack = buildContext(
    graph,
    mixed,
    ["src/seed.ts"],
    "c".repeat(40),
    2000,
  );
  assert(
    pack.files.some((f) => f.path === "src/z-caller.mjs"),
    "direct caller omitted in favor of large dependency",
  );
  assert(
    pack.omitted.includes("src/huge.ts"),
    "transitive budget omission unreported",
  );
});

Deno.test("optional symbol sites resolve alias identity, multiline calls and shadowed names", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Sites",
    roots: [{ path: "src", mode: "module", module: "core" }],
  });
  const inputs = [
    {
      path: "src/target.ts",
      text:
        "export function run(n:number){return n;}\nexport interface Shape {x:number}",
    },
    {
      path: "src/barrel.ts",
      text: 'export {run, type Shape} from "./target.ts";',
    },
    {
      path: "src/caller.mjs",
      text:
        'import {run as alias} from "./barrel.ts";\nfunction outer(){\n alias(\n  1\n );\n function shadow(alias){ alias(2); }\n const f=alias;\n}\nconst aliasString="alias";',
    },
    {
      path: "src/types.ts",
      text:
        'import {type Shape as S} from "./target.ts";\nconst data:S={x:1};\nimport {missing} from "npm:nope";',
    },
  ];
  const regular = analyzeTypeScript(inputs, conf);
  const captured = analyzeTypeScript(inputs, conf, undefined, {
    symbolSites: true,
  });
  const { symbolSites, unresolvedSymbolSites, ...old } = captured;
  assert(
    JSON.stringify(regular) === JSON.stringify(old),
    "legacy graph changed",
  );
  const sites = symbolSites?.filter((s) => s.path === "src/caller.mjs") ?? [];
  assert(
    sites.length === 3,
    "shadow or missing real use: " + JSON.stringify(sites),
  );
  assert(
    sites.every((s) =>
      s.targetPath === "src/target.ts" && s.viaPath === "src/barrel.ts" &&
      s.symbol === "run" && s.local === "alias"
    ),
    "alias target",
  );
  assert(
    sites.some((s) =>
      s.kind === "call" && s.startLine === 3 && s.endLine === 5 &&
      s.owner.includes("#outer@")
    ),
    "multiline call range",
  );
  assert(
    sites.some((s) => s.kind === "reference" && s.startLine === 7),
    "reference range",
  );
  assert(
    symbolSites?.some((s) =>
      s.path === "src/types.ts" && s.typeOnly && s.kind === "reference" &&
      s.startLine === 2
    ),
    "type site",
  );
  assert(
    unresolvedSymbolSites?.some((s) =>
      s.path === "src/types.ts" && s.reason === "unresolved-named-import"
    ),
    "unresolved explicit",
  );
  assert(
    JSON.stringify(captured) ===
      JSON.stringify(
        analyzeTypeScript([...inputs].reverse(), conf, undefined, {
          symbolSites: true,
        }),
      ),
    "not deterministic",
  );
});

Deno.test("symbol context is byte bounded, prioritizes direct callers and merges full multiline ranges", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Context sites",
    roots: [{ path: "src", mode: "module", module: "core" }],
  });
  const inputs = [
    {
      path: "src/seed.ts",
      text: 'export function run(n:number){return n;}\nexport const tag="ä";',
    },
    {
      path: "src/caller.mjs",
      text:
        'import {run as alias,tag} from "./seed.ts";\nfunction use(){\n alias(\n  1\n );\n console.log(tag);\n}\n' +
        "// irrelevant ä stuff\n".repeat(900),
    },
    {
      path: "src/dependency.ts",
      text: "export const unnecessary=1;\n" + "// long\n".repeat(500),
    },
    { path: "src/unrelated.ts", text: "export const unrelated=1;" },
  ];
  const graph = analyzeTypeScript(inputs, conf, undefined, {
    symbolSites: true,
  });
  const make = (input: typeof inputs, budget: number) =>
    buildSymbolContext(
      analyzeTypeScript(input, conf, undefined, { symbolSites: true }),
      input,
      ["src/seed.ts"],
      "a".repeat(40),
      budget,
    );
  const p = make(inputs, 3500);
  assert(
    new TextEncoder().encode(JSON.stringify(p)).length <= 3500,
    "budget incl Unicode",
  );
  assert(
    p.files.some((f) => f.path === "src/seed.ts" && f.text === inputs[0].text),
    "seed missing",
  );
  const caller = p.excerpts.find((f) => f.path === "src/caller.mjs");
  assert(caller?.sections.length === 1, "overlap not merged");
  assert(
    caller?.sections[0].text.includes("alias(\n  1\n )") &&
      caller.sections[0].text.includes("import {run as alias,tag}"),
    "call or import missing",
  );
  assert(
    caller?.sections[0].references.some((s) => s.kind === "call") &&
      caller.omittedSections === 0,
    "reference metadata",
  );
  assert(p.unrelated.includes("src/unrelated.ts"), "unrelated mislabel");
  assert(
    JSON.stringify(p) === JSON.stringify(make([...inputs].reverse(), 3500)),
    "nondeterministic",
  );
  let rejected = false;
  try {
    make(inputs, 900);
  } catch {
    rejected = true;
  }
  assert(rejected, "tiny budget");
  const low = make(inputs, 1024);
  assert(
    new TextEncoder().encode(JSON.stringify(low)).length <= 1024,
    "low budget",
  );
  assert(
    low.omitted.some((x) => x.path === "src/caller.mjs") ||
      low.excerpts.some((x) => x.path === "src/caller.mjs"),
    "missing material not marked",
  );
  assert(graph.symbolSites?.length, "no sites");
});

Deno.test("symbol context explicitly omits oversized call sections without truncating them", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Partial",
    roots: [{ path: "src", mode: "module", module: "core" }],
  });
  const inputs = [
    {
      path: "src/seed.ts",
      text: "export function use(...n:number[]){return n.length;}",
    },
    {
      path: "src/caller.ts",
      text: 'import {use as call} from "./seed.ts";\n' + "\n".repeat(12) +
        "call(\n" + "  1, // ä long argument\n".repeat(500) + ");",
    },
  ];
  const p = buildSymbolContext(
    analyzeTypeScript(inputs, conf, undefined, { symbolSites: true }),
    inputs,
    ["src/seed.ts"],
    "b".repeat(40),
    2200,
  );
  const c = p.excerpts.find((x) => x.path === "src/caller.ts");
  assert(
    c?.sections.length === 1 && c.omittedSections === 1 &&
      c.reason === "section-budget",
    "oversize not declared",
  );
  assert(
    c?.sections[0].references.some((s) => s.kind === "import") &&
      !c.sections[0].references.some((s) => s.kind === "call"),
    "truncated multiline call",
  );
  assert(
    new TextEncoder().encode(JSON.stringify(p)).length <= 2200,
    "over budget",
  );
});

Deno.test("navigation exact IDs and qualified names resolve aliases without guessing duplicates", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Navigation",
    roots: [{ path: "src", mode: "module", module: "src" }],
  });
  const inputs = [
    {
      path: "src/a.ts",
      text:
        "export function run(n:number){return n;}\nexport interface Shape {x:number}",
    },
    {
      path: "src/b.ts",
      text:
        "export function run(){return 2;}\nexport function Run(){return 3;}",
    },
    { path: "src/barrel.ts", text: 'export {run, type Shape} from "./a.ts";' },
    {
      path: "src/caller.mjs",
      text:
        'import { run as alias } from "./barrel.ts";\nexport function caller(){alias(1);const f=alias;function shadow(alias){alias(2);}}',
    },
    {
      path: "src/use.ts",
      text:
        'import {type Shape as S} from "./a.ts";\nconst x:S={x:1};\nconst file="./a.ts";import(file);',
    },
  ];
  const query = (
    name: string,
    command: "inspect" | "find" = "inspect",
    match: "exact" | "contains" = "exact",
    reverse = false,
  ) =>
    navigateSymbols(
      analyzeTypeScript(
        reverse ? [...inputs].reverse() : inputs,
        conf,
        undefined,
        { symbolSites: true },
      ),
      {
        command,
        query: name,
        match,
        revision: "a".repeat(40),
        budget: 24000,
        limit: 50,
      },
    );
  const ambiguous = query("run");
  assert(
    ambiguous.status === "ambiguous" && ambiguous.matches.length === 2,
    "same-name ambiguity lost",
  );
  assert(
    ambiguous.sites.length === 0 && ambiguous.calls.length === 0,
    "arbitrary target",
  );
  const a = query("src/a.ts#run");
  assert(
    a.status === "matched" && a.matches.length === 1,
    "qualified resolution",
  );
  assert(
    a.matches[0].path === "src/a.ts" && a.matches[0].line === 1 &&
      a.matches[0].kind === "function" &&
      a.matches[0].signature.includes("n: number"),
    "declaration metadata missing",
  );
  assert(
    JSON.stringify(a.calls) === JSON.stringify(query(a.matches[0].id).calls),
    "ID mismatch",
  );
  assert(
    a.calls.some((c) =>
      c.path === "src/caller.mjs" && c.to === a.matches[0].id
    ),
    "alias call missing",
  );
  assert(
    a.sites.length === 3 &&
      a.sites.every((s) =>
        s.local === "alias" && s.viaPath === "src/barrel.ts"
      ),
    "alias or shadow sites wrong",
  );
  assert(query("src/b.ts#run").sites.length === 0, "unrelated name attributed");
  assert(
    query("Run").matches.length === 1 && query("RUN").status === "not-found",
    "case insensitive",
  );
  assert(
    query("ru", "find").status === "not-found",
    "implicit substring search",
  );
  assert(
    query("ru", "find", "contains").matches.length === 2,
    "explicit substring",
  );
  const type = query("Shape");
  assert(
    type.sites.some((s) => s.typeOnly && s.kind === "reference"),
    "type use missing",
  );
  assert(a.unresolved.graph > 0, "unknown references hidden");
  assert(
    JSON.stringify(a) ===
      JSON.stringify(query("src/a.ts#run", "inspect", "exact", true)),
    "nondeterministic",
  );
});

Deno.test("navigation bounds Unicode and admits no partial or arbitrary results", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Unicode",
    roots: [{ path: "src", mode: "module", module: "src" }],
  });
  const inputs = Array.from({ length: 22 }, (_, i) => ({
    path: "src/file" + i + ".ts",
    text: "export function prüfen(" + "ä".repeat(30) + ":number){}",
  }));
  const graph = analyzeTypeScript(inputs, conf, undefined, {
    symbolSites: true,
  });
  const result = navigateSymbols(graph, {
    command: "inspect",
    query: "prüfen",
    match: "exact",
    revision: "a".repeat(40),
    budget: 1200,
    limit: 2,
  });
  assert(
    result.status === "ambiguous" && result.counts.matches === 22,
    "ambiguity not preserved under budget",
  );
  assert(
    result.matches.length <= 2 &&
      result.omitted.matches === 22 - result.matches.length,
    "limit count",
  );
  assert(
    new TextEncoder().encode(JSON.stringify(result) + "\n").length <= 1200,
    "UTF-8 budget",
  );
  assert(
    result.matches.every((s) => graph.symbols?.some((x) => x.id === s.id)),
    "truncated entry",
  );
  const ample = navigateSymbols(graph, {
    command: "find",
    query: "prüfen",
    match: "exact",
    revision: "a".repeat(40),
    budget: 24000,
    limit: 2,
  });
  assert(
    ample.matches.length === 2 && ample.omitted.matches === 20,
    "explicit count limit",
  );
  let rejected = false;
  try {
    navigateSymbols(graph, {
      command: "find",
      query: "prüfen",
      match: "exact",
      revision: "a".repeat(40),
      budget: 100,
      limit: 2,
    });
  } catch {
    rejected = true;
  }
  assert(rejected, "invalid budget accepted");
});

Deno.test("navigation never attributes ambiguous overload named sites to an exact declaration ID", () => {
  const conf = parseConfig({
    schemaVersion: 1,
    name: "Overloads",
    roots: [{ path: "src", mode: "module", module: "src" }],
  });
  const inputs = [
    {
      path: "src/a.ts",
      text:
        "export function run(x:number):number; export function run(x:string):string; export function run(x:number|string):number|string{return x;}",
    },
    { path: "src/b.ts", text: 'import {run} from "./a.ts";run(1);run("a");' },
  ];
  const graph = analyzeTypeScript(inputs, conf, undefined, {
    symbolSites: true,
  });
  const opts = {
    command: "inspect" as const,
    match: "exact" as const,
    revision: "a".repeat(40),
    budget: 24000,
    limit: 50,
  };
  const found = navigateSymbols(graph, { ...opts, query: "src/a.ts#run" });
  assert(
    found.status === "ambiguous" && found.matches.length === 3,
    "overload ambiguity",
  );
  const exact = navigateSymbols(graph, { ...opts, query: found.matches[0].id });
  assert(
    exact.status === "matched" && exact.sites.length === 0 &&
      exact.unresolved.ambiguousNamedSites > 0,
    "ambiguous uses misattributed",
  );
  assert(
    exact.calls.every((c) =>
      c.from === found.matches[0].id || c.to === found.matches[0].id
    ),
    "unrelated calls",
  );
});

const navigationPrefix = "fixtures/navigation/";
const navigationPaths = [
  "core/a.ts",
  "core/b.ts",
  "core/entry.ts",
  "tests/cycle.test.ts",
];
const impactConfig = parseConfig({
  schemaVersion: 1,
  name: "Impact",
  roots: [{ path: "fixtures/navigation", mode: "children" }],
});
const impactSources = await Promise.all(navigationPaths.map(async (path) => ({
  path: navigationPrefix + path,
  text: await Deno.readTextFile(
    new URL("../" + navigationPrefix + path, import.meta.url),
  ),
})));
const impactGraph = () =>
  analyzeTypeScript(impactSources, impactConfig, undefined, {
    symbolSites: true,
  });
const impactOptions = { revision: "a".repeat(40), budget: 24000, limit: 100 };

Deno.test("file impact finds shortest direct and transitive paths across a cycle with test evidence", () => {
  const graph = impactGraph();
  const seed = navigationPrefix + "core/a.ts";
  const result = reverseImpact(graph, { ...impactOptions, query: seed });
  assert(
    result.mode === "file" && result.counts.dependents === 3,
    "cycle or unrelated nodes",
  );
  assert(
    result.dependents.some((x) =>
      x.node === navigationPrefix + "core/b.ts" && x.distance === 1
    ),
    "missing direct dependency",
  );
  assert(
    result.dependents.some((x) =>
      x.node === navigationPrefix + "core/entry.ts" && x.distance === 2
    ),
    "missing transitive dependency",
  );
  assert(
    result.candidateTests.length === 1 &&
      result.candidateTests[0].path ===
        navigationPrefix + "tests/cycle.test.ts" &&
      result.candidateTests[0].distance === 3,
    "test witness missing",
  );
  for (const entry of [...result.dependents, ...result.candidateTests]) {
    assert(
      entry.witness.length === entry.distance &&
        entry.witness[0].from === entry.node &&
        entry.witness.at(-1)?.to === seed,
      "broken witness",
    );
    assert(
      entry.witness.every((e, i) =>
        graph.edges.some((g) =>
          g.from === e.from && g.to === e.to && g.kind === e.kind
        ) && (i === 0 || entry.witness[i - 1].to === e.from)
      ),
      "fabricated edge",
    );
  }
  assert(result.unresolved.nonliteralDynamic === 1, "dynamic unknown lost");
  assert(
    JSON.stringify(result) ===
      JSON.stringify(
        reverseImpact(
          analyzeTypeScript(
            [...impactSources].reverse(),
            impactConfig,
            undefined,
            { symbolSites: true },
          ),
          { ...impactOptions, query: seed },
        ),
      ),
    "unstable",
  );
});

Deno.test("symbol impact follows resolved calls and named uses, never guesses unqualified seeds", () => {
  const graph = impactGraph();
  const a = graph.symbols!.find((s) =>
    s.path === navigationPrefix + "core/a.ts" && s.name === "run"
  )!;
  const b = graph.symbols!.find((s) =>
    s.path === navigationPrefix + "core/b.ts" && s.name === "run"
  )!;
  const result = reverseImpact(graph, { ...impactOptions, query: a.id });
  assert(
    result.mode === "symbol" &&
      result.dependents.some((x) =>
        x.node === b.id && x.distance === 1 && x.witness[0].kind === "call"
      ),
    "symbol cycle direct call",
  );
  assert(
    result.dependents.some((x) =>
      x.node.includes("#entry@") && x.distance === 2
    ),
    "symbol transitive",
  );
  assert(
    result.candidateTests.length === 1 &&
      result.candidateTests[0].path ===
        navigationPrefix + "tests/cycle.test.ts",
    "symbol test witness",
  );
  assert(
    !result.dependents.some((x) =>
      x.node === a.id || x.node.includes("#late@")
    ),
    "cycle seed or unrelated function reported",
  );
  for (const entry of result.dependents) {
    assert(
      entry.witness.at(-1)?.to === a.id &&
        entry.witness.every((edge, i) =>
          i === 0 || entry.witness[i - 1].to === edge.from
        ),
      "witness chain broken",
    );
    assert(
      entry.witness.every((edge) =>
        edge.kind === "call"
          ? graph.calls!.some((c) =>
            c.from === edge.from && c.to === edge.to && c.path === edge.path &&
            c.line === edge.line
          )
          : graph.symbolSites!.some((s) =>
            s.owner === edge.from &&
            s.targetPath + "#" + s.symbol ===
              graph.symbols!.find((g) => g.id === edge.to)?.path + "#" +
                graph.symbols!.find((g) => g.id === edge.to)?.name &&
            s.path === edge.path && s.startLine === edge.line &&
            "named-" + s.kind === edge.kind
          )
      ),
      "unproven symbol edge",
    );
  }
  assert(
    reverseImpact(graph, { ...impactOptions, query: "run" }).mode ===
      "not-found",
    "ambiguous name accepted as seed",
  );
});

Deno.test("impact byte limit and result limit preserve candidate omission counts and whole evidence", () => {
  const graph = impactGraph();
  const query = navigationPrefix + "core/a.ts";
  const result = reverseImpact(graph, {
    ...impactOptions,
    query,
    budget: 1024,
    limit: 1,
  });
  assert(
    new TextEncoder().encode(JSON.stringify(result) + "\n").length <= 1024,
    "over budget",
  );
  assert(
    result.counts.dependents === 3 &&
      result.omitted.dependents === 3 - result.dependents.length &&
      result.counts.candidateTests === 1 &&
      result.omitted.candidateTests === 1 - result.candidateTests.length,
    "missing omission counts",
  );
  assert(
    result.dependents.length <= 1 && result.candidateTests.length <= 1,
    "limit not honored",
  );
  assert(
    result.dependents.every((d) => d.witness.length === d.distance) &&
      result.candidateTests.every((d) => d.witness.length === d.distance),
    "partial witness",
  );
  const noBudget = reverseImpact(graph, { ...impactOptions, query, limit: 1 });
  assert(
    noBudget.dependents.length === 1 && noBudget.candidateTests.length === 1 &&
      noBudget.omitted.dependents === 2,
    "limit only",
  );
});

Deno.test("server role profile accepts inward dependencies and rejects reverse/type-only edges and cycles", async () => {
  const { validateGraph, generateArtifacts } = await import("../mod.ts");
  const raw = {
    schemaVersion: 1,
    name: "Server test",
    roots: [
      { path: "src/d", mode: "module", module: "logic" },
      { path: "src/use", mode: "module", module: "usecases" },
      { path: "src/http", mode: "module", module: "http" },
      { path: "src/db", mode: "module", module: "db" },
      { path: "src/main.ts", mode: "file", module: "start" },
      { path: "tests", mode: "module", module: "tests" },
    ],
    serverArchitecture: {
      profile: "server-layered-v1",
      productionRoots: ["src"],
      roles: {
        logic: "domain",
        usecases: "application",
        http: "inbound",
        db: "outbound",
        start: "composition",
        tests: "test",
      },
    },
  };
  const conf = parseConfig(raw);
  const files = [
    { path: "src/d/model.ts", text: "export type Model = {id:string};" },
    {
      path: "src/use/service.ts",
      text:
        "import type {Model} from '../d/model.ts'; export interface Repo { get():Model }",
    },
    {
      path: "src/db/repo.ts",
      text:
        "import type {Repo} from '../use/service.ts'; export const repo:Repo = {get:()=>({id:'x'})};",
    },
    {
      path: "src/http/controller.ts",
      text:
        "import type {Repo} from '../use/service.ts'; export const handler=(repo:Repo)=>repo.get();",
    },
    {
      path: "src/main.ts",
      text:
        "import {repo} from './db/repo.ts'; import {handler} from './http/controller.ts'; handler(repo);",
    },
    {
      path: "tests/use.ts",
      text: "import {handler} from '../src/http/controller.ts'; void handler;",
    },
  ];
  const clean = analyzeTypeScript(files, conf);
  assert(validateGraph(clean, conf).length === 0, "inward layers must pass");
  const output = generateArtifacts(clean, "a".repeat(40), conf);
  assert(
    output["architecture.html"].includes("server-layered-v1") &&
      output["architecture.html"].includes("Server-Rolle"),
    "profile visible",
  );
  const bad = files.map((f) =>
    f.path === "src/d/model.ts"
      ? {
        ...f,
        text: f.text + "\nimport type {Repo} from '../use/service.ts';",
      }
      : f.path === "src/http/controller.ts"
      ? {
        ...f,
        text: f.text + "\nimport {repo} from '../db/repo.ts'; void repo;",
      }
      : f
  );
  const violations = validateGraph(analyzeTypeScript(bad, conf), conf);
  assert(
    violations.includes("Prohibited module dependency: logic -> usecases"),
    "domain type coupling",
  );
  assert(
    violations.includes("Prohibited module dependency: http -> db"),
    "controller bypass",
  );
  assert(violations.some((v) => v.startsWith("Cyclic modules:")), "cycle gate");
  for (
    const other of [{ ...raw, policy: { logic: [] } }, {
      ...raw,
      serverArchitecture: { ...raw.serverArchitecture, profile: "unknown" },
    }, {
      ...raw,
      serverArchitecture: {
        ...raw.serverArchitecture,
        roles: { logic: "domain" },
      },
    }]
  ) {
    let rejected = false;
    try {
      parseConfig(other);
    } catch {
      rejected = true;
    }
    assert(rejected, "invalid profile rejected");
  }
});
