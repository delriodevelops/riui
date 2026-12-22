/**
 * Build the cinematic multi-shot demo for EL ANDÉN from the existing cast and
 * location, then render one free 3D motion reference per shot into Recursos.
 *
 *   node --experimental-strip-types --no-warnings --import ./tests/register.mjs scripts/seed-cinematic.ts
 *
 * It reuses the project that already has the cast references, so it never
 * spends credits and never overwrites another project.
 */
import { getLibrary, listProjects, newShot, updateProject, createProject } from "@/lib/store/store";
import type { ShotSize } from "@/lib/domain/types";
import { saveStudioDirection } from "@/lib/generation/direction";
import { renderSpatialMotionReference } from "@/lib/generation/spatial";

const NAME = "EL ANDÉN · Secuencia cinematográfica";
const projects = await listProjects();
const candidates = projects.filter((project) => project.name !== NAME);
const source = candidates.find((project) => project.shots.some((shot) => shot.title.includes("La carta")))
  ?? candidates.find((project) => project.shots.some((shot) => shot.motion || shot.performance?.transfer));
if (!source) throw new Error("No encuentro un proyecto de EL ANDÉN con reparto y lugar.");
const library = await getLibrary();
const cast = library.assets.filter((asset) => source.assetIds.includes(asset.id));
const location = cast.find((asset) => asset.kind === "location");
const characters = cast.filter((asset) => asset.kind === "character");
const byName = (pattern: RegExp, fallback: typeof cast[number]) => cast.find((asset) => pattern.test(asset.name)) ?? fallback;
const elena = byName(/elena/i, characters[0]);
const tomas = byName(/tom/i, characters[1] ?? characters[0]);
const maleta = byName(/maleta/i, cast.find((asset) => asset.kind === "prop")!);
const carta = byName(/carta/i, maleta);
const reloj = byName(/reloj/i, maleta);
const tren = byName(/tren/i, maleta);
if (!location || !elena || !tomas) throw new Error("Faltan lugar o personajes en la biblioteca.");

let project = projects.find((entry) => entry.name === NAME);
if (!project) project = await createProject({ name: NAME });
const assetIds = [...new Set([...source.assetIds, location.id, elena.id, tomas.id, maleta.id, carta.id, reloj.id, tren.id])];
const sourceScene = source.spatialScenes?.find((scene) => scene.assetId === location.id);

await updateProject(project.id, (p) => {
  p.name = NAME;
  p.assetIds = assetIds;
  p.script = `EL ANDÉN · Secuencia cinematográfica

AMANECER. La niebla se queda en las vías. ELENA entra en el andén con una maleta marrón y un sobre cerrado contra el pecho. TOMÁS la espera en el estribo del vagón, con la puerta abierta.

Bajo el reloj, se encuentran. Ella le da el sobre. Él lo guarda sin abrirlo y mira dentro del vagón.

El tren arranca hacia el fondo luminoso. Los dos vuelven caminando hacia el reloj.`;
  p.bible = {
    ...p.bible,
    logline: "Un sobre cambia de manos en el andén, justo antes de que el tren parta.",
    look: "Cine clásico en Scope: niebla fría de amanecer, hierro oscuro, farolas cálidas y un tren de vapor que enmarca a los personajes.",
    light: "Amanecer frío desde el fondo del andén, farolas cálidas a la izquierda y vapor bajo la marquesina.",
    geography: "El reloj cuelga en 0 m sobre el andén. La puerta del vagón está a 12 m hacia la locomotora. La columna del encuentro, a 11,4 m. La cámara nunca cruza la vía.",
    rules: ["Elena lleva la carta hasta el encuentro", "El tren no se mueve hasta que Tomás baja", "La maleta espera bajo el reloj"],
    forbidden: ["un segundo tren", "la puerta abierta sin el vagón", "la carta duplicada"],
    lightStates: p.bible.lightStates,
  };
  p.shots = [];
  p.resources = p.resources.filter((resource) => !resource.spatialMotionReference);
  p.spatialScenes = sourceScene ? [structuredClone(sourceScene)] : [];
});

const cam = (atS: number, positionM: [number, number, number], targetM: [number, number, number], focalLengthMm = 27) => ({ atS, positionM, targetM, focalLengthMm });
const key = (atS: number, positionM: [number, number, number]) => ({ atS, positionM });

