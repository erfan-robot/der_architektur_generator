import type { QualityReport } from "./quality.ts";
import { writeCheckedArtifacts } from "./output.ts";
const esc = (x: unknown) =>
  String(x).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(
    ">",
    "&gt;",
  ).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const labels = {
  lint: "Lint",
  complexity: "Komplexität",
  structure: "Architektur",
};
const status = {
  complete: "Erfasst",
  partial: "Teilweise",
  "not-supported": "Nicht unterstützt",
};
export const qualityNames = ["quality.html", "quality.json"] as const;
export const qualityMarker = ".quality-output.json";
export function renderQuality(r: QualityReport, repo?: string) {
  const findings = r.findings.map((f) => {
    const where = "path" in f.location
      ? `${f.location.path}${
        f.location.line === undefined ? "" : ":" + f.location.line
      }${f.location.column === undefined ? "" : ":" + f.location.column}`
      : `Modul ${f.location.module}`;
    const href = repo && "path" in f.location
      ? `${repo}/blob/${r.revision}/${
        f.location.path.split("/").map(encodeURIComponent).join("/")
      }${f.location.line === undefined ? "" : "#L" + f.location.line}`
      : undefined;
    const rule = f.category === "lint" && f.rule !== "lint-scan-incomplete"
      ? `<a href="https://docs.deno.com/lint/rules/${
        encodeURIComponent(f.rule)
      }/">${esc(f.rule)}</a>`
      : esc(f.rule);
    return `<tr data-category="${esc(f.category)}"><td>${
      esc(labels[f.category])
    }</td><td>${rule}</td><td>${
      href ? `<a href="${esc(href)}">${esc(where)}</a>` : esc(where)
    }</td><td>${
      f.value === undefined
        ? "–"
        : `${esc(f.value)} <small>Grenze ${esc(f.limit)}</small>`
    }</td></tr>`;
  }).join("");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${
    esc(r.project)
  } · Codequalität</title><style>
 :root{color-scheme:dark;--bg:#101926;--panel:#1a293b;--line:#3a5069;--text:#e5edf8;--muted:#a9bad0;--accent:#50d9cf}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:28px 20px 56px}a{color:var(--accent);overflow-wrap:anywhere}h1{font-size:clamp(2rem,4vw,3rem);margin:.6em 0 .2em}h2{margin-top:1.6em}.muted,small{color:var(--muted)}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:20px 0}.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:14px}.card strong{display:block;font-size:1.8rem}.notice{border-left:4px solid #f2ad68;padding:10px 14px;background:#302a2b}.scroll{overflow:auto;border:1px solid var(--line);border-radius:10px}table{width:100%;border-collapse:collapse;min-width:540px;background:var(--panel)}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}th{background:#233b53}td small{display:block}.coverage-table th:nth-child(1){min-width:195px}.coverage-table th:nth-child(2){min-width:115px}.coverage-table th:nth-child(3){min-width:88px;white-space:nowrap}.coverage-table td:nth-child(2),.coverage-table td:nth-child(3){white-space:nowrap}label{display:flex;gap:12px;align-items:center;margin:10px 0}select{font:inherit;background:#24364e;color:var(--text);border:1px solid #526b87;padding:6px;border-radius:6px}.partial,.not-supported{color:#f2ad68}.complete{color:var(--accent)}[hidden]{display:none!important}.zero{color:var(--muted)}@media(max-width:500px){main{padding:18px 14px}.cards{grid-template-columns:repeat(2,minmax(0,1fr))}}
 </style></head><body><main><nav><a href="#findings-heading">Zu Befunden ↓</a> · <a href="#coverage-heading">Abdeckung</a> · <a href="./quality.json" download>JSON herunterladen</a></nav><h1>Codequalität</h1><p>${
    esc(r.project)
  } · ${esc(r.language)} · <code>${
    esc(r.revision.slice(0, 12))
  }</code></p><p class="notice">Orientierung, kein Qualitätsscore und keine automatische PR-Sperre. Befunde sind Prüfkandidaten, keine bestätigten Fehler. Dynamische Abhängigkeiten und nicht unterstützte Analysen bleiben offen.</p><div class="cards"><section class="card"><strong>${r.files}</strong>Projektdateien</section><section class="card"><strong>${r.counts.lint}</strong>Lint-Hinweise</section><section class="card"><strong>${r.counts.complexity}</strong>Größen-/Komplexitäts-Hotspots</section><section class="card"><strong>${r.counts.structure}</strong>Struktur-Hinweise</section></div><h2 id="coverage-heading">Abdeckung</h2><p>${r.functionsExamined} Funktionen untersucht. 0 Befunde bedeutet nicht automatisch fehlerfreien Code.</p><div class="scroll"><table class="coverage-table"><thead><tr><th>Analyse</th><th>Status</th><th>Dateien</th><th>Grenzen</th></tr></thead><tbody>${
    r.coverage.map((c) =>
      `<tr><td>${esc(c.check)}</td><td class="${esc(c.status)}">${
        esc(status[c.status])
      }</td><td>${c.scannedFiles}/${c.applicableFiles}</td><td>${
        esc(c.note)
      }</td></tr>`
    ).join("")
  }</tbody></table></div>
 <h2>Modulkopplung</h2><p>Gezählt werden eindeutige direkte statische Modulabhängigkeiten. Hohe Kopplung kann beabsichtigt sein.</p><div class="scroll"><table><thead><tr><th>Modul</th><th>Dateien</th><th>Nutzer</th><th>Benötigt</th><th>Zyklus</th></tr></thead><tbody>${
    r.modules.map((m) =>
      `<tr><td>${
        esc(m.module)
      }</td><td>${m.files}</td><td>${m.incoming}</td><td>${m.outgoing}</td><td>${
        m.cyclic ? "Ja" : "Nein"
      }</td></tr>`
    ).join("")
  }</tbody></table></div><h2 id="findings-heading">Befunde</h2><p>Dateispanne &gt; ${r.limits.fileSpan} Zeilen, Funktionsspanne &gt; ${r.limits.functionSpan} Zeilen oder geschätzte Verzweigungen &gt; ${r.limits.branchEstimate}; Modul-Fan-out ab ${r.limits.moduleFanOut}. ${
    r.omittedFindings
      ? `${r.omittedFindings} weitere Befunde außerhalb des Berichtslimits.`
      : ""
  }</p><label id="filterLabel" hidden>Kategorie <select id="filter"><option value="">Alle</option><option value="lint">Lint</option><option value="complexity">Komplexität</option><option value="structure">Architektur</option></select><output id="count" aria-live="polite"></output></label><div class="scroll"><table><thead><tr><th>Kategorie</th><th>Regel</th><th>Stelle</th><th>Messwert</th></tr></thead><tbody id="findings">${
    findings ||
    '<tr><td colspan="4" class="zero">Keine Befunde in der tatsächlich erfassten Analyse.</td></tr>'
  }</tbody></table></div><p class="muted">Keine Quellcode-Snippets, keine automatischen Änderungen. Für endgültige Entscheidungen die betroffene Stelle und Tests prüfen.</p></main><script>(()=>{const sel=document.getElementById('filter'),rows=[...document.querySelectorAll('#findings [data-category]')],count=document.getElementById('count');document.getElementById('filterLabel').hidden=false;function apply(){let n=0;for(const row of rows){row.hidden=!!sel.value&&row.dataset.category!==sel.value;if(!row.hidden)n++;}count.textContent=n+' sichtbar';}sel.addEventListener('change',apply);apply();})();</script></body></html>\n`;
}
export async function writeQualityReport(
  out: string,
  report: QualityReport,
  repo?: string,
) {
  await writeCheckedArtifacts(
    out,
    {
      "quality.html": renderQuality(report, repo),
      "quality.json": JSON.stringify(report, null, 2) + "\n",
    },
    qualityNames,
    qualityMarker,
  );
}
