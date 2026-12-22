import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  getProject,
  getLibrary,
  getMedia,
  mediaPath,
  saveUpload,
  saveProject,
  newId,
  now,
  listProjects,
} from "@/lib/store/store";
import { buildContext, compileShotVideo } from "@/lib/prompting";
import { guidanceFingerprint } from "@/lib/domain/spatial-guidance";
import { ensureProjectShape } from "@/lib/domain/mentions";

const args = process.argv.slice(2).filter(arg => arg !== "--aha");
const aha = process.argv.includes("--aha");
const dir = args[0] || "data/anden-motion";
const src = args[1] ? await getProject(args[1]) : (await listProjects()).find(
  (p) => p.shots.length === 6 && p.shots[3].title === "Si te vas" && p.name.toUpperCase().includes("ANDÉN"),
);
if (!src || src.shots.length !== 6 || src.shots[3].title !== "Si te vas")
  throw Error("Expected the six-shot El Anden project");
const assets = Object.fromEntries((await getLibrary()).assets.map((a) => [a.id, a]));
const [woman, man, place, bag, envelope, clock, train] = src.assetIds;
const motion = JSON.parse(await fs.readFile(path.join(dir, aha ? "aha-motion.json" : "motion.json"), "utf8"));
if (motion.length !== 721) throw Error("Expected 720 frames plus the final pose");
const time = now(),
  name = "EL ANDÉN 3D · Motion Transfer";
if ((await listProjects()).some((p) => p.name === name)) throw Error("Project exists");
const project = { ...src, id: newId("prj"), name, createdAt: time, updatedAt: time, resources: [] };
project.bible = { ...src.bible, look: src.bible.look.split("Patient before the whistle")[0].trim() };
const camera = ({ positionM, targetM, focalLengthMm }) => ({ positionM, targetM, focalLengthMm });
const pose = (f) => [
  { assetId: woman, positionM: f.elena },
  { assetId: man, positionM: f.tomas },
  { assetId: bag, positionM: [0.52, 0, 0] },
];
const shot = {
  ...src.shots[0],
  id: newId("shot"),
  slug: "la-carta",
  title: "La carta · plano secuencia",
  duration: 30,
  lens: "",
  description:
    "Del silbato a la vuelta al reloj, en una sola toma. Rojo · Elena. Azul · Tomás. Crema · carta. La profundidad se conserva para revisión.",
  assetIds: [...src.assetIds],
  dialogue: src.shots.flatMap((s) => s.dialogue).map((line, i) => ({ ...line, delivery: ["at 13.0 s in European Spanish, out of breath but firm, looking at him","at 25.5 s in European Spanish, softly, almost smiling, turning from the suitcase to her"][i] ?? line.delivery })),
  camera:
    "One uninterrupted travelling shot from behind the woman. Track toward the open end along the wall, settle beside the column for the exchange, widen for the descent, then arc around them to look back toward the clock as the train clears. No cuts or resets.",
  action:
    "0–2.25 s: a whistle. The woman turns under the clock, one sealed envelope against her chest. The man waits on the step 12 metres away. 2.25–11.4 s: she hurries through a brief jet of steam, leaving the suitcase under the clock. He turns and brings both boots onto the step. 11.4–16.3 s: she stops, catches her breath, delivers the first line at 13 s and holds out the letter. He takes it at 16.3 s. 16.3–21 s: he pockets it unopened, glances into the carriage, releases the handrail and steps down beside her. 21–25.5 s: at 21 s, once both his feet are on the platform, the train starts rolling toward the bright open end, both stay on the platform. 25.5–30 s: at 25.5 s he glances toward the suitcase and says the second line to her. She laughs, turns and leads him back toward the clock. Keep walking at the end.",
  propStates: {
    ...src.shots[0].propStates,
    [man]: "at the coach door at 12 m, one boot on the step and one inside",
  },
  endStates: {
    ...src.shots[5].endStates,
    [bag]: "upright, untouched, clearly visible under the original clock between the two walkers",
    [train]: "departing toward the open end, clear of the couple",
  },
  blocking: {
    before: pose(motion[0]),
    after: pose(motion.at(-1)),
    camera: {
      ...camera(motion[0]),
      path: motion.filter((_, i) => i % 48 === 0).map((f) => ({ atS: f.atS, ...camera(f) })),
    },
  },
};
project.shots = [shot];
const meta = { confidence: "estimated", provenance: "manual" };
const geometry = [
  ["platform", "platform", "ground", [2, -0.13, -5], [4.66, 0.25, 47]],
  ["wall", "brick wall", "architecture", [4.4, 2, -6], [0.2, 4, 45]],
  ["canopy", "canopy", "architecture", [2, 4.2, -6], [5, 0.18, 45]],
  ...[0.25, 4, 7.5, 11.39, 16.5].map((d, i) => [
    "post" + i,
    "iron column",
    "architecture",
    [i === 3 ? 1.17 : 1.68, 1.95, -d],
    [0.13, 3.9, 0.13],
  ]),
].map(([id, label, role, centerM, sizeM]) => ({
  id,
  label,
  role,
  centerM,
  sizeM,
  kind: "box",
  ...meta,
}));
project.spatialScenes = [
  {
    assetId: place,
    geometry,
    anchors: [
      ["clock", "clock", [1.12, 2.86, 0]],
      ["column", "meeting column", [1.17, 0, -11.39]],
      ["door", "coach door at rest", [-0.3, 0.25, -12]],
    ].map(([id, label, positionM]) => ({ id, label, positionM, ...meta })),
    subjects: [
      [woman, [0.43, 1.68, 0.32]],
      [man, [0.52, 1.82, 0.38]],
      [bag, [0.47, 0.58, 0.24]],
    ].map(([assetId, dimensionsM]) => ({
      assetId,
      shape: assetId === bag ? "box" : "capsule",
      dimensionsM,
      ...meta,
    })),
    cameras: [{ id: "start", name: "Bajo el reloj", ...camera(motion[0]) }],
    updatedAt: time,
  },
];
ensureProjectShape(project);
const fp = guidanceFingerprint(project, shot, assets);
if (!fp?.canRender) throw Error("Camera missing");
for (const kind of ["rgb", "depth"]) {
  const filename = (aha ? "capsules-" : "anden-") + kind + ".mp4";
  const media = await saveUpload(await fs.readFile(path.join(dir, filename)), filename, "video/mp4");
  project.resources.push({
    id: newId("res"),
    slug: "anden-" + kind,
    name: kind === "rgb" ? "01 · Movimiento 3D · toma continua" : "02 · Profundidad · revisión",
    type: "video",
    mediaId: media.id,
    createdAt: time,
    file: filename,
    note:
      kind === "rgb"
        ? "Continuous 3D blocking pass. Red woman, blue man, cream envelope."
        : "Depth review only. Near objects are bright.",
    spatialMotionReference: {
      shotId: shot.id,
      locationId: place,
      kind,
      format: "mp4",
      durationS: 30,
      fps: 24,
      width: 1280,
      height: 720,
      sceneHash: fp.sceneHash,
      cameraHash: fp.cameraHash,
      blockingHash: fp.blockingHash,
      aspect: "16:9",
      provenance: "manual",
      providerId: aha ? "local-aha-capsules" : "local-articulated-3d",
      markers: aha && kind === "rgb" ? [
        { label: "Red capsule", assetId: woman },
        { label: "Blue capsule", assetId: man },
        { label: "Cream rectangle", assetId: envelope },
        { label: "Brown case", assetId: bag },
        { label: "Hanging clock", assetId: clock },
      ] : undefined,
    },
  });
  if (kind === "rgb")
    shot.performance = {
      style:
        aha ? "The single brown case stays upright on the platform beneath the clock. It leaves the frame during the approach. Reveal it again beneath the same clock by 25.5 s, visible between the returning actors at the end. Keep the envelope supported in a hand throughout the exchange. The open doorway is recessed into the carriage behind the man. Keep its frame attached to the coach, clear of his silhouette as he steps down." : "The red proxy corresponds to the woman in the garnet coat. The blue proxy corresponds to the man in the open charcoal overcoat. The cream rectangle is the single envelope. The brown case stays under the clock. Natural restrained acting",
      transfer: { mediaId: media.id, govern: "motion", preserveIdentity: true },
    };
}
const compiled = compileShotVideo(buildContext(project, assets, shot));
console.log(
  compiled.chars,
  compiled.issues.map((i) => [i.rule, i.severity]),
  compiled.refVideos,
);
if (
  compiled.refVideos.length !== 1 ||
  !compiled.prompt.includes("@video1") ||
  compiled.issues.some((i) => i.severity === "error")
)
  throw Error("Review compile");
