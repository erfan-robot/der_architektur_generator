# ARCH-26 — initial quality overview verification

Frozen exact generator commit `dd48081979ea9f303daed6c6cf2bbc5d94834c63`: 25
files, all scanned by the native Deno lint adapter, 6 lint findings, 32
size/branch hotspots, zero cyclic/fan-out module candidates. The independent
native Deno lint baseline on the same files also found 6. These are review
candidates rather than a list of defects. In particular intentional control
regex guards can be flagged and large functions can be justified.

The Godot fixture covers 6 resources/scripts and physical span of all 4 GDScript
files, with no candidate in this limited scope; GDScript lint and per-function
complexity explicitly not supported. Ran the Godot adapter with a fresh empty
Deno cache and `--no-npm --no-remote`. Separate TypeScript analyzer uses the
existing compiler dependency, no new package. No source raw fragments or local
paths exported. Source code is not executed. Exact old/new graph JSON, HTML,
SVG, both PlantUML outputs and a context packet from `src/graph.ts` matched byte
for byte at the frozen revision. Two independent quality report runs gave
identical JSON and HTML. Browser checks at desktop and 390px mobile tested
category selection and navigation from the built Pages roadmap/report/graph;
zero page or HTTP errors. Five quality regression tests cover clean/flagged and
invalid native lint, nested function metric isolation, safe report output,
deterministic results, protected edits, and Godot script-span coverage.

Report findings don't affect CLI result status. This is a separate optional
view, not an automatic PR gate, code-quality proof, or coding-throughput claim.
