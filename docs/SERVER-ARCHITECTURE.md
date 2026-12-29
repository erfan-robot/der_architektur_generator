# Server architecture profile: server-layered-v1

This opt-in profile captures reusable dependency direction for Deno/TypeScript
server projects, not a prescribed folder layout or a framework. It reuses the
existing immutable Git graph, CLI and quality views. Prefer small feature
subtrees and explicit ports; the module names and paths are chosen per project.

## Architecture decisions

| Role | Responsibility | Allowed dependency roles (other modules) |
| --- | --- | --- |
| domain | Types, invariants, pure business rules, domain logic | domain |
| application | Use cases/services, repository and external service ports, orchestration | domain, application |
| inbound | HTTP/CLI/message controllers, request identity and validation, DTO mapping | domain, application, inbound |
| outbound | Repository/DAO, DB/Prisma, network or process implementation of ports | domain, application, outbound |
| adapter | Shared or transitional integration module implementing ports | domain, application, adapter, outbound |
| composition | Startup/configuration, wiring concrete adapters to ports | all production roles |
| test | Feature and integration tests | all production roles, test |
| tool | Build, code generation, operational utilities | all production roles, tool |

Direction is from the importing module to its dependency. A controller never
imports an outbound DB implementation directly. Application code defines
interfaces; an outbound adapter implements them, and the composition root
injects it. Domain and application have no direct infrastructure dependency.
Authoritative access/authorization and transaction boundaries belong in use
cases, not just routing. Persistence-specific queries belong in outbound
adapters. Prefer separate inbound and outbound modules when an application has
both; the generic adapter role is useful for a small worker or migration.

The last semantic decisions (authorization, transaction correctness, DTO
validation, actual injection, runtime isolation) are review/test requirements,
**not** inferred or guaranteed by these static rules.

## Enable in a consumer

For example:

```json
{
  "schemaVersion": 1,
  "name": "Example server",
  "roots": [
    {"path":"src/domain","mode":"module","module":"core"},
    {"path":"src/application","mode":"module","module":"usecases"},
    {"path":"src/http","mode":"module","module":"controllers"},
    {"path":"src/persistence","mode":"module","module":"storage"},
    {"path":"src/main.ts","mode":"file","module":"startup"},
    {"path":"tests","mode":"module","module":"tests"}
  ],
  "serverArchitecture": {
    "profile":"server-layered-v1",
    "productionRoots":["src"],
    "roles":{
      "core":"domain","usecases":"application","controllers":"inbound",
      "storage":"outbound","startup":"composition","tests":"test"
    }
  }
}
```

All declared production source folders must be covered by the configured module
roots. Unclassified committed source in a declared production root is refused;
production may not be marked as test/tool. Every observed module needs an
explicit role. The profile supplies the dependency allowlist and requires
acyclic project modules. Do not combine with an explicit custom `policy`; use
the existing custom policy route when a different architecture is intentional.
No changes are applied to source. Existing projects not using the profile retain
their previous behavior.

```sh
deno task semantic check --project /path/to/checkout --config /path/to/architecture.config.json
deno task semantic generate --project /path/to/checkout --config /path/to/architecture.config.json --out /path/to/local/architecture
deno task quality --language typescript --project /path/to/checkout --config /path/to/architecture.config.json --out /path/to/local/quality
```

The check catches resolved cross-module imports, reexports, type references and
literal dynamic imports and module cycles. Report role labels and observed
boundary violations in the graph; quality and its revision comparison include
server-layer findings plus conservative direct Node/Deno I/O, fetch and known
DB-import hints in domain/application. Those hints are advisory; shadowed
names, aliases, indirect calls and external dependencies can evade or complicate
the heuristic. Unresolved/external dependencies and dynamic dispatch are not
proof of safety. No raw import specifiers or source snippets are printed by the
new quality findings. No project execution is necessary.

Generated graphs and quality reports for private repos stay local. The public
documentation/fixtures contain only generic synthetic example modules, not
consumer source, private decisions or prompts.
