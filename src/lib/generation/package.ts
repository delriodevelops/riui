import "server-only";
import { readFile } from "node:fs/promises";
import { strToU8, zipSync } from "fflate";
import { buildContext, compileShotVideo } from "@/lib/prompting";
import { BadRequest, getLibrary, getMedia, getProject, mediaPath, NotFound } from "@/lib/store/store";
import { videoModel } from "@/lib/providers/catalog";

/** Keep the ZIP downloadable even with a long take and many references. */
const MAX_BYTES = 300 * 1024 * 1024;

/**
 * Everything needed to reproduce the take elsewhere: the compiled prompt, the
 * studio direction, the attached references in prompt order, the motion
 * reference and (for review only) the depth pass. No paid generation happens.
 */
export async function buildShotPackage(projectId: string, shotId: string, direction?: unknown) {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new NotFound("Proyecto no encontrado");
  const shot = project.shots.find((entry) => entry.id === shotId);
  if (!shot) throw new BadRequest("Plano no encontrado.");
  const compiled = compileShotVideo(buildContext(project, library.assets, shot), project.settings.videoModel);
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  const add = async (name: string, mediaId: string) => {
    const media = await getMedia(mediaId);
    if (!media) return;
    const bytes = await readFile(mediaPath(media));
    if (total + bytes.length > MAX_BYTES) throw new BadRequest("El paquete supera 300 MB; recorta la toma o quita referencias.");
    total += bytes.length;
    files[name] = new Uint8Array(bytes);
  };
  const pad = (value: number) => String(value).padStart(2, "0");
  const model = videoModel(project.settings.videoModel);
  files["prompt.txt"] = strToU8(compiled.prompt);
  files["direccion.json"] = strToU8(JSON.stringify(direction ?? { shotId, note: "No direction payload was sent." }, null, 2));
  for (const [index, ref] of compiled.refs.entries()) {
    const media = await getMedia(ref.mediaId);
    if (media) await add(`referencias/imagen-${pad(index + 1)}-${media.file}`, ref.mediaId);
  }
  for (const [index, mediaId] of compiled.refAudios.entries()) {
    const media = await getMedia(mediaId);
    if (media) await add(`referencias/audio-${pad(index + 1)}-${media.file}`, mediaId);
  }
  const motion = project.resources.filter((resource) => resource.spatialMotionReference?.shotId === shot.id);
  const motionMedia = new Set(motion.map((resource) => resource.mediaId));
  for (const [index, mediaId] of compiled.refVideos.entries()) {
    if (motionMedia.has(mediaId)) continue;
    const media = await getMedia(mediaId);
    if (media) await add(`referencias/video-${pad(index + 1)}-${media.file}`, mediaId);
  }
  if (compiled.startFrame) {
    const media = await getMedia(compiled.startFrame);
    if (media) await add(`fotogramas/inicio-${media.file}`, compiled.startFrame);
  }
  if (compiled.endFrame) {
    const media = await getMedia(compiled.endFrame);
    if (media) await add(`fotogramas/final-${media.file}`, compiled.endFrame);
  }
  for (const resource of motion) {
    const kind = resource.spatialMotionReference?.kind;
    const media = await getMedia(resource.mediaId);
    if (!media) continue;
    // Newest wins: the resources are stored in creation order.
    await add(kind === "depth" ? "revision/profundidad.mp4" : "referencia-color.mp4", resource.mediaId);
  }
  const attached = motion.length ? "referencia-color.mp4" : "ninguna (todavía no hay referencia 3D renderizada)";
  files["README.txt"] = strToU8([
    "RIUI · paquete de dirección y referencias",
    `Plano: ${shot.title} (${shot.slug || shot.id})`,
    `Modelo de vídeo: ${model?.label ?? project.settings.videoModel}`,
    `Duración: ${shot.duration} s`,
    "",
    "- prompt.txt: prompt compilado para el modelo.",
    "- direccion.json: la dirección 3D tal como salió del estudio.",
    `- referencia-color.mp4: referencia de movimiento (bloqueo en color). Es el @videoN del prompt: ${attached}.`,
    "- revision/profundidad.mp4: mapa de profundidad. SOLO para revisión; no se adjunta al modelo.",
    "- referencias/: imágenes, audios y vídeos en el mismo orden que el prompt (las imágenes son @imageN).",
    "- fotogramas/: fotograma inicial y final si existen.",
    "",
    "Este paquete no contiene un vídeo fotorrealista: esa generación es una llamada aparte con coste.",
  ].join("\n"));
  const zipped = zipSync(files, { level: 6 });
  return { bytes: Buffer.from(zipped), filename: `${shot.slug || shot.id}-seedance.zip`, files: Object.keys(files) };
}
