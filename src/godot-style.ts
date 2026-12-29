import type { ArchitectureConfig } from "./config.ts";
import type { Graph, Source } from "./graph.ts";
import {
  type Coverage,
  type Finding,
  godotQualityAdapter,
  type QualityAdapter,
} from "./quality.ts";

export const godotStyleProfile = "editor-first-v1" as const;
export type GodotStyleProfile = typeof godotStyleProfile;

// The new checks deliberately exclude common third-party/generated directories,
// including when the caller's graph scope includes them. Default report unchanged.
function eligible(path: string) {
  return !path.split("/").some((part) =>
    /^(addons|vendor|third_party|third-party|generated|dist|build)$/i.test(part)
  );
}

function lexical(text: string) {
  const clean = text.replace(/\r\n|\r/g, "\n");
  let quote = "", code = "", comment = false, uncertain = false;
  const stringAtEnd = new Set<number>();
  let line = 1;
  for (let i = 0; i < clean.length;) {
    const ch = clean[i];
    if (ch === "\n") {
      if (quote) stringAtEnd.add(line);
      if (quote.length === 1) uncertain = true;
      code += ch;
      comment = false;
      line++;
      i++;
      continue;
    }
    if (comment) {
      code += " ";
      i++;
    } else if (quote) {
      if (ch === "\\" && i + 1 < clean.length && clean[i + 1] !== "\n") {
        code += "  ";
        i += 2;
      } else if (clean.startsWith(quote, i)) {
        code += " ".repeat(quote.length);
        i += quote.length;
        quote = "";
      } else {
        code += " ";
        i++;
      }
    } else if (ch === "#") {
      comment = true;
      code += " ";
      i++;
    } else if (ch === "'" || ch === '"') {
      quote = clean.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch;
      code += " ".repeat(quote.length);
      i += quote.length;
    } else {
      code += ch;
      i++;
    }
  }
  if (quote) {
    uncertain = true;
    stringAtEnd.add(line);
  }
  return {
    code: code.split("\n"),
    original: clean.split("\n"),
    stringAtEnd,
    uncertain,
  };
}

const supportedFunction =
  /^(\s*)(?:static\s+)?func\s+([A-Za-z_]\w*)\s*\([^()]*\)\s*(->\s*[A-Za-z_][\w.\[\], ]*)?\s*:\s*$/;
const nodeCreation =
  /^(\s*)var\s+([A-Za-z_]\w*)(?:\s*:\s*[A-Za-z_]\w*)?\s*(?:=|:=)\s*(?:Node|Node2D|Node3D|Sprite2D|MeshInstance3D|Camera2D|Camera3D|Label|Control|Button)\.new\(\)\s*$/;

