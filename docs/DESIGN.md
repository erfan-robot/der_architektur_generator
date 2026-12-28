# Design decisions

- Source-first; the existing project remains the source of truth. No semantic
  duplicate database; derive the architecture graph on demand.
- Pure graph API (`src/config.ts`, `src/graph.ts`) separated from the
  immutable Git loader and presentation.
- Metadata config is explicit. Roots cannot overlap or traverse outside a
  repository. Git reads regular blobs at a verified commit; symlink blobs and
  unexpected source names fail closed. No external API or runtime cloud.
- HTML, SVG, JSON and PlantUML are alternate projections of one validated
  graph. Rendering requires no third-party package; a user may locally render
  the PlantUML text.
- Pages exports only the synthetic example and sanitized local Plantool plan.
  Cheetah source is not vendored into this project.
- Model suggestions may assist semantic grouping, but neither a model nor a
  graph can prove that a feature is independently portable. Use deterministic
  import constraints and real project tests. A TypeScript semantic adapter
  will be evaluated separately, rather than a misleading general-purpose
  parser with guesswork.
