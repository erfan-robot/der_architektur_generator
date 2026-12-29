# ARCH-25 — SVG presentation evaluation

Same frozen source revision `eb0252fc1ab767d27c4a5d10fc40423a20cc04cd` for the
generator itself, Godot fixture and TypeScript fixture. Each candidate was
generated twice in separate directories. The SHA-256 values, sizes and browser
results are recorded in [SVG-UX-EVIDENCE.json](SVG-UX-EVIDENCE.json). All nine
graph JSON and PlantUML outputs remain byte-identical to baseline, as do the
full and symbol context packets. All fifteen generated candidates (including
HTML and SVG) match their respective repeat artifacts byte for byte.

The SCC layout fixture has a cycle, an independent branch, a long module name
and routed edges; the tests check graph identity and visible nodes/edges,
direction, cycle/leaf classification, wrapping, and deterministic layout. For
graphs above the existing 50-module SVG limit, the complete evidence and
PlantUML remain available; the diagram explicitly states its limit.

Headless Chromium opened all three real generated HTML reports with no page or
HTTP errors. It verified all nodes and edges, both dependency directions and
counts, keyboard activation, detail navigation, a 180% zoom, narrow-screen
scrolling, reset and fit. The standalone SVG remains script-free. No dependency
or graph model change; local strict checks, 11 core/render and 16 semantic
tests, and the Pages build passed. Separate lint position probe also passed
before this presentation-only change. The visible benefit is readability and
navigation, not a claim of higher coding throughput.
