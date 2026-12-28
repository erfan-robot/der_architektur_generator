# Symbol context prototype — frozen RAG100 comparison

**Result: retrieval witness gate passed.** [Independent PR CI](https://github.com/erfan-robot/der_architektur_generator/actions/runs/52399345695) passed.
Same five seeds, same source revision, same config and pinned compiler,
same 64,000 UTF-8-byte limit. Three CLI runs per mode.

| Metric | Whole-file control | Symbol excerpts |
|---|---:|---:|
| Useful predefined inputs | 6/7 | 7/7 |
| Serialized JSON | 63,856 B | 63,712 B |
| Median CLI wall time | 871.25 ms | 997.20 ms |
| CLI wall time range | 802.35–979.77 ms | 958.02–1,047.37 ms |
| Full files | 11 | 15 |
| Excerpt files | 0 | 5 |
| Repeat output | 3 identical SHA-256 hashes | 3 identical SHA-256 hashes |

JSON budget excludes the one stdout trailing newline; even total stdout is
within budget. The default control SHA-256 equals the M0 seed measurement.

**Independent content evaluation:** all five seed files are exact, full
frozen Git blobs in both modes. The old pack contains all of duet-rig but
omits duet. The new pack provides the real duet-rig import at line 7,
constructor call at line 72 and movement-pair usage at line 197; and duet
import line 5, surrounding function, creation call and subsequent sync at
lines 46–48. The evaluator compares exact source lines against Git, not
just filenames; the selector receives only the five seeds.

The result establishes more useful known evidence under this budget in this
case, not an end-to-end software-development speedup. Median CLI time was
about 126 ms higher in this sample. There is no measured token or coding
effort reduction. Other callers, unknown dynamic dispatch, namespace/default
imports and portions outside the excerpts may still require manual reads.
Coverage is the seven frozen witnesses, not complete project semantics.

No new package; compiler version 6.0.3, Deno 2.9.10. Eight core regression
tests, ten semantic tests, one Deno syntax-position probe, CLI/evaluator
typechecks and Pages build passed locally. No production changes or rollout.

## Reproduce

After pinned dependency setup, use a checkout containing Ragdoll commit
`2a4bb49153a48eae1e1fcdc09647be19a374a719`:

```sh
deno task semantic:setup
deno task semantic:measure:symbol /path/to/mimico_active_ragdoll
deno task test
deno task semantic:test
deno test --no-npm --no-remote tools/probe_lint_positions_test.ts
deno task pages:build
```

[Seed and milestone criteria](SYMBOL-CONTEXT-SEED.md) ·
[Raw six-run evidence](evidence/symbol-context-m3-2026-12-28.json).
The M0/M1/M2 evidence remains separately committed. Further coding trials
require a distinct matched experiment; ARCH-20 remains open.
