// Resolve only safe, project-local module specifiers. The root Deno JSON(C)
// comes from the same immutable Git revision as the analysis source blobs.
import ts from "npm:typescript@6.0.3";
import type { DenoConfigSnapshot } from "../git.ts";

export const snapshotRoot = "/snapshot/";
const safeRelative = /^\.\.?\/[A-Za-z0-9_./-]*$/;
function local(spec: string, from: string): string | undefined {
  if (!safeRelative.test(spec)) return undefined;
  const result = new URL(spec, "file://" + from).pathname;
  return result.startsWith(snapshotRoot) ? result : undefined;
}
function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
type Entry = { key: string; target: string | null };
function mapping(raw: unknown): Entry[] {
  if (raw === undefined) return [];
  const entries = record(raw);
  if (!entries) throw Error("Invalid inline Deno import map");
  const normalized = new Map<string, string | null>();
  for (const [key, value] of Object.entries(entries)) {
    // Do not guess equivalence of encoded, URL or absolute keys. Remote targets,
    // blocked targets, and unsupported local paths must never fall back.
    if (!key || /[\u0000-\u0020%?#\\]/.test(key)) continue;
    const relativeKey = key.startsWith("./") || key.startsWith("../");
    const normalizedKey = relativeKey ? local(key, snapshotRoot) : key;
    if (!normalizedKey) continue;
    if (typeof value !== "string" && value !== null) {
      throw Error("Invalid inline Deno import target");
    }
    let target = typeof value === "string"
      ? local(value, snapshotRoot) ?? null
      : null;
    if (normalizedKey.endsWith("/") && !target?.endsWith("/")) target = null;
    if (normalized.has(normalizedKey)) {
      throw Error("Duplicate normalized Deno import key");
    }
    normalized.set(normalizedKey, target);
  }
  return [...normalized].map(([key, target]) => ({ key, target })).sort((
    a,
    b,
  ) =>
    b.key.length - a.key.length || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  );
}
function match(
  entries: Entry[],
  spec: string,
): { matched: boolean; path?: string } {
  for (const { key, target } of entries) {
    if (spec === key) {
      return { matched: true, ...(target ? { path: target } : {}) };
    }
    if (!key.endsWith("/") || !spec.startsWith(key)) continue;
    if (!target) return { matched: true };
    const suffix = spec.slice(key.length);
    // No escaping a matched prefix, even if a path is syntactically relative.
    const path = local("./" + suffix, target);
    return { matched: true, ...(path?.startsWith(target) ? { path } : {}) };
  }
  return { matched: false };
}
export function createLocalResolver(snapshot?: DenoConfigSnapshot) {
  let imports: Entry[] = [],
    scopes: { prefix: string; entries: Entry[] }[] = [];
  let ignoredExternalMap = false, ignoredScopes = 0;
  if (snapshot) {
    const parsed = ts.parseConfigFileTextToJson(snapshot.path, snapshot.text);
    if (parsed.error) {
      throw Error("Invalid committed Deno JSON(C) configuration");
    }
    const config = record(parsed.config);
    if (!config) throw Error("Deno configuration must be an object");
    ignoredExternalMap = config.importMap !== undefined;
    imports = mapping(config.imports);
    if (config.scopes !== undefined) {
      const entries = record(config.scopes);
      if (!entries) throw Error("Invalid inline Deno scopes");
      for (const [key, value] of Object.entries(entries)) {
        const prefix = local(key, snapshotRoot);
        if (!prefix) {
          ignoredScopes++;
          continue;
        }
        scopes.push({ prefix, entries: mapping(value) });
      }
      scopes.sort((a, b) =>
        b.prefix.length - a.prefix.length ||
        (a.prefix < b.prefix ? -1 : a.prefix > b.prefix ? 1 : 0)
      );
    }
  }
  return {
    info: {
      config: snapshot?.path ?? null,
      inlineEntries: imports.length,
      localScopes: scopes.length,
      ignoredExternalMap,
      ignoredScopes,
    },
    // `from` is a canonical virtual filename. Match normalized relative keys,
    // then scoped/longest prefix, then exact relative path, never filesystem.
    path(from: string, spec: string): string | undefined {
      const relative = local(spec, from);
      const key = relative ?? spec;
      for (const scope of scopes) {
        if (
          !(from === scope.prefix ||
            scope.prefix.endsWith("/") && from.startsWith(scope.prefix))
        ) continue;
        const entry = match(scope.entries, key);
        if (entry.matched) return entry.path;
      }
      const entry = match(imports, key);
      if (entry.matched) return entry.path;
      // An external import map could alter any direct resolution. We cannot
      // load that map or assert a potentially wrong target; report unresolved.
      if (ignoredExternalMap) return undefined;
      return relative;
    },
  };
}
