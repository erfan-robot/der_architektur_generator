import { buildGraph, generateArtifacts, parseConfig } from "../mod.ts";
Deno.test("generic source views with no repository link, malicious labels escaped", () => {
  const config = parseConfig({
    schemaVersion: 1,
    name: "<script>alert(1)</script>",
    roots: [{ path: "one", mode: "module", module: "one" }, {
      path: "two",
      mode: "module",
      module: "two",
    }],
  });
  const graph = buildGraph([{
    path: "one/a.gd",
    text: "class_name A\nextends B",
  }, { path: "two/b.gd", text: "class_name B\nextends Node" }], config);
  const a = generateArtifacts(graph, "a".repeat(40), config);
  if (
    a["architecture.html"].includes("<script>alert") ||
    !a["architecture.html"].includes("&lt;script&gt;") ||
    a["architecture.html"].includes("github.com/erfan-robot")
  ) throw Error("Unsafe or hardcoded output");
  if (!a["files.puml"].includes("--|>") || !a["modules.puml"].includes("-->")) {
    throw Error("Missing edge");
  }
});
Deno.test("cyclic graph still renders all nodes and directed edges", () => {
  const config = parseConfig({
    schemaVersion: 1,
    name: "Cycle example",
    roots: [{ path: "a", mode: "module", module: "a" }, {
      path: "b",
      mode: "module",
      module: "b",
    }],
  });
  const graph = buildGraph([{
    path: "a/a.gd",
    text: "class_name A\nextends Node\nvar b: B",
  }, { path: "b/b.gd", text: "class_name B\nextends Node\nvar a: A" }], config);
  const result = generateArtifacts(graph, "b".repeat(40), config);
  if (
    [...result["architecture.svg"].matchAll(/data-module="/g)].length !== 2 ||
    [...result["architecture.svg"].matchAll(/data-edge="/g)].length !== 2 ||
    !result["architecture.svg"].includes("Zyklus")
  ) throw Error("Missing cyclic graph evidence");
});

Deno.test("dependency layers isolate strong cycle groups and preserve long directed edges", () => {
  const longName =
    "long-module-name-with-explicit-readable-boundary-identifier";
  const names = [
    "app",
    "cycleA",
    "cycleB",
    "helper",
    longName,
    "leaf",
    "unused",
  ];
  const links = [
    ["app", "cycleA"],
    ["cycleA", "cycleB"],
    ["cycleB", "cycleA"],
    ["cycleB", "helper"],
    ["app", "leaf"],
    ["helper", longName],
    [longName, "leaf"],
  ];
  const config = parseConfig({
    schemaVersion: 1,
    name: "Cycle and long-route fixture",
    roots: names.map((module) => ({ path: module, mode: "module", module })),
  });
  const graph = {
    files: names.map((module) => ({
      path: module + "/a.gd",
      module,
      className: null,
      base: null,
    })),
    edges: links.map(([a, b]) => ({
      from: a + "/a.gd",
      to: b + "/a.gd",
      kind: "resource" as const,
    })),
    missingScopedReferences: [],
  };
  const out = generateArtifacts(graph, "c".repeat(40), config),
    svg = out["architecture.svg"];
  if (
    svg !== generateArtifacts(graph, "c".repeat(40), config)["architecture.svg"]
  ) throw Error("Non-deterministic SVG");
  if (svg.includes("<script") || svg.includes("<a href=")) {
    throw Error("Standalone SVG not portable");
  }
  if ([...svg.matchAll(/ZYKLUSGRUPPE/g)].length !== 1) {
    throw Error("Cycle was not grouped independently");
  }
  const nodes = [
    ...svg.matchAll(
      /data-module="([^"]+)" data-kind="([^"]+)" transform="translate\(([^ ]+) ([^)]+)\)"/g,
    ),
  ].map((m) => ({ name: m[1], kind: m[2], x: Number(m[3]), y: Number(m[4]) }));
  const map = new Map(nodes.map((n) => [n.name, n]));
  const view = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/)!;
  const w = Number(view[1]), h = Number(view[2]);
  if (
    nodes.length !== names.length ||
    nodes.some((n) => n.x < 0 || n.y < 0 || n.x + 226 > w || n.y + 100 > h)
  ) throw Error("Missing or offscreen node");
  for (const a of nodes) {
    for (const b of nodes) {
      if (
        a !== b && Math.abs(a.x - b.x) < 226 && Math.abs(a.y - b.y) < 100
      ) throw Error("Node overlap");
    }
  }
  if (
    map.get("cycleA")!.x !== map.get("cycleB")!.x ||
    map.get("cycleA")!.kind !== "cycle" || map.get("unused")!.kind !== "leaf" ||
    map.get("leaf")!.kind !== "leaf"
  ) throw Error("Wrong cycle/leaf classification");
  for (const [a, b] of links) {
    if (
      !svg.includes('data-from="' + a + '" data-to="' + b + '" data-refs="1"')
    ) throw Error("Missing directed witness " + a + "→" + b);
    if (
      !(a.startsWith("cycle") && b.startsWith("cycle")) &&
      map.get(a)!.x >= map.get(b)!.x
    ) throw Error("Dependency rank not left-to-right");
  }
  const route = svg.match(
    /data-edge="app-&gt;leaf"[^>]*><title>[^<]+<\/title><path d="([^"]+)"/,
  )?.[1];
  if (!route || !route.includes(" H ") || !route.includes(" V ")) {
    throw Error("Long edge must use outer lane");
  }
  if (
    !svg.includes(longName) || !svg.includes(longName.slice(0, 22)) ||
    !svg.includes(longName.slice(22, 44))
  ) throw Error("Long label not preserved/wrapped");
  const html = out["architecture.html"];
  for (
    const id of [
      "moduleFocus",
      "diagramZoom",
      "fitDiagram",
      "focusDetails",
      "diagramViewport",
    ]
  ) {
    if (!html.includes('id="' + id + '"')) {
      throw Error("Missing interactive control");
    }
  }
  const serialized = JSON.parse(out["architecture.json"]);
  if (serialized.topology.uniqueModuleEdges !== links.length) {
    throw Error("Layout changed graph");
  }
});

Deno.test("large graph fallback preserves full data export and accessible explanation", () => {
  const names = Array.from({ length: 51 }, (_, i) => "m" + i);
  const config = parseConfig({
    schemaVersion: 1,
    name: "Large fixture",
    roots: names.map((module) => ({ path: module, mode: "module", module })),
  });
  const graph = {
    files: names.map((module) => ({
      path: module + "/a.gd",
      module,
      className: null,
      base: null,
    })),
    edges: [],
    missingScopedReferences: [],
  };
  const out = generateArtifacts(graph, "d".repeat(40), config);
  if (
    !out["architecture.svg"].includes("Über 50 Module") ||
    JSON.parse(out["architecture.json"]).topology.groups.length !== 51
  ) throw Error("Fallback lost evidence");
});

Deno.test("terminal cycle is not mislabeled as leaves", () => {
  const config = parseConfig({
    schemaVersion: 1,
    name: "Terminal cycle",
    roots: ["a", "b"].map((module) => ({
      path: module,
      mode: "module",
      module,
    })),
  });
  const graph = {
    files: ["a", "b"].map((module) => ({
      path: module + "/a.gd",
      module,
      className: null,
      base: null,
    })),
    edges: [["a", "b"], ["b", "a"]].map(([a, b]) => ({
      from: a + "/a.gd",
      to: b + "/a.gd",
      kind: "resource" as const,
    })),
    missingScopedReferences: [],
  };
  const svg =
    generateArtifacts(graph, "e".repeat(40), config)["architecture.svg"];
  if (!svg.includes("Basis / Endgruppen") || svg.includes("Basis / Leaves")) {
    throw Error("A terminal cycle is not a leaf");
  }
});
