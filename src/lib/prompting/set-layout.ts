import type { Asset } from "@/lib/domain/types";
import type { PromptContext } from "./context";

import { placementAt, setObjects, setObjectKind } from "@/lib/domain/set-objects";

export function railAtPlatform(ctx: PromptContext, asset: Asset) {
  if (setObjectKind(asset) !== "rail") return false;
  const placement = ctx.shot.propStates[asset.id] || asset.description;
  if (/\b(?:opposite|distant|across from|across the tracks|other side|al otro lado|enfrente|lejan[oa])\b/i.test(placement)) return false;
  if (/\b(?:opposite|distant|farther|far|second|another|other|across|otra vía|otro andén)\b.{0,30}\b(?:track|platform|rails?)\b|otra vía|otro andén/i.test(placement)) return false;
  return /\b(?:beside|alongside|against|at|from|along|next to|by|adjacent to|junto a|pegado a|junto al|pegado al)\s+(?:(?:the|this|el|la|al|station|near|passenger)\s+){0,3}(?:platform|andén)\b/i.test(placement);
}

export function occupiedGeography(ctx: PromptContext, geography: string) {
  if (!setObjects(ctx).some(a => railAtPlatform(ctx, a))) return geography;
  return geography.replace(/\b(train|locomotive) (stands |sits |is )?on the track beyond (?:it|the platform edge)\b/gi,
    "$1 $2on the boarding track directly adjoining the platform edge");
}

export function setLayout(ctx: PromptContext): string {
  const objects = setObjects(ctx);
  if (!objects.length) return "";
  const lines = objects.map(asset => {
    const state = (ctx.shot.propStates[asset.id] || "").split(/(?<=[.!?;])\s+/)
      .filter(line => !/\b(?:man|woman|passenger|driver|boy|girl|person|people|crowd|actor|character)\b/i.test(line)).join(" ");
    const kind = setObjectKind(asset);
    const authored = placementAt(ctx, asset.id);
    if (authored) return [asset.handle || asset.description, asset.scale, authored].filter(Boolean).join(" — ");
    const contact = railAtPlatform(ctx, asset)
      ? "The wheels occupy the rails immediately alongside the platform. The carriage side rises directly beside the boarding edge, a single boarding step away. Its body occludes the rails beneath it. No empty track, fence or land separates the carriage from the platform. Any travel follows these same rails."
      : kind === "road" && /\b(?:road|street|kerb|curb|parking|lane|asphalt)\b/i.test(state) ? "Place its tyres on the specified road surface, in perspective with the street."
      : kind === "water" && /\b(?:sea|water|river|lake|pier|dock|moored|sailing)\b/i.test(state) ? "Seat its hull in the water at the specified waterline and distance from shore."
      : "Match its footprint, scale and contact points to the site.";
    return [asset.handle || asset.description, asset.scale, state, contact].filter(Boolean).join(" — ");
  });
  return ["SET LAYOUT: each object once, on its stated support. Preserve existing instances.", ...lines].join("\n");
}

/** Separate immovable architecture from objects whose placement changes during this take. */
export function setMotion(ctx: PromptContext): string {
  const timeline = ctx.continuity;
  if (!timeline) return "";
  const changes = setObjects(ctx).flatMap(a => {
    const opening = timeline.before[a.id];
    const end = timeline.after[a.id];
    if (!opening?.placement || !end) return [];
    const name = a.handle || "the object";
    if (end.presence === "absent") return [name + " leaves the site. Reveal the surface it occupied."];
    if (end.placement !== opening.placement)
      return [name + " moves from its opening support. " + (end.placement || "It is released from that support.")];
    return [];
  });
  return changes.length ? "Keep the architecture fixed while the following objects move. " + changes.join(" ") : "";
}
