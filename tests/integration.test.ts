import {
  artifactNames,
  buildGraph,
  generateArtifacts,
  parseConfig,
  readGitSources,
  validateGraph,
  writeArtifacts,
} from "../mod.ts";
function equal(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw Error(JSON.stringify({ actual: a, expected: b }));
  }
}
async function rejects(fn: () => Promise<unknown>) {
  let failed = false;
  try {
    await fn();
  } catch {
    failed = true;
  }
  equal(failed, true);
}
const config = parseConfig({
  schemaVersion: 1,
  name: "Integration example <not HTML>",
  roots: [{ path: "features", mode: "children" }, {
    path: "app",
    mode: "module",
    module: "app",
  }],
  policy: { app: ["actor"], actor: ["action"], action: [] },
  requireAcyclic: true,
  repositoryUrl: "https://github.com/example/example",
});
async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await new Deno.Command("git", {
    args: ["-C", cwd, ...args],
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!r.success) throw Error(new TextDecoder().decode(r.stderr));
  return new TextDecoder().decode(r.stdout).trim();
}
Deno.test("read immutable tracked blobs, CLI output, exact deterministic views, reject dirty output", async () => {
  const root = await Deno.makeTempDir({ prefix: "arch-test-" });
  const project = root + "/project",
    out = root + "/out",
    conf = root + "/config.json";
  try {
    await Deno.mkdir(project);
    await git(project, "init", "-q");
    await git(project, "config", "user.name", "Test");
    await git(project, "config", "user.email", "test@example.invalid");
    await Deno.mkdir(project + "/features/actor", { recursive: true });
    await Deno.mkdir(project + "/features/action", { recursive: true });
    await Deno.mkdir(project + "/app");
    await Deno.writeTextFile(
      project + "/features/action/action.gd",
      "class_name Action\nextends Node\n# private raw source comment\n",
    );
    await Deno.writeTextFile(
      project + "/features/actor/actor.gd",
      "class_name Actor\nextends Node\nvar action: Action\n",
    );
    await Deno.writeTextFile(
      project + "/app/main.gd",
      "extends Node\nvar actor: Actor\n",
    );
    await Deno.writeTextFile(project + "/private.log", "private-log-secret");
    await git(project, "add", ".");
    await git(project, "commit", "-qm", "fixture");
    const sha = await git(project, "rev-parse", "HEAD");
    const first = await readGitSources(project, "HEAD", config);
    equal(first.revision, sha);
    equal(first.sources.length, 3);
    await Deno.writeTextFile(
      project + "/app/main.gd",
      "class_name Uncommitted",
    );
    await Deno.writeTextFile(
      project + "/app/untracked.gd",
      "class_name Untracked",
    );
    const second = await readGitSources(project, sha, config);
    equal(first, second);
    const graph = buildGraph(second.sources, config);
    equal(validateGraph(graph, config), []);
    const a = generateArtifacts(graph, sha, config);
    equal(
      a,
      generateArtifacts(
        buildGraph([...second.sources].reverse(), config),
        sha,
        config,
      ),
    );
    for (const v of Object.values(a)) {
      equal(v.includes("private raw source comment"), false);
      equal(v.includes("private-log-secret"), false);
      equal(v.includes("Untracked"), false);
    }
    equal(a["architecture.html"].includes("&lt;not HTML&gt;"), true);
    equal(
      a["architecture.html"].includes(
        "https://github.com/example/example/blob/" + sha + "/app/main.gd",
      ),
      true,
    );
    equal([...a["architecture.svg"].matchAll(/data-module="/g)].length, 3);
    equal([...a["modules.puml"].matchAll(/^M\d+ --> M\d+/gm)].length, 2);
    equal([...a["files.puml"].matchAll(/^  class /gm)].length, 3);
    await writeArtifacts(out, a);
    await writeArtifacts(out, a);
    for (const n of artifactNames) {
      equal(await Deno.readTextFile(out + "/" + n), a[n]);
    }
    await Deno.writeTextFile(out + "/architecture.svg", "manual edit");
    await rejects(() => writeArtifacts(out, a));
    const other = root + "/unrelated";
    await Deno.mkdir(other);
    await Deno.writeTextFile(other + "/hello.txt", "preserve");
    await rejects(() => writeArtifacts(other, a));
    equal(await Deno.readTextFile(other + "/hello.txt"), "preserve");
    await Deno.writeTextFile(
      conf,
      JSON.stringify({
        schemaVersion: 1,
        name: config.name,
        roots: config.roots,
        policy: config.policy,
        requireAcyclic: config.requireAcyclic,
        repositoryUrl: config.repositoryUrl,
      }),
    );
    const cli = await new Deno.Command(Deno.execPath(), {
      args: [
        "run",
        "--no-lock",
        "--no-npm",
        "--no-remote",
        "--allow-read",
        "--allow-write",
        "--allow-run=git",
        new URL("../bin/architecture.ts", import.meta.url).pathname,
        "generate",
        "--project",
        project,
        "--config",
        conf,
        "--ref",
        sha,
        "--out",
        root + "/cli",
      ],
      stdout: "piped",
      stderr: "piped",
    }).output();
    if (!cli.success) throw Error(new TextDecoder().decode(cli.stderr));
    equal(
      await Deno.readTextFile(root + "/cli/architecture.json"),
      a["architecture.json"],
    );
    await rejects(() => readGitSources(project + "/app", sha, config));
    await rejects(() => readGitSources(project, "--bad", config));
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});
Deno.test("scoped symbolic Git links are rejected rather than reading external files", async () => {
  const path = await Deno.makeTempDir({ prefix: "arch-symlink-" });
  try {
    await git(path, "init", "-q");
    await git(path, "config", "user.name", "Test");
    await git(path, "config", "user.email", "test@example.invalid");
    // Put symlink bytes into the Git index directly, independent of OS
    // symlink privileges (e.g. Windows Developer Mode).
    await Deno.writeTextFile(path + "/link-target.txt", "../out-of-scope.gd");
    const oid = await git(path, "hash-object", "-w", "link-target.txt");
    await git(
      path,
      "update-index",
      "--add",
      "--cacheinfo",
      "120000," + oid + ",app/link.gd",
    );
    await git(path, "commit", "-qm", "link");
    await rejects(() => readGitSources(path, "HEAD", config));
  } finally {
    await Deno.remove(path, { recursive: true });
  }
});

Deno.test("mixed source snapshot reads only committed root Deno JSON(C), never dirty or symlink config", async () => {
  const project = await Deno.makeTempDir({ prefix: "arch-deno-config-" });
  try {
    await git(project, "init", "-q");
    await git(project, "config", "user.name", "Test");
    await git(project, "config", "user.email", "test@example.invalid");
    await Deno.mkdir(project + "/src");
    await Deno.writeTextFile(
      project + "/src/main.mjs",
      'import "./module.mjs";',
    );
    await Deno.writeTextFile(
      project + "/src/module.ts",
      "export const value=1;",
    );
    await Deno.writeTextFile(
      project + "/deno.jsonc",
      '{/* committed */"imports":{"./src/module.mjs":"./src/module.ts"}}',
    );
    await git(project, "add", ".");
    await git(project, "commit", "-qm", "snapshot");
    const conf = parseConfig({
      schemaVersion: 1,
      name: "Mixed",
      roots: [{ path: "src", mode: "module", module: "src" }],
    });
    const first = await readGitSources(project, "HEAD", conf, "typescript");
    equal(first.sources.map((s) => s.path), ["src/main.mjs", "src/module.ts"]);
    equal(first.denoConfig?.path, "deno.jsonc");
    await Deno.writeTextFile(
      project + "/deno.jsonc",
      '{"imports":{"./src/module.mjs":"./outside.ts"}}',
    );
    const second = await readGitSources(
      project,
      first.revision,
      conf,
      "typescript",
    );
    equal(second, first);
    await Deno.remove(project + "/deno.jsonc");
    await Deno.symlink("src/module.ts", project + "/deno.jsonc");
    await git(project, "add", "deno.jsonc");
    await git(project, "commit", "-qm", "symlink");
    await rejects(() => readGitSources(project, "HEAD", conf, "typescript"));
    equal(
      await readGitSources(project, first.revision, conf, "typescript"),
      first,
    );
  } finally {
    await Deno.remove(project, { recursive: true });
  }
});

Deno.test("server profile refuses committed production files outside classified roots", async () => {
  const project = await Deno.makeTempDir({ prefix: "server-scope-" });
  const profile = parseConfig({
    schemaVersion: 1,
    name: "Scope",
    roots: [{ path: "src/domain", mode: "module", module: "domain" }],
    serverArchitecture: {
      profile: "server-layered-v1",
      roles: { domain: "domain" },
      productionRoots: ["src"],
    },
  });
  try {
    await git(project, "init", "-q");
    await git(project, "config", "user.name", "Test");
    await git(project, "config", "user.email", "test@example.invalid");
    await Deno.mkdir(project + "/src/domain", { recursive: true });
    await Deno.writeTextFile(
      project + "/src/domain/model.ts",
      "export const x=1;",
    );
    await git(project, "add", ".");
    await git(project, "commit", "-qm", "valid");
    equal(
      (await readGitSources(project, "HEAD", profile, "typescript")).sources
        .length,
      1,
    );
    await Deno.writeTextFile(project + "/src/bypass.ts", "export const x=1;");
    await git(project, "add", ".");
    await git(project, "commit", "-qm", "unclassified");
    await rejects(() => readGitSources(project, "HEAD", profile, "typescript"));
  } finally {
    await Deno.remove(project, { recursive: true });
  }
});
