/**
 * Default aspect ratios for asset references. The ratio lives in the tool or
 * model request, never inside the prompt (castkit-v1): face locks are a 3:4
 * vertical close-up, outfits are a taller full-body 2:3 vertical frame, and a
 * three-panel sheet is one 16:9 horizontal frame.
 */
const ROLE_ASPECTS: Record<string, string> = {
  face: "3:4",
  outfit: "2:3",
  sheet: "16:9",
  plate: "16:9",
  reverse: "16:9",
  object: "16:9",
  style: "16:9",
};

export function referenceAspect(role: string): string {
  return ROLE_ASPECTS[role] ?? "16:9";
}

/** Common ratios offered by models that take width and height in pixels. */
export const PIXEL_ASPECTS = ["21:9", "16:9", "4:3", "3:2", "5:4", "1:1", "4:5", "3:4", "2:3", "9:16"];

export function aspectLabel(aspect: string): string {
  const [w, h] = aspect.split(":").map(Number);
  if (!w || !h) return aspect;
  const orientation = Math.abs(w - h) < 0.01 ? "cuadrado" : w > h ? "horizontal" : "vertical";
  return `${aspect} · ${orientation}`;
}
