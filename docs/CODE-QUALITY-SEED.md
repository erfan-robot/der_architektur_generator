# ARCH-26 — read-only quality report seed

Frozen baseline `dd48081979ea9f303daed6c6cf2bbc5d94834c63`. The generator
already reports module dependency cycles, missing scoped references and explicit
policy violations. A read-only native Deno lint scan of the 25 tracked scoped TS
files found six findings: three `no-control-regex`, one `no-unsafe-finally`, one
`prefer-const`, one `no-regex-spaces`. Findings are review candidates, not an
automatic fix list or a proof of bugs. Some are intentional guards.

Add a separate versioned report and shared language-adapter contract. Reuse the
existing pinned TS compiler to count function span and explicit branching points;
use built-in `deno lint --no-config --json` on exact Git source blobs only,
without executing project code/config/plugins. Retain only stable rule IDs and
locations; omit source text/messages and local paths. For Godot reuse graph
analysis and report absent GDScript-specific lint/AST coverage explicitly. Never
pretend a scoped graph identifies all dynamic dependencies. No grade/score, no
implicit blocking gate or context payload growth. No new runtime dependency.

Compare actual old graph/context output bytes on frozen inputs, deterministic
report generation, fixture detection and intentional omission tests, real desktop
and mobile rendered previews. Keep consumer projects pinned until separately
reviewed rollout. Future duplicate/dead-code adapters need separate precision
validation (external entrypoints, dynamically called functions, generated code).
