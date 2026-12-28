# ARCH-5 / ARCH-8 / ARCH-9: evidence

## Native Deno versus optional compiler

Deno 2.9.10 `deno info --json` on the synthetic entrypoint reports the five
reachable files, including literal dynamic imports and type edges (file
relationships). `deno doc --json --private` describes declarations and class
members. Neither output supplies the actual resolved
`movePlayer →
Player.move → translate` call edges. These are available in the
TypeScript Compiler API. See
[Deno info](https://docs.deno.com/runtime/reference/cli/info/),
[Deno doc](https://docs.deno.com/runtime/reference/cli/doc/), and
[Compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API).

The fixture has 6 files, 10 declaration symbols, 8 distinct file edges
(including call edges), and both expected internal calls; the nonliteral dynamic
import and built-in string method are explicitly unresolved. TypeScript 6.0.3 is
pinned by registry SHA-512, zero dependencies, 4,515,854 compressed bytes and
approximately 24 MiB installed. The Godot-only tasks retain --no-npm. Initial
network package acquisition was performed using HTTPS and the registry-published
SHA-512 because direct Deno registry download stalled in the development
environment. The frozen lock and cached installation were tested.

## Real code snapshot

Read-only benchmark on the exact pinned Plantool Next Batch revision
4ac2ea89aabee55b75926a46009ba4ba6f8c1c71. The three task questions and required
file lists were written before running the context benchmark. Compare the
serialized full source snapshot (218 scoped files, 1,727,146 bytes) to context
packet wire size. No agent code changes, no LLM, and no coding-success claim.
Graph: 2,431 symbols, 1,633 distinct file edges, 7,095 statically resolved call
sites. 14,145 unresolved records include calls to external and standard-library
APIs because this isolated analyzer intentionally omits those libraries. That is
an important limitation, not an actual type-error count.

| Budget        | Required file hits | Interpretation                                    |
| ------------- | -----------------: | ------------------------------------------------- |
| 24,000 bytes  |               5/13 | Too small for these exact whole-file targets      |
| 64,000 bytes  |              13/13 | 63,323–63,948 bytes, roughly 96.3% less wire data |
| 128,000 bytes |              13/13 | No additional required-file coverage              |

One measured run: committed source read 30.94 ms, graph construction 1,757.72
ms, context selection at 64 KB 7.1–49.1 ms. The latter is reusable for multiple
queries after a graph has been computed. Timing is one run, not a statistically
established speedup. Required files are manually chosen task references, not
proof they are sufficient to implement changes correctly. A controlled coding
trial is still needed. Do not equate bytes with tokens.

Reproduce with:

```sh
deno task semantic:setup
deno task semantic:measure
```

Predeclared [targets](evidence/plantool-context-targets.json) and
[raw measurement](evidence/plantool-context-2026-12-28.json).
