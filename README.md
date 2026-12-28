# Der Architektur-Generator

Deterministic, Git-native architecture analysis and diagrams. **Deno + strict
TypeScript**, no required AI, Node.js, database, Java, or hosted renderer.

The first adapter analyses **Godot GDScript, scenes and resources**. It discovers
static class and literal `res://` references, groups them using explicit
feature folders, derives the module dependency graph and transitive closure,
and optionally checks architectural rules. A TypeScript-semantic adapter is
planned separately; this release does not claim semantic TypeScript or runtime
call-graph coverage.

[Public roadmap](https://erfan-robot.github.io/der_architektur_generator/) ·
[Interactive synthetic example](https://erfan-robot.github.io/der_architektur_generator/example/architecture.html)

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
    {"path":"modules","mode":"children"},
    {"path":"lab","mode":"module","module":"lab"}
  ],
  "descriptions":{"lab":"Composition","player":"Player feature"},
  "policy":{"lab":["player"],"player":["interaction"],"interaction":[]},
  "requireAcyclic":true,
  "repositoryUrl":"https://github.com/example/example"
}
```

Roots are explicit non-overlapping project-relative folders. Mode
`children` groups by the next directory (e.g. `modules/player`), while
`module` assigns a fixed feature name. A boundary policy is optional; when
present, it declares the full module set and allowed directions. The optional
GitHub repository URL creates source links; it is not contacted.

For a concrete example see [synthetic fixture config](fixtures/demo/config.json)
and [Cheetah feature layout](fixtures/cheetah-feature-layout.json).

## Outputs

| File | Content |
|---|---|
| architecture.html | interactive module diagram, cards, dependency evidence and diagnostics |
| architecture.json | versioned source graph, revision, topology and diagnostics, no raw code |
| architecture.svg | self-contained SVG module diagram |
| modules.puml | PlantUML component/reference view |
| files.puml | PlantUML file/class reference view |

The SVG uses a layered layout for DAGs and marks cyclic groups in a circular
view. For more than 50 groups, use the evidence table or full PlantUML files
instead. PlantUML is optional, not part of the application runtime. All outputs
are deterministic for identical config, source commit and generator version.
The generator refuses to overwrite an unrelated directory or manually edited
generated file. A checksum marker records the previous generated files.

## Source and trust boundaries

Only regular, tracked `.gd`, `.tscn` and `.tres` blobs under explicit roots
at the selected Git commit are read. Untracked and working-tree-only content
does not participate. Symlink blobs are rejected. The Git adapter is read-only,
does not fetch, and bounds source count and bytes. Config uses safe simple
ASCII project paths and module IDs. This release caps 5,000 source files,
1 MiB per file, 32 MiB total, and 256 modules.

The graph is intentionally lexical: it resolves internal class names and
literal scoped resource paths; comments and quoted class-name mentions are
excluded. It does **not** resolve arbitrary dynamic calls, signals, reflective
lookups, external engine/add-on APIs, or non-Godot assets. A feature's
transitive project-module set is a useful copying hint, not proof it runs in
isolation. Review meaningful architectural changes with actual project tests.

No source or graph is sent to an AI, cloud renderer or external service.
The only automatic publication in this repository is the explicitly tracked
synthetic example and sanitized project roadmap; never another project's
graph. Review generated metadata before publishing it for a private codebase.

## Development planning

Plantool is pinned as a Git submodule (tested Next Batch revision).
With a non-recursive clone:

```sh
deno task plan:setup
deno task plan next batch --limit 6 --budget 24000 --format json
deno task plan validate
deno task test
deno task pages:build
```

Thanks to Milad for the original Plantool and the ongoing shared development.

This independent repository was extracted from the tested Cheetah architecture
generator. The Cheetah integration remains separately versioned; do not
silently replace its current branch or merge incompatible physics changes.
