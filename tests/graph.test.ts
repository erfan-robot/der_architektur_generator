import {
  buildGraph,
  moduleTopology,
  parseConfig,
  validateGraph,
} from "../mod.ts";
export function equal(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw Error(JSON.stringify({ actual: a, expected: b }));
  }
}
export function throws(fn: () => unknown) {
  let failed = false;
  try {
    fn();
  } catch {
    failed = true;
  }
  equal(failed, true);
}
const config = parseConfig({
  schemaVersion: 1,
  name: "Toy lab",
  roots: [{ path: "features", mode: "children" }, {
    path: "app",
    mode: "module",
    module: "app",
  }],
  policy: { app: ["actor"], actor: ["action"], action: [] },
  requireAcyclic: true,
});
const inputs = [
  {
    path: "app/main.tscn",
    text:
      '[ext_resource type="PackedScene" path="res://features/actor/actor.tscn" id="1"]',
  },
  {
    path: "features/actor/actor.tscn",
    text:
      '[ext_resource type="Script" path="res://features/actor/actor.gd" id="1"]',
  },
  {
    path: "features/actor/actor.gd",
    text:
      'class_name Actor\nextends Node3D\nvar action: Action\n# Ignored\nvar name = "Ignored"',
  },
  {
    path: "features/action/action.gd",
    text: "class_name Action\nextends Node",
  },
  { path: ".plan/config.json", text: "private-secret" },
  { path: "addons/vendor.gd", text: "class_name Ignored" },
];
Deno.test("configurable graph, static resource and symbol references, deterministic closure and private roots excluded", () => {
  const g = buildGraph(inputs, config);
  equal(g, buildGraph([...inputs].reverse(), config));
  equal(g.files.length, 4);
  equal(g.edges.length, 3);
  equal(validateGraph(g, config), []);
  const t = moduleTopology(g);
  equal(t.closure.app, ["action", "actor"]);
  equal(t.closure.action, []);
  equal(t.cycles, []);
});
Deno.test("boundary policy reports a cycle and missing selected resource", () => {
  const g = buildGraph(
    inputs.map((f) =>
      f.path.endsWith("action.gd")
        ? {
          ...f,
          text: f.text +
            '\nvar actor: Actor\nvar missing=preload("res://features/actor/missing.gd")',
        }
        : f
    ),
    config,
  );
  const errors = validateGraph(g, config);
  equal(errors.some((e) => e.includes("Prohibited module dependency")), true);
  equal(errors.some((e) => e.includes("Cyclic modules")), true);
  equal(errors.some((e) => e.includes("Unresolved scoped resource")), true);
});
Deno.test("config rejects traversal, overlapping paths, unsupported policy fields and malicious group IDs", () => {
  const make = (roots: unknown[]) => ({
    schemaVersion: 1,
    name: "Example",
    roots,
  });
  throws(() =>
    parseConfig(make([{ path: "../private", mode: "module", module: "test" }]))
  );
  throws(() =>
    parseConfig(
      make([{ path: "features", mode: "children" }, {
        path: "features/one",
        mode: "module",
        module: "one",
      }]),
    )
  );
  throws(() =>
    parseConfig(
      make([{ path: "features", mode: "module", module: "constructor" }]),
    )
  );
  throws(() =>
    parseConfig({
      ...make([{ path: "app", mode: "module", module: "app" }]),
      policy: { app: ["missing"] },
    })
  );
});
