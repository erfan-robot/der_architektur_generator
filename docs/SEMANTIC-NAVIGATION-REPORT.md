# Semantic navigation — frozen utility evaluation

[Seed and frozen witnesses](SEMANTIC-NAVIGATION-SEED.md), [implementation evidence](evidence/semantic-navigation-r01-2026-12-28.json), [raw evaluation evidence](evidence/semantic-navigation-r02-2026-12-29.json).

Evaluated exact Draft PR #3 source revision `7dd493ba8189b8a4e2b7576ec9d372bcbc8d97bc` (tree `85bd7475c3851e17be332ba5dc0ff314d6e9a6af`), frozen compiler and Plantool pins unchanged. No production/consumer update.

| Frozen query | Outcome | Graph commands | Median CLI time(s) | UTF-8 output bytes |
|---|---|---:|---|---|
| `buildSymbolContext` | Definition and test calls found; CLI conditional callee is a reference, not a resolved direct call | 1 | 415 ms | 4,443 |
| `analyzeTypeScript` | Definition, direct CLI and test calls found | 1 | 419 ms | 15,460 |
| Duplicate `run` and cycle | Both alternatives, exact ID, direct/transitive impacts and candidate test witness | 3 | 129 / 127 / 120 ms | 914 / 1,588 / 3,764 |

**9/10 individual frozen checks passed, two of three groups fully passed.** The missing call witness is not silently relabelled: the CLI calls a conditional expression selecting the function, and the analyzer records its named-import reference. All five graph commands returned byte-identical results in three repeats. Every test candidate in this fixture has a graph witness, not proof of test coverage.

Lexical Git search for the first two names took ~4 ms and returned 674 / 3,328 bytes; the fixture search and source read took ~3 / 2 ms and 570 / 538 bytes. Those operations are quick but require interpreting aliases, definitions and paths manually. They are not equivalent to structured reverse traversal, so these numbers do not establish any coding-speed or context-size advantage. Prefer simple search for straightforward names; use typed inspect/impact when resolving cross-module dependencies and candidate tests.

25 tests (8 original, 16 semantic, 1 lint probe), strict check, Plantool validation and Pages build passed locally. The previous exact source's hosted CI run [52407816359](https://github.com/erfan-robot/der_architektur_generator/actions/runs/52407816359) passed; its log timestamp span was 12.627 seconds (not queue time). Three legacy output hashes matched the frozen seed byte-for-byte (graph, full context, symbol context).

No further feature or dependency is required to complete the utility check. A matched coding-productivity trial remains separate and unresolved; do not infer tokens from bytes or claim a productivity gain. The experiments remain in Draft PR #3 pending owner review.
