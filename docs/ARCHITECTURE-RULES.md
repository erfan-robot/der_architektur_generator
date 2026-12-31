# Architecture rules v0.1

A small, Git-versioned library of **advisory** planning rules. Nothing here is a
CI gate, a compliance check or an auto-fix.

## Use

```sh
deno task rules list
deno task rules select --when expensive --format markdown
deno task rules select --profile batch-job
deno task rules list --tag recovery
deno task rules list --library ./my-rules.json
```

`list` shows the catalogue, optionally narrowed by tag. `select` returns only
rules that apply to the conditions you state, directly (`--when`) or through a
named profile. A rule applies if at least one `anyOf` condition is selected and
no `noneOf` condition is. Exclusion wins. Repeated `--tag` flags must all match.
Profile values and flags are combined. Output is JSON by default.

Exit status: 0 for success (also with no matches), 2 for invalid input.

## Godot: select by actual task conditions

The three core Godot rules are recommended choices for relevant component work,
not requirements for every Godot script. Select the whole `godot-component`
profile only if all three conditions describe the task, or select a single
condition instead. Optional lifecycle and multiplayer rules are deliberately not
included in that profile.

```sh
deno task rules select --profile godot-component --format markdown
deno task rules select --when godot-instance-mutable-resource
deno task rules select --profile godot-activatable
deno task rules select --profile godot-multiplayer
deno task rules select --profile godot-editor-authoring
deno task rules select --profile godot-component --when godot-explicit-activation-lifecycle
deno task rules list --tag godot
```

| Scope                 | Rule ID                             | Example of when to select                                                                    |
| --------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------- |
| Core                  | `godot-authored-dependencies`       | Fixed editor-authored dependencies; typed exports or explicit NodePath/initialization wiring |
| Core                  | `godot-instance-resource-ownership` | Independently mutable resources, when instance isolation is meaningful                       |
| Core                  | `godot-observable-state-transition` | A meaningful state transition with an external notification contract                         |
| Optional              | `godot-activatable-component`       | Explicit activation independent of scene initialization                                      |
| Optional              | `godot-multiplayer-state-authority` | Replicated state with a chosen writer and derived presentation                               |
| Conditional authoring | `godot-editor-authoring-isolation`  | Editor-only tooling authors saved fixed scene structure                                      |

For the lifecycle pattern, `ActivatableComponent` is a possible preferred name
for a new component, not a required class name or a request to rename existing
code. Components that genuinely need explicit activation can own their own
initialization in a derived `_ready()` without a required `super._ready()`
override, and disable their relevant initial processing or input until
activated. Define the early-activation policy, transition state and hook
ordering, opt in to relevant process/input handling, and clean up on
deactivation. Ordinary nodes without that need are not affected.

The conditional authoring-only rule is an explicit authoring constraint, not a
finding inferred by the architecture analyzer. Once selected, a useful
acceptance check is to inspect the serialized scene without the authoring tool,
inspect the actual export/package contents for authoring-only files and
dependencies, then run an ordinary runtime smoke. The `@tool` annotation by
itself is not evidence that a script is absent from an export. Dynamic
procedural generation and network spawning remain valid separate runtime
concerns.

Scope conditions and exclusions deliberately apply to the particular task, not
the entire codebase. For example, for entirely runtime-composed scene structure,
select a relevant component condition individually or exclude the fixed-scene
rule with `--when godot-runtime-composition-only`. The other conditions already
selected remain independent. A project containing both authored and generated
content can use different selections per task, without changing its complete
catalog.

```sh
deno task rules select --profile godot-component --when godot-runtime-composition-only
deno task rules select --when godot-editor-authoring-tool --when godot-runtime-only
```

The first command omits only the authored-dependency rule; the second returns no
rule. Likewise, immutable-only resources, local-only state updates, simple nodes
without activation, or nonreplicated state exclude their corresponding rules.
Applying a local override file still replaces the default library; accepted rule
IDs are retained in project-specific Plantool acceptance checks. These are
review suggestions, separate from the existing deterministic graph/quality
analysis, not new static heuristics, mandatory CI gates, or auto-fixes.

## Planning workflow

1. While planning, decide which conditions really describe the work. For
   example, is this process expensive or long-running, or trivial and short?
2. Run `select` and read the returned rules.
3. For each rule you accept, copy the desired result and a concrete version of
   the check into the ticket's acceptance criteria, with the rule ID. Example:
   "[resumable-long-process] Killing the import after step 2 and restarting it
   does not repeat steps 1 and 2."
4. Rejecting a rule is fine. Note why if that helps the reviewer.

## Customize

Copy `rules/library.json`, edit it, commit it in your own repository and pass it
with `--library`. A file passed this way replaces the default library.

- IDs, tags, conditions and profile names: lowercase words joined by hyphens, at
  most 64 characters. Rule IDs and profile names must be unique.
- Keep an ID stable once tickets refer to it. Do not reuse a retired ID. This is
  a convention: the tool only checks uniqueness within one file.
- Rules need `id`, `title`, `tags`, `appliesWhen.anyOf`, `result`; `check` and
  `appliesWhen.noneOf` are optional. Text fields are single lines.
- Profiles need `name` and `conditions`; `tags` is optional. They may only use
  tags and conditions that some rule mentions.

## Limitations

- The tool does not inspect code and cannot tell whether a process is expensive.
  Relevance is exactly what the planner selects.
- Unknown tags or conditions are errors, so typos do not look like "no rules".
- One library per call; there is no merging or inheritance.
- As with any `JSON.parse`, a repeated key inside one object keeps the last
  value.
