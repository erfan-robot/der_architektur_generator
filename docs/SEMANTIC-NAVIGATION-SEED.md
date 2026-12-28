# Seed: small deterministic navigation tools

Frozen before implementation, based on reviewed main
`4d3935677f4c866daaf3de966ad4e72feee97aed`, tree
`694ede4f5c38a54da0326a5c970d77991ce5ebb4`. Existing compiler and Deno
pins (TypeScript 6.0.3 / Deno 2.9.10) remain unchanged. Symbol contexts now
retrieve seven frozen witnesses in 63,712 bytes; this shows useful coverage,
not coding velocity. ARCH-13/20 remain separate future controlled coding trials.

## Why this iteration

A worker still has to discover the right file paths before requesting a
context. For a cross-module change it also needs to identify the callers,
types and potential regression tests. These are concrete deterministic
navigation tasks, not work for another LLM. Reuse the current graph rather
than adding a database or parser. Do not introduce redundant indexes/caches
without measured need. No process experiments on Ragdoll's production work.

### ARCH-22 — Find and inspect symbols

Expose a small offline CLI query resolving exact symbol IDs, qualified names,
and explicitly requested bounded name search (with stable ranking/tie breaks).
Return source path, signature, line, kind and resolved calls/uses where available.
Duplicate names must return a disambiguation list; never choose arbitrarily.
Add fixtures for aliased import, same-named functions, case sensitivity,
UTF-8 budget/limit, stable repeat output and unresolved references. Do not
change existing CLI defaults or public artifact schema.

### ARCH-23 — Impact and candidate tests

For exact source paths / canonical symbol IDs, traverse reverse scoped graph
edges with explicit edge type, direct vs transitive distance, stable path,
cycle handling, bounded output and omission counts. Identify connected test
candidates using unambiguous test filename/paths and graph evidence; include
a witness edge/path for every result. Unknown dynamic references explicitly
incomplete; this is a search aid, not proof of affected behavior and never a
substitute for Deno's full test suite. No test execution or source writes.

### ARCH-24 — Reproducible utility check

Freeze at least three new queries in the generator's own code/fixtures before
implementation; compare exact expected paths/calls/tests against output,
record old manual search steps (without claiming active inference time),
new command count, CLI duration and actual UTF-8 bytes, first-check errors,
corrections, test counts and GitHub CI times. Use three repeats for
determinism. No requirement to claim an improvement: if the new query
does not return useful verified information, report it and stop. A controlled
multi-agent coding test belongs in the separate lab if subsequently approved.

### Frozen witnesses

1. Exact `buildSymbolContext` under `src/symbol-context.ts`: locate its
   definition, direct CLI caller in `bin/semantic.ts`, and the corresponding
   `tests/semantic.test.ts` direct call.
2. Exact `analyzeTypeScript` under `src/typescript/analyze.ts`: find direct
   call from `bin/semantic.ts` and semantic test; graph does not claim
   exhaustive runtime dispatch.
3. Fixture two same-named functions in different modules: exact qualified ID
   selects declared node; unqualified name returns both; reverse traversal
   terminates on cycle and exposes both direct and transitive paths.

No hidden expected paths supplied to selector. The evaluator may use these
witnesses. Keep default graph generation, full context and symbol context
compatible with main. Seed, implementation evidence and report must be
versioned separately. One or two tightly connected tickets per worker wake.
Do not merge or update consumer pins without the owner's review/approval.
