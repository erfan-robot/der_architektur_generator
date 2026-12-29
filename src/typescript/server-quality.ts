import ts from "npm:typescript@6.0.3";
import type { ArchitectureConfig } from "../config.ts";
import type { Graph, Source } from "../graph.ts";
import type { Finding, QualityAdapter } from "../quality.ts";
import { roleAllows } from "../server-profile.ts";

// Deliberately finite list: direct imports/calls only. This is not a security
// boundary, effects system, typecheck, or proof of domain purity.
const ioImport =
  /^(?:node:)?(?:fs(?:\/promises)?|net|tls|http2?|https|dgram|child_process|worker_threads|process)$/;
const dbImport =
  /^(?:npm:)?(?:@prisma\/client|prisma|better-sqlite3|sqlite3|pg|mysql2|mongodb|redis)(?:[@/]|$)/;
const denoIO =
  /^(?:read|write|open|create|remove|rename|copy|mkdir|stat|lstat|watch|listen|connect|serve|Command|env|permissions|cwd|chdir|realPath|makeTemp)/;
export function serverQualityAdapter(
  baseline: QualityAdapter,
  sources: readonly Source[],
  graph: Graph,
  config: ArchitectureConfig,
): QualityAdapter {
  const profile = config.serverArchitecture;
  if (!profile) return baseline;
  return {
    language: "typescript",
    async analyze() {
      const result = await baseline.analyze(), findings: Finding[] = [];
      const owners = new Map(graph.files.map((f) => [f.path, f.module]));
      const seen = new Set<string>();
      for (const edge of graph.edges) {
        const from = owners.get(edge.from), to = owners.get(edge.to);
        if (!from || !to || from === to) continue;
        const fr = profile.roles[from], tr = profile.roles[to];
        if (!fr || !tr || !roleAllows(fr, tr)) {
          const key = edge.from + "\0" + edge.to;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              rule: "server-layer-dependency",
              category: "structure",
              location: { path: edge.from },
            });
          }
        }
      }
      const core = sources.filter((s) => {
        const role = profile.roles[owners.get(s.path) ?? ""];
        return role === "domain" || role === "application";
      });
      for (const source of core) {
        const sf = ts.createSourceFile(
          source.path,
          source.text,
          ts.ScriptTarget.Latest,
          true,
        );
        const add = (node: ts.Node, rule: string) => {
          const p = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          const key = source.path + ":" + p.line + ":" + p.character + ":" +
            rule;
          if (!seen.has(key)) {
            seen.add(key);
            findings.push({
              rule,
              category: "structure",
              location: {
                path: source.path,
                line: p.line + 1,
                column: p.character + 1,
              },
            });
          }
        };
        const walk = (n: ts.Node) => {
          if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
            if (
              n.moduleSpecifier && ts.isStringLiteralLike(n.moduleSpecifier)
            ) {
              const spec = n.moduleSpecifier.text;
              if (ioImport.test(spec) || dbImport.test(spec)) {
                add(n, "server-core-io-import");
              }
            }
          }
          if (
            ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression)
          ) {
            if (
              (n.expression.text === "Deno" && denoIO.test(n.name.text)) ||
              (n.expression.text === "process" && n.name.text === "env")
            ) add(n, "server-core-direct-io");
          }
          if (ts.isCallExpression(n)) {
            if (
              ts.isIdentifier(n.expression) && n.expression.text === "fetch"
            ) add(n, "server-core-direct-io");
            if (
              n.expression.kind === ts.SyntaxKind.ImportKeyword &&
              n.arguments.length === 1 && ts.isStringLiteralLike(n.arguments[0])
            ) {
              const spec = n.arguments[0].text;
              if (ioImport.test(spec) || dbImport.test(spec)) {
                add(n, "server-core-io-import");
              }
            }
          }
          ts.forEachChild(n, walk);
        };
        walk(sf);
      }
      const unknown = graph.missingScopedReferences.length > 0 ||
        !!graph.unresolved?.some((r) => r.kind !== "unresolved-call");
      return {
        ...result,
        findings: [...result.findings, ...findings],
        coverage: [...result.coverage, {
          check: "Server layered v1 dependency roles",
          scannedFiles: graph.files.length,
          applicableFiles: graph.files.length,
          status: unknown ? "partial" as const : "complete" as const,
          note:
            "Resolved scoped static references only. The architecture check rejects prohibited module edges, unassigned production modules and cycles; unresolved and dynamic dependencies are not proven safe.",
        }, {
          check: "Server core direct I/O hints",
          scannedFiles: core.length,
          applicableFiles: core.length,
          status: "partial" as const,
          note:
            "Finite direct Node/Deno I/O, fetch and database import patterns in domain/application. Aliases, shadowing, indirect calls and actual runtime effects are not proven; advisory only.",
        }],
      };
    },
  };
}
