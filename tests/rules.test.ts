import { formatRuleReport, parseRuleLibrary, queryRules } from "../mod.ts";

function equal(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw Error(JSON.stringify({ actual: a, expected: b }));
  }
}
function throws(fn: () => unknown) {
  let failed = false;
  try {
    fn();
  } catch {
    failed = true;
  }
  equal(failed, true);
}

const source = JSON.parse(
  await Deno.readTextFile(new URL("../rules/library.json", import.meta.url)),
);
const library = parseRuleLibrary(source);
const ids = (conditions: string[]) =>
  queryRules(library, "select", { conditions }).rules.map((r) => r.id);
const rule = (id: string) => ({
  id,
  title: "T",
  tags: ["b", "a"],
  appliesWhen: { anyOf: ["y", "x"] },
  result: "R",
});

Deno.test("shipped library has one rule with explicit relevance", () => {
  equal(library.rules.length, 1);
  equal(ids(["expensive"]), ["resumable-long-process"]);
  equal(ids(["long-running"]), ["resumable-long-process"]);
  equal(ids(["trivial-short"]), []);
  equal(ids(["expensive", "trivial-short"]), []);
  equal(
    queryRules(library, "select", { profile: "batch-job" }).rules.length,
    1,
  );
  equal(
    queryRules(library, "select", { profile: "short-helper" }).rules,
    [],
  );
});

Deno.test("custom data rules and profiles give order-independent output", () => {
  const a = parseRuleLibrary({
    schemaVersion: 1,
    rules: [rule("two"), rule("one")],
    profiles: [{ name: "mine", conditions: ["x"], tags: ["a"] }],
  });
  const b = parseRuleLibrary({
    profiles: [{ tags: ["a"], conditions: ["x"], name: "mine" }],
    rules: [rule("one"), rule("two")],
    schemaVersion: 1,
  });
  for (const format of ["json", "markdown"] as const) {
    const out = (l: typeof a) =>
      formatRuleReport(queryRules(l, "select", { profile: "mine" }), format);
    equal(out(a), out(b));
  }
  equal(queryRules(a, "list").rules.map((r) => r.id), ["one", "two"]);
  equal(queryRules(a, "list", { tags: ["b", "a"] }).selection.tags, ["a", "b"]);
});

Deno.test("invalid libraries and queries are rejected", () => {
  const lib = (rules: unknown, profiles?: unknown) => () =>
    parseRuleLibrary({ schemaVersion: 1, rules, profiles });
  throws(lib([rule("same"), rule("same")]));
  throws(lib([rule("Bad_ID")]));
  throws(lib([{ ...rule("a"), extra: 1 }]));
  throws(lib([{ ...rule("a"), title: "two\nlines" }]));
  throws(lib([{ ...rule("a"), appliesWhen: { anyOf: [] } }]));
  throws(
    lib([{ ...rule("a"), appliesWhen: { anyOf: ["x"], noneOf: ["x"] } }]),
  );
  throws(lib([{ ...rule("a"), tags: ["a", "a"] }]));
  throws(lib([rule("a")], [{ name: "p", conditions: ["typo"] }]));
  throws(lib([rule("a")], [
    { name: "p", conditions: ["x"] },
    { name: "p", conditions: ["y"] },
  ]));
  throws(() => parseRuleLibrary({ schemaVersion: 2, rules: [] }));
  throws(() => queryRules(library, "select"));
  throws(() => queryRules(library, "select", { conditions: ["expensve"] }));
  throws(() => queryRules(library, "select", { profile: "missing" }));
  throws(() => queryRules(library, "list", { profile: "batch-job" }));
});

Deno.test("markdown neutralises markup from rule data", () => {
  const report = queryRules(
    parseRuleLibrary({
      schemaVersion: 1,
      rules: [{ ...rule("a"), result: "<img> [x](y)" }],
    }),
    "list",
  );
  equal(
    formatRuleReport(report, "markdown").includes("\\<img\\> \\[x\\](y)"),
    true,
  );
});

Deno.test("CLI selects from the default library and fails on bad input", async () => {
  const cli = (args: string[]) =>
    new Deno.Command(Deno.execPath(), {
      args: [
        "run",
        "--no-lock",
        "--no-npm",
        "--no-remote",
        "--allow-read",
        "bin/rules.ts",
        ...args,
      ],
    }).output();
  const ok = await cli(["select", "--when", "expensive"]);
  equal(ok.code, 0);
  equal(
    JSON.parse(new TextDecoder().decode(ok.stdout)).rules[0].id,
    "resumable-long-process",
  );
  equal((await cli(["select", "--when", "nope"])).code, 2);
  equal((await cli(["list", "--library", "README.md"])).code, 2);
});
