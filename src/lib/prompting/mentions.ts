import type { Asset, Project, Shot } from "@/lib/domain/types";
import { findMentions, replaceMentions, resolveSlug } from "@/lib/domain/mentions";
import type { RefSlot } from "./context";

/**
 * Resolves @mentions in a shot before any compiler sees it:
 * - an asset becomes its visual handle (never its name) and joins the shot;
 * - another shot attaches its keyframe as a continuity reference;
 * - a loose resource attaches its image as an extra reference, described by its note.
 * A slug that points nowhere loses its "@" (video models read "@word" as a
 * reference tag) and is reported so the linter can warn.
 */

/** Shot fields that go into prompts and may carry mentions. */
const FIELDS = ["action", "notes", "camera"] as const;

export interface ResolvedShot {
  shot: Shot;
  extraRefs: RefSlot[];
  unresolved: string[];
}

export function resolveShotMentions(project: Project, assets: Record<string, Asset>, shot: Shot): ResolvedShot {
  const cutTexts = (shot.cuts ?? []).flatMap((c) => [c.action, c.camera, c.mover ?? "", c.landmark ?? ""]);
  const slugs = [...new Set([...FIELDS.flatMap((f) => findMentions(shot[f])), ...findMentions(shot.stillAction ?? ""), ...cutTexts.flatMap((t) => findMentions(t))])];
  if (!slugs.length) return { shot, extraRefs: [], unresolved: [] };

  const assetIds = [...shot.assetIds];
  const extraRefs: RefSlot[] = [];
  const unresolved: string[] = [];
  const text = new Map<string, string>();

  for (const slug of slugs) {
    const hit = resolveSlug(slug, project, assets);
    if (!hit) {
      unresolved.push(slug);
      text.set(slug, slug.replace(/-/g, " "));
    } else if (hit.type === "asset") {
      if (!assetIds.includes(hit.asset.id)) assetIds.push(hit.asset.id);
      text.set(slug, hit.asset.handle || `the ${hit.asset.kind}`);
    } else if (hit.type === "shot") {
      const media = hit.shot.keyframe?.status === "done" ? hit.shot.keyframe.mediaId : undefined;
      if (hit.shot.id !== shot.id && media && !extraRefs.some((r) => r.mediaId === media))
        extraRefs.push({
          mediaId: media,
          role: "extra",
          label: `@${slug}`,
          scope: "an earlier frame of this sequence — continuity only: the same place, light, wardrobe and object positions. Its framing is not reproduced",
        });
      text.set(slug, "the earlier frame of this sequence");
    } else {
      const r = hit.resource;
      const what = r.note.trim().replace(/\.$/, "") || "the element shown in the extra reference";
      // An angle plate from a 360° sweep is a place: it gives geography, like a plate, never its framing.
      const scope = r.sweep
        ? `${what} — geography, materials, colours and light direction for this axis only. Its framing is never reproduced and its emptiness is not inherited: people and objects of this shot are placed as described`
        : `${what} — use what it shows; not its backdrop, framing or lighting`;
      if (r.type === "image" && !extraRefs.some((x) => x.mediaId === r.mediaId)) extraRefs.push({ mediaId: r.mediaId, role: "extra", label: `@${slug}`, scope });
      text.set(slug, what);
    }
  }

  const out: Shot = { ...shot, assetIds };
  for (const f of FIELDS) out[f] = replaceMentions(shot[f], (s) => text.get(s) ?? null);
  if (shot.stillAction) out.stillAction = replaceMentions(shot.stillAction, (s) => text.get(s) ?? null);
  if (shot.cuts) out.cuts = shot.cuts.map((c) => ({ ...c, ...(c.mover && { mover: replaceMentions(c.mover, (s) => text.get(s) ?? null) }), ...(c.landmark && { landmark: replaceMentions(c.landmark, (s) => text.get(s) ?? null) }), action: replaceMentions(c.action, (s) => text.get(s) ?? null), camera: replaceMentions(c.camera, (s) => text.get(s) ?? null) }));
  return { shot: out, extraRefs, unresolved };
}
