import type { compareGitQuality } from "./quality-delta.ts";
import type { Finding } from "./quality.ts";

type Delta = Awaited<ReturnType<typeof compareGitQuality>>;
export const maxDeltaDetails = 20;
export const maxDeltaSummaryBytes = 48 * 1024;

// No raw source, diagnostic messages, arbitrary config names, or exception
// reasons. Paths originate from scoped Git; defend again at the output boundary.
function safe(value: string, max: number): string {
  const clean = value.replace(/[^A-Za-z0-9_./ :()-]/g, "?");
  return clean.length <= max ? clean : clean.slice(0, max - 3) + "...";
}
function location(finding: Finding) {
  const loc = finding.location;
  return "path" in loc
    ? {
      path: safe(loc.path.replace(/[^A-Za-z0-9_./-]/g, "?"), 200),
      ...(loc.line !== undefined ? { line: loc.line } : {}),
      ...(loc.column !== undefined ? { column: loc.column } : {}),
    }
    : { module: safe(loc.module, 64) };
}
function item(finding: Finding) {
  return {
    rule: safe(finding.rule.replace(/[^a-z0-9-]/g, "?"), 80),
    location: location(finding),
  };
}

export function summarizeQualityDelta(delta: Delta, limit = 10) {
  if (!Number.isInteger(limit) || limit < 0 || limit > maxDeltaDetails) {
    throw Error("Detail limit must be 0–20");
  }
  const { added, fixed, existing, unanchored } = delta.observed;
  const snapshot = (side: Delta["base"]) => ({
    revision: side.revision,
    omittedFindings: side.omittedFindings,
    coverage: side.coverage.map((c) => ({
      check: safe(c.check, 120),
      status: c.status,
      scannedFiles: c.scannedFiles,
      applicableFiles: c.applicableFiles,
    })),
  });
  return {
    schemaVersion: 1,
    language: delta.language,
    policyIdentity: delta.policyIdentity,
    status: delta.status,
    interpretation: delta.status === "partial"
      ? "Observed candidates only; incomplete coverage is not a clean verdict."
      : "Observed static findings only; not a semantic correctness verdict.",
    base: snapshot(delta.base),
    head: snapshot(delta.head),
    partialReasons: delta.partialReasons.map((r) => safe(r, 160)),
    observedCounts: {
      new: added.length,
      fixed: fixed.length,
      unchanged: existing.length,
      unanchoredBase: unanchored.base.length,
      unanchoredHead: unanchored.head.length,
    },
    omittedDetails: {
      new: Math.max(0, added.length - limit),
      fixed: Math.max(0, fixed.length - limit),
      unchanged: Math.max(0, existing.length - limit),
    },
    details: {
      new: added.slice(0, limit).map(item),
      fixed: fixed.slice(0, limit).map(item),
      unchanged: existing.slice(0, limit).map(({ base, head }) => ({
        rule: safe(head.rule.replace(/[^a-z0-9-]/g, "?"), 80),
        base: location(base),
        head: location(head),
      })),
    },
  };
}

function markdown(summary: ReturnType<typeof summarizeQualityDelta>): string {
  const inline = (value: string) =>
    String.fromCharCode(96) + value +
    String.fromCharCode(96);
  const at = (loc: ReturnType<typeof location>) =>
    inline(
      "path" in loc
        ? loc.path + (loc.line === undefined ? "" : ":" + loc.line) +
          (loc.column === undefined ? "" : ":" + loc.column)
        : "module:" + loc.module,
    );
  const counts = summary.observedCounts;
  const lines = [
    "# Advisory quality delta",
    "",
    "Base: " + inline(summary.base.revision),
    "Head: " + inline(summary.head.revision),
    "Policy: " + inline(summary.policyIdentity),
    "",
    "**" + summary.status.toUpperCase() + "** — " + summary.interpretation,
    "",
    "Observed: **" + counts.new + " new**, **" + counts.fixed +
    " fixed**, **" + counts.unchanged + " unchanged**.",
    "Unanchored: base " + counts.unanchoredBase + ", head " +
    counts.unanchoredHead + ".",
    "Truncated source reports: base " + summary.base.omittedFindings +
    ", head " + summary.head.omittedFindings + " omitted findings.",
  ];
  if (summary.partialReasons.length) {
    lines.push(
      "",
      "Coverage caveats:",
      ...summary.partialReasons.map((r) => "- " + r),
    );
  }
  for (
    const [label, side] of [["Base", summary.base], [
      "Head",
      summary.head,
    ]] as const
  ) {
    lines.push(
      "",
      label + " coverage:",
      ...side.coverage.map((c) =>
        "- " + c.check + ": " + c.status + " (" + c.scannedFiles + "/" +
        c.applicableFiles + " files)"
      ),
    );
  }
  for (const key of ["new", "fixed"] as const) {
    lines.push(
      "",
      "## Observed " + key,
      ...summary.details[key].map((f) =>
        "- " + inline(f.rule) + " at " + at(f.location)
      ),
      "Omitted details: " + summary.omittedDetails[key] + ".",
    );
  }
  lines.push(
    "",
    "## Observed unchanged",
    ...summary.details.unchanged.map((f) =>
      "- " + inline(f.rule) + " at " + at(f.base) + " → " + at(f.head)
    ),
    "Omitted details: " + summary.omittedDetails.unchanged + ".",
  );
  return lines.join("\n") + "\n";
}

export function formatQualityDelta(
  delta: Delta,
  format: "json" | "markdown",
  limit = 10,
): string {
  const encode = new TextEncoder();
  // Preserve counts/coverage while reducing detail if the output byte budget
  // would otherwise be exceeded. The omitted counts are recomputed each time.
  for (let n = limit; n >= 0; n--) {
    const summary = summarizeQualityDelta(delta, n);
    const output = format === "json"
      ? JSON.stringify(summary, null, 2) + "\n"
      : markdown(summary);
    if (encode.encode(output).length <= maxDeltaSummaryBytes) return output;
  }
  throw Error("Summary metadata exceeds byte budget");
}
