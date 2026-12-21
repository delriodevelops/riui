import type { Cut, PerformanceDirection, PerformanceTransfer } from "@/lib/domain/types";
import type { PromptContext, RefSlot } from "./context";

const clean = (value: string) => value.trim().replace(/\.$/, "");

function directionLines(direction: PerformanceDirection, label?: string): string[] {
  const prefix = label ? `${label}: ` : "";
  const out: string[] = [];
  if (direction.style?.trim()) out.push(`${prefix}Performance style: ${clean(direction.style)}.`);
  if (direction.entryPose?.trim()) out.push(`${prefix}Entry pose: ${clean(direction.entryPose)}.`);
  if (direction.exitPose?.trim()) out.push(`${prefix}Exit pose: ${clean(direction.exitPose)}.`);
  const beats = [...(direction.beats ?? [])].sort((a, b) => a.atS - b.atS);
  beats.forEach((beat, index) => {
    const next = beats[index + 1]?.atS;
    const span = next !== undefined ? `${beat.atS.toFixed(1)}–${next.toFixed(1)} s` : `from ${beat.atS.toFixed(1)} s`;
    const parts = [clean(beat.action)];
    if (beat.gesture?.trim()) parts.push(`Gesture: ${clean(beat.gesture)}`);
    if (beat.gaze?.trim()) parts.push(`Gaze: ${clean(beat.gaze)}`);
    if (beat.expression?.trim()) parts.push(`Expression: ${clean(beat.expression)}`);
    out.push(`${prefix}${span}: ${parts.join(". ")}.`);
  });
  return out;
}

function transferLine(transfer: PerformanceTransfer | undefined, tag: string | undefined): string[] {
  if (!transfer || !tag) return [];
  const govern = transfer.govern === "motion+expression" ? "motion and facial expression" :
    transfer.govern === "expression" ? "facial expression" : "body motion and timing";
  const preserve = transfer.preserveIdentity
    ? " Never use it for face, hair, identity or wardrobe; those come only from the character references."
    : " It does not replace the character references for identity or wardrobe.";
  return [`Performance reference ${tag}: it governs ${govern} only.${preserve}`];
}

/** Advanced performance direction for video compilers; empty unless the shot declares it. */
export function performanceLines(ctx: Pick<PromptContext, "shot" | "performanceVideoTag">, _refs?: RefSlot[]): string {
  const direction = ctx.shot.performance;
  const lines = direction ? directionLines(direction) : [];
  lines.push(...transferLine(direction?.transfer, ctx.performanceVideoTag));
  const cuts = ctx.shot.cuts ?? [];
  if (cuts.some((cut) => cut.performance)) {
    cuts.forEach((cut, index) => {
      if (cut.performance) lines.push(...directionLines(cut.performance as PerformanceDirection, `Shot ${index + 1}`));
    });
  }
  if (direction?.transfer && !ctx.performanceVideoTag) {
    lines.push("Performance reference requested but not attached: the model has no free video reference slot. Do not imitate an unseen clip.");
  }
  return lines.length ? `PERFORMANCE — explicit direction, play it in real time: ${lines.join(" ")}` : "";
}

/** Per-cut performance directions are also available to a plain-cut consumer. */
export function cutPerformance(cut: Cut): PerformanceDirection | undefined {
  return cut.performance;
}
