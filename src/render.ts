import { type Edge, type Graph, moduleTopology } from "./graph.ts";
import type { ArchitectureConfig } from "./config.ts";
import { renderModuleSvg } from "./diagrams.ts";
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const esc = (s: string | number) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]!),
  );
const label = (m: string) => m;
const kindLabel: Record<Edge["kind"], string> = {
  extends: "Vererbung",
  symbol: "Klassenreferenz",
  resource: "Ressourcenreferenz",
  import: "Import",
  "type-import": "Typimport",
  reexport: "Reexport",
  "dynamic-import": "Dynamischer Literalimport",
  call: "Statisch aufgelöster Aufruf",
};

export function renderHtml(
  graph: Graph,
  revision: string,
  config: ArchitectureConfig,
  diagnostics: string[],
): string {
  if (!/^[a-f0-9]{40}$/.test(revision)) {
    throw new Error("Expected full Git commit SHA");
  }
  const topology = moduleTopology(graph);
  const groups = topology.groups;
  const moduleFor = new Map(graph.files.map((f) => [f.path, f.module]));
  const cross = new Map<string, Edge[]>();
  for (const e of graph.edges) {
    const a = moduleFor.get(e.from), b = moduleFor.get(e.to);
    if (!a || !b || a === b) continue;
    const k = a + "/" + b;
    cross.set(k, [...(cross.get(k) ?? []), e]);
  }
  const sourceLink = (path: string, caption = path) =>
    config.repositoryUrl
      ? `<a href="${config.repositoryUrl}/blob/${revision}/${
        path.split("/").map(encodeURIComponent).join("/")
      }">${esc(caption)}</a>`
      : `<code>${esc(caption)}</code>`;
  const symbols = graph.symbols ?? [];
  const networkRows = [...cross.entries()].sort(([a], [b]) => order(a, b)).map(
    ([key, edges]) => {
      const [a, b] = key.split("/");
      return `<details class="edge"><summary><span>${
        esc(label(a))
      }</span><b aria-label="verweist auf">→</b><span>${
        esc(label(b))
      }</span><small>${edges.length} Belege</small></summary><ul>${
        edges.map((e) =>
          `<li>${sourceLink(e.from)} → ${sourceLink(e.to)} <small>${
            kindLabel[e.kind]
          }</small></li>`
        ).join("")
      }</ul></details>`;
    },
  ).join("");
  const cards = groups.map((m) => {
    const nodes = graph.files.filter((f) => f.module === m);
    const out = topology.direct[m];
    const closure = topology.closure[m];
    return `<section class="card" id="module-${esc(m)}"><h3>${
      esc(label(m))
    } <small>${nodes.length} Dateien</small></h3><p>${
      esc(
        Object.hasOwn(config.descriptions, m)
          ? config.descriptions[m]
          : "Projektmodul",
      )
    }</p><p class="muted">Verweist auf: ${
      out.map((x) => esc(label(x))).join(", ") ||
      "keine anderen erfassten Module"
    }</p><p class="muted"><strong>Mitkopieren (Projektmodule):</strong> ${
      closure.map((x) => esc(label(x))).join(", ") || "keine weiteren (Leaf)"
    }</p><details><summary>Dateien und Klassen</summary><ul>${
      nodes.map((n) =>
        `<li>${sourceLink(n.path, n.className ?? n.path.split("/").at(-1)!)}${
          n.base ? ` <small>extends ${esc(n.base)}</small>` : ""
        }<br><small>${esc(n.path)}</small></li>`
      ).join("")
    }</ul></details></section>`;
  }).join("");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${
    esc(config.name)
  } · Architektur</title><style>
:root{color-scheme:dark;--bg:#0e1726;--panel:#172439;--line:#354762;--text:#e5edf8;--muted:#a9bad0;--accent:#50d9cf}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}main{max-width:1100px;margin:auto;padding:28px 20px 56px}a{color:var(--accent);overflow-wrap:anywhere}nav{display:flex;flex-wrap:wrap;gap:14px}h1{font-size:clamp(2rem,4vw,3rem);margin:.6em 0 .2em}h2{margin-top:1.6em}h3{margin:0}.muted,small{color:var(--muted)}.metrics{display:flex;gap:12px;flex-wrap:wrap;margin:20px 0}.metric{flex:1 1 125px;background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:14px}.metric strong{display:block;font-size:1.7rem;color:var(--accent)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px}.card,.edge{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:15px}.card p{margin:.5em 0}.card:target{outline:2px solid var(--accent);scroll-margin-top:12px}.diagram{max-width:760px;overflow-x:auto;border-radius:14px}.diagram svg{width:100%;height:auto;min-width:500px;display:block}.diagram svg a:hover rect{stroke:#fff;stroke-width:3}.edge{margin:8px 0}summary{cursor:pointer;color:var(--text)}summary:hover{color:var(--accent)}.edge summary{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.edge summary b{color:var(--accent)}.edge summary small{margin-left:auto}li{margin:6px 0;overflow-wrap:anywhere}footer{margin-top:30px;font-size:.9rem;color:var(--muted)}@media(max-width:500px){main{padding:18px 14px}.edge summary small{margin-left:0}}
</style></head><body><main><nav>${
    config.repositoryUrl
      ? `<a href="${config.repositoryUrl}/tree/${revision}">Git-Stand öffnen ↗</a>`
      : ""
  }<a href="./architecture.json" download>Graph JSON</a></nav><h1>Architektur · ${
    esc(config.name)
  }</h1><p class="muted">Stand <code>${
    revision.slice(0, 7)
  }</code> · automatisch aus den Projektdateien dieses Commits erzeugt.</p>
<div class="metrics"><div class="metric"><strong>${groups.length}</strong>Module</div><div class="metric"><strong>${graph.files.length}</strong>Projektdateien</div><div class="metric"><strong>${graph.edges.length}</strong>statische Referenzen</div><div class="metric"><strong>${topology.cycles.length}</strong>Module in Zyklen</div></div>
<h2>Prüfbefund</h2><p>${
    diagnostics.length
      ? diagnostics.map(esc).join("<br>")
      : "Keine Verstöße im erfassten Graphen."
  }</p><h2>Moduldiagramm</h2><p>Die Pfeile zeigen die statischen Referenzen von abhängigen zu benötigten Modulen. Türkise Knoten sind Leaves. Tippe auf einen Knoten, um zu den Dateien zu springen.</p><div class="diagram">${
    renderModuleSvg(graph, topology)
  }</div><p><a href="./architecture.svg" download>SVG herunterladen</a> · <a href="./modules.puml" download>PlantUML Module</a> · <a href="./files.puml" download>PlantUML Dateien/Klassen</a></p>
<h2>Module und Zuständigkeiten</h2><p>Die Kacheln entsprechen den fachlichen Ordnern. Mitkopieren zeigt die transitive Abhängigkeitsmenge innerhalb dieses Projekts. Externe Bibliotheken und weitere Laufzeitvoraussetzungen bleiben zusätzlich nötig.</p><div class="grid">${cards}</div>
${
    graph.language === "typescript"
      ? `<h2>Symbole und Signaturen</h2><p>${symbols.length} Symbole · ${
        graph.calls?.length ?? 0
      } aufgelöste Aufrufe · ${
        graph.unresolved?.length ?? 0
      } nicht aufgelöste Referenzen</p><ul>${
        symbols.map((n) =>
          `<li>${sourceLink(n.path, n.name)} · ${
            esc(n.kind)
          } · Zeile ${n.line}<br><code>${esc(n.signature)}</code></li>`
        ).join("")
      }</ul><h3>Statisch aufgelöste Aufrufe</h3><ul>${
        (graph.calls ?? []).map((c) =>
          `<li>${esc(c.from)} → ${esc(c.to)} · Zeile ${c.line}</li>`
        ).join("")
      }</ul>`
      : ""
  }
<h2>Abhängigkeiten zwischen Modulen</h2><p>Ein Pfeil A → B bedeutet: Dateien in A verweisen statisch auf Dateien in B. Jeder Eintrag enthält die beobachteten Quell- und Zieldateien.</p>${
    networkRows || "<p>Keine auflösbaren modulübergreifenden Referenzen.</p>"
  }
<footer>${
    graph.language === "typescript"
      ? "Scope: Git-Commit, eingeschränkter TypeScript-/JavaScript-Compiler-Graph. Relative interne Imports und lokale Deno-Aliase aus der eingecheckten Root-Konfiguration. HTML-Referenzen, dynamische Auflösung, externe Bibliotheken und externe Import-Maps bleiben unvollständig. Kein vollständiger Callgraph oder Typecheck."
      : "Scope: Git-Commit, explizit konfigurierte GDScript-, Szenen- und Resource-Ordner. Optional konfigurierte Modulrichtungen werden geprüft. Ein Leaf hat keine erfasste Projektmodul-Abhängigkeit, ist aber keine Garantie für eigenständigen Betrieb. Klassennamen werden lexikalisch abgeglichen; Vererbung und literale res://-Verweise werden aufgelöst. Dies ist kein vollständiger Callgraph: dynamische Lookups, Signale, externe Godot/Add-on-APIs und Laufzeitpfade fehlen. Keine Rohquelltexte, Testlogs oder nicht ausgewählte Projektdateien werden exportiert. Zuständigkeitsbeschreibungen sind redaktionelle Orientierung."
  }</footer></main></body></html>\n`;
}
