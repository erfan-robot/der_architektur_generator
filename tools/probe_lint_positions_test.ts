/** Scope-limited syntax position probe; not a symbol resolver. */
Deno.test("Deno lint AST positions for JS and TS imports and calls", () => {
  for (const [file, type] of [["probe.mjs", ""], ["probe.ts", ": number"]]) {
    const source = `import {create as alias} from "./target.ts";\nfunction outer(x${type}) {\n  alias(\n    x, 2\n  );\n  function inner(alias${type}) { alias(); }\n}\n`;
    const nodes: { kind: string; range: readonly number[]; excerpt: string }[] = [];
    const record = (kind: string, range: readonly number[]) => {
      nodes.push({kind,range,excerpt:source.slice(range[0],range[1])});
    };
    const plugin: Deno.lint.Plugin = {
      name: "position-probe",
      rules: {
        "positions": {
          create() {
            return {
              ImportSpecifier(node) { record("import",node.range); },
              CallExpression(node) { record("call",node.range); },
            };
          },
        },
      },
    };
    const start=performance.now();
    const diagnostics=Deno.lint.runPlugin(plugin,file,source);
    const elapsedMs=performance.now()-start;
    if(diagnostics.length||nodes.length!==3||!nodes[0].excerpt.includes("create as alias")||!nodes[1].excerpt.includes("\n    x, 2")||nodes[2].excerpt!=="alias()")throw Error(JSON.stringify(nodes));
    console.log(JSON.stringify({file,elapsedMs,nodes,diagnostics:diagnostics.length}));
  }
});
