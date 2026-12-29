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

Deno.test("immutable paired Git quality delta handles shifts, duplicate anchors, additions and resolutions", async () => {
  const { compareGitQuality } = await import("../src/quality-delta.ts");
  const { parseConfig } = await import("../src/config.ts");
  const dir = await Deno.makeTempDir();
  const git = async (...args: string[]) => {
    const r = await new Deno.Command("git", { args: ["-C", dir, ...args] })
      .output();
    if (!r.success) throw Error(new TextDecoder().decode(r.stderr));
    return new TextDecoder().decode(r.stdout).trim();
  };
  try {
    await git("init");
    await git("config", "user.name", "Delta fixture");
    await git("config", "user.email", "fixture@example.invalid");
    await Deno.mkdir(dir + "/src");
    const file = dir + "/src/a.ts";
    await Deno.writeTextFile(
      file,
      "export function f(x: any) { return x; }\nexport function g(x: any) { return x; }\nexport const x: any = 1;\nexport const y: any = 2;\n",
    );
    await Deno.writeTextFile(dir + "/src/old.ts", "export const q: any = 1;\n");
    await git("add", ".");
    await git("commit", "-m", "base");
    const base = await git("rev-parse", "HEAD");
    await Deno.writeTextFile(
      file,
      "// inserted\nexport function g(x: any) { return x; }\nexport function f(x: any) { return x; }\nexport const x: any = 1;\nexport const z: any = 3;\n",
    );
    await git("mv", "src/old.ts", "src/new.ts");
    await git("add", ".");
    await git("commit", "-m", "head");
    const head = await git("rev-parse", "HEAD");
    // Dirty worktree must have no effect.
    await Deno.writeTextFile(file, "invalid syntax!");
    const config = parseConfig({
      schemaVersion: 1,
      name: "Fixture",
      roots: [{ path: "src", mode: "module", module: "src" }],
    });
    const delta = await compareGitQuality(
      dir,
      base,
      head,
      config,
      "typescript",
    );
    ok(
      delta.base.revision === base && delta.head.revision === head &&
        /^[a-f0-9]{64}$/.test(delta.policyIdentity),
      "revision and policy identity",
    );
    ok(delta.status === "complete", JSON.stringify(delta.partialReasons));
    const { added, fixed, existing } = delta.observed;
    ok(
      existing.filter((p) => p.head.rule === "no-explicit-any").length === 3,
      "three shifted/moved findings matched",
    );
    ok(
      added.filter((f) => f.rule === "no-explicit-any").length === 2,
      "new line and renamed file",
    );
    ok(
      fixed.filter((f) => f.rule === "no-explicit-any").length === 2,
      "removed line and old file",
    );
    ok(
      !JSON.stringify(delta).includes("export const"),
      "source contents not exposed",
    );
    ok(
      JSON.stringify(delta) ===
        JSON.stringify(
          await compareGitQuality(dir, base, head, config, "typescript"),
        ),
      "deterministic delta",
    );
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("delta matches duplicate anchors as a multiset and flags truncated or unsupported coverage", async () => {
  const { compareQualitySnapshots } = await import("../src/quality-delta.ts");
  const { parseConfig } = await import("../src/config.ts");
  const config = parseConfig({
    schemaVersion: 1,
    name: "Fixture",
    roots: [{ path: "a", mode: "module", module: "a" }],
  });
  const report = await makeQualityReport(
    "Fixture",
    revision,
    graph,
    godotQualityAdapter([{ path: "a/a.gd", text: "# fixture" }]),
  );
  const finding = (line: number) => ({
    rule: "fixture-rule",
    category: "lint" as const,
    location: { path: "a/a.gd", line },
  });
  const a = {
    report: {
      ...report,
      omittedFindings: 1,
      findings: [finding(1), finding(2)],
    },
    sources: [{ path: "a/a.gd", text: "same\nsame\n" }],
  };
  const b = {
    report: { ...report, revision: "b".repeat(40), findings: [finding(3)] },
    sources: [{ path: "a/a.gd", text: "new\n\nsame\n" }],
  };
  const delta = await compareQualitySnapshots(a, b, config);
  ok(
    delta.observed.existing.length === 1 && delta.observed.fixed.length === 1,
    "duplicate counts",
  );
  ok(
    delta.status === "partial" &&
      delta.partialReasons.some((r) => r.includes("truncated")) &&
      delta.partialReasons.some((r) => r.includes("not-supported")),
    "partial not clean",
  );
});
