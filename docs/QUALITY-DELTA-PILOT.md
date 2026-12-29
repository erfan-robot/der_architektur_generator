# Advisory quality delta pilot — ARCH-31

## Setup

Read-only comparison of public [Cheetah Lab PR #4](https://github.com/erfan-robot/multiplayer_cheetah_lab/pull/4), native physics on the existing feature-first layout. The PR contains changes to three scoped files (165 insertions and 41 deletions). No Cheetah files, workflow, pins or repository state were changed, and no game code was executed.

- Base: `39e69136b9da7377f43fb686f486f38f8c78f107`
- Head: `593cb0a67f3558e2e190316ac99adf6b9bd55da0`
- Scope/config: the same committed `architecture.config.json` blob on both sides, `d2037f4a61da9dee0007f6bb57261a562dda2ccb`. Explicit `lab` and `modules` roots only; addons outside scope.
- Analyzer: ARCH-30 tree `9ef366f51ffc79a55e55f6d5fd86b0b0da46e097`, Deno 2.9.10, Godot profile `editor-first-v1`.
- Policy identity: `6fe4522dd505d25fb8cc3b960dff4d856da99e8c55ebaf3c566c959d08d63b99`.
- Control: compare the same exact head to itself.

Reproduce with a local public Cheetah object store hydrated for both commits, a copy of the reviewed base configuration outside the target, and the analyzer revision above. The first command is read-only and uses full immutable Git commit IDs; no project execution or lazy fetch:

```sh
deno task quality:delta:godot --project ../cheetah --config ../reviewed-config.json --base 39e69136b9da7377f43fb686f486f38f8c78f107 --head 593cb0a67f3558e2e190316ac99adf6b9bd55da0 --godot-style editor-first-v1 --format json
```

For the control, use `593cb0a67f3558e2e190316ac99adf6b9bd55da0` for both flags.

## Observed results

| Comparison | New | Fixed | Unchanged | Unanchored | Report omissions | JSON bytes | Elapsed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Actual PR | 0 | 0 | 1 | 0 | 0 | 3,857 | 0.066 s |
| Head vs. head | 0 | 0 | 1 | 0 | 0 | 3,857 | 0.074 s |

Both comparisons are **partial**. Timings are one local CLI run each after
prefetching scoped Git blobs; repository fetch/network/setup/CI and reviewer
time are excluded. They are not measurements of coding throughput.

Each side contains 19 scoped files (13 `.gd`, 6 scene/resource files).
Scoped dependency graph and file-span counts covered 19/19 and 13/13
respectively under their documented static scope. Profile checks reported
formatting 19/19, supported lexical script signatures 13/13, literal resource
evidence 6/6; all remain partial. General GDScript lint and function metrics
are unsupported (0/13). No detailed finding was omitted by the output cap.

## Manual review and limitations

The sole unchanged candidate points to `lab/world.gd:12` on both revisions,
where `_ready` creates and attaches a fixed camera. It is a reasonable
editor-first review candidate, **not an error**: the author may prefer a
runtime-initialized camera. The comparable neighboring light creation was
not detected because `DirectionalLight3D` is outside the intentionally narrow
list of built-in node types. Procedural geometry helpers and loops were
intentionally outside the rule. This is a concrete coverage limitation, not
a reason to broaden the rule without a separate evaluation.

The actual PR adds static collision bodies and fixtures to scenes and changes
player movement. Manual inspection of the three changed public paths found no
new violation of the limited style rules. The result does not prove that the
physics is correct, that all resource links are resolved, that the code is
clean, or that a full GDScript analyzer would produce no findings. The
positive legacy candidate is plausible, but its final classification is a
human decision. There were no new candidate alerts to estimate precision or
recall from. The no-change comparison confirms that this existing candidate
is not misreported as a new issue.

## Recommendation

Keep it optional and advisory. The small output and runtime make a manual
PR-summary trial reasonable. Do not enable a mandatory quality gate; do not
claim coding efficiency or correctness from this sample. Review additional
public PRs with actual new findings and record accepted/rejected candidates
and review time before broadening rules or making any automatic policy.
Owner review and explicit rollout approval remain pending; no consumer pins,
project CI, reports or Pages were changed in Cheetah.
