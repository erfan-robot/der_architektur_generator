import {
  functionFindings,
  lintSnapshot,
  typescriptQualityAdapter,
} from "../src/typescript/quality.ts";
import { godotQualityAdapter, makeQualityReport } from "../src/quality.ts";
import { renderQuality, writeQualityReport } from "../src/quality-render.ts";
import type { Graph } from "../src/graph.ts";
const ok = (v: unknown, msg: string) => {
  if (!v) throw Error(msg);
};
const revision = "a".repeat(40);
const graph: Graph = {
  files: [{ path: "a/a.ts", module: "a", className: null, base: null }, {
    path: "b/b.ts",
    module: "b",
    className: null,
    base: null,
  }],
  edges: [{ from: "a/a.ts", to: "b/b.ts", kind: "import" }, {
    from: "b/b.ts",
    to: "a/a.ts",
    kind: "import",
  }],
  missingScopedReferences: [],
};
Deno.test("native snapshot lint handles clean, linting and invalid input honestly; source never executes", async () => {
  const clean = await lintSnapshot({
    path: "safe.ts",
    text: "export const a=1;",
  });
  ok(
    clean.scanned && clean.findings.length === 0,
    "clean stdin must be counted",
  );
  const bad = await lintSnapshot({
    path: "src/test.ts",
    text: 'const secretLocalName: any=1; throw new Error("must not execute");',
  });
  ok(
    bad.scanned && bad.findings.some((f) => f.rule === "no-explicit-any"),
    "expected lint rule",
  );
  ok(
    !JSON.stringify(bad).includes("secretLocalName") &&
      !JSON.stringify(bad).includes("must not execute") &&
      !JSON.stringify(bad).includes("$deno$stdin"),
    "no raw content/local path",
  );
  const invalid = await lintSnapshot({
    path: "invalid.ts",
    text: "function invalid( {",
  });
  ok(!invalid.scanned, "syntax failure is not a clean file");
});
Deno.test("function metrics are bounded and exclude nested functions; comments do not count as branching", () => {
  const nested = Array.from({ length: 14 }, (_, i) => `if(x===${i}) return x;`)
    .join("\n");
  const long = Array.from({ length: 90 }, () => "// if false for while").join(
    "\n",
  );
  const result = functionFindings({
    path: "src/a.ts",
    text:
      `function outer(x:number){function inner(){${nested}}\nreturn inner();}\nfunction long(){\n${long}\nreturn 1;}`,
  });
  ok(result.functions === 3, "three functions");
  const branches = result.findings.filter((f) => f.rule === "branch-estimate");
  ok(
    branches.length === 1 && branches[0].value === 15,
    "nested branch counted only in nested function",
  );
  ok(
    result.findings.filter((f) => f.rule === "function-span").length === 1,
    "span separate from branch count",
  );
});
Deno.test("shared report deterministic, distinct quality coverage, safe HTML and no falsely clean Godot result", async () => {
  const sources = [{ path: "a/a.ts", text: "export const a:any=1;" }, {
    path: "b/b.ts",
    text: "export const b=2;",
  }];
  const a = await makeQualityReport(
    "<script>unsafe</script>",
    revision,
    graph,
    typescriptQualityAdapter(sources),
  );
  const b = await makeQualityReport(
    "<script>unsafe</script>",
    revision,
    graph,
    typescriptQualityAdapter([...sources].reverse()),
  );
  ok(JSON.stringify(a) === JSON.stringify(b), "stable report");
  ok(
    new Set(a.coverage.map((c) => c.check)).size === a.coverage.length,
    "unique coverage checks",
  );
  ok(
    a.counts.lint === 1 && a.counts.structure === 2,
    "known rule and 2 cyclic modules",
  );
  ok(
    a.coverage.find((c) => c.check === "Deno recommended lint")
      ?.scannedFiles === 2,
    "both clean and flagged lint covered",
  );
  const html = renderQuality(a, "https://github.com/example/repo");
  ok(
    html.includes("&lt;script&gt;unsafe&lt;/script&gt;") &&
      !html.includes("<script>unsafe</script>") && html.includes("#L1"),
    "escaped html with line link",
  );
  const gd = await makeQualityReport(
    "Godot",
    revision,
    graph,
    godotQualityAdapter([{ path: "a/a.gd", text: "extends Node\n" }, {
      path: "b/b.gd",
      text: "# test\n",
    }]),
  );
  ok(
    gd.counts.structure === 2 &&
      gd.coverage.filter((c) => c.status === "not-supported").length === 2,
    "architecture-only Godot coverage",
  );
  ok(
    renderQuality(gd).includes("Nicht unterstützt"),
    "explicit unsupported analysis",
  );
});
Deno.test("quality output writer preserves separately generated graph and refuses edited artifacts", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const r = await makeQualityReport(
      "Godot",
      revision,
      graph,
      godotQualityAdapter([{ path: "a/a.gd", text: "extends Node\n" }, {
        path: "b/b.gd",
        text: "# test\n",
      }]),
    );
    await writeQualityReport(dir, r);
    const first = await Deno.readTextFile(dir + "/quality.json");
    await writeQualityReport(dir, r);
    ok(
      await Deno.readTextFile(dir + "/quality.json") === first,
      "stable rewrite",
    );
    await Deno.writeTextFile(dir + "/quality.json", "manual edit");
    let refused = false;
    try {
      await writeQualityReport(dir, r);
    } catch {
      refused = true;
    }
    ok(
      refused &&
        await Deno.readTextFile(dir + "/quality.json") === "manual edit",
      "must preserve an edit",
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
Deno.test("Godot file-span smell excludes scene/resource files and does not pretend to lint", async () => {
  const long = "# comment\n".repeat(401);
  const a = await godotQualityAdapter([{ path: "a/main.gd", text: long }, {
    path: "a/scene.tscn",
    text: long,
  }]).analyze();
  ok(
    a.findings.length === 1 && a.findings[0].rule === "file-span" &&
      a.findings[0].value === 401 && a.functionsExamined === 0,
    "one long script, no function inference",
  );
});