const refs = compiled.refs.map((r, i) => ({
  tag: "@image" + (i + 1),
  name: assets[r.assetId].name,
  role: r.role,
  mediaId: r.mediaId,
}));
console.log(refs);
const cards = [];
let labels = "";
for (const [i, r] of refs.entries()) {
  const x = 54 + (i % 4) * 373,
    y = 190 + Math.floor(i / 4) * 340;
  const file = mediaPath(await getMedia(r.mediaId));
  const img = await sharp(file)
    .resize(340, 218, { fit: "contain", background: "#242934" })
    .png()
    .toBuffer();
  cards.push({ input: img, left: x, top: y });
  labels += `<text x="${x}" y="${y + 259}" font-size="26" fill="#ffffff">${r.name}</text><text x="${x}" y="${y + 291}" font-size="21" fill="#c1ccdc">${r.tag} · ${["Rojo", "Azul", "Lugar", "Atrezo", "Atrezo", "Atrezo", "Tren"][i]}</text>`;
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1570" height="920"><rect width="100%" height="100%" fill="#11161e"/><g font-family="Arial"><text x="54" y="76" font-size="44" font-weight="bold" fill="#fff">EL ANDÉN   /   Mapa de referencias</text><text x="54" y="133" font-size="25" fill="#ccd6df">@video1   ·   Movimiento 3D   /   30 s   /   24 fps   /   Una toma continua</text>${labels}<text x="1173" y="604" fill="#ff6374" font-size="25">●   Elena</text><text x="1173" y="651" fill="#5ec5ff" font-size="25">●   Tomás</text><text x="1173" y="698" fill="#fff3ac" font-size="25">▬   Sobre cerrado</text><text x="1173" y="780" fill="#ccd6df" font-size="20">Profundidad solo para revisión</text></g></svg>`;
const png = await sharp(Buffer.from(svg)).composite(cards).png().toBuffer();
await fs.writeFile(path.join(dir, "mapa.png"), png);
const map = await saveUpload(png, "mapa.png", "image/png");
project.resources.push({
  id: newId("res"),
  slug: "mapa-referencias",
  name: "03 · Mapa de referencias",
  type: "image",
  mediaId: map.id,
  note: "Reference index for production review only.",
  createdAt: time,
});
await fs.writeFile(
  path.join(dir, "referencias.json"),
  JSON.stringify(
    { projectId: project.id, shotId: shot.id, refs, video: compiled.refVideos, prompt: compiled.prompt },
    null,
    2,
  ),
);
await saveProject(project);
console.log(project.id, shot.id);
