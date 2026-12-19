import "server-only";
import type { Asset, AssetKind, RefRole, Resource } from "@/lib/domain/types";
import { REF_ROLES_BY_KIND } from "@/lib/domain/types";
import { uniqueSlug, takenSlugs } from "@/lib/domain/mentions";
import { voiceVideo } from "@/lib/generation/voice";
import { BadRequest, getLibrary, getMedia, getProject, newAsset, newId, NotFound, now, updateLibrary, updateProject } from "@/lib/store/store";

/**
 * Loose material of a project. Whatever is dropped in and is not an asset
 * reference yet lands here, with an @slug, so nothing is lost and everything
 * can be mentioned. A resource can be promoted to an asset (new or existing).
 */

/** The reference role an image takes by default when it becomes part of an asset. */
export const DEFAULT_ROLE: Record<AssetKind, RefRole> = { character: "face", location: "plate", prop: "object", style: "style" };

export async function addResource(projectId: string, input: { mediaId: string; name?: string; note?: string; file?: string; slug?: string }): Promise<Resource> {
  const media = await getMedia(input.mediaId);
  if (!media) throw new BadRequest("Archivo no encontrado");
  const lib = await getLibrary();
  let created!: Resource;
  await updateProject(projectId, (p) => {
    const name = input.name?.trim() || (input.file ?? "").replace(/\.[^.]+$/, "") || "Recurso";
    created = {
      id: newId("res"),
      slug: uniqueSlug(input.slug || name, takenSlugs(p, lib.assets)),
      name,
      mediaId: media.id,
      type: media.type,
      note: input.note?.trim() ?? "",
      file: input.file,
      createdAt: now(),
    };
    p.resources.push(created);
  });
  return created;
}

/** Attach a media file to an asset under a role (replacing what that role had), or as its voice clip. */
export async function attachToAsset(assetId: string, mediaId: string, role?: RefRole): Promise<Asset> {
  const media = await getMedia(mediaId);
  if (!media) throw new BadRequest("Archivo no encontrado");
  const lib = await getLibrary();
  const asset = lib.assets.find((a) => a.id === assetId);
  if (!asset) throw new NotFound("Asset no encontrado");

  if (media.type === "audio") {
    if (asset.kind !== "character") throw new BadRequest("Un audio solo puede ser la voz de un personaje");
    // Voice video (voicesheet stage 4) needs ffmpeg; without it the clip is still kept.
    const video = await voiceVideo(mediaId).catch(() => null);
    const next = await updateLibrary((l) => {
      const a = l.assets.find((x) => x.id === assetId)!;
      a.voice = { provider: a.voice?.provider ?? "upload", design: a.voice?.design ?? "", sample: a.voice?.sample ?? "", ...a.voice, clipMediaId: mediaId, videoMediaId: video?.media.id ?? a.voice?.videoMediaId };
      a.updatedAt = now();
    });
    return next.assets.find((a) => a.id === assetId)!;
  }
  if (media.type !== "image") throw new BadRequest("Las referencias de un asset son imágenes. Deja el vídeo como recurso y menciónalo con @.");
  const r = role && REF_ROLES_BY_KIND[asset.kind].includes(role) ? role : DEFAULT_ROLE[asset.kind];
  const next = await updateLibrary((l) => {
    const a = l.assets.find((x) => x.id === assetId)!;
    a.refs = [{ role: r, mediaId, view: r === "reverse" ? "reverse" : r === "plate" ? "master" : undefined }, ...a.refs.filter((x) => x.role !== r)];
    a.updatedAt = now();
  });
  return next.assets.find((a) => a.id === assetId)!;
}

/** Turn a resource into a new asset of `kind`, or into a reference of an existing asset. The resource is removed. */
export async function promoteResource(projectId: string, resourceId: string, input: { kind?: AssetKind; assetId?: string; role?: RefRole }): Promise<Asset> {
  const project = await getProject(projectId);
  const res = project?.resources.find((r) => r.id === resourceId);
  if (!project || !res) throw new NotFound("Recurso no encontrado");

  let assetId = input.assetId;
  if (!assetId) {
    if (!input.kind) throw new BadRequest("Di si es un personaje, un lugar, un objeto o un estilo");
    if (res.type !== "image") throw new BadRequest("Solo una imagen puede empezar un asset");
    const asset = newAsset({ kind: input.kind, name: res.name, description: res.note, slug: res.slug });
    // The resource's slug moves to the asset so existing mentions keep working.
    await updateProject(projectId, (p) => void (p.resources = p.resources.filter((r) => r.id !== resourceId)));
    const lib = await getLibrary();
    if (lib.assets.some((a) => a.slug === asset.slug)) asset.slug = "";
    await updateLibrary((l) => void l.assets.push(asset));
    await updateProject(projectId, (p) => void (p.assetIds.includes(asset.id) || p.assetIds.push(asset.id)));
    assetId = asset.id;
  }
  const asset = await attachToAsset(assetId, res.mediaId, input.role);
  await updateProject(projectId, (p) => {
    p.resources = p.resources.filter((r) => r.id !== resourceId);
    if (!p.assetIds.includes(asset.id)) p.assetIds.push(asset.id);
  });
  return asset;
}
