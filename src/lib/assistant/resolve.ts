import "server-only";
import type { Asset, Project } from "@/lib/domain/types";
import { resolveSlug } from "@/lib/domain/mentions";
import { getLibrary, getProject } from "@/lib/store/store";

/** Resolve @slugs in tool arguments against one consistent project/library snapshot. */
export function resolveIdsWith(project: Project, assets: Asset[], args: Record<string, unknown>) {
  const map = Object.fromEntries(assets.map((a) => [a.id, a]));
  const one = (v: unknown) => {
    if (typeof v !== "string") return v;
    const slug = v.replace(/^@/, "").toLowerCase();
    if (map[v] || project.resources.some((r) => r.id === v) || project.shots.some((s) => s.id === v)) return v;
    const hit = resolveSlug(slug, project, map);
    return hit ? (hit.type === "asset" ? hit.asset.id : hit.type === "shot" ? hit.shot.id : hit.resource.id) : v;
  };
  const out = { ...args };
  for (const k of ["id", "assetId", "shotId", "afterShotId"]) if (k in out) out[k] = one(out[k]);
  if (Array.isArray(out.assetIds)) out.assetIds = out.assetIds.map(one);
  if (Array.isArray(out.afterShotId)) out.afterShotId = out.afterShotId.map(one);
  // Spatial staging references subjects, blocking poses and anchors by id or @slug.
  if (Array.isArray(out.subjects)) {
    out.subjects = out.subjects.map((entry) =>
      entry && typeof entry === "object" ? { ...entry, assetId: one((entry as { assetId?: unknown }).assetId) } : entry,
    );
  }
  if (out.blocking && typeof out.blocking === "object") {
    const blocking = out.blocking as { before?: unknown; after?: unknown };
    const poses = (list: unknown) =>
      Array.isArray(list)
        ? list.map((entry) =>
            entry && typeof entry === "object" ? { ...entry, assetId: one((entry as { assetId?: unknown }).assetId) } : entry,
          )
        : list;
    out.blocking = { ...blocking, before: poses(blocking.before), after: poses(blocking.after) };
  }
  return out;
}

/** Tools accept ids or @slugs for assets, resources, shots and the entities they reference. */
export async function resolveIds(projectId: string, args: Record<string, unknown>) {
  const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!p) return args;
  return resolveIdsWith(p, lib.assets, args);
}
