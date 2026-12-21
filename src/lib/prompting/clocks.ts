import { clockPromptLine, isClockAsset } from "@/lib/domain/clocks";
import type { Asset } from "@/lib/domain/types";
import type { PromptContext } from "./context";

const CLOCK_MENTION = /\b(?:clocks?|reloj(?:es)?)\b/i;

/** Clock assets of the project (each one has one fixed time). */
export function projectClocks(ctx: PromptContext): Asset[] {
  return ctx.project.assetIds
    .map((id) => ctx.assets[id])
    .filter((asset): asset is Asset => !!asset && isClockAsset(asset));
}

function locationClockText(ctx: PromptContext): string {
  return [
    ctx.project.bible.look,
    ctx.project.bible.geography,
    ...ctx.shot.assetIds
      .map((id) => ctx.assets[id])
      .filter((asset): asset is Asset => asset?.kind === "location")
      .flatMap((asset) => [asset.description, ...asset.locks]),
  ].filter(Boolean).join(" ");
}

/**
 * Critical clock lines for a shot: a clock linked to the shot, or any project
 * clock when the place/shot text mentions a clock (e.g. a station clock that is
 * part of the location architecture even if the prop is not linked).
 */
export function clockRules(ctx: PromptContext): string[] {
  const clocks = projectClocks(ctx);
  if (!clocks.length) return [];
  const linked = new Set(ctx.shot.assetIds);
  const mentioned = CLOCK_MENTION.test([locationClockText(ctx), ctx.shot.description, ctx.shot.action, ctx.shot.notes].join(" "));
  const chosen = linked.size ? clocks.filter((clock) => linked.has(clock.id)) : [];
  if (!chosen.length && mentioned) chosen.push(clocks[0]);
  // Duplicate clock assets in legacy projects often share the same handle and time: one line is enough.
  return [...new Set(chosen.map((clock) => clockPromptLine(clock)).filter((line): line is string => !!line))];
}

/** Clock line for an empty set/plate: only when the place itself names a clock. */
export function placeClockRules(ctx: PromptContext): string[] {
  if (!CLOCK_MENTION.test(locationClockText(ctx))) return [];
  const clocks = projectClocks(ctx);
  if (!clocks.length) return [];
  const linked = new Set(ctx.shot.assetIds);
  const chosen = clocks.filter((clock) => linked.has(clock.id));
  return (chosen.length ? chosen : clocks.slice(0, 1))
    .map((clock) => clockPromptLine(clock))
    .filter((line): line is string => !!line);
}

/** Clock line for a location plate compiled from the library (no PromptContext). */
export function placeClockLine(text: string, others: Asset[]): string {
  if (!CLOCK_MENTION.test(text)) return "";
  const clock = others.find((asset) => isClockAsset(asset) && clockPromptLine(asset));
  return clock ? clockPromptLine(clock) ?? "" : "";
}