const shots = [
  {
    title: "01 · Llegada", size: "PG", duration: 6, lens: "27 mm",
    description: "Amanecer. Elena entra en el andén con la maleta y el sobre, buscando a Tomás.",
    action: "0–2 s: the woman walks in from the far end, the brown case in her left hand and the sealed envelope against her chest. 2–6 s: she slows under the clock, looking toward the open coach door where the man waits on the step.",
    camera: "Wide establishing shot from the open end, slowly pushing in along the platform at chest height.",
    propStates: { [maleta.id]: "in the woman's left hand", [carta.id]: "against the woman's chest", [reloj.id]: "hanging over the platform at 0 m", [tren.id]: "stopped with the coach door at 12 m" },
    endStates: { [maleta.id]: "at the woman's side under the clock", [carta.id]: "against the woman's chest", [tren.id]: "still stopped", [reloj.id]: "unchanged" },
    dialogue: [],
    cameraPath: [cam(0, [2.8, 1.5, 6], [1, 1.4, -2]), cam(3, [2.7, 1.45, 1], [1, 1.35, -5]), cam(6, [2.6, 1.45, -3], [1, 1.35, -8])],
    tracks: [
      { assetId: elena.id, shape: "capsule", keys: [key(0, [1.05, 0, -16]), key(6, [1.05, 0, -8])] },
      { assetId: tomas.id, shape: "capsule", keys: [key(0, [-0.3, 0.25, -12]), key(6, [-0.3, 0.25, -12])] },
      { assetId: maleta.id, shape: "box", keys: [key(0, [0.6, 0, -16]), key(6, [0.65, 0, -8])] },
      { assetId: carta.id, shape: "box", keys: [key(0, [1.3, 1.05, -16]), key(6, [1.3, 1.05, -8])] },
    ],
  },
  {
    title: "02 · La puerta", size: "PM", duration: 5, lens: "35 mm", who: ["tomas", "reloj", "tren"],
    description: "Tomás baja del vagón. La puerta abierta lo recorta contra el tren.",
    action: "0–2 s: the man turns on the step, one boot inside the carriage. 2–5 s: he brings both boots down to the platform and takes a step toward the clock, leaving the door open behind him.",
    camera: "Low angle from the platform, looking up at the coach door; the camera drifts back as he steps down.",
    propStates: { [tren.id]: "stopped, the coach door open at 12 m", [reloj.id]: "hanging over the platform at 0 m" },
    endStates: { [tren.id]: "still stopped", [tomas.id]: "both feet on the platform" },
    dialogue: [{ line: "Te estaba esperando.", delivery: "at 3.0 s in European Spanish, quiet, almost relieved", assetId: tomas.id }],
    cameraPath: [cam(0, [1.5, 1.4, -18], [-0.3, 1.25, -12], 35), cam(3, [1.3, 1.45, -17.4], [-0.2, 1.1, -11.9], 35), cam(5, [1.1, 1.5, -16.8], [0, 1.05, -11.4], 35)],
    tracks: [
      { assetId: tomas.id, shape: "capsule", keys: [key(0, [-0.3, 0.25, -12]), key(2, [-0.3, 0, -12.4]), key(5, [0.3, 0, -10.6])] },
    ],
  },
  {
    title: "03 · El encuentro", size: "PM", duration: 6, lens: "32 mm",
    description: "Bajo la columna, Elena le entrega el sobre a Tomás. La cámara los rodea.",
    action: "0–1.5 s: she stops in front of him, out of breath, the envelope held flat. 1.5–3 s: she says the first line and holds it out. 3–6 s: he takes it, turns it once and looks at her, the case waiting under the clock behind them.",
    camera: "Two-shot at the column; the camera arcs from behind her to their profile, staying on the platform side.",
    propStates: { [carta.id]: "flat in the woman's hand", [maleta.id]: "upright under the clock at 0 m", [reloj.id]: "hanging over them at 0 m" },
    endStates: { [carta.id]: "closed in the man's hand", [maleta.id]: "untouched under the clock" },
    dialogue: [
      { line: "Si te vas, léela en el tren.", delivery: "at 1.5 s in European Spanish, out of breath but firm", assetId: elena.id },
      { line: "¿Y la maleta?", delivery: "at 4.5 s in European Spanish, glancing past her", assetId: tomas.id },
    ],
    cameraPath: [cam(0, [2.6, 1.5, -8], [0.7, 1.3, -10.2], 32), cam(3, [1.6, 1.4, -7.6], [0.65, 1.3, -10.2], 32), cam(6, [0.5, 1.35, -8.4], [0.7, 1.25, -10.2], 32)],
    tracks: [
      { assetId: elena.id, shape: "capsule", keys: [key(0, [1.1, 0, -10]), key(6, [1.05, 0, -10.1])] },
      { assetId: tomas.id, shape: "capsule", keys: [key(0, [0.2, 0, -10.4]), key(6, [0.25, 0, -10.3])] },
      { assetId: carta.id, shape: "box", keys: [key(0, [1.4, 1.05, -10]), key(3, [1.4, 1.05, -10]), key(3.4, [0.3, 1.05, -10.2]), key(6, [0.2, 1.05, -10.4])] },
      { assetId: maleta.id, shape: "box", keys: [key(0, [0.5, 0, 0]), key(6, [0.5, 0, 0])] },
    ],
  },
  {
    title: "04 · La partida", size: "PG", duration: 6, lens: "24 mm",
    description: "El tren arranca. Elena y Tomás vuelven caminando hacia el reloj.",
    action: "At 2 s the train starts rolling toward the bright open end while both stay on the platform. They turn and walk back toward the clock, the woman leading with the case. Keep walking at the end.",
    camera: "Wide from the platform, craning up and back as the train clears and the couple returns to the clock.",
    propStates: { [tren.id]: "stopped until 2 s, then departing", [maleta.id]: "under the clock, picked up at 3 s", [carta.id]: "in the man's overcoat pocket" },
    endStates: { [tren.id]: "departing toward the open end", [maleta.id]: "in the woman's hand", [carta.id]: "unseen in the man's pocket" },
    dialogue: [{ line: "Vamos a por ella.", delivery: "at 4.0 s in European Spanish, softly, almost smiling", assetId: tomas.id }],
    cameraPath: [cam(0, [2.7, 1.55, -2], [0.6, 1.2, -9], 24), cam(3, [2.5, 1.8, 0], [0.7, 1.2, -8], 24), cam(6, [2.2, 2.4, 2], [0.9, 1.3, -6], 24)],
    tracks: [
      { assetId: tren.id, shape: "train", keys: [key(0, [0, 0, 0]), key(2, [0, 0, 0]), key(6, [0, 0, -8])] },
      { assetId: elena.id, shape: "capsule", keys: [key(0, [1.1, 0, -10]), key(6, [1.1, 0, -2])] },
      { assetId: tomas.id, shape: "capsule", keys: [key(0, [0.2, 0, -10.4]), key(6, [0.7, 0, -3])] },
      { assetId: maleta.id, shape: "box", keys: [key(0, [0.5, 0, 0]), key(2, [0.5, 0, 0]), key(2.6, [1.3, 0, -6.2]), key(6, [1.3, 0, -1.8])] },
    ],
  },
];

