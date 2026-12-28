import ts from "npm:typescript@6.0.3";
import type { SymbolSite, UnresolvedSymbolSite } from "../graph.ts";

type Binding = {
  targetPath: string;
  viaPath: string;
  symbol: string;
  local: string;
  typeOnly: boolean;
};

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Capture named imported bindings only; identity is supplied by the existing checker. */
export function collectSymbolSites(
  sf: ts.SourceFile,
  checker: ts.TypeChecker,
  pathOf: (sf: ts.SourceFile) => string,
  inScope: (sf: ts.SourceFile) => boolean,
  resolveImport: (specifier: string) => string | undefined,
  ownerOf: (node: ts.Node) => string | undefined,
): { sites: SymbolSite[]; unresolved: UnresolvedSymbolSite[] } {
  const path = pathOf(sf);
  const bindings = new Map<ts.Symbol, Binding>();
  const sites: SymbolSite[] = [];
  const unresolved: UnresolvedSymbolSite[] = [];
  const range = (node: ts.Node) => ({
    startLine: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
    endLine: sf.getLineAndCharacterOfPosition(
      Math.max(node.getStart(sf), node.getEnd() - 1),
    ).line + 1,
  });
  const put = (
    b: Binding,
    node: ts.Node,
    kind: SymbolSite["kind"],
    owner: string,
  ) => sites.push({ path, ...b, kind, owner, ...range(node) });

  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const clause = statement.importClause;
    if (!clause || !ts.isStringLiteralLike(statement.moduleSpecifier)) continue;
    const named = clause.namedBindings;
    const viaPath = resolveImport(statement.moduleSpecifier.text);
    if (clause.name || (named && !ts.isNamedImports(named))) {
      // Namespace/default imports are not covered by this prototype.
      unresolved.push({
        path,
        ...range(statement),
        reason: "unsupported-import-form",
      });
    }
    if (!named || !ts.isNamedImports(named)) continue;
    for (const spec of named.elements) {
      const alias = checker.getSymbolAtLocation(spec.name);
      const target = alias && alias.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(alias)
        : undefined;
      const declarations = target?.declarations?.filter((d) =>
        inScope(d.getSourceFile())
      ) ?? [];
      const paths = [
        ...new Set(declarations.map((d) => pathOf(d.getSourceFile()))),
      ];
      if (!alias || !viaPath || paths.length !== 1 || !target) {
        unresolved.push({
          path,
          ...range(spec),
          reason: "unresolved-named-import",
        });
        continue;
      }
      const b = {
        targetPath: paths[0],
        viaPath,
        symbol: target.getName(),
        local: spec.name.text,
        typeOnly: clause.isTypeOnly || spec.isTypeOnly,
      };
      bindings.set(alias, b);
      put(b, statement, "import", path);
    }
  }

  const visit = (node: ts.Node, owner: string) => {
    if (ts.isImportDeclaration(node)) return;
    const current = ownerOf(node) ?? owner;
    if (ts.isIdentifier(node)) {
      const alias = checker.getSymbolAtLocation(node);
      const binding = alias ? bindings.get(alias) : undefined;
      if (binding) {
        const parent = node.parent;
        if (
          (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
          parent.expression === node
        ) {
          put(binding, parent, "call", current);
        } else {
          put(binding, node, "reference", current);
        }
      }
    }
    ts.forEachChild(node, (child) => visit(child, current));
  };
  visit(sf, path);
  return {
    sites: sites.sort((a, b) => order(JSON.stringify(a), JSON.stringify(b))),
    unresolved: unresolved.sort((a, b) =>
      order(JSON.stringify(a), JSON.stringify(b))
    ),
  };
}
