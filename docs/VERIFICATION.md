# Initial verification

- Deno 2.9.10 strict type check and seven tests passed on Linux.
- The integration fixture proved that the selected committed source is unchanged
  by tracked working-tree edits or new untracked GDScript. A scoped Git symlink
  is rejected. Manual edit of a generated artifact or unrelated files in its
  output directory cause refusal rather than data replacement.
- Actual independent invocation against the Cheetah feature branch commit
  `fc76e5f3beed7765ee33450042079a644746ba4a` (not a vendored source copy):
  19 files, 31 file references, 5 feature modules, 6 module directions,
  19 cross-module file references, no cyclic modules, no policy diagnostics.
- The synthetic Pages example at the initial committed fixture has 6 files,
  6 file references, 4 modules, 3 module directions and zero cycles.
  Repeated same-revision example artifacts are byte-identical. The public
  assembly allows only the roadmap and five generated example files (plus
  .nojekyll).
- The standalone SVG and PlantUML exporters are based on the verified
  Cheetah implementation; output now also has a deterministic circular
  layout for cyclic module graphs. No AI or remote-renderer dependency.
- Local standalone installation isolated to a fresh DENO_INSTALL_ROOT
  succeeded and `architecture-generator --help` ran. No OS-wide install.
- This is not a complete semantic compiler or dynamic/runtime dependency
  graph. Windows/macOS CLI execution has not yet been independently verified.
  Planned TypeScript analyzer and Cheetah integration remain separate tickets.