export function godotStyleQualityAdapter(
  sources: readonly Source[],
  graph: Graph,
  config: ArchitectureConfig,
): QualityAdapter {
  const baseline = godotQualityAdapter(sources);
  return {
    language: "godot",
    async analyze() {
      const result = await baseline.analyze();
      const scoped = sources.filter(({ path }) => eligible(path)).sort((a, b) =>
        a.path < b.path ? -1 : a.path > b.path ? 1 : 0
      );
      const findings: Finding[] = [];
      const scripts = scoped.filter((s) => s.path.endsWith(".gd"));
      const resources = scoped.filter((s) => !s.path.endsWith(".gd"));
      const owner = new Map(graph.files.map((f) => [f.path, f.module]));
      let formattingFiles = 0, signatureFiles = 0;
      let resourceFiles = 0;
      const add = (
        path: string,
        rule: string,
        line?: number,
        category: Finding["category"] = "lint",
      ) =>
        findings.push({
          rule,
          category,
          location: { path, ...(line === undefined ? {} : { line }) },
        });
      for (const { path, text } of scoped) {
        const name = path.split("/").at(-1)!;
        if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*\.(?:gd|tscn|tres)$/.test(name)) {
          add(path, "gd-filename-snake-case");
        }
        if (text && !/[\r\n]$/.test(text)) add(path, "gd-final-newline");
        // Formatting is physical text, but avoid rewriting/flagging spaces
        // inside multiline strings, including in resource files.
        const lex = lexical(text);
        if (!lex.uncertain) formattingFiles++;
        for (let i = 0; i < lex.original.length; i++) {
          if (
            !lex.uncertain && /[ \t]+$/.test(lex.original[i]) &&
            !lex.stringAtEnd.has(i + 1)
          ) add(path, "gd-trailing-whitespace", i + 1);
        }
        if (!path.endsWith(".gd") || lex.uncertain) continue;
        let signaturesSupported = true;
        let readyIndent: string | null = null;
        for (let i = 0; i < lex.code.length; i++) {
          const line = lex.code[i];
          if (!line.trim()) continue;
          if (!/^\s/.test(line)) readyIndent = null;
          if (/^\s*(?:static\s+)?func\s/.test(line)) {
            const match = supportedFunction.exec(line);
            if (!match) {
              signaturesSupported = false;
              continue;
            }
            if (!match[3]) add(path, "gd-explicit-return-hint", i + 1);
            if (match[1] === "" && match[2] === "_ready") {
              readyIndent = "";
            }
            continue;
          }
          if (readyIndent === null) continue;
          const indent = /^\s*/.exec(line)![0];
          if (!readyIndent) readyIndent = indent;
          if (indent !== readyIndent) continue;
          const creation = nodeCreation.exec(line);
          if (!creation) continue;
          // Adjacent direct add_child(var) only. No constructor in loops,
          // conditional blocks, arbitrary functions, or PackedScene instances.
          let next = i + 1;
          while (next < lex.code.length && !lex.code[next].trim()) next++;
          const attach = /^(\s*)add_child\(\s*([A-Za-z_]\w*)\s*\)\s*$/.exec(
            lex.code[next] ?? "",
          );
          const exception = /^\s*#\s*architecture:\s*runtime-node\s+\S/.test(
            lex.original[i - 1] ?? "",
          ) &&
            !lex.stringAtEnd.has(i);
          if (
            attach?.[1] === indent && attach?.[2] === creation[2] && !exception
          ) {
            add(path, "gd-editor-first-candidate", i + 1, "structure");
          }
        }
        if (signaturesSupported) signatureFiles++;
      }
      // Only a single literal ext_resource with no UID is sufficiently
      // resolved for these rules. Cross-check existing immutable graph evidence.
      const resourceEdges = new Set(
        graph.edges.filter((e) => e.kind === "resource").map((e) =>
          e.from + "\0" + e.to
        ),
      );
      const missing = new Set(
        graph.missingScopedReferences.map((e) => e.from + "\0" + e.to),
      );
      for (const { path, text } of resources) {
        const lex = lexical(text);
        if (lex.uncertain) continue;
        let resolved = true;
        for (const [i, line] of text.split(/\r\n|\r|\n/).entries()) {
          if (
            !/^\[ext_resource\b/.test(line) ||
            !/^\[ext_resource\b/.test(lex.code[i])
          ) continue;
          if (/\buid\s*=|uid:\/\//.test(line)) {
            resolved = false;
            continue;
          }
          const target =
            /^\[ext_resource[^\n]*\bpath="res:\/\/([A-Za-z0-9_./-]+\.(?:gd|tscn|tres))"[^\n]*\]$/
              .exec(line)?.[1];
          if (!target || !eligible(target)) {
            resolved = false;
            continue;
          }
          const key = path + "\0" + target;
          if (missing.has(key)) {
            add(path, "gd-missing-scoped-resource", i + 1, "structure");
          } else if (resourceEdges.has(key)) {
            const from = owner.get(path), to = owner.get(target);
            if (
              config.policy && from && to && from !== to &&
              (!Object.hasOwn(config.policy, from) ||
                !config.policy[from].includes(to))
            ) {
              add(path, "gd-module-boundary", i + 1, "structure");
            }
          } else {
            resolved = false;
          }
        }
        if (resolved) resourceFiles++;
      }
      const coverage: Coverage[] = [{
        check: "Godot editor-first v1 filename and physical formatting",
        scannedFiles: formattingFiles,
        applicableFiles: scoped.length,
        status: "partial",
        note:
          "Opt-in snake_case filenames and final newline; trailing whitespace excluded inside multiline or uncertain strings. New checks exclude addons/vendor/third-party/generated/dist/build directories. Advisory only.",
      }, {
        check: "Godot editor-first v1 lexical script hints",
        scannedFiles: signatureFiles,
        applicableFiles: scripts.length,
        status: "partial",
        note:
          "Single-line supported named function signatures only; multiline/complex/uncertain syntax excluded. Direct _ready Node.new/add_child pair only; not a parser or semantic judgment. Explicit runtime-node reason comment exempts a pair; PackedScene and arbitrary runtime functions are not candidates.",
      }, {
        check: "Godot editor-first v1 literal resource evidence",
        scannedFiles: resourceFiles,
        applicableFiles: resources.length,
        status: "partial",
        note:
          "Single-line UID-free ext_resource path only, matched to scoped graph evidence; UID/dynamic/unresolved/external or other syntax is uncertain. Only explicit module policy violations reported; no general dependency proof.",
      }];
      return {
        ...result,
        findings: [...result.findings, ...findings],
        coverage: [...result.coverage, ...coverage],
      };
    },
  };
}
