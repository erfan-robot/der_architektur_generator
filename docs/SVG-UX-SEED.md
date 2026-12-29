# SVG usability seed — ARCH-25

Baseline: reviewed main eb0252fc1ab767d27c4a5d10fc40423a20cc04cd,
tree ca56343f61710058b0185f547254c3dac02571b4. User explicitly requested
a better SVG display. Keep the existing deterministic graph data and
context budget untouched; visual presentation is not an agent-efficiency
claim. Frozen evaluation: generator's own four-module graph, Godot
example, TypeScript example, plus a directed cycle with independent
branches and long module names. Check every supported module and edge,
direction, cycle group, leaf, non-overlapping labels and bounded viewBox.
The old SVG compressed into 760px and switched the entire graph to a
circle whenever any cycle existed. Improve selectively; no new runtime
service, generated canonical data, external renderer or graph library.
Compare JSON/PlantUML and context output bytes on the same frozen source
commit and run actual browser interaction checks (desktop/narrow viewport).
Keep independent consumer pins unchanged until explicit rollout.
