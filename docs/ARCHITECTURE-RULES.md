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
