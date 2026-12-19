import "server-only";
import { videoOf, type TimelineChange } from "@/lib/domain/timeline";
import { BadRequest, getProject, NotFound, updateProject } from "@/lib/store/store";
import { inspectCutVideos } from "./cut-media";

export async function cutVideoFrames(id: string) {
  const project = await getProject(id);
  if (!project) throw new NotFound("Proyecto no encontrado");
  const videos = await inspectCutVideos(project.shots);
  return Object.fromEntries(Object.entries(videos).map(([mediaId, video]) => [mediaId, video.frames]));
}

export function updateCut(id: string, change: TimelineChange) {
  return updateProject(id, async (project) => {
    const edit = project.edit ??= {};
    if ("order" in change) {
      const ids = new Set(change.order);
      if (ids.size !== change.order.length || ids.size !== project.shots.length || project.shots.some((shot) => !ids.has(shot.id))) {
        throw new BadRequest("El orden no coincide con los planos del proyecto");
      }
      edit.order = change.order;
      return;
    }

    const shot = project.shots.find((item) => item.id === change.shotId);
    if (!shot || videoOf(shot) !== change.mediaId) throw new BadRequest("El vídeo del plano ha cambiado. Vuelve a abrir el recorte.");
    const trims = edit.trims ??= {};
    if (!change.range) {
      delete trims[shot.id];
      return;
    }
    const videos = await inspectCutVideos([shot]);
    const { frames } = videos[change.mediaId];
    if (change.range.in >= change.range.out || change.range.out > frames) {
      throw new BadRequest("La entrada y la salida deben dejar al menos un fotograma dentro del vídeo");
    }
    if (change.range.in === 0 && change.range.out === frames) delete trims[shot.id];
    else trims[shot.id] = { mediaId: change.mediaId, ...change.range };
  });
}
