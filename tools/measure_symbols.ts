/** Frozen independent RAG100 witness evaluation, not input to the selector.
 * Usage: deno task semantic:measure:symbol /path/to/ragdoll
 * The Git revision must be present in that checkout. No target code executes.
 */
const target = Deno.args[0];
if (!target) throw Error("Provide the frozen Ragdoll Git checkout");
const ref = "2a4bb49153a48eae1e1fcdc09647be19a374a719";
const seeds = [
  "src/lab-player-body.mjs",
  "src/collider-debug.mjs",
  "tests/player-body.test.mjs",
  "tests/player-body-movement.test.mjs",
  "tests/three-collider-overlays.test.mjs",
] as const;
const callers = [
  { path: "src/duet-rig.mjs", lines: [7, 72, 197] },
  { path: "src/duet.mjs", lines: [5, 46, 47, 48] },
] as const;
const decoder = new TextDecoder("utf-8", { fatal: true });
const runGit = async (args: string[]) => {
  const r = await new Deno.Command("git", {
    args,
    stdout: "piped",
    stderr: "piped",
  }).output();
  if (!r.success) throw Error(decoder.decode(r.stderr));
  return decoder.decode(r.stdout);
};
const read = (path: string) => runGit(["-C", target, "show", ref + ":" + path]);
const hash = async (data: Uint8Array) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", data.slice())),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
const config = await Deno.makeTempFile({
  prefix: "frozen-context-",
  suffix: ".json",
});
try {
  const configText = await read("architecture.config.json");
  await Deno.writeTextFile(config, configText);
  const known = new Map<string, string>();
  for (const p of [...seeds, ...callers.map((c) => c.path)]) {
    known.set(p, await read(p));
  }
  type Pack = {
    files: { path: string; text: string }[];
    excerpts?: {
      path: string;
      sections: { startLine: number; endLine: number; text: string }[];
      omittedSections: number;
    }[];
    omitted: unknown[];
  };
  const results: Record<string, unknown[]> = { full: [], symbol: [] };
  for (const mode of ["full", "symbol"] as const) {
    for (let i = 0; i < 3; i++) {
      const args = [
        "task",
        "semantic",
        "context",
        "--project",
        target,
        "--config",
        config,
        "--ref",
        ref,
        "--budget",
        "64000",
        ...seeds.flatMap((s) => ["--seed", s]),
        ...(mode === "symbol" ? ["--mode", "symbol"] : []),
      ];
      const start = performance.now();
      const p = await new Deno.Command(Deno.execPath(), {
        args,
        stdout: "piped",
        stderr: "piped",
      }).output();
      const ms = performance.now() - start;
      if (!p.success) throw Error(decoder.decode(p.stderr));
      const raw = decoder.decode(p.stdout).replace(/\r?\n$/, "");
      const data = new TextEncoder().encode(raw);
      const pack: Pack = JSON.parse(raw);
      const full = new Map(pack.files.map((f) => [f.path, f.text]));
      const witnesses: {
        path: string;
        kind: string;
        met: boolean;
        ranges: number[];
      }[] = seeds.map((path) => ({
        path,
        kind: "full",
        met: full.get(path) === known.get(path),
        ranges: [] as number[],
      }));
      for (const c of callers) {
        const excerpts = pack.excerpts?.find((e) => e.path === c.path);
        const original = known.get(c.path)!.split(/\r\n|\n|\r/);
        const provided = new Map<number, string>();
        for (const s of excerpts?.sections ?? []) {
          const lines = s.text.split("\n");
          if (lines.length !== s.endLine - s.startLine + 1) {
            throw Error("Invalid excerpt span");
          }
          lines.forEach((v, i) => provided.set(s.startLine + i, v));
        }
        const complete = full.get(c.path) === known.get(c.path);
        const ranges = c.lines.filter((l) =>
          complete || provided.get(l) === original[l - 1]
        );
        witnesses.push({
          path: c.path,
          kind: complete ? "full" : excerpts ? "excerpt" : "omitted",
          met: ranges.length === c.lines.length,
          ranges: [...ranges],
        });
      }
      results[mode].push({
        run: i + 1,
        mode,
        wallMs: Math.round(ms * 100) / 100,
        jsonBytes: data.length,
        stdoutBytes: p.stdout.length,
        sha256: await hash(data),
        fullFiles: pack.files.length,
        excerptFiles: pack.excerpts?.length ?? 0,
        omittedFiles: pack.omitted.length,
        witnesses,
        covered: witnesses.filter((w) => w.met).length,
        withinBudget: data.length <= 64000,
      });
    }
  }
  console.log(
    JSON.stringify(
      {
        schemaVersion: 1,
        targetRevision: ref,
        denoVersion: Deno.version.deno,
        configSha256: await hash(new TextEncoder().encode(configText)),
        budget: 64000,
        seeds,
        results,
      },
      null,
      2,
    ),
  );
} finally {
  await Deno.remove(config);
}
