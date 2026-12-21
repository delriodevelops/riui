/**
 * Loads the standalone SHOWCASE 3D project: one continuous 10 s shot through
 * four connected locations (station, greenhouse, cinema, rooftop), built by the
 * same deterministic walkthrough builder the assistant tool uses. Free and
 * local: it creates assets, spatial scenes, the journey shot and a fresh
 * schematic 3D guide resource rendered on the server. Optional plates/keyframe
 * in seed/showcase are attached when present.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Asset, Generation } from "@/lib/domain/types";
import { applyWalkthrough } from "@/lib/domain/scene-recipe";
import { renderSpatialGuideResource, renderSpatialMotionReference } from "@/lib/generation/spatial";
import {
  createProject, deleteProject, getLibrary, listProjects, newAsset, newId, newShot, now, saveMedia, updateLibrary, updateWorkspace,
} from "@/lib/store/store";

const ROOT = process.cwd();
const SEED_DIR = path.join(ROOT, "seed", "showcase");
const NAME = "SHOWCASE 3D · Las cuatro puertas";
const force = process.argv.includes("--force");

const brief = {
  title: "Las cuatro puertas",
  durationS: 10,
  character: {
    name: "La viajera",
    handle: "the traveller",
    description: "A lone traveller in a simple dark coat and worn leather shoes, carrying a small canvas bag, moving steadily forward and looking ahead through each doorway.",
  },
  rooms: [
    { name: "Estación", theme: "old coastal railway station hall at dawn with iron columns, a glazed canopy, wooden benches, leather suitcases, a hanging station clock and a large open doorway in the back wall", props: ["bench", "suitcase"] },
    { name: "Invernadero", theme: "overgrown glass greenhouse with pale green glass walls, leafy trees in planters, flowers, a wooden bench and a watering can", props: ["tree", "watering can"] },
    { name: "Cine", theme: "small vintage red velvet cinema auditorium with rows of red seats, a blank glowing screen on the side wall, red curtains, a film projector and a popcorn tub", props: ["screen", "chair"] },
    { name: "Azotea", theme: "city rooftop terrace at dusk with low parapets, metal railings, a round water tank, an antenna mast with a red beacon, a wooden bench and distant skyline glow", props: ["water tank", "lamp"] },
  ],
  style: "Painterly cinematic realism, rich colour separation between rooms, practical pools of light and clear readable doorways; every room keeps its own palette and 3D objects.",
  notes: "Showcase of the 3D pipeline: one continuous 10-second shot through four connected locations. Open the shot's 3D scene to see all four rooms together, the camera path and the traveller's blocking. The fresh spatial guide is the 3D visual reference for image/video models.",
};

async function findMedia(baseName: string): Promise<string | undefined> {
  const dirs = [path.join(SEED_DIR, "media"), path.join(SEED_DIR, "refs"), SEED_DIR];
  for (const dir of dirs) {
    try {
      const files = await fs.readdir(dir);
      const match = files.find((file) => file.replace(/\.[^.]+$/, "").toLowerCase() === baseName.toLowerCase());
      if (match) return path.join(dir, match);
    } catch {}
  }
  return undefined;
}

const existing = (await listProjects()).find((project) => project.name === NAME);
if (existing) {
  if (!force) {
    console.log(`«${NAME}» ya existe: http://localhost:3210/p/${existing.id}`);
    process.exit(0);
  }
  await deleteProject(existing.id);
}

const project = await createProject({ name: NAME });
const result = await updateWorkspace(project.id, (current, library) => {
  const out = applyWalkthrough({ project: current, library }, brief, {
    newId, newAsset, newShot, now: now(),
  });
  return out;
});
const { project: saved, library, value: ids } = result;

// Optional reference plates / keyframe dropped into seed/showcase (never required).
const mediaIndex: Record<string, string> = {};
for (const [index, locationId] of ids.locationIds.entries()) {
  const base = ["estacion", "invernadero", "cine", "azotea"][index];
  const file = base ? await findMedia(base) : undefined;
  if (!file) continue;
  const bytes = await fs.readFile(file);
  const ext = path.extname(file).toLowerCase();
  const mime = ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/webp";
  const media = await saveMedia(bytes, mime, { originalName: path.basename(file) });
  const asset = library.assets.find((entry) => entry.id === locationId);
  if (asset) {
    asset.refs = [{ role: "plate", mediaId: media.id, view: "master" }, ...asset.refs.filter((ref) => ref.role !== "plate")];
    mediaIndex[locationId] = media.id;
  }
}
// Realistic prop reference sheets (optional files in seed/showcase/refs).
const PROP_FILES: Record<string, string> = {
  bench: "bench.jpg", suitcase: "suitcase.jpg", tree: "tree.jpg", "watering can": "watering-can.jpg",
  screen: "screen.jpg", chair: "chair.jpg", "water tank": "water-tank.jpg", lamp: "lamp.jpg",
};
for (const propId of ids.propIds) {
  const asset = library.assets.find((entry) => entry.id === propId);
  if (!asset) continue;
  const fileName = PROP_FILES[asset.name.trim().toLowerCase()];
  if (!fileName) continue;
  const file = path.join(SEED_DIR, "refs", fileName);
  try {
    await fs.access(file);
  } catch {
    continue;
  }
  const bytes = await fs.readFile(file);
  const ext = path.extname(file).toLowerCase();
  const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  const media = await saveMedia(bytes, mime, { originalName: fileName });
  asset.refs = [{ role: "object", mediaId: media.id }, ...asset.refs.filter((ref) => ref.role !== "object")];
}

// Character reference sheet (face, full-body outfit and three-panel sheet) when present.
const characterAsset = library.assets.find((entry) => entry.id === ids.characterId);
if (characterAsset) {
  for (const [role, fileName] of [["sheet", "traveller-sheet.jpg"], ["outfit", "traveller-face.jpg"], ["face", "traveller-face-closeup.jpg"]] as const) {
    const file = path.join(SEED_DIR, "refs", fileName);
    try {
      await fs.access(file);
    } catch {
      continue;
    }
    const bytes = await fs.readFile(file);
    const ext = path.extname(file).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    const media = await saveMedia(bytes, mime, { originalName: fileName });
    characterAsset.refs = [{ role, mediaId: media.id, ...(role === "face" ? {} : { view: role === "sheet" ? "master" : undefined }) }, ...characterAsset.refs.filter((ref) => ref.role !== role)];
  }
  characterAsset.locks = ["shoulder-length dark brown hair tied back, fair skin, grey-green eyes", "long dark brown wool coat, taupe crew-neck shirt, dark slim trousers, worn brown leather lace-up boots", "small olive canvas messenger bag worn across the body"];
}

// Persist all location/prop/character reference attachments made above.
await updateLibrary((target) => { target.assets = library.assets; });

const keyframeFile = await findMedia("keyframe");
if (keyframeFile) {
  const bytes = await fs.readFile(keyframeFile);
  const ext = path.extname(keyframeFile).toLowerCase();
  const mime = ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/webp";
  const media = await saveMedia(bytes, mime, { originalName: path.basename(keyframeFile) });
  const generation: Generation = {
    id: newId("gen"), kind: "image", provider: "seed", model: "Fotograma del showcase",
    prompt: "", refs: [], params: { provenance: "seed/showcase" }, status: "done", mediaId: media.id, createdAt: now(),
  };
  await updateWorkspace(project.id, (current) => {
    const shot = current.shots.find((entry) => entry.id === ids.shotId);
    if (!shot) return;
    shot.keyframe = generation;
    shot.keyframeVersions = [generation];
  });
}

// Render the 3D scene into a fresh schematic perspective guide (server-side, free).
const guide = await renderSpatialGuideResource(project.id, ids.shotId, { kind: "rgb", width: 1280 });

// Real photo-derived walkthrough videos rendered in Blender from Pi3X + the photos.
const colorVideoFile = await findMedia("walkthrough-color");
const depthVideoFile = await findMedia("walkthrough-depth");
let realMotion = false;
if (colorVideoFile && depthVideoFile) {
  realMotion = true;
  const colorMedia = await saveMedia(await fs.readFile(colorVideoFile), "video/mp4", { originalName: "walkthrough-color.mp4" });
  const depthMedia = await saveMedia(await fs.readFile(depthVideoFile), "video/mp4", { originalName: "walkthrough-depth.mp4" });
  const { guidanceFingerprint } = await import("@/lib/domain/spatial-guidance");
  const saved = (await listProjects()).find((entry) => entry.id === project.id)!;
  const libraryNow = await getLibrary();
  const assetsNow = Object.fromEntries(libraryNow.assets.map((asset) => [asset.id, asset]));
  const shotNow = saved.shots.find((entry) => entry.id === ids.shotId)!;
  const fp = guidanceFingerprint(saved, shotNow, assetsNow, { aspect: saved.settings.aspect });
  const shotVideoGen: Generation = {
    id: newId("gen"), kind: "video", provider: "local", model: "Recorrido 3D fotorrealista (Blender + Pi3X)",
    prompt: "", refs: [], params: { provenance: "seed/showcase/media" }, status: "done", mediaId: colorMedia.id, cost: 0, createdAt: now(),
  };
  const depthMeta = {
    shotId: ids.shotId, locationId: ids.locationIds[0], kind: "depth" as const, format: "mp4" as const, durationS: shotNow.duration, fps: 24,
    width: 1280, height: 720, sceneHash: fp?.sceneHash ?? "", cameraHash: fp?.cameraHash ?? "", blockingHash: fp?.blockingHash ?? "",
    ...(fp?.lightState ? { lightState: fp.lightState } : {}), aspect: saved.settings.aspect, provenance: "estimated" as const,
    providerId: "blender-pi3x-depth",
    note: "Depth map rendered in Blender from the real room photo and its Pi3X point cloud along the shot camera path: brighter = closer, cyan = the moving traveller cutout. Reference for depth, camera motion and blocking only; not a canonical reference.",
  };
  await updateWorkspace(project.id, (current) => {
    const shot = current.shots.find((entry) => entry.id === ids.shotId);
    if (shot) {
      shot.video = shotVideoGen;
      shot.videoVersions = [shotVideoGen];
    }
    current.resources.push({
      id: newId("res"), slug: "", name: "Recorrido 3D fotorrealista · Las cuatro puertas",
      mediaId: colorMedia.id, type: "video", file: "walkthrough-color.mp4",
      note: "Photo-realistic 10-second walkthrough rendered in Blender from the four room photos and their Pi3X point clouds, with the traveller cutout passing through four unexpected themed doors.",
      createdAt: now(),
    });
    current.resources.push({
      id: newId("res"), slug: "", name: "Mapa de profundidad real 3D · Las cuatro puertas",
      mediaId: depthMedia.id, type: "video", file: "walkthrough-depth.mp4", note: depthMeta.note,
      spatialMotionReference: depthMeta, createdAt: now(),
    });
  });
}

// Fallback: schematic motion references rendered locally with ffmpeg when no real walkthrough media exists.
const motion = realMotion
  ? { references: [
      { kind: "depth", durationS: 10, width: 1280, height: 720, mediaId: "blender-pi3x-depth" },
      { kind: "color", durationS: 10, width: 1280, height: 720, mediaId: "blender-pi3x-color" },
    ] }
  : await renderSpatialMotionReference(project.id, ids.shotId, { kind: "both", fps: 24, width: 1280 });

const savedProject = (await listProjects()).find((entry) => entry.id === project.id);
console.log(`Cargado «${NAME}» · ${savedProject?.shots.length ?? 0} plano(s) · ${ids.locationIds.length} localizaciones · ${ids.propIds.length} props · ${ids.assetCount} assets`);
console.log(`Plano: ${ids.shotId} · Guía 3D: recurso ${guide.resourceId} (medios ${guide.mediaId})`);
console.log(`Referencias de movimiento 3D: ${motion.references.map((ref) => `${ref.kind} ${ref.durationS}s ${ref.width}x${ref.height} → ${ref.mediaId}`).join(" · ")}`);
console.log(`Abrir: http://localhost:3210/p/${project.id}/storyboard?shot=${ids.shotId}`);
void getLibrary;
void mediaIndex;