const built: { id: string; title: string; resourceId?: string }[] = [];
for (const definition of shots) {
  const after = await updateProject(project.id, (p) => {
    p.shots.push(newShot({
      title: definition.title,
      size: definition.size as ShotSize,
      description: definition.description,
      action: definition.action,
      camera: definition.camera,
      lens: definition.lens,
      duration: definition.duration,
      assetIds: (() => {
        const roles: Record<string, string> = { elena: elena.id, tomas: tomas.id, maleta: maleta.id, carta: carta.id, reloj: reloj.id, tren: tren.id };
        const who = (definition as { who?: string[] }).who ?? ["elena", "tomas", "maleta", "carta", "reloj", "tren"];
        return [location.id, ...who.map((role) => roles[role]).filter(Boolean)];
      })(),
      propStates: definition.propStates,
      endStates: definition.endStates,
      dialogue: definition.dialogue,
      view: "master",
      spatialGuidance: { mode: "auto" },
    }));
  });
  const shot = after.shots.at(-1)!;
  await saveStudioDirection(project.id, {
    shotId: shot.id,
    duration: definition.duration,
    environment: "station",
    cameraPath: definition.cameraPath,
    tracks: definition.tracks.map((track) => ({ ...track, shape: track.shape as "capsule" | "box" | "train" })),
    action: definition.action,
  });
  const rendered = await renderSpatialMotionReference(project.id, shot.id, { kind: "rgb", fps: 8, width: 480 });
  built.push({ id: shot.id, title: shot.title, resourceId: rendered.references[0]?.resourceId });
  console.log(`✓ ${shot.title} · ${definition.duration}s · referencia ${rendered.references[0]?.frames ?? 0} fotogramas`);
}
console.log(`\nProyecto: ${project.id} · ${NAME}`);
console.log(built.map((shot) => `${shot.title}  ${shot.id}`).join("\n"));
