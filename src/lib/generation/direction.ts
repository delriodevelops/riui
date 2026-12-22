import "server-only";
import { z } from "zod";
import { CameraPathKeyframeInput } from "@/lib/http/schemas";
import { directMotion } from "@/lib/assistant/direct-motion";
import { BadRequest, getLibrary, getProject, NotFound, saveProject } from "@/lib/store/store";

const Vec3 = z.tuple([z.number().min(-500).max(500), z.number().min(-50).max(500), z.number().min(-500).max(500)]);
const Key = z.object({
  atS: z.number().min(0).max(60),
  positionM: Vec3,
  yawDeg: z.number().optional(),
  visible: z.boolean().optional(),
});
const Track = z.object({
  assetId: z.string().min(1),
  shape: z.enum(["capsule", "box", "door", "vehicle", "train"]).optional(),
  sizeM: z.tuple([z.number().gt(0).max(100), z.number().gt(0).max(100), z.number().gt(0).max(100)]).optional(),
  keys: z.array(Key).min(1).max(64),
});

export const StudioDirectionInput = z.object({
  shotId: z.string().min(1),
  duration: z.number().min(1).max(60).optional(),
  cameraPath: z.array(CameraPathKeyframeInput).min(1).max(48).optional(),
  tracks: z.array(Track).max(32).optional(),
  remove: z.array(z.string()).max(32).optional(),
  action: z.string().max(4000).optional(),
  /** The set the studio previewed: the detailed AHA station by default. */
  environment: z.enum(["scene", "station", "panorama", "sweep", "plate"]).optional(),
});
export type StudioDirectionInput = z.infer<typeof StudioDirectionInput>;

/**
 * Persist a direction made in the live 3D studio. It reuses the same
 * `direct_motion` contract as the assistant: one continuous shot, timed tracks
 * and a camera path, with the location and cast validated against the project.
 * Tracks missing from the new direction are removed so the MP4 matches exactly
 * what the studio previewed. Free and local; nothing is generated here.
 */
export async function saveStudioDirection(projectId: string, body: StudioDirectionInput) {
  const project = await getProject(projectId);
  if (!project) throw new NotFound("Proyecto no encontrado");
  const before = project.shots.find((shot) => shot.id === body.shotId);
  if (!before) throw new BadRequest("Plano no encontrado.");
  const library = await getLibrary();
  const state = { project, library };
  const kept = new Set((body.tracks ?? []).map((track) => track.assetId));
  const stale = (before.motion?.tracks ?? []).map((track) => track.assetId).filter((assetId) => !kept.has(assetId));
  directMotion(state, {
    shotId: body.shotId,
    ...(body.duration !== undefined ? { duration: body.duration } : {}),
    ...(body.cameraPath ? { cameraPath: body.cameraPath } : {}),
    ...(body.tracks ? { tracks: body.tracks } : {}),
    ...(body.remove?.length || stale.length ? { remove: [...new Set([...(body.remove ?? []), ...stale])] } : {}),
    ...(body.action !== undefined ? { action: body.action } : {}),
    ...(body.environment ? { environment: body.environment } : {}),
  });
  await saveProject(state.project);
  const shot = state.project.shots.find((entry) => entry.id === body.shotId)!;
  return {
    shotId: shot.id,
    title: shot.title,
    duration: shot.duration,
    tracks: shot.motion?.tracks ?? [],
    cameraPath: shot.blocking?.camera?.path ?? [],
  };
}
