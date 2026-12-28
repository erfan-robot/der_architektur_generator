# Seed: symbol-aware bounded context (experiment v1)

Frozen before changing the implementation. Source proposal from Erfan, 2026-12-28.
Goal: reduce unnecessary whole-file context without losing direct reference evidence.
Keep current whole-file mode as an unchanged control. No game code changes and no
new external dependency. Use the existing pinned TypeScript compiler checker and
committed local Deno alias resolution; syntactic Deno lint is investigated as a
position-only alternative, not a basis for claiming symbol identity. Do not
introduce a second semantic engine or LSP unless a measured gap justifies it.

## Frozen case and success criterion

Target Ragdoll commit 2a4bb49153a48eae1e1fcdc09647be19a374a719.
Control generator 3b268d2601c5b1f806533f3f70f958e1258c11a9; working generator main
e2b7d26459f859390bd78824bcc443a2a4e3957d. Deno 2.9.10, existing TS 6.0.3 lock.
Five seeds only (the expected files are evaluator inputs, not selection hints):
- src/lab-player-body.mjs
- src/collider-debug.mjs
- tests/player-body.test.mjs
- tests/player-body-movement.test.mjs
- tests/three-collider-overlays.test.mjs

The two independently known direct callers are src/duet-rig.mjs and src/duet.mjs.
A success is **useful content** for all seven at <= 64,000 serialized UTF-8 bytes.
For the five seeds require complete source if possible; for duet-rig and duet,
require resolved relevant import and usage, complete invocation (and surrounding
function/related use as relevant), not merely path. For duet specifically
createColliderDebug import and lines 46–48 makeDebug call plus associated sync.
Record exact witness ranges from frozen Git blobs. If impossible, report missing
content with reason; never game the evaluation by hardcoding the two paths or
symbol names into the selector.

Historical measurement (not rerun yet): RAG100 old 63,857 B, 11 full files,
6/7 found, 28 omitted, 1,492.92 ms; 96KB covered 7/7. Eight manual file accesses
during coding (a separate measurement). Large caller 28,823 bytes; historical
minimal demonstration 604 B; 143 spare bytes means budget must be reprioritized.
No claim of coding speed or full-package savings from this demonstration.
Source: [RAG100 evidence](https://github.com/erfan-robot/mimico_active_ragdoll/blob/main/docs/evidence/rag100-second-graph-trial-2026-12-28.json).

## Milestones, in this order

1. **M0 / ARCH-16: freeze and remeasure baseline.** Exact tool/target/config,
   frozen 5 seeds and separately evaluated 7 witnesses; 3 repeat runs per
   variant, actual output bytes and hashes, scope/known limitations; Deno version,
   checker and probe of Deno lint AST positions for JS+TS. Check existing
   generator CLI and Ragdoll launcher flags. Freeze measurements before coding.
2. **M1 / ARCH-17: resolved direct symbol locations.** Reuse existing compiler
   host and checker, named imports/local aliases mapped to canonical declaration,
   identifier use and resolved calls, exact inclusive line spans + owner,
   distinguish unrelated same-spelling and shadowed names, multiline calls,
   type-only refs, explicitly unresolved. No speculative text matches, no
   analysis-time network, no target code execution. Source snippets not published
   in public graph. Unit tests for JS/TS and import aliases.
3. **M2 / ARCH-18: optional symbol context mode.** Separate schema/mode, old
   default compatible; require full seeds first, reserve bounded direct reference
   evidence before unrelated/transitive whole files, merge overlapping intervals,
   include full call span and two context lines, prioritize relevant tests and
   type contracts. Allocate remaining budget deterministically; stable path/line
   tiebreak; account for full UTF-8 JSON + metadata. Manifest distinguishes whole,
   excerpt, omitted/unresolved and budget reason. No false full coverage;
   throw on manifest/mandatory-seed insufficiency. Tiny/Unicode budget tests,
   repeat byte equality, CLI test. No new packages.
4. **M3 / ARCH-19: frozen comparative acceptance.** Both modes on same target,
   actual 64k bytes, 3 identical-output runs per mode, 7 individually evaluated
   usable content witnesses, output hashes, timings median/range, omitted reasons;
   tests, typecheck, graph and Pages build. Document raw numbers and precise commands.
   PR draft, independent CI; no rollout or pin update without review.
5. **M4 / ARCH-20 (follow-up, NOT part of prototype):** only if M3 meets gate,
   evaluate real coding tasks with Git search, whole-file graph, and symbol
   excerpts using same requirements/frozen commit/test gates; fresh isolated
   contexts, random assignment, equal work budget, no causal claim from one trial.

## Measurement protocol from first implementation

Maintain append-only JSON evidence per milestone (source revision/tree, seed
commit, dependency pins, Deno + compiler version, command name, observed elapsed
wall time, bytes/hash of outputs, typecheck/test counts, first-check errors,
rework attempts, verified status, setup/CI time separately, line/file counts).
Freeze milestone criteria before coding. Measure intervals from actual clock,
not reconstructed estimates. Label unavailable or unmeasured token/inference
time; bytes are not tokens. The seed commit and baseline evidence are permanent
reference points; subsequent experiments use fresh branches from the same
seed, identical gates, no copying completed implementation. Record completion
time only once criteria pass. A later alternative may be compared against this
first implementation, but same test coverage and resource/model conditions must
be stated, and randomized repeat runs are stronger than one historical baseline.
Keep duration/timestamps outside deterministic context packages.

## Non-goals
No Ragdoll code changes, broad graph API rewrite, extra packages, large LLM
experiments, or automatic migration of consumer repos. The running Plantool Lab
comparison is separate and unchanged.
