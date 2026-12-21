import type { Asset } from "./types";

/**
 * Every clock prop keeps ONE fixed time across all shots, plates and clips.
 * A clock face is a continuity fact like a wardrobe or a landmark: if the model
 * invents the hands in every prompt, the hour drifts from shot to shot.
 */
export const DEFAULT_CLOCK_TIME = "five minutes to seven";

const CLOCK_WORD = /\b(?:clocks?|reloj(?:es)?|wristwatches?|pocket\s+watch(?:es)?|wall\s+clock(?:s)?|station\s+clock(?:s)?|watch|watches|timepiece)\b/i;
const CLOCK_IN_DESCRIPTION = /\b(?:clock|reloj(?:es)?)\b/i;

/** Whether a prop is a clock whose faces/hands must show the same time in every prompt. */
export function isClockAsset(asset: Pick<Asset, "kind" | "name" | "slug" | "handle" | "description" | "tags">): boolean {
  if (asset.kind !== "prop") return false;
  const head = `${asset.name} ${asset.handle} ${asset.slug} ${(asset.tags ?? []).join(" ")}`;
  return CLOCK_WORD.test(head) || CLOCK_IN_DESCRIPTION.test(asset.description ?? "");
}

const normalizeClockTime = (value: string) => value.trim().replace(/\.$/, "").replace(/^(?:at|a\s+las?)\s+/i, "").trim();

/** Read a time written inside a continuity lock ("The hands stay at five minutes to seven"). */
export function clockTimeFromLock(lock: string): string | null {
  const clean = lock.trim().replace(/\.$/, "");
  const patterns = [
    /(?:hands?|agujas?|manecillas?)\b.*?\b(?:at|a\s+las?|marcan?|señalan?)\s+(.{2,60})$/i,
    /(?:hands?|agujas?|manecillas?)\b.*?\b(?:show(?:s|ing)?|read(?:s|ing)?|point(?:s|ing)?)\s+(?:to\s+)?(.{2,60})$/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(clean);
    if (match?.[1]) return normalizeClockTime(match[1]);
  }
  return null;
}

/** The fixed time of a clock asset: explicit field, then lock, then the default. */
export function clockTimeOf(asset: Asset): string | null {
  if (!isClockAsset(asset)) return null;
  const explicit = asset.clockTime?.trim();
  if (explicit) return normalizeClockTime(explicit) || DEFAULT_CLOCK_TIME;
  for (const lock of asset.locks ?? []) {
    const fromLock = clockTimeFromLock(lock);
    if (fromLock) return fromLock;
  }
  return DEFAULT_CLOCK_TIME;
}

/** Critical line injected into every prompt where the clock face can appear. */
export function clockPromptLine(asset: Asset): string | null {
  const time = clockTimeOf(asset);
  if (!time) return null;
  const name = asset.handle?.trim() || "the clock";
  return `THE CLOCK — CRITICAL: every face of ${name} shows the exact time ${time} in every shot, every cut and every frame; the hands never move, advance, reset or change to another time.`;
}
