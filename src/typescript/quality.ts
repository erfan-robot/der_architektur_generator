import ts from "npm:typescript@6.0.3";
import type { Source } from "../graph.ts";
import {
  fileSpanFindings,
  type Finding,
  limits,
  type QualityAdapter,
} from "../quality.ts";
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const maxLintFiles = 500;
// Estimate explicit control-flow branches, excluding nested functions. This is
// deliberately not a claim about runtime paths or textbook cyclomatic complexity.
export function functionFindings(source: Source) {
  const file = ts.createSourceFile(
    source.path,
    source.text,
    ts.ScriptTarget.Latest,
    true,
  );
  const findings: Finding[] = [];
  let functions = 0;
  function isBodyFunction(n: ts.Node): n is ts.FunctionLikeDeclaration {
    return ts.isFunctionLike(n) && "body" in n && Boolean(n.body);
  }
  function branches(n: ts.Node): number {
    let count = 0;
    function visit(x: ts.Node) {
      if (isBodyFunction(x)) return;
      if (
        ts.isIfStatement(x) || ts.isForStatement(x) || ts.isForInStatement(x) ||
        ts.isForOfStatement(x) || ts.isWhileStatement(x) ||
        ts.isDoStatement(x) || ts.isCatchClause(x) || ts.isCaseClause(x) ||
        ts.isConditionalExpression(x) ||
        (ts.isBinaryExpression(x) &&
          [
            ts.SyntaxKind.AmpersandAmpersandToken,
            ts.SyntaxKind.BarBarToken,
            ts.SyntaxKind.QuestionQuestionToken,
          ].includes(x.operatorToken.kind))
      ) count++;
      ts.forEachChild(x, visit);
    }
    visit(n);
    return count;
  }
  function walk(n: ts.Node) {
    if (isBodyFunction(n) && n.body) {
      functions++;
      const start = file.getLineAndCharacterOfPosition(n.getStart(file)),
        end = file.getLineAndCharacterOfPosition(
          Math.max(n.getStart(file), n.getEnd() - 1),
        );
      const span = end.line - start.line + 1, estimate = 1 + branches(n.body);
      const location = {
        path: source.path,
        line: start.line + 1,
        column: start.character + 1,
      };
      if (span > limits.functionSpan) {
        findings.push({
          rule: "function-span",
          category: "complexity",
          location,
          value: span,
          limit: limits.functionSpan,
        });
      }
      if (estimate > limits.branchEstimate) {
        findings.push({
          rule: "branch-estimate",
          category: "complexity",
          location,
          value: estimate,
          limit: limits.branchEstimate,
        });
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(file);
  return { functions, findings };
}
interface LintJson {
  version: number;
  diagnostics: {
    code: string;
    range: { start: { line: number; col: number } };
  }[];
  errors: unknown[];
  checked_files: string[];
}
export async function lintSnapshot(
  source: Source,
): Promise<{ findings: Finding[]; scanned: boolean }> {
  const ext = source.path.split(".").at(-1);
  if (
    !ext ||
    !["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"].includes(ext)
  ) throw Error("Unsupported lint extension");
  // Immutable source via stdin; never load target config, plugins or execute code.
  const child = new Deno.Command(Deno.execPath(), {
    args: ["lint", "--no-config", "--json", `--ext=${ext}`, "-"],
    stdin: "piped",
    stdout: "piped",
    stderr: "piped",
    env: { DENO_NO_UPDATE_CHECK: "1" },
  }).spawn();
  const writer = child.stdin.getWriter();
  const writing = (async () => {
    try {
      await writer.write(new TextEncoder().encode(source.text));
    } finally {
      await writer.close();
    }
  })();
  const [out] = await Promise.all([child.output(), writing]);
  let parsed: LintJson;
  try {
    parsed = JSON.parse(new TextDecoder().decode(out.stdout));
  } catch {
    throw Error("Deno lint returned malformed JSON");
  }
  if (
    ![0, 1].includes(out.code) || parsed.version !== 1 ||
    !Array.isArray(parsed.diagnostics) || !Array.isArray(parsed.errors) ||
    !Array.isArray(parsed.checked_files)
  ) throw Error("Unexpected Deno lint output");
  // Do not export arbitrary messages, suggestions, source text or stdin paths.
  const findings = parsed.diagnostics.map(({ code, range }) => {
    if (
      typeof code !== "string" || !/^[a-z0-9-]+$/.test(code) ||
      !Number.isInteger(range?.start?.line) || range.start.line < 1 ||
      !Number.isInteger(range.start.col) || range.start.col < 0
    ) throw Error("Invalid lint diagnostic");
    return {
      rule: code,
      category: "lint" as const,
      location: {
        path: source.path,
        line: range.start.line,
        column: range.start.col + 1,
      },
    };
  });
  return {
    findings,
    scanned: parsed.errors.length === 0 &&
      (out.code === 0 || parsed.checked_files.length === 1),
  };
}
export function typescriptQualityAdapter(
  inputs: Source[],
  syntaxErrors: ReadonlySet<string> = new Set(),
): QualityAdapter {
  return {
    language: "typescript",
    async analyze() {
      const sources = [...inputs].sort((a, b) => order(a.path, b.path)),
        findings: Finding[] = fileSpanFindings(sources);
      let functionsExamined = 0, scannedFiles = 0, metricFiles = 0;
      for (const source of sources) {
        if (syntaxErrors.has(source.path)) continue;
        metricFiles++;
        const metrics = functionFindings(source);
        functionsExamined += metrics.functions;
        findings.push(...metrics.findings);
      }
      for (const source of sources.slice(0, maxLintFiles)) {
        const result = await lintSnapshot(source);
        if (result.scanned) scannedFiles++;
        else {
          findings.push({
            rule: "lint-scan-incomplete",
            category: "lint",
            location: { path: source.path },
          });
        }
        findings.push(...result.findings);
      }
      return {
        findings,
        functionsExamined,
        coverage: [{
          check: "TypeScript/JavaScript file span",
          scannedFiles: sources.length,
          applicableFiles: sources.length,
          status: sources.length ? "complete" : "partial",
          note: "Physical source lines including comments and blanks.",
        }, {
          check: "Deno recommended lint",
          scannedFiles,
          applicableFiles: sources.length,
          status: scannedFiles > 0 && scannedFiles === sources.length
            ? "complete"
            : "partial",
          note:
            `Built-in rules without project config/plugins; source lint-ignore directives still apply; at most ${maxLintFiles} files, errors or larger scopes are incomplete. Deno ${Deno.version.deno}.`,
        }, {
          check: "TypeScript function syntax metrics",
          scannedFiles: metricFiles,
          applicableFiles: sources.length,
          status: metricFiles > 0 && metricFiles === sources.length
            ? "complete"
            : "partial",
          note:
            `TypeScript ${ts.version} tolerant syntax tree; span includes comments; estimated branches exclude nested functions. Syntax-error files are skipped. Not a complete typecheck.`,
        }],
      };
    },
  };
}
