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

Deno.test("shipped library preserves the original recovery rule and profiles", () => {
  equal(library.rules.length, 7);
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

const godotCore = [
  "godot-authored-dependencies",
  "godot-instance-resource-ownership",
  "godot-observable-state-transition",
];
const allGodot = [
  "godot-activatable-component",
  "godot-authored-dependencies",
  "godot-editor-authoring-isolation",
  "godot-instance-resource-ownership",
  "godot-multiplayer-state-authority",
  "godot-observable-state-transition",
];
const selected = (profile: string, conditions: string[] = []) =>
  queryRules(library, "select", { profile, conditions }).rules.map((r) => r.id);

Deno.test("Godot core profile selects exactly three scoped rules", () => {
  equal(selected("godot-component"), godotCore);
  equal(ids(["godot-authored-dependencies"]), [godotCore[0]]);
  equal(ids(["godot-instance-mutable-resource"]), [godotCore[1]]);
  equal(ids(["godot-observable-state-transition"]), [godotCore[2]]);
  equal(
    queryRules(library, "list", { tags: ["godot"] }).rules.map((r) => r.id),
    allGodot,
  );
  equal(
    queryRules(library, "list", { tags: ["godot", "core"] }).rules.map((r) =>
      r.id
    ),
    godotCore,
  );
});

Deno.test("Godot lifecycle, multiplayer and authoring are independently selected", () => {
  equal(selected("godot-activatable"), ["godot-activatable-component"]);
  equal(selected("godot-multiplayer"), ["godot-multiplayer-state-authority"]);
  equal(selected("godot-editor-authoring"), [
    "godot-editor-authoring-isolation",
  ]);
  equal(selected("godot-component", ["godot-explicit-activation-lifecycle"]), [
    "godot-activatable-component",
    ...godotCore,
  ]);
  equal(
    queryRules(library, "list", { tags: ["godot", "optional"] }).rules.map((
      r,
    ) => r.id),
    [
      "godot-activatable-component",
      "godot-multiplayer-state-authority",
    ],
  );
  equal(
    queryRules(library, "list", { tags: ["godot", "conditional"] }).rules.map((
      r,
    ) => r.id),
    [
      "godot-editor-authoring-isolation",
    ],
  );
});

Deno.test("Godot exclusions win only for the corresponding scoped rule", () => {
  equal(
    selected("godot-component", ["godot-runtime-composition-only"]),
    godotCore.slice(1),
  );
  equal(selected("godot-component", ["godot-immutable-resource-only"]), [
    godotCore[0],
    godotCore[2],
  ]);
  equal(
    selected("godot-component", ["godot-local-state-only"]),
    godotCore.slice(0, 2),
  );
  equal(selected("godot-activatable", ["godot-simple-node-no-activation"]), []);
  equal(selected("godot-multiplayer", ["godot-nonreplicated-state"]), []);
  equal(selected("godot-editor-authoring", ["godot-runtime-only"]), []);
  equal(
    ids([
      "godot-runtime-composition-only",
      "godot-immutable-resource-only",
      "godot-local-state-only",
    ]),
    [],
  );
  equal(ids(["expensive", "godot-runtime-only"]), ["resumable-long-process"]);
});

Deno.test("Godot CLI list, scoped profiles, combination and local override file", async () => {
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
  const report = async (args: string[]) => {
    const out = await cli(args);
    equal(out.code, 0);
    const parsed = JSON.parse(new TextDecoder().decode(out.stdout));
    equal(parsed.schemaVersion, 1);
    equal(parsed.advisory, true);
    return parsed.rules.map((r: { id: string }) => r.id);
  };
  equal(await report(["list", "--tag", "godot"]), allGodot);
  equal(await report(["select", "--profile", "godot-component"]), godotCore);
  equal(await report(["select", "--profile", "godot-editor-authoring"]), [
    "godot-editor-authoring-isolation",
  ]);
  equal(await report(["select", "--profile", "godot-activatable"]), [
    "godot-activatable-component",
  ]);
  equal(await report(["select", "--profile", "godot-multiplayer"]), [
    "godot-multiplayer-state-authority",
  ]);
  equal(
    await report([
      "select",
      "--profile",
      "godot-component",
      "--when",
      "godot-runtime-composition-only",
    ]),
    godotCore.slice(1),
  );
  equal(
    await report([
      "select",
      "--profile",
      "godot-component",
      "--when",
      "godot-replicated-state",
    ]),
    [
      ...godotCore.slice(0, 2),
      "godot-multiplayer-state-authority",
      godotCore[2],
    ],
  );
  const markdown = await cli([
    "select",
    "--profile",
    "godot-activatable",
    "--format",
    "markdown",
  ]);
  equal(markdown.code, 0);
  equal(
    new TextDecoder().decode(markdown.stdout).includes(
      "Architecture rules (advisory)",
    ),
    true,
  );

  const local = await Deno.makeTempFile({
    prefix: "local-rules-",
    suffix: ".json",
  });
  try {
    await Deno.writeTextFile(
      local,
      JSON.stringify({
        schemaVersion: 1,
        rules: [rule("local-rule")],
        profiles: [{ name: "local-only", conditions: ["x"] }],
      }),
    );
    equal(await report(["list", "--library", local]), ["local-rule"]);
    equal(
      await report(["select", "--library", local, "--profile", "local-only"]),
      ["local-rule"],
    );
    equal(
      (await cli([
        "select",
        "--library",
        local,
        "--profile",
        "godot-component",
      ])).code,
      2,
    );
    equal(
      (await cli(["select", "--library", local, "--when", "expensive"])).code,
      2,
    );
  } finally {
    await Deno.remove(local);
  }
});
