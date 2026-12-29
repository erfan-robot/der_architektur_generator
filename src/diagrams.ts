// SVG and PlantUML are alternate projections of the same graph.
// No Java, remote service, package or model is used to generate them.
import type { Graph, moduleTopology } from "./graph.ts";
type Topology = ReturnType<typeof moduleTopology>;

const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const xml = (s: string | number) =>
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
// Restrict labels to a literal subset. No directives or line injection.
const umlLabel = (s: string) => s.replace(/[^A-Za-z0-9_./ -]/g, " ");
const aliases = (names: string[], prefix: string) =>
  new Map([...names].sort(order).map((name, i) => [name, prefix + i]));
const edgeCounts = (graph: Graph) => {
  const owner = new Map(graph.files.map((f) => [f.path, f.module]));
  const count = new Map<string, number>();
  for (const e of graph.edges) {
    const from = owner.get(e.from), to = owner.get(e.to);
    if (!from || !to || from === to) continue;
    const k = from + "\0" + to;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return count;
};

// A deterministic condensation of mutually reachable modules. Only the
// visual layout uses these components; no extra edges or model data are written.
type Component = { name: string; members: string[]; dependencies: string[] };
type Position = { x: number; y: number; rank: number; component: string };
const BOX_W = 226, BOX_H = 100, X_GAP = 150, Y_GAP = 22;
type Layout = {
  width: number;
  height: number;
  ranks: Component[][];
  nodes: Map<string, Position>;
  clusters: {
    name: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }[];
  topLane: number;
  bottomLane: number;
};
function components(topology: Topology): Component[] {
  const owner = new Map<string, string>(), result: Component[] = [];
  for (const m of topology.groups) {
    if (owner.has(m)) continue;
    const members = [
      m,
      ...topology.closure[m].filter((n) => topology.closure[n].includes(m)),
    ].sort(order);
    const name = members[0];
    members.forEach((n) => owner.set(n, name));
    result.push({ name, members, dependencies: [] });
  }
  for (const c of result) {
    c.dependencies = [
      ...new Set(
        c.members.flatMap((m) => topology.direct[m].map((n) => owner.get(n)!))
          .filter((n) => n !== c.name),
      ),
    ].sort(order);
  }
  return result;
}
const blockHeight = (c: Component) =>
  c.members.length * BOX_H + (c.members.length - 1) * Y_GAP +
  (c.members.length > 1 ? 46 : 0);

function layoutModules(topology: Topology): Layout {
  const groups = components(topology),
    byName = new Map(groups.map((c) => [c.name, c]));
  const depth = new Map<string, number>();
  function visit(m: string): number {
    if (depth.has(m)) return depth.get(m)!;
    const d = Math.max(
      0,
      ...byName.get(m)!.dependencies.map((n) => visit(n) + 1),
    );
    depth.set(m, d);
    return d;
  }
  for (const c of groups) visit(c.name);
  const maxDepth = Math.max(0, ...depth.values());
  const ranks = Array.from(
    { length: maxDepth + 1 },
    (_, r) =>
      groups.filter((c) => maxDepth - depth.get(c.name)! === r).sort((a, b) =>
        order(a.name, b.name)
      ),
  );
  const compRank = new Map(
    ranks.flatMap((row, i) => row.map((c) => [c.name, i] as const)),
  );
  const moduleComp = new Map(
    groups.flatMap((c) => c.members.map((m) => [m, c.name] as const)),
  );
  const edges = topology.groups.flatMap((from) =>
    topology.direct[from].map((to) => ({ from, to }))
  );
  const longCount =
    edges.filter(({ from, to }) =>
      compRank.get(moduleComp.get(to)!)! -
          compRank.get(moduleComp.get(from)!)! > 1
    ).length;
  // Bounded outer lanes, separate top/bottom; never route through a module.
  const laneCount = Math.min(20, Math.ceil(longCount / 2));
  const topLane = 58 + laneCount * 14, blockGap = 34;
  const rowHeights = ranks.map((row) =>
    row.reduce((n, c) => n + blockHeight(c), 0) +
    Math.max(0, row.length - 1) * blockGap
  );
  const bodyHeight = Math.max(BOX_H, ...rowHeights);
  const width = Math.max(
    760,
    92 + ranks.length * BOX_W + (ranks.length - 1) * X_GAP,
  );
  const startX = (width - (ranks.length * BOX_W + (ranks.length - 1) * X_GAP)) /
    2;
  const bottomLane = topLane + bodyHeight + 24;
  const height = bottomLane + laneCount * 14 + 66;
  const nodes = new Map<string, Position>(), clusters: Layout["clusters"] = [];
  ranks.forEach((row, rank) => {
    const x = startX + rank * (BOX_W + X_GAP);
    let y = topLane + (bodyHeight - rowHeights[rank]) / 2;
    for (const c of row) {
      const cycle = c.members.length > 1;
      if (cycle) {
        clusters.push({
          name: c.name,
          x: x - 13,
          y: y - 8,
          width: BOX_W + 26,
          height: blockHeight(c) + 8,
        });
      }
      c.members.forEach((m, k) =>
        nodes.set(m, {
          x,
          y: y + (cycle ? 36 : 0) + k * (BOX_H + Y_GAP),
          rank,
          component: c.name,
        })
      );
      y += blockHeight(c) + blockGap;
    }
  });
  return { width, height, ranks, nodes, clusters, topLane, bottomLane };
}

function lineLabels(name: string): string[] {
  // Module identifiers are at most 64 ASCII characters; retain the full name
  // (three lines, including a fixed worst-case monospace text width).
  const lines: string[] = [];
  for (let i = 0; i < name.length; i += 22) lines.push(name.slice(i, i + 22));
  return lines;
}
const portY = (p: Position, idx: number, count: number) =>
  p.y + 20 + (BOX_H - 40) * (idx + 1) / (count + 1);
const round = (v: number) => Math.round(v * 100) / 100;

export function renderModuleSvg(
  graph: Graph,
  topology: Topology,
  clickable = true,
): string {
  const title =
    '<title id="moduleGraphTitle">Statische Modulabhängigkeiten</title>';
  if (topology.groups.length === 0 || topology.groups.length > 50) {
    const reason = topology.groups.length === 0
      ? "Keine Module in der gewählten Projektsicht."
      : "Über 50 Module – vollständige Detailansicht und PlantUML verwenden.";
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 95" role="img" aria-labelledby="moduleGraphTitle">' +
      title +
      '<rect width="760" height="95" rx="14" fill="#172439"/><text x="25" y="52" fill="#e5edf8" font-size="16">' +
      xml(reason) + "</text></svg>\n";
  }
  const l = layoutModules(topology),
    { width, height, nodes } = l,
    counts = edgeCounts(graph);
  const edges = topology.groups.flatMap((from) =>
    topology.direct[from].map((to) => ({ from, to }))
  );
  const incoming = new Map(
    topology.groups.map((g) => [
      g,
      edges.filter((e) => e.to === g).map((e) => e.from).sort((a, b) =>
        nodes.get(a)!.y - nodes.get(b)!.y || order(a, b)
      ),
    ]),
  );
  const outgoing = new Map(
    topology.groups.map((g) => [
      g,
      [...topology.direct[g]].sort((a, b) =>
        nodes.get(a)!.y - nodes.get(b)!.y || order(a, b)
      ),
    ]),
  );
  let longLane = 0;
  const intraLanes = new Map<string, number>();
  const paths = edges.map(({ from, to }) => {
    const f = nodes.get(from)!, t = nodes.get(to)!;
    const cycle = f.component === t.component;
    const sy = round(
      portY(f, outgoing.get(from)!.indexOf(to), outgoing.get(from)!.length),
    );
    const ty = round(
      portY(t, incoming.get(to)!.indexOf(from), incoming.get(to)!.length),
    );
    const sx = round(f.x + BOX_W), tx = round(t.x);
    let d: string, lx: number, ly: number;
    if (cycle) {
      const idx = intraLanes.get(f.component) ?? 0;
      intraLanes.set(f.component, idx + 1);
      const lane = sx + 23 + (idx % 12) * 5;
      d = "M " + sx + " " + sy + " H " + lane + " V " + ty + " H " +
        (tx + BOX_W + 3);
      lx = lane + 8;
      ly = (sy + ty) / 2;
    } else if (t.rank === f.rank + 1) {
      const mid = (sx + tx) / 2;
      d = "M " + sx + " " + sy + " C " + mid + " " + sy + " " + mid + " " + ty +
        " " + (tx - 3) + " " + ty;
      lx = mid;
      ly = (sy + ty) / 2 - 8;
    } else {
      const idx = longLane++,
        above = idx % 2 === 0,
        offset = (Math.floor(idx / 2) % 20) * 14;
      const lane = above ? l.topLane - 22 - offset : l.bottomLane + offset;
      const exit = sx + 25 + (idx % 8) * 5, enter = tx - 25 - (idx % 8) * 5;
      d = "M " + sx + " " + sy + " H " + exit + " V " + lane + " H " + enter +
        " V " + ty + " H " + (tx - 3);
      lx = (exit + enter) / 2;
      ly = lane - 7;
    }
    const n = counts.get(from + "\0" + to) ?? 0,
      stroke = cycle ? "#f2ad68" : "#83a9cb";
    const text = edges.length <= 18
      ? '<text x="' + round(lx) + '" y="' + round(ly) +
        '" font-size="11" fill="' + stroke +
        '" text-anchor="middle" paint-order="stroke" stroke="#111e30" stroke-width="4" stroke-linejoin="round">' +
        n + "</text>"
      : "";
    return '<g data-edge="' + xml(from + "->" + to) + '" data-from="' +
      xml(from) + '" data-to="' + xml(to) + '" data-refs="' + n + '"><title>' +
      xml(from + " → " + to + " · " + n + " Referenzen") + "</title>" +
      '<path d="' + d + '" stroke="' + stroke + '" stroke-width="' +
      round(1.7 + Math.min(1.4, Math.log2(Math.max(1, n)) * .25)) +
      '" fill="none" stroke-linejoin="round" marker-end="url(#' +
      (cycle ? "cycleArrow" : "moduleArrow") + ')"/>' + text + "</g>";
  }).join("");
  const clusters = l.clusters.map((c) =>
    '<g aria-label="Zyklusgruppe ' + xml(c.name) + '"><rect x="' + round(c.x) +
    '" y="' + round(c.y) + '" width="' + c.width + '" height="' + c.height +
    '" rx="15" fill="#2b2830" stroke="#b37c4a" stroke-dasharray="6 4"/><text x="' +
    round(c.x + 12) + '" y="' + round(c.y + 25) +
    '" font-size="12" font-weight="650" fill="#f2ad68">ZYKLUSGRUPPE</text></g>'
  ).join("");
  const headers = l.ranks.map((rank, i) => {
    const first = rank[0]?.members[0],
      x = first ? nodes.get(first)!.x + BOX_W / 2 : width / 2;
    return '<text x="' + round(x) +
      '" y="30" text-anchor="middle" fill="#a9bad0" font-size="13" font-weight="600">' +
      (i === l.ranks.length - 1
        ? rank.every((c) =>
            c.members.every((m) => topology.direct[m].length === 0)
          )
          ? "Basis / Leaves"
          : "Basis / Endgruppen"
        : "Ebene " + (i + 1)) +
      "</text>";
  }).join("");
  const content = topology.groups.map((m) => {
    const p = nodes.get(m)!,
      cycle = topology.cycles.includes(m),
      leaf = topology.direct[m].length === 0;
    const count = graph.files.filter((f) => f.module === m).length;
    const fileLabel = count === 1 ? " Datei" : " Dateien";
    const lines = lineLabels(m),
      start = lines.length === 1 ? 35 : lines.length === 2 ? 27 : 20;
    const labels = lines.map((line, i) =>
      '<text x="' + BOX_W / 2 + '" y="' + (start + 18 * i) +
      '" text-anchor="middle" font-family="ui-monospace,monospace" font-size="15" font-weight="600" fill="#f3f8ff">' +
      xml(line) + "</text>"
    ).join("");
    const g = '<g data-module="' + xml(m) + '" data-kind="' +
      (cycle ? "cycle" : leaf ? "leaf" : "module") + '" transform="translate(' +
      round(p.x) + " " + round(p.y) + ')"><title>' + xml(m) + " · " + count +
      fileLabel + '</title><rect width="' + BOX_W + '" height="' + BOX_H +
      '" rx="12" fill="' + (leaf ? "#153e40" : cycle ? "#392d2c" : "#263e58") +
      '" stroke="' + (leaf ? "#50d9cf" : cycle ? "#f2ad68" : "#7998b9") +
      '" stroke-width="1.5"/>' + labels + '<text x="' + BOX_W / 2 +
      '" y="80" text-anchor="middle" fill="#b9d1df" font-size="12">' + count +
      fileLabel + (leaf
        ? " · Leaf"
        : cycle
        ? " · Zyklus"
        : " · " + topology.direct[m].length + " Abh.") +
      "</text></g>";
    return clickable
      ? '<a href="#module-' + xml(m) + '" aria-label="' +
        xml(m + " Details anzeigen") + '">' + g + "</a>"
      : g;
  }).join("");
  const marker = (id: string, color: string) =>
    '<marker id="' + id +
    '" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="strokeWidth"><path d="M0 0 L7 3.5 L0 7 Z" fill="' +
    color + '"/></marker>';
  const legend = '<g font-size="12" fill="#b9d1df"><text x="28" y="' +
    (height - 25) +
    '">→ Abhängigkeit (Nutzer → benötigtes Modul) · Zahl = statische Referenzen</text><text x="' +
    (width - 28) + '" y="' + (height - 25) +
    '" text-anchor="end" fill="#50d9cf">Leaf</text></g>';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + " " +
    height +
    '" role="img" aria-labelledby="moduleGraphTitle" font-family="system-ui,sans-serif">' +
    title +
    "<defs>" + marker("moduleArrow", "#83a9cb") +
    marker("cycleArrow", "#f2ad68") + '</defs><rect width="' + width +
    '" height="' + height + '" rx="14" fill="#111e30"/>' + headers + clusters +
    paths + content + legend + "</svg>\n";
}

export function renderModulePuml(
  graph: Graph,
  topology: Topology,
  revision: string,
): string {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("Invalid revision");
  const names = [...topology.groups].sort(order),
    a = aliases(names, "M"),
    counts = edgeCounts(graph);
  const lines = [
    "@startuml",
    "' Generated static module references from " + revision,
    "skinparam componentStyle rectangle",
    "top to bottom direction",
  ];
  for (const name of names) {
    lines.push('component "' + umlLabel(name) + '" as ' + a.get(name));
  }
  for (const from of names) {
    for (const to of [...topology.direct[from]].sort(order)) {
      lines.push(
        a.get(from) + " --> " + a.get(to) + " : " +
          counts.get(from + "\0" + to) + " refs",
      );
    }
  }
  lines.push("@enduml", "");
  return lines.join("\n");
}

export function renderFilePuml(graph: Graph, revision: string): string {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("Invalid revision");
  const files = [...graph.files].sort((a, b) => order(a.path, b.path)),
    a = aliases(files.map((f) => f.path), "F");
  const groups = [...new Set(files.map((f) => f.module))].sort(order);
  const lines = [
    "@startuml",
    "' Generated static file/class references from " + revision,
    "hide empty members",
    "skinparam packageStyle rectangle",
  ];
  for (const m of groups) {
    lines.push('package "' + umlLabel(m) + '" {');
    for (const f of files.filter((f) => f.module === m)) {
      const kind = f.path.endsWith(".gd")
        ? "GDScript"
        : f.path.endsWith(".tscn")
        ? "Scene"
        : /\.(?:ts|tsx|mts|cts)$/.test(f.path)
        ? "TypeScript"
        : "Resource";
      const label = umlLabel(f.className ?? f.path.split("/").at(-1)!);
      lines.push(
        '  class "' + label + "\\n" + umlLabel(f.path) + '" as ' +
          a.get(f.path) + " <<" + kind + ">>",
      );
    }
    lines.push("}");
  }
  for (
    const e of [...graph.edges].sort((a, b) =>
      order(a.from, b.from) || order(a.to, b.to) || order(a.kind, b.kind)
    )
  ) {
    if (!a.has(e.from) || !a.has(e.to)) continue;
    const arrow = e.kind === "extends"
      ? " --|> "
      : e.kind === "symbol"
      ? " ..> "
      : " --> ";
    lines.push(a.get(e.from) + arrow + a.get(e.to) + " : " + e.kind);
  }
  lines.push("@enduml", "");
  return lines.join("\n");
}
