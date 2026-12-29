# Read-only public Godot PR quality example

This example is intentionally **not** installed as a consumer workflow. Review
it and choose exact reviewed action versions and a reviewed immutable analyzer
commit before adopting it. It is a manual, advisory check for public
repositories, not a blocking policy. In private repositories paths and rule
output may themselves be sensitive; keep these results in authorized local
review, not public logs or artifacts.

Prefer separate trusted analyzer and target object stores. Do not run
`deno task`, Godot scripts, hooks, build commands, plugins, or checkout scripts
from an untrusted PR. The trusted configuration must be reviewed independently
of the PR and describe the *same* scope/policy on both sides. A scope change
requires separate human review. Do not pass GitHub secrets to the analyzer.
The target is initialized as an empty non-bare Git directory because the
immutable reader requires a repository root. Download only the exact public
commit objects using a trusted URL; do not lazy-fetch from the analyzer.
No code execution from either compared commit is necessary.

Example manual workflow (replace the reviewed pin placeholder before use):

```yaml
name: Advisory public Godot quality delta
on:
  workflow_dispatch:
    inputs:
      base_sha:
        description: Exact public base commit SHA
        required: true
      head_sha:
        description: Exact public head commit SHA
        required: true
permissions:
  contents: read
jobs:
  advisory:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v6
        with:
          repository: erfan-robot/der_architektur_generator
          ref: REPLACE_WITH_REVIEWED_IMMUTABLE_ANALYZER_SHA
          path: analyzer
          persist-credentials: false
          submodules: false
      - uses: denoland/setup-deno@v2
        with:
          deno-version: v2.9.10
      - name: Fetch and inspect public Git objects only
        shell: bash
        env:
          BASE_SHA: ${{ inputs.base_sha }}
          HEAD_SHA: ${{ inputs.head_sha }}
        run: |
          set -euo pipefail
          [[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ ]]
          [[ "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]
          git init target
          git -C target remote add origin "https://github.com/${GITHUB_REPOSITORY}.git"
          git -C target fetch --no-tags --no-recurse-submodules origin "$BASE_SHA" "$HEAD_SHA"
          # Use a reviewed, read-only policy kept outside target PR contents.
          # Here it is the public demo only; replace by a separately reviewed
          # configuration appropriate for the consumer's committed paths.
          cd analyzer
          deno task quality:delta:godot --project ../target \
            --config fixtures/demo/config.json \
            --base "$BASE_SHA" --head "$HEAD_SHA" \
            --godot-style editor-first-v1 --format markdown
```

The example does not post comments, deploy artifacts or publish to Pages. It
prints sanitized bounded Markdown to the authorized job log. A nonzero exit
indicates invalid inputs, missing objects or analyzer failure, not a finding.
If the job is later used in PR automation, keep the workflow definition and
analyzer pin trusted; never interpolate untrusted inputs into shell commands.
Do not enable write permissions or secrets for advisory analysis.
