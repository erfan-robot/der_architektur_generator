# Der Architektur-Generator

Deterministic, Git-native architecture analysis and diagrams. **Deno + strict
TypeScript**, no required AI, Node.js, database, Java, or hosted renderer.

The first adapter analyses **Godot GDScript, scenes and resources**. It
discovers static class and literal `res://` references, groups them using
explicit feature folders, derives the module dependency graph and transitive
closure, and optionally checks architectural rules. The optional
TypeScript/JavaScript adapter uses the pinned official TypeScript compiler API.
It maps internal explicit imports, reexports, declarations and statically
resolved calls, and offers bounded local context packs. Neither adapter claims a
complete runtime call graph.

[Public roadmap](https://erfan-robot.github.io/der_architektur_generator/) ·
[Live self-architecture](https://erfan-robot.github.io/der_architektur_generator/architecture/architecture.html) ·
[Code quality](https://erfan-robot.github.io/der_architektur_generator/quality/quality.html)
·
[Godot example](https://erfan-robot.github.io/der_architektur_generator/example/architecture.html)
·
[TypeScript example](https://erfan-robot.github.io/der_architektur_generator/typescript/architecture.html)

## Use

Requires Deno 2 and Git (verified with Deno 2.9.10).

```sh
git clone --recurse-submodules https://github.com/erfan-robot/der_architektur_generator.git
cd der_architektur_generator
deno task test
deno task demo
```

Open `dist/demo-architecture/architecture.html`. The output is generated from
the committed fixture, not from uncommitted changes. To use the generator on
another repository, supply a configuration file and its Git root:

```sh
deno task generate generate --project ../my-godot-project --config ./my-layout.json --out dist/my-architecture
deno task generate check --project ../my-godot-project --config ./my-layout.json
```

Optionally pass `--ref <commit-or-branch>` (default: HEAD). The exact SHA is
included in every relevant artifact. The `check` command fails on unresolved
scoped references, a violated explicit boundary policy, or cycles when
`requireAcyclic` is enabled. `generate` shows findings rather than hiding them.

You may also install the CLI from a local checkout, if desired:

```sh
deno install --global --name architecture-generator --allow-read --allow-write --allow-run=git ./bin/architecture.ts
architecture-generator --help
```

Record an explicit project and output path; the CLI does not need network
permission. A local install points to your chosen checked-out source.

### Configuration

```json
{
  "schemaVersion": 1,
  "name": "My project",
  "roots": [
    { "path": "modules", "mode": "children" },
    { "path": "lab", "mode": "module", "module": "lab" }
  ],
  "descriptions": { "lab": "Composition", "player": "Player feature" },
  "policy": { "lab": ["player"], "player": ["interaction"], "interaction": [] },
  "requireAcyclic": true,
  "repositoryUrl": "https://github.com/example/example"
}
```

Roots are explicit non-overlapping project-relative folders or individually
named source files (`mode: "file"`). Mode `children` groups by the next
directory (e.g. `modules/player`), while `module` assigns a fixed feature name.
A boundary policy is optional; when present, it declares the full module set and
allowed directions. The optional GitHub repository URL creates source links; it
is not contacted.

For a concrete example see [synthetic fixture config](fixtures/demo/config.json)
and [Cheetah feature layout](fixtures/cheetah-feature-layout.json).

## Optional TypeScript/JavaScript semantic graph

No Node runtime or project node_modules is required. Install the optional
compiler once into the Deno cache (4.52 MB compressed, about 24 MiB extracted,
no transitive packages; pinned by `semantic.lock`):

```sh
deno task semantic:setup
deno task semantic:test
deno task semantic generate --project . --config fixtures/typescript/config.json --out dist/semantic-demo
deno task semantic context --project . --config fixtures/typescript/config.json --seed fixtures/typescript/actor/player.ts --budget 64000
```

The semantic commands run offline after setup. JSON includes revision-local
symbol identities, names, locations, signatures, file dependencies and resolved
call relationships; dynamic or unresolvable links are marked. The in-memory
compiler host only receives selected committed `.ts/.tsx/.mts/.cts` blobs. It
does not load external packages, standard library declarations, plugins or
execute project code. It reads only the committed root `deno.json` /
`deno.jsonc` for inline imports and local scopes: exact and prefix aliases
resolve to regular scoped Git source files, including `.js`, `.mjs`, `.cjs`,
`.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`. No target import map file, workspace
config, remote module, HTML script reference, or arbitrary runtime resolution is
loaded. External map references are explicitly marked incomplete; unresolved
calls remain unknown. Use the project's own Deno check and tests for actual
correctness. The compiler's initialization requires read-only access to limited
TypeScript/Node debugging environment keys. Context stdout contains raw selected
code: keep it local. It includes seeds, immediate dependencies and direct
reverse references first, then transitive dependencies subject to an exact
compact JSON byte budget. Missing candidate files and unrelated files are
listed; do not mistake omission for proof of irrelevance. Symbols are
revision-local, not stable across edits.

[Initial Plantool context measurement](docs/TYPE-SCRIPT-ANALYSIS.md).

## Architecture rules (advisory)

`deno task rules select --when expensive --format markdown` lists planning rules
for conditions you select explicitly. See
[Architecture rules](docs/ARCHITECTURE-RULES.md).

## Outputs

| File              | Content                                                                 |
| ----------------- | ----------------------------------------------------------------------- |
| architecture.html | interactive module diagram, cards, dependency evidence and diagnostics  |
| architecture.json | versioned source graph, revision, topology and diagnostics, no raw code |
| architecture.svg  | self-contained SVG module diagram                                       |
| modules.puml      | PlantUML component/reference view                                       |
| files.puml        | PlantUML file/class reference view                                      |

The SVG lays out dependencies from left to right, highlights leaves in
turquoise, and groups strongly connected modules in orange without flattening
unrelated branches into a cycle. Open `architecture.html` to zoom, fit the
diagram, select a module and highlight its incoming and outgoing dependencies;
the module detail link opens its evidence. The standalone SVG remains
script-free and shareable. For more than 50 groups, use the evidence table or
full PlantUML files instead. PlantUML is optional, not part of the application
runtime. All outputs are deterministic for identical config, source commit and
generator version. The generator refuses to overwrite an unrelated directory or
manually edited generated file. A checksum marker records the previous generated
files.

## Optional code quality report

The separate `quality.html` and `quality.json` reports are advisory only, with
no score, automated fixes, or finding-based exit failure. They neither expand
the agent context nor modify graph output. For TypeScript/JavaScript run:

```sh
deno task semantic:setup
deno task quality --language typescript --project . --config architecture.config.json --out dist/quality
```

For Godot the graph and script-file-span adapter runs without an npm cache or
compiler dependency (GDScript lint and function complexity are explicitly
unavailable):

```sh
deno task quality:godot --project . --config architecture.config.json --out dist/quality
```

To opt into the additional experimental Godot style hints:

```sh
deno task quality:godot --project . --config architecture.config.json --out dist/quality --godot-style editor-first-v1
```

The versioned profile adds advisory snake_case filenames, final newline and
trailing whitespace, explicit return hints for supported single-line named
function declarations, and UID-free literal scene/resource references that
the existing scoped graph confirms (including explicit module-boundary
violations). Whitespace inside multiline strings is excluded; unsupported
syntax, UID references, dynamic references and out-of-scope dependencies are
not proof of a fault. The profile's coverage remains partial because this is
not a GDScript parser.

The editor-first candidate is intentionally narrow: a direct creation of a
known built-in Node type in top-level `_ready`, immediately followed by
`add_child(variable)` at the same indentation. It is **not** a determination
that the code should be converted to a scene. PackedScene instantiation,
conditional/loop bodies and other runtime functions are not candidates.
A justified runtime exception can be recorded immediately above the candidate
with `# architecture: runtime-node <reason>`; the reason is not included in
the report. New profile checks omit `addons`, `vendor`, `third_party`,
`third-party`, `generated`, `dist` and `build` directory segments. Existing
graph/quality checks still follow the explicitly configured scope. There are
no automated edits, mandatory rules, or new dependencies. Without the flag,
the previous report is unchanged.

Both commands read immutable scoped Git blobs (`--ref` selects a commit). The
TypeScript adapter uses the pinned compiler's syntax tree for line spans and a
branch estimate (not formal cyclomatic complexity), and Deno built-in lint
through stdin with `--no-config --json`, never executing the project or loading
its lint plugins. Source lint-ignore directives still apply. The report retains
rule IDs and locations, not messages/code snippets or local paths. File span
>400 physical lines, function span >80, branch estimate >12 and module fan-out
>=5 are advisory review thresholds. Missing/dynamic/external references,
unsupported checks, lint parse failures and the 500-file lint limit are marked
as incomplete; no duplicate-code or unused-export guarantee. Report output is
separately checksummed and refuses to overwrite user edits. Generated reports
contain project metadata and source paths: publish only for authorized public
projects; keep private projects' reports local.

### Revision-bound quality delta (library API)

`compareGitQuality(project, baseRef, headRef, config, language, godotStyle?)` from
`src/quality-delta.ts` compares two immutable commits with one explicitly
supplied, parsed configuration and the same analyzer process. It returns both
resolved commit IDs and a SHA-256 identity of the common configuration, check
definitions and matching version. It does not write files or invoke project
code; the existing single-revision report/CLI is unchanged.

Observed results contain added, fixed and matched base/head findings. Match
module/file findings by name/path and rule, and line findings by rule, same path
and trimmed source line, independent of absolute line number. Counts of
duplicate anchors are preserved; their pairing is deterministic, not a proof of
individual occurrence identity. Same-file moved lines can match; changed source
lines, moves across paths and renames are conservatively represented as removed
plus added. A file-level metric may change value without becoming a new finding;
both values remain available in the matched pair.

If either side truncates findings, lacks check coverage, has unresolved
dependency references or has a changed committed Deno config, the comparison is
partial. Observed additions/removals are then candidates, not definitive
new/fixed findings. No overall clean verdict or quality score is produced. Only
supported static checks in the specified scope are compared; no dynamic
dependency or semantic correctness guarantee. Source lines used as matching
anchors are not emitted. The read-only PR CLI accepts exact lowercase 40-character commit IDs already
available in local Git, and one independently trusted configuration:

```sh
deno task quality:delta:godot --project . --config architecture.config.json --base BASE_SHA --head HEAD_SHA --godot-style editor-first-v1 --format markdown
```

For TypeScript/JavaScript run `deno task semantic:setup` first, then use
`deno task quality:delta --language typescript` with the same base/head/config
flags (without the Godot style flag). JSON is the default format. `--limit`
sets 0–20 details per category (default 10); total counts and detail omission
counts remain visible, and the output is bounded to 48 KiB. No project names,
source snippets, raw diagnostic messages or exception text are printed. Paths
and rule identifiers are sanitized and long paths abbreviated for local review.
Findings and partial coverage return exit 0; invalid inputs or execution errors
return 2 and no summary. No comments, gates or automatic publication.

See [read-only public PR CI example](docs/quality-delta-ci.md) for a trusted
analyzer pin and object-only analysis. It is not installed in consumer repos.
The [public Cheetah pilot](docs/QUALITY-DELTA-PILOT.md) records measured
coverage, runtime, limitations and the adoption recommendation.

## Source and trust boundaries

Only regular, tracked `.gd`, `.tscn` and `.tres` blobs under explicit roots at
the selected Git commit are read. Untracked and working-tree-only content does
not participate. Symlink blobs are rejected. The Git adapter is read-only, does
not fetch, and bounds source count and bytes. Config uses safe simple ASCII
project paths and module IDs. This release caps 5,000 source files, 1 MiB per
file, 32 MiB total, and 256 modules.

The graph is intentionally lexical: it resolves internal class names and literal
scoped resource paths; comments and quoted class-name mentions are excluded. It
does **not** resolve arbitrary dynamic calls, signals, reflective lookups,
external engine/add-on APIs, or non-Godot assets. A feature's transitive
project-module set is a useful copying hint, not proof it runs in isolation.
Review meaningful architectural changes with actual project tests.

No source or graph is sent to an AI, cloud renderer or external service. The
only automatic publication in this repository is the explicitly tracked
synthetic examples, this public repository's scoped self-architecture and
sanitized project roadmap; never another project's graph. Review generated
metadata before publishing it for a private codebase.

## Development planning

Plantool is pinned as a Git submodule (tested Next Batch revision). With a
non-recursive clone:

```sh
deno task plan:setup
deno task plan next batch --limit 6 --budget 24000 --format json
deno task plan validate
deno task test
deno task pages:build
```

Thanks to Milad for the original Plantool and the ongoing shared development.

This independent repository was extracted from the tested Cheetah architecture
generator. The Cheetah integration remains separately versioned; do not silently
replace its current branch or merge incompatible physics changes.

### Regression trial: mixed Ragdoll sources

`deno task semantic:measure:mixed /path/to/mimico_active_ragdoll` evaluates the
fixed, documented Git revision and 18 predeclared references. See
[real before/after comparison](docs/evidence/ragdoll-mixed-context-comparison-2026-12-28.json)
and [explicit mixed scope](fixtures/ragdoll-mixed-layout.json). The old graph
found 0/18 witnesses; the new analyzer on the old scope found 10/18 and with the
expanded scope 18/18. These are retrieval measurements, not a coding speedup.

### Optional symbol-aware context (experimental)
`deno task semantic context --project /path/to/project --config architecture.config.json --seed src/example.ts --budget 64000 --mode symbol`
retains complete seed files and emits separate bounded `excerpts` for direct,
checker-resolved named imports/calls/references, with inclusive line ranges and
explicit omitted sections. The default (no `--mode`) keeps the original schema
and whole-file behavior. Namespace/default/dynamic references remain incomplete.
The context output is local and is not included in public graph artifacts.
`deno task semantic:measure:symbol /path/to/mimico_active_ragdoll` runs the frozen
RAG100 case three times per mode and independently checks seven exact source
witnesses. See [seed and evaluation plan](docs/SYMBOL-CONTEXT-SEED.md).

### Deterministic symbol navigation (experimental)

```sh
deno task semantic find --project . --config architecture.config.json --query buildSymbolContext
deno task semantic find --project . --config architecture.config.json --query Context --match contains --limit 10
deno task semantic inspect --project . --config architecture.config.json --query 'src/symbol-context.ts#buildSymbolContext' --budget 24000
```

Search is case-sensitive and exact by default. Fully qualified names use
`path#name`; canonical IDs additionally include the revision-local character
offset returned in `matches[].id`. Explicit `--match contains` ranks exact
names first, then prefixes, then other substrings, with ID tie breaks.
Inspection accepts only exact matches. Ambiguity returns a list without choosing
a target, even under tight limits. A unique inspected declaration includes
incoming/outgoing resolved calls and named-import uses where attributable.
The separate JSON response reports counts and omissions; defaults are 50
entries per list and 24,000 UTF-8 bytes including the final newline.
Query results are static evidence, not exhaustive runtime dispatch; IDs must
be used with the same revision. Named-import references and actual calls are
different evidence types (notably conditional callees and overloads).

### Reverse impact and test candidates (experimental)

```sh
deno task semantic impact --project . --config architecture.config.json --query src/symbol-context.ts --limit 20
deno task semantic impact --project . --config architecture.config.json --query 'src/symbol-context.ts#buildSymbolContext@2109' --ref b3d82595bd81c08adeb2b869f5db0f0bf5524cf4
```

Supply an exact scoped source path or a canonical ID returned by `find` at
the same revision. File mode follows file dependencies; symbol mode follows
compiler-resolved calls and unambiguous named uses without promoting the
query to broad file-level dependencies. Each result includes a shortest
reverse distance and directed witness chain from dependent back to the seed.
Cycles terminate; equal-distance choices are deterministic. Test candidates are
distinct connected files with conventional `*.test.ts`, `*_test.ts`,
`*.spec.ts` or similar JS/TS test filenames (not every helper in a test
directory). Candidate tests receive budget priority, but both lists report
all reachable counts and any omitted entries. The command does not run tests
or modify source. Dynamic, external and unsupported references are incomplete;
this search aid does not establish affected runtime behavior or replace the
full test suite.

### Wiederverwendbare Server-Architektur

Das opt-in [Serverprofil `server-layered-v1`](docs/SERVER-ARCHITECTURE.md)
definiert Domain, Anwendung/Services, Controller, Repository/DAO und
Composition Root als Rollen, unabhängig von Modulnamen und Ordnerstruktur.
Der vorhandene TypeScript-Graph prüft die erlaubten Abhängigkeitsrichtungen,
Zyklen und nicht klassifizierte Produktionsdateien. Die Qualitätsansicht
ergänzt Hinweise auf direkte I/O-Aufrufe im Kern; diese sind bewusst
unverbindlich und kein Beweis für sichere oder reine Geschäftslogik.
