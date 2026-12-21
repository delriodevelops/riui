import { baseRef, type Asset, type Project, type VisualVariant } from "./types";
import type { EntityState } from "./continuity";

export function variantAnchor(project: Project, asset: Asset, variant: VisualVariant) {
  const parent = project.visualVariants?.find((entry) => entry.id === variant.parentId &&
    entry.assetId === asset.id && entry.role === variant.role && entry.approved);
  if (variant.parentId) return parent?.mediaId;
  return baseRef(asset, variant.role)?.mediaId;
}

/** A matching approved appearance governs its role. Identity stays on the canonical face. */
export function variantFor(project: Project, assetId: string, state?: EntityState) {
  return project.visualVariants?.find((entry) => entry.id === state?.appearance && entry.assetId === assetId);
}

const CLOTHING = /\b(coat|wardrobe|outfit|cloth|wear|shirt|dress|jacket|trouser|pants|shoe|boot|glove|sleeve|skirt|vest|uniform)\w*\b/i;

export function assetInVariant(asset: Asset, variant: VisualVariant): Asset {
  const isCast = asset.kind === "character";
  const description = isCast ? asset.description.split(/(?<=[.!?])\s+/).filter((line) => !CLOTHING.test(line)).join(" ") : "";
  const locks = asset.locks.filter((lock) => isCast && !CLOTHING.test(lock));
  // A stale sheet would silently override the changed outfit. Keep a single authority.
  const refs = isCast ? asset.refs.filter((ref) => ref.role !== "outfit" && ref.role !== "sheet") : asset.refs.filter((ref) => ref.role !== "object");
  if (isCast && variant.role === "outfit" && !refs.some((ref) => ref.role === "face")) {
    const sheet = baseRef(asset, "sheet");
    if (sheet) refs.unshift({ role: "face", mediaId: sheet.mediaId, facePanelOnly: true });
  }
  if (variant.mediaId && variant.approved) refs.unshift({ role: variant.role, mediaId: variant.mediaId });
  return { ...asset, refs, locks, description: [description, variant.change].filter(Boolean).join(" "),
    handle: isCast ? "the referenced " + (asset.handle.match(/\b(woman|man|girl|boy|person)\b/i)?.[0] ?? "character") : "the referenced object" };
}
