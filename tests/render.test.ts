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
