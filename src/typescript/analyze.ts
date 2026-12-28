// Optional compiler dependency. The Godot adapter never imports this module.
import ts from "npm:typescript@6.0.3";
import {
  type ArchitectureConfig,
  moduleForPath,
  scopedTypeScriptPath,
} from "../config.ts";
import type {
  Edge,
  Graph,
  Source,
  SymbolCall,
  SymbolNode,
  SymbolSite,
  UnresolvedSymbolSite,
} from "../graph.ts";
import { collectSymbolSites } from "./sites.ts";
import type { DenoConfigSnapshot } from "../git.ts";
import { createLocalResolver, snapshotRoot as root } from "./imports.ts";

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const prefixes = (path: string) =>
  path.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"));
export const compilerVersion = ts.version;

// The compiler host has no filesystem or network access: only the Git blobs
// supplied by the caller. No target config, plugins, scripts or package hooks.
export function analyzeTypeScript(
  inputs: Source[],
  config: ArchitectureConfig,
  denoConfig?: DenoConfigSnapshot,
  options: { symbolSites?: boolean } = {},
): Graph {
  const sources = inputs.filter((s) => scopedTypeScriptPath(s.path, config))
    .sort((a, b) => compare(a.path, b.path));
  const table = new Map(sources.map((s) => [root + s.path, s.text]));
  if (table.size !== sources.length) throw Error("Duplicate source path");
  const dirs = new Set([...table.keys()].flatMap(prefixes));
  const opts: ts.CompilerOptions = {
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    noLib: true,
    types: [],
    strict: true,
    allowJs: true,
    checkJs: false,
    maxNodeModuleJsDepth: 0,
  };
  const resolver = createLocalResolver(denoConfig);
  const candidate = (from: string, spec: string) => resolver.path(from, spec);
  const resolve = (from: string, spec: string) => {
    const file = candidate(from, spec);
    return file && table.has(file) ? file : undefined;
  };
  const host: ts.CompilerHost = {
    getSourceFile(name, languageVersion) {
      const value = table.get(name);
      return value === undefined
        ? undefined
        : ts.createSourceFile(name, value, languageVersion, true);
    },
    getDefaultLibFileName: () => "/unavailable.d.ts",
    writeFile: () => {
      throw Error("Emit forbidden");
    },
    getCurrentDirectory: () => root,
    getCanonicalFileName: (n) => n,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (n) => table.has(n),
    readFile: (n) => table.get(n),
    directoryExists: (n) => dirs.has(n),
    getDirectories: () => [],
    resolveModuleNames(names, containingFile) {
      return names.map((n) => {
        const file = resolve(containingFile, n);
        if (!file) return undefined;
        const extension = file.endsWith(".tsx")
          ? ts.Extension.Tsx
          : file.endsWith(".mts")
          ? ts.Extension.Mts
          : file.endsWith(".cts")
          ? ts.Extension.Cts
          : file.endsWith(".jsx")
          ? ts.Extension.Jsx
          : file.endsWith(".mjs")
          ? ts.Extension.Mjs
          : file.endsWith(".cjs")
          ? ts.Extension.Cjs
          : file.endsWith(".js")
          ? ts.Extension.Js
          : ts.Extension.Ts;
        return {
          resolvedFileName: file,
          extension,
          isExternalLibraryImport: false,
        };
      });
    },
  };
  const program = ts.createProgram([...table.keys()], opts, host);
  const checker = program.getTypeChecker();
  const nodes: SymbolNode[] = [];
  const declarations = new Map<ts.Node, SymbolNode>();
  const calls: SymbolCall[] = [];
  const edges = new Map<string, Edge>();
  const unresolved: NonNullable<Graph["unresolved"]> = [];
  const missing = new Map<string, { from: string; to: string }>();
  const add = (from: string, to: string, kind: Edge["kind"]) => {
    if (from !== to) edges.set([from, to, kind].join("\0"), { from, to, kind });
  };
  const nameOf = (node: ts.Node): ts.DeclarationName | undefined =>
    (node as ts.NamedDeclaration).name;
  const pathOf = (sf: ts.SourceFile) => sf.fileName.slice(root.length);
  const lineOf = (sf: ts.SourceFile, node: ts.Node) =>
    sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const kindOf = (n: ts.Node) =>
    ts.isClassDeclaration(n)
      ? "class"
      : ts.isInterfaceDeclaration(n)
      ? "interface"
      : ts.isTypeAliasDeclaration(n)
      ? "type"
      : ts.isFunctionDeclaration(n)
      ? "function"
      : ts.isMethodDeclaration(n)
      ? "method"
      : ts.isMethodSignature(n)
      ? "method-signature"
      : ts.isConstructorDeclaration(n)
      ? "constructor"
      : ts.isVariableDeclaration(n) &&
          (n.initializer &&
            (ts.isArrowFunction(n.initializer) ||
              ts.isFunctionExpression(n.initializer)))
      ? "function"
      : undefined;
  const signatureOf = (node: ts.Node, name: string, kind: string) => {
    if (kind === "class" || kind === "interface" || kind === "type") {
      return kind + " " + name;
    }
    const target = ts.isVariableDeclaration(node) ? node.initializer : node;
    if (target && ts.isFunctionLike(target)) {
      const sig = checker.getSignatureFromDeclaration(target);
      if (sig) {
        return checker.signatureToString(
          sig,
          target,
          ts.TypeFormatFlags.NoTruncation,
        ).slice(0, 2000);
      }
    }
    return name;
  };
  for (const sf of program.getSourceFiles()) {
    const path = pathOf(sf);
    const visit = (node: ts.Node, parent: string) => {
      const kind = kindOf(node);
      const n = nameOf(node);
      let scope = parent;
      if (kind && (n && ts.isIdentifier(n) || kind === "constructor")) {
        const local = kind === "constructor"
          ? "constructor"
          : (n as ts.Identifier).text;
        const name = parent ? parent + "." + local : local;
        const line = lineOf(sf, node);
        const item = {
          id: path + "#" + name + "@" + node.getStart(sf),
          path,
          name,
          kind,
          line,
          signature: signatureOf(node, name, kind),
        };
        nodes.push(item);
        declarations.set(node, item);
        if (ts.isVariableDeclaration(node) && node.initializer) {
          declarations.set(node.initializer, item);
        }
        scope = name;
      }
      ts.forEachChild(node, (child) => visit(child, scope));
    };
    visit(sf, "");
  }
  for (const sf of program.getSourceFiles()) {
    const path = pathOf(sf);
    // Do not leak arbitrary text from literal specifiers to published metadata:
    // unresolved references record their kind/location only.
    const reference = (
      node: ts.Node,
      spec: ts.Expression | undefined,
      kind: Edge["kind"],
    ) => {
      const line = lineOf(sf, node);
      if (!spec || !ts.isStringLiteralLike(spec)) {
        unresolved.push({ path, line, kind: "nonliteral-" + kind });
        return;
      }
      const target = resolve(sf.fileName, spec.text);
      if (target) {
        add(path, target.slice(root.length), kind);
        return;
      }
      unresolved.push({ path, line, kind: "unresolved-" + kind });
      const to = candidate(sf.fileName, spec.text);
      if (
        to && to.startsWith(root) &&
        scopedTypeScriptPath(to.slice(root.length), config)
      ) {
        missing.set(path + "\0" + to, {
          from: path,
          to: to.slice(root.length),
        });
      }
    };
    const visit = (node: ts.Node, owner: string) => {
      const current = declarations.get(node)?.id ?? owner;
      if (ts.isImportDeclaration(node)) {
        reference(
          node,
          node.moduleSpecifier,
          node.importClause?.isTypeOnly ? "type-import" : "import",
        );
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        reference(
          node,
          node.moduleSpecifier,
          node.isTypeOnly ? "type-import" : "reexport",
        );
      }
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
        reference(node, node.argument.literal, "type-import");
      }
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        if (
          node.expression.kind === ts.SyntaxKind.ImportKeyword &&
          ts.isCallExpression(node)
        ) reference(node, node.arguments[0], "dynamic-import");
        else {
          const decl = checker.getResolvedSignature(node)?.declaration;
          const target = decl ? declarations.get(decl) : undefined;
          if (target) {
            calls.push({
              from: current,
              to: target.id,
              path,
              line: lineOf(sf, node),
            });
            add(path, target.path, "call");
          } else {unresolved.push({
              path,
              line: lineOf(sf, node),
              kind: "unresolved-call",
            });}
        }
      }
      ts.forEachChild(node, (child) => visit(child, current));
    };
    visit(sf, path);
    for (const diag of program.getSyntacticDiagnostics(sf)) {
      unresolved.push({
        path,
        line: diag.start === undefined
          ? 1
          : sf.getLineAndCharacterOfPosition(diag.start).line + 1,
        kind: "syntax-" + diag.code,
      });
    }
  }
  const symbolSites: SymbolSite[] = [];
  const unresolvedSymbolSites: UnresolvedSymbolSite[] = [];
  if (options.symbolSites) {
    for (const sf of program.getSourceFiles()) {
      const captured = collectSymbolSites(
        sf,
        checker,
        pathOf,
        (source) => table.has(source.fileName),
        (specifier) => resolve(sf.fileName, specifier)?.slice(root.length),
        (node) => declarations.get(node)?.id,
      );
      symbolSites.push(...captured.sites);
      unresolvedSymbolSites.push(...captured.unresolved);
    }
  }
  const key = (x: unknown) => JSON.stringify(x);
  const files = sources.map(({ path }) => ({
    path,
    module: moduleForPath(path, config)!,
    className: null,
    base: null,
  }));
  return {
    language: "typescript",
    moduleResolution: resolver.info,
    files,
    edges: [...edges.values()].sort((a, b) => compare(key(a), key(b))),
    missingScopedReferences: [...missing.values()].sort((a, b) =>
      compare(key(a), key(b))
    ),
    symbols: nodes.sort((a, b) => compare(a.id, b.id)),
    calls: calls.sort((a, b) => compare(key(a), key(b))),
    unresolved: unresolved.sort((a, b) => compare(key(a), key(b))),
    ...(options.symbolSites
      ? {
        symbolSites: symbolSites.sort((a, b) => compare(key(a), key(b))),
        unresolvedSymbolSites: unresolvedSymbolSites.sort((a, b) =>
          compare(key(a), key(b))
        ),
      }
      : {}),
  };
}
