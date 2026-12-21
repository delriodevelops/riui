/**
 * Small deterministic line diff for presenting changes in the interface.
 * The server keeps its own bounded prompt diff; this module parses that format
 * and computes the same kind of view for arbitrary before/after values.
 */

export type DiffKind = "ctx" | "add" | "del";

export interface DiffLine {
  kind: DiffKind;
  text: string;
}

export interface DiffCounts {
  added: number;
  removed: number;
}

const DEFAULT_MAX_LINE = 240;
const DEFAULT_MAX_LINES = 48;
const LCS_CELL_LIMIT = 200_000;
const LARGE_SIDE_LIMIT = 120;

function clip(text: string, maxLine: number): string {
  return text.length > maxLine ? `${text.slice(0, maxLine)}…` : text;
}

/** Parse the server's bounded diff format ("  ", "- ", "+ " prefixes). */
export function parseDiff(diff: string): DiffLine[] {
  if (!diff) return [];
  return diff.split("\n").map((raw): DiffLine => {
    if (raw.startsWith("- ")) return { kind: "del", text: raw.slice(2) };
    if (raw.startsWith("+ ")) return { kind: "add", text: raw.slice(2) };
    if (raw.startsWith("  ")) return { kind: "ctx", text: raw.slice(2) };
    // Unknown prefix: keep the line as context instead of dropping information.
    return { kind: "ctx", text: raw };
  });
}

export function summarizeDiff(lines: DiffLine[]): DiffCounts {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === "add") added++;
    else if (line.kind === "del") removed++;
  }
  return { added, removed };
}

function lcsOps(a: string[], b: string[], maxLine: number): DiffLine[] {
  const n = a.length;
  const m = b.length;
  if (n * m > LCS_CELL_LIMIT) {
    return [
      ...a.map((text): DiffLine => ({ kind: "del", text: clip(text, maxLine) })),
      ...b.map((text): DiffLine => ({ kind: "add", text: clip(text, maxLine) })),
    ];
  }
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ kind: "ctx", text: clip(a[i], maxLine) });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: "del", text: clip(a[i], maxLine) });
      i++;
    } else {
      ops.push({ kind: "add", text: clip(b[j], maxLine) });
      j++;
    }
  }
  while (i < n) ops.push({ kind: "del", text: clip(a[i++], maxLine) });
  while (j < m) ops.push({ kind: "add", text: clip(b[j++], maxLine) });
  return ops;
}

/** Bounded unified line diff: unchanged context, removed lines (-), added lines (+). */
export function diffText(
  before: string,
  after: string,
  limits: { maxLine?: number; maxLines?: number } = {},
): DiffLine[] {
  const maxLine = limits.maxLine ?? DEFAULT_MAX_LINE;
  const maxLines = Math.max(4, limits.maxLines ?? DEFAULT_MAX_LINES);
  if (before === after) {
    return before
      .split("\n")
      .slice(0, maxLines)
      .map((text): DiffLine => ({ kind: "ctx", text: clip(text, maxLine) }));
  }
  if (before === "") {
    return after
      .split("\n")
      .slice(0, maxLines)
      .map((text): DiffLine => ({ kind: "add", text: clip(text, maxLine) }));
  }
  if (after === "") {
    return before
      .split("\n")
      .slice(0, maxLines)
      .map((text): DiffLine => ({ kind: "del", text: clip(text, maxLine) }));
  }

  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const out: DiffLine[] = [];
  if (start > 0) {
    out.push({
      kind: "ctx",
      text: `… ${start} línea${start === 1 ? "" : "s"} igual${start === 1 ? "" : "es"} al inicio`,
    });
  }

  const aMid = a.slice(start, endA + 1);
  const bMid = b.slice(start, endB + 1);
  if (aMid.length > LARGE_SIDE_LIMIT || bMid.length > LARGE_SIDE_LIMIT) {
    const sideCap = 24;
    const aShown = aMid.slice(0, sideCap);
    const bShown = bMid.slice(0, sideCap);
    out.push(...aShown.map((text): DiffLine => ({ kind: "del", text: clip(text, maxLine) })));
    if (aMid.length > aShown.length) out.push({ kind: "ctx", text: `… ${aMid.length - aShown.length} líneas quitadas más` });
    out.push(...bShown.map((text): DiffLine => ({ kind: "add", text: clip(text, maxLine) })));
    if (bMid.length > bShown.length) out.push({ kind: "ctx", text: `… ${bMid.length - bShown.length} líneas añadidas más` });
  } else {
    out.push(...lcsOps(aMid, bMid, maxLine));
  }

  const suffix = a.length - 1 - endA;
  if (suffix > 0) {
    out.push({
      kind: "ctx",
      text: `… ${suffix} línea${suffix === 1 ? "" : "s"} igual${suffix === 1 ? "" : "es"} al final`,
    });
  }

  if (out.length > maxLines) {
    const kept = out.slice(0, maxLines - 1);
    kept.push({ kind: "ctx", text: `… ${out.length - kept.length} líneas más` });
    return kept;
  }
  return out;
}

/** Text form for a single-sided change (added / removed values). */
export function singleSideText(value: string, kind: "add" | "del"): DiffLine[] {
  return value.split("\n").map((line): DiffLine => ({ kind, text: line }));
}
