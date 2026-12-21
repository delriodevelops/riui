"use client";
import { parseDiff, summarizeDiff, type DiffLine } from "@/lib/domain/text-diff";

/** Render text values the way the diff expects them, without inventing data. */
export function printableValue(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value) && value.every((item) => typeof item === "string" || typeof item === "number")) {
    return value.join("\n");
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

function marker(kind: DiffLine["kind"]): string {
  return kind === "add" ? "+" : kind === "del" ? "−" : " ";
}

export function DiffCounts({ lines }: { lines: DiffLine[] }) {
  const { added, removed } = summarizeDiff(lines);
  if (!added && !removed) return null;
  return (
    <span className="diff-counts" aria-label={`${added} añadido${added === 1 ? "" : "s"}, ${removed} quitado${removed === 1 ? "" : "s"}`}>
      {added > 0 && <span className="diff-count diff-count--add">+{added}</span>}
      {removed > 0 && <span className="diff-count diff-count--del">−{removed}</span>}
    </span>
  );
}

/** Git-style diff lines: removed lines tinted red, added lines tinted green. */
export function DiffLines({ lines, label }: { lines: DiffLine[]; label: string }) {
  if (!lines.length) return null;
  return (
    <div className="diff" role="group" aria-label={label}>
      {lines.map((line, i) => (
        <div key={i} className={`diff__line diff__line--${line.kind}`}>
          <span className="diff__mark" aria-hidden="true">
            {marker(line.kind)}
          </span>
          <span className="diff__text">{line.text || " "}</span>
        </div>
      ))}
    </div>
  );
}

/** Server-computed prompt diff, parsed into the same red/green lines. */
export function PromptDiff({ diff, label, counts = true }: { diff: string; label: string; counts?: boolean }) {
  const lines = parseDiff(diff);
  if (!lines.length) return null;
  return (
    <div className="diff-wrap">
      {counts && <DiffCounts lines={lines} />}
      <DiffLines lines={lines} label={label} />
    </div>
  );
}
