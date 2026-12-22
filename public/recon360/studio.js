import * as T from "./three.module.js";
import { station } from "./aha-station.js";

/**
 * Estudio 3D en vivo sobre el andén de AHA.
 *
 * - Renderiza el decorado detallado y cápsulas de posición por personaje/objeto.
 * - La dirección se da por texto o voz y se ve al instante.
 * - «Crear referencia MP4» guarda la dirección en el plano y renderiza el MP4 con
 *   los mismos datos que has visto (API local de RIUI, sin gastar créditos).
 *
 * Las coordenadas de dirección son metros del plano (las mismas que usa
 * `direct_motion`); la escena AHA es una miniatura y se convierte con `place`.
 */

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const logEl = $("log");
const interimEl = $("interim");
const commandEl = $("command");
const lanesEl = $("lanes");
const scrubEl = $("scrub");
const clockEl = $("clock");
const playBtn = $("play");
const exportBtn = $("export");
const castEl = $("cast");
const toastEl = $("toast");
const busyEl = $("busy");
const helpEl = $("help");

const params = new URLSearchParams(location.search);
const S = 1 / 1.65;
const clamp = T.MathUtils.clamp;
const CAMERA_TYPES = [
  ["pov", "POV"], ["follow", "Seguir"], ["close", "Primer plano"], ["two", "Dos"],
  ["wide", "General"], ["low", "Contrapicado"], ["high", "Picado"], ["orbit", "Órbita"], ["free", "Libre"],
];
const CAMERA_TYPE_LABEL = Object.fromEntries(CAMERA_TYPES);
const CAMERA_NEEDS_ACTOR = new Set(["pov", "follow", "close", "low", "high", "orbit", "two"]);
const CAMERA_NEEDS_TWO = new Set(["two"]);
const PALETTE = [
  ["Rojo", "#ef233c"], ["Azul", "#186bff"], ["Verde", "#16bf65"], ["Amarillo", "#ffdb24"],
  ["Violeta", "#893bfc"], ["Naranja", "#ff7814"], ["Cian", "#19dce8"], ["Rosa", "#ff68b2"],
  ["Marrón", "#844323"], ["Crema", "#ffe8b0"], ["Verde azulado", "#027772"], ["Lima", "#bcfd45"],
];

/** Metros del plano a coordenadas de la escena AHA (calibrado en el motor). */
const place = ([x, y, z]) => {
  const d = 7.65 + z * S;
  return new T.Vector3(x * S - 1.595 - d * 0.0702, y * S, d);
};
/** Vuelta: coordenadas de la escena AHA a metros del plano. */
const unplace = (v) => {
  const d = v.z;
  return [(v.x + 1.595 + d * 0.0702) / S, v.y / S, (d - 7.65) / S];
};

function normalize(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function hasWord(text, word) {
  return new RegExp(`\\b${escapeRegExp(normalize(word))}\\b`).test(text);
}

const NUMBER_WORDS = {
  cero: 0, un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6,
  siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14,
  quince: 15, veinte: 20, treinta: 30, medio: 0.5, "y medio": 0.5,
};
function parseNumber(text) {
  const digits = text.match(/(\d+(?:[.,]\d+)?)/);
  if (digits) return parseFloat(digits[1].replace(",", "."));
  for (const [word, value] of Object.entries(NUMBER_WORDS)) if (hasWord(text, word)) return value;
  return null;
}

const state = {
  projectId: params.get("project") ?? "",
  shotId: params.get("shot") ?? "",
  project: null,
  assets: [],
  duration: 10,
  time: 0,
  playing: false,
  actors: [],
  selectedId: null,
  cameraSelected: false,
  cameraKeyId: null,
  landmarks: [],
  cameraKeys: [],
  cameraMode: "orbit",
  orbit: { theta: Math.PI, phi: 0.14, radius: 9, pivot: [0, 1, -4] },
  followDistance: 3,
  followHeight: 1.55,
  placing: true,
  beats: [],
  shotAction: "",
  exportWidth: 1280,
  exportFps: 24,
  busy: false,
  thinking: false,
  generating: false,
  renderController: null,
  lastDirection: null,
  quote: null,
  ready: false,
};

const selected = () => state.actors.find((actor) => actor.id === state.selectedId) ?? null;

/* ------------------------------------------------------------------ */
/* Escena y render                                                     */
/* ------------------------------------------------------------------ */

let renderer, world, camera;
const groups = new Map();
let lastFrame = 0;
let lastRender = 0;
let lastClock = 0;

function sample(keys, t) {
  if (!keys.length) return { positionM: [0, 0, 0], yawDeg: 0 };
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].atS <= t) i++;
  const a = keys[i];
  const b = keys[i + 1] ?? a;
  const u = a === b ? 0 : clamp((t - a.atS) / (b.atS - a.atS), 0, 1);
  const vec = (key) => key.map((value, j) => value + ((b.positionM?.[j] ?? value) - value) * u);
  return { positionM: vec(a.positionM), yawDeg: (a.yawDeg ?? 0) + ((b.yawDeg ?? 0) - (a.yawDeg ?? 0)) * u };
}

function fovFor(lens, aspect) {
  return (360 / Math.PI) * Math.atan(36 / (2 * aspect * (lens || 32)));
}

/** Forward direction of an actor at t, toward another actor when given. */
function actorFacing(actor, t, other) {
  const p = actorPose(actor, t).positionM;
  // Prefer the other actor of the shot, then the nearest character that is not
  // held by this one: facing a carried suitcase would point sideways.
  const target = other ?? state.actors
    .filter((entry) => entry.id !== actor.id && entry.kind === "character" && holderAt(entry, t)?.id !== actor.id)
    .map((entry) => ({ entry, distance: Math.hypot(...[0, 2].map((axis) => actorPose(entry, t).positionM[axis] - p[axis])) }))
    .sort((a, b) => a.distance - b.distance)[0]?.entry;
  if (target) {
    const q = actorPose(target, t).positionM;
    const length = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1;
    return [(q[0] - p[0]) / length, (q[2] - p[2]) / length];
  }
  const yaw = ((sample(actor.keys, t).yawDeg ?? 0) * Math.PI) / 180;
  return [Math.sin(yaw), Math.cos(yaw)];
}

/** Resolve one typed camera key at time t (it may track an actor). */
function cameraKeyPose(key, t) {
  const actor = state.actors.find((entry) => entry.id === key.actorId);
  const other = state.actors.find((entry) => entry.id === key.actor2Id);
  const p = actor ? actorPose(actor, t).positionM : [0, 0, 0];
  const height = actor?.sizeM[1] ?? 1.7;
  const [fx, fz] = actor ? actorFacing(actor, t, other) : [0, -1];
  const lens = key.focalLengthMm ?? 32;
  switch (key.type) {
    case "pov": {
      // Clear the actor's own capsule: at 0.12 m the camera sits inside it.
      const radius = (actor?.sizeM[0] ?? 0.48) / 2 + 0.1;
      const eye = [p[0] + fx * radius, p[1] + height * 0.93, p[2] + fz * radius];
      return { positionM: eye, targetM: [eye[0] + fx * 8, eye[1] - 0.2, eye[2] + fz * 8], lens: lens === 32 ? 24 : lens };
    }
    case "follow":
      return { positionM: [p[0] + 1.8, p[1] + 1.65, p[2] + 2.2], targetM: [p[0], p[1] + 1.1, p[2]], lens: lens === 32 ? 35 : lens };
    case "close":
      return { positionM: [p[0] + 1.9, p[1] + height * 0.78, p[2] + 0.2], targetM: [p[0], p[1] + height * 0.62, p[2]], lens: lens === 32 ? 50 : lens };
    case "two": {
      const q = other ? actorPose(other, t).positionM : [p[0] + 1, p[1], p[2] - 2];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      const dx = q[0] - p[0], dz = q[2] - p[2];
      const length = Math.hypot(dx, dz) || 1;
      const distance = clamp(length * 0.9 + 2, 2.5, 6);
      const side = -dz / length >= 0 ? 1 : -1;
      return { positionM: [mid[0] + side * (-dz / length) * distance, mid[1] + 1.5, mid[2] + side * (dx / length) * distance], targetM: [mid[0], mid[1] + 1.1, mid[2]], lens: lens === 32 ? 35 : lens };
    }
    case "low":
      return { positionM: [p[0] + 2.2, p[1] + 0.45, p[2] + 0.4], targetM: [p[0], p[1] + height * 0.7, p[2]], lens: lens === 32 ? 24 : lens };
    case "high":
      return { positionM: [p[0] + 1.4, p[1] + 3.1, p[2] + 0.2], targetM: [p[0], p[1] + 1, p[2]], lens: lens === 32 ? 28 : lens };
    case "orbit": {
      const angle = key.atS * 0.35;
      return { positionM: [p[0] + 3 + Math.sin(angle), p[1] + 1.8, p[2] + 2.5 + Math.cos(angle)], targetM: [p[0], p[1] + 1.1, p[2]], lens };
    }
    case "wide": {
      const positions = state.actors.map((entry) => actorPose(entry, t).positionM);
      const xs = positions.map((value) => value[0]);
      const zs = positions.map((value) => value[2]);
      const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 2);
      const pivot = [(Math.min(...xs) + Math.max(...xs)) / 2, 1.2, (Math.min(...zs) + Math.max(...zs)) / 2];
      const radius = clamp(extent * 0.7 + 5, 7, 16);
      return { positionM: [pivot[0] + Math.sin(Math.PI - 0.18) * radius, pivot[1], pivot[2] + Math.cos(Math.PI - 0.18) * radius], targetM: pivot, lens: lens === 32 ? 24 : lens };
    }
    default:
      return { positionM: [...(key.positionM ?? [0, 1.5, 5])], targetM: [...(key.targetM ?? [0, 1, -1])], lens };
  }
}

/** Camera position and target in shot metres (before the AHA miniature mapping). */
function cameraPoseM(t) {
  if (state.cameraMode === "shot" && state.cameraKeys.length) {
    const keys = state.cameraKeys;
    let i = 0;
    while (i + 1 < keys.length && keys[i + 1].atS <= t) i++;
    const a = keys[i];
    const b = keys[i + 1] ?? a;
    const pa = cameraKeyPose(a, t);
    const pb = cameraKeyPose(b, t);
    const u = a === b ? 0 : clamp((t - a.atS) / (b.atS - a.atS), 0, 1);
    const eased = u * u * (3 - 2 * u);
    const mix = (from, to) => from.map((value, j) => value + (to[j] - value) * eased);
    return { positionM: mix(pa.positionM, pb.positionM), targetM: mix(pa.targetM, pb.targetM), lens: pa.lens + (pb.lens - pa.lens) * eased };
  }
  const actor = selected();
  if (state.cameraMode === "follow" && actor) {
    const p = actorPose(actor, t).positionM;
    const yaw = state.orbit.theta;
    return {
      positionM: [p[0] + Math.sin(yaw) * state.followDistance, p[1] + state.followHeight, p[2] + Math.cos(yaw) * state.followDistance],
      targetM: [p[0], p[1] + 1.1, p[2]],
      lens: 35,
    };
  }
  const { theta, phi, radius, pivot } = state.orbit;
  return {
    positionM: [pivot[0] + Math.sin(theta) * Math.cos(phi) * radius, pivot[1] + Math.sin(phi) * radius, pivot[2] + Math.cos(theta) * Math.cos(phi) * radius],
    targetM: [...pivot],
    lens: 32,
  };
}

/** The same pose in AHA world coordinates, for rendering. */
function cameraPose(t) {
  const pose = cameraPoseM(t);
  return { positionM: place(pose.positionM), targetM: place(pose.targetM), lens: pose.lens };
}

let cameraKeySeq = 0;
const newCameraKeyId = () => `cam${Date.now().toString(36)}${cameraKeySeq++}`;

/** Write a camera key at t (type, actor and lens included) and select it. */
function setCameraKey(atS, pose, meta = {}) {
  const { lens, ...rest } = meta;
  const t = clamp(atS, 0, state.duration);
  const found = state.cameraKeys.find((key) => Math.abs(key.atS - t) < 0.04);
  if (found) {
    Object.assign(found, { positionM: [...pose.positionM], targetM: [...pose.targetM], focalLengthMm: Math.round(lens ?? pose.lens) }, rest);
    state.cameraKeyId = found.id;
    state.cameraMode = "shot";
    return found;
  }
  const entry = {
    id: newCameraKeyId(), atS: t, type: "free",
    positionM: [...pose.positionM], targetM: [...pose.targetM], focalLengthMm: Math.round(lens ?? pose.lens),
    ...rest,
  };
  state.cameraKeys.push(entry);
  state.cameraKeys.sort((a, b) => a.atS - b.atS);
  state.cameraKeyId = entry.id;
  state.cameraMode = "shot";
  return entry;
}

function selectedCameraKey() {
  return state.cameraKeys.find((key) => key.id === state.cameraKeyId)
    ?? [...state.cameraKeys].reverse().find((key) => key.atS <= state.time + 0.04)
    ?? state.cameraKeys[0]
    ?? null;
}

/** Every camera edit is undoable and refreshes the timeline in one place. */
function mutateCamera(mutate) {
  const before = snapshot();
  mutate();
  commit(before);
  renderCast();
  rebuildLanes();
  updateClock();
}

function renderScene() {
  if (!world) return;
  const pose = cameraPose(state.time);
  camera.position.copy(place(pose.positionM));
  camera.lookAt(place(pose.targetM));
  camera.fov = fovFor(pose.lens, camera.aspect);
  camera.updateProjectionMatrix();
  for (const actor of state.actors) {
    const group = groups.get(actor.id);
    if (!group) continue;
    const p = actorPose(actor, state.time);
    group.position.copy(place(p.positionM));
    group.rotation.y = (p.yawDeg * Math.PI) / 180;
    const ring = group.userData.ring;
    if (ring) ring.visible = actor.id === state.selectedId;
    const label = group.userData.label;
    if (label) {
      label.visible = actor.id === state.selectedId;
      // Keep the name readable at any distance: ~8% of the frame height.
      const distance = camera.position.distanceTo(group.position);
      const worldHeight = clamp(distance * 0.04, 0.05, 0.4);
      label.scale.set((worldHeight / S) * (label.userData.aspect ?? 3), worldHeight / S, 1);
    }
  }
  world.draw(renderer, camera);
}

const heldKeys = new Set();
window.addEventListener("keydown", (event) => {
  const target = event.target;
  if (target instanceof Element && target.closest("input, textarea, select")) return;
  if ((event.ctrlKey || event.metaKey) && event.code === "KeyZ") {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.code === "KeyY") {
    event.preventDefault();
    redo();
    return;
  }
  if (event.code === "Escape") {
    $("quote").hidden = true;
    state.quote = null;
    helpEl.classList.remove("show");
    $("help-toggle").setAttribute("aria-expanded", "false");
    return;
  }
  if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
    event.preventDefault();
    heldKeys.add(event.code);
  }
});
window.addEventListener("keyup", (event) => heldKeys.delete(event.code));
window.addEventListener("blur", () => heldKeys.clear());

function walk(dt) {
  if (state.cameraMode !== "orbit" || !heldKeys.size) return;
  const { theta } = state.orbit;
  const forward = [-Math.sin(theta), 0, -Math.cos(theta)];
  const right = [Math.cos(theta), 0, -Math.sin(theta)];
  const f = (heldKeys.has("KeyW") || heldKeys.has("ArrowUp") ? 1 : 0) - (heldKeys.has("KeyS") || heldKeys.has("ArrowDown") ? 1 : 0);
  const r = (heldKeys.has("KeyD") || heldKeys.has("ArrowRight") ? 1 : 0) - (heldKeys.has("KeyA") || heldKeys.has("ArrowLeft") ? 1 : 0);
  if (!f && !r) return;
  const speed = 4 * dt;
  state.orbit.pivot[0] = clamp(state.orbit.pivot[0] + (forward[0] * f + right[0] * r) * speed, -3, 3);
  state.orbit.pivot[2] = clamp(state.orbit.pivot[2] + (forward[2] * f + right[2] * r) * speed, -18, 18);
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0);
  lastFrame = now;
  walk(dt);
  if (state.playing) state.time = (state.time + dt) % Math.max(0.1, state.duration);
  if (now - lastRender >= 1000 / 24) {
    renderScene();
    lastRender = now;
  }
  if (now - lastClock >= 100) {
    updateClock();
    lastClock = now;
  }
  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ */
/* Construcción de la escena desde el proyecto                          */
/* ------------------------------------------------------------------ */

function defaultActorSize(asset) {
  if (asset.kind === "character") return [0.48, 1.75, 0.48];
  return [0.45, 0.42, 0.3];
}

function hydrateFromShot(shot, project, assets, options = {}) {
  const previousAsset = options.preserve ? selected()?.assetId : undefined;
  const previousTime = options.preserve ? state.time : 0;
  state.duration = shot.duration || 10;
  state.shotAction = shot.action || "";
  const location = assets.find((asset) => shot.assetIds.includes(asset.id) && asset.kind === "location");
  const scene = project.spatialScenes?.find((entry) => entry.assetId === location?.id);
  const subjects = new Map((scene?.subjects ?? []).map((subject) => [subject.assetId, subject.dimensionsM]));
  const cast = shot.assetIds
    .map((id) => assets.find((asset) => asset.id === id))
    .filter((asset) => asset && (asset.kind === "character" || asset.kind === "prop"));
  // Stable colour per asset: the same person keeps the same capsule in every
  // shot of a sequence, regardless of track order.
  const colours = new Map();
  {
    const taken = new Set();
    for (const asset of [...cast].sort((a, b) => a.id.localeCompare(b.id))) {
      let hash = 0;
      for (let i = 0; i < asset.id.length; i++) hash = (hash * 31 + asset.id.charCodeAt(i)) | 0;
      let paletteIndex = Math.abs(hash) % PALETTE.length;
      while (taken.has(paletteIndex)) paletteIndex = (paletteIndex + 1) % PALETTE.length;
      taken.add(paletteIndex);
      colours.set(asset.id, PALETTE[paletteIndex]);
    }
  }
  state.actors = cast.map((asset, index) => {
    const track = shot.motion?.tracks.find((entry) => entry.assetId === asset.id);
    const before = shot.blocking?.before?.find((pose) => pose.assetId === asset.id)?.positionM;
    const after = shot.blocking?.after?.find((pose) => pose.assetId === asset.id)?.positionM;
    const start = track?.keys[0]?.positionM ?? before ?? [1.1 - index * 0.8, 0, -index * 1.4];
    const keys = track?.keys?.length
      ? track.keys.map((key) => ({ ...key, auto: true }))
      : after && JSON.stringify(after) !== JSON.stringify(start)
        ? [{ atS: 0, positionM: start, auto: true }, { atS: state.duration, positionM: after, auto: true }]
        : [{ atS: 0, positionM: start, auto: true }];
    const firstWord = asset.name.split(/\s+/)[0];
    return {
      id: asset.id,
      assetId: asset.id,
      kind: asset.kind,
      name: asset.name,
      handle: asset.handle,
      links: [],
      // Never use a bare article ("La", "El") as an alias: it matches everywhere.
      aliases: [asset.name, asset.slug, ...(firstWord.length > 2 && !/^(el|la|los|las|un|una)$/i.test(firstWord) ? [firstWord] : [])].filter(Boolean),
      color: (colours.get(asset.id) ?? PALETTE[index % PALETTE.length])[1],
      colorName: (colours.get(asset.id) ?? PALETTE[index % PALETTE.length])[0],
      shape: track?.shape ?? (asset.kind === "character" ? "capsule" : "box"),
      sizeM: track?.sizeM ?? subjects.get(asset.id) ?? defaultActorSize(asset),
      keys,
    };
  });
  // The project already says who holds what ("closed in the woman's gloved
  // hand"): turn that text into the initial carry links so the object follows
  // its owner from the first frame, and a different end state into a handoff.
  const matchHolder = (text) => {
    if (!text) return null;
    return state.actors.find((actor) => actor.kind === "character" && [actor.handle, actor.name].filter(Boolean).some((value) => {
        const words = normalize(value).split(/\s+/);
        return [normalize(value), words.slice(0, 3).join(" "), words.slice(0, 2).join(" ")]
          .some((chunk) => chunk.length > 3 && normalize(text).includes(chunk));
      })) ?? null;
  };
  for (const actor of state.actors) {
    if (actor.kind !== "prop") continue;
    const start = matchHolder(shot.propStates?.[actor.assetId]);
    if (start) actor.links.push({ atS: 0, holderId: start.id });
    const end = matchHolder(shot.endStates?.[actor.assetId]);
    if (end && end.id !== actor.links.at(-1)?.holderId) actor.links.push({ atS: state.duration, holderId: end.id });
  }
  state.selectedId = (state.actors.find((actor) => actor.assetId === previousAsset) ?? state.actors[0])?.id ?? null;
  state.landmarks = buildLandmarks(scene);
  const camera = shot.blocking?.camera;
  const path = camera?.path?.length ? camera.path : camera?.positionM && camera?.targetM
    ? [{ atS: 0, positionM: camera.positionM, targetM: camera.targetM, focalLengthMm: camera.focalLengthMm },
       { atS: state.duration, positionM: camera.positionM, targetM: camera.targetM, focalLengthMm: camera.focalLengthMm }]
    : [];
  const previousCamera = JSON.stringify(state.cameraKeys);
  const previousMode = state.cameraMode;
  state.cameraKeys = path.map((key, index) => ({ ...key, id: key.id ?? `cam${index + 1}`, type: key.type ?? "free" }));
  state.cameraKeyId = state.cameraKeys[0]?.id ?? null;
  const sameCamera = JSON.stringify(state.cameraKeys) === previousCamera;
  state.cameraMode = options.preserve && sameCamera ? previousMode : path.length ? "shot" : "orbit";
  scrubEl.max = String(state.duration);
  state.time = clamp(previousTime, 0, state.duration);
}

function seedDemo() {
  state.duration = 10;
  state.actors = [
    { id: "elena", assetId: "", kind: "character", name: "Elena", handle: "the woman in the garnet coat", links: [], aliases: ["elena", "la mujer"], color: "#ef233c", colorName: "Rojo", shape: "capsule", sizeM: [0.48, 1.75, 0.48], keys: [{ atS: 0, positionM: [1.09, 0, 0] }, { atS: 4, positionM: [1.09, 0, -3] }, { atS: 10, positionM: [1.1, 0, -8] }] },
    { id: "tomas", assetId: "", kind: "character", name: "Tomás", handle: "the man in the grey overcoat", links: [], aliases: ["tomas", "el hombre"], color: "#186bff", colorName: "Azul", shape: "capsule", sizeM: [0.52, 1.82, 0.52], keys: [{ atS: 0, positionM: [-0.54, 0.25, -12] }, { atS: 6, positionM: [0.68, 0, -8.3] }, { atS: 10, positionM: [0.8, 0, -6] }] },
    { id: "maleta", assetId: "", kind: "prop", name: "Maleta", handle: "the brown leather suitcase", links: [], aliases: ["maleta", "la maleta"], color: "#844323", colorName: "Marrón", shape: "box", sizeM: [0.47, 0.58, 0.24], keys: [{ atS: 0, positionM: [0.52, 0, 0] }, { atS: 10, positionM: [0.52, 0, 0] }] },
  ];
  state.actors.forEach((actor) => actor.keys.forEach((key) => { key.auto = true; }));
  state.selectedId = state.actors[0].id;
  state.landmarks = [
    { id: "clock", label: "reloj", aliases: ["reloj", "clock"], positionM: [1.12, 0, 0] },
    { id: "door", label: "puerta", aliases: ["puerta", "tren", "door"], positionM: [-0.54, 0, -12] },
    { id: "column", label: "columna", aliases: ["columna", "column"], positionM: [1.17, 0, -11.39] },
    { id: "centre", label: "centro", aliases: ["centro", "medio"], positionM: [0, 0, -5] },
    { id: "platform", label: "andén", aliases: ["anden", "plataforma"], positionM: [0, 0, 0] },
  ];
  state.cameraKeys = [
    { id: "cam1", type: "wide", atS: 0, positionM: [2.85, 1.48, 5], targetM: [1.04, 1.47, -1.14], focalLengthMm: 27 },
    { id: "cam2", type: "close", actorId: "elena", atS: 10, positionM: [2.8, 1.5, -8], targetM: [1, 1.2, -10], focalLengthMm: 27 },
  ];
  state.cameraKeyId = "cam1";
  state.cameraMode = "shot";
  scrubEl.max = "10";
}

function spanishLabel(id, label) {
  const value = normalize(`${id} ${label}`);
  if (/clock|reloj/.test(value)) return "el reloj";
  if (/door|puerta/.test(value)) return "la puerta del tren";
  if (/train|tren/.test(value)) return "el tren";
  if (/column|columna/.test(value)) return "la columna";
  if (/platform|anden/.test(value)) return "el andén";
  if (/bench|banco/.test(value)) return "el banco";
  if (/lamp|farol/.test(value)) return "el farol";
  return label;
}

function buildLandmarks(scene) {
  const aliases = (id, label) => {
    const value = normalize(`${id} ${label}`);
    const list = [id, label].filter(Boolean);
    if (/clock|reloj/.test(value)) list.push("reloj", "clock");
    if (/door|puerta|train|tren/.test(value)) list.push("puerta", "tren", "door");
    if (/column|columna/.test(value)) list.push("columna", "column");
    if (/platform|anden|andén/.test(value)) list.push("anden", "plataforma", "platform");
    return list;
  };
  const list = (scene?.anchors ?? []).map((anchor) => ({
    id: anchor.id,
    label: spanishLabel(anchor.id, anchor.label),
    aliases: aliases(anchor.id, anchor.label),
    positionM: [anchor.positionM[0], 0, anchor.positionM[2]],
  }));
  list.push({ id: "centre", label: "el centro", aliases: ["centro", "medio"], positionM: [0, 0, -5] });
  list.push({ id: "platform", label: "el andén", aliases: ["anden", "plataforma"], positionM: [0, 0, 0] });
  list.push({ id: "far", label: "el fondo", aliases: ["fondo", "final"], positionM: [0, 0, -16] });
  return list;
}

/* ------------------------------------------------------------------ */
/* Malla de cápsulas y etiquetas                                        */
/* ------------------------------------------------------------------ */

function labelSprite(text, color) {
  const canvas = document.createElement("canvas");
  const font = "600 26px system-ui, sans-serif";
  const measure = canvas.getContext("2d");
  measure.font = font;
  const pad = 14;
  canvas.width = Math.ceil(measure.measureText(text).width) + pad * 2;
  canvas.height = 44;
  const ctx = canvas.getContext("2d");
  ctx.font = font;
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 12);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#121212";
  ctx.textBaseline = "middle";
  ctx.fillText(text, pad, canvas.height / 2 + 1);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  const ratio = canvas.width / canvas.height;
  sprite.scale.set(0.7 * ratio, 0.7, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function actorGroup(actor) {
  const group = new T.Group();
  group.userData.actorId = actor.id;
  // The AHA set is a miniature (1 unit = 1.65 m): sizes are authored in metres.
  group.scale.setScalar(S);
  const [w, h, d] = actor.sizeM;
  // The station is drawn with its own baked look; an unlit material keeps the
  // blocking colour readable and independent of the set lighting.
  const material = new T.MeshBasicMaterial({ color: actor.color });
  if (actor.shape === "capsule") {
    const radius = Math.min(w, h) / 2;
    const mesh = new T.Mesh(new T.CapsuleGeometry(radius, Math.max(0.01, h - radius * 2), 8, 20), material);
    mesh.position.y = h / 2;
    group.add(mesh);
  } else {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material);
    mesh.position.y = h / 2;
    group.add(mesh);
  }
  const ring = new T.Mesh(
    new T.RingGeometry(Math.max(0.2, w * 0.8), Math.max(0.23, w * 0.8 + 0.04), 32),
    new T.MeshBasicMaterial({ color: actor.color, side: T.DoubleSide, transparent: true, opacity: 0.9 }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.01;
  ring.visible = false;
  group.add(ring);
  group.userData.ring = ring;
  const label = labelSprite(actor.name, actor.color);
  label.position.y = h + 0.15;
  label.visible = false;
  label.userData.aspect = label.scale.x / label.scale.y;
  group.userData.label = label;
  group.add(label);
  return group;
}

function syncActorMeshes() {
  if (!world) return;
  for (const [id, group] of groups) {
    if (state.actors.some((actor) => actor.id === id)) continue;
    world.scene.remove(group);
    groups.delete(id);
  }
  for (const actor of state.actors) {
    if (!groups.has(actor.id)) {
      const group = actorGroup(actor);
      world.scene.add(group);
      groups.set(actor.id, group);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Interfaz: reparto, consola, timeline                                 */
/* ------------------------------------------------------------------ */

function addMsg(role, text) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.innerHTML = role === "studio" ? text : escapeHtml(text);
  logEl.append(div);
  while (logEl.children.length > 60) logEl.firstElementChild.remove();
  logEl.scrollTop = logEl.scrollHeight;
  return div;
}

function renderCast() {
  syncDirection();
  castEl.querySelectorAll(".actor, .cast-group").forEach((element) => element.remove());
  const groups = [
    ["Personas", state.actors.filter((actor) => actor.kind === "character")],
    ["Objetos", state.actors.filter((actor) => actor.kind !== "character")],
  ];
  for (const [label, actors] of groups) {
    if (!actors.length) continue;
    const heading = document.createElement("span");
    heading.className = "cast-title cast-group";
    heading.textContent = label;
    castEl.append(heading);
    for (const actor of actors) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "actor";
      button.setAttribute("aria-pressed", String(actor.id === state.selectedId));
      const holder = holderAt(actor, state.time);
      const carrying = state.actors.filter((entry) => holderAt(entry, state.time)?.id === actor.id);
      const detail = holder
        ? `en ${holder.name}`
        : carrying.length
          ? `lleva ${carrying.map((entry) => entry.name).join(", ")}`
          : `${actor.keys.length} momento${actor.keys.length === 1 ? "" : "s"}`;
      button.innerHTML = `<i style="background:${actor.color};color:${actor.color}"></i><span>${escapeHtml(actor.name)}</span><small>${escapeHtml(detail)}</small>`;
      button.onclick = () => {
        state.selectedId = actor.id;
        state.cameraSelected = false;
        renderCast();
      };
      castEl.append(button);
    }
  }
  const cameraChip = document.createElement("button");
  cameraChip.type = "button";
  cameraChip.className = "actor";
  cameraChip.setAttribute("aria-pressed", String(state.cameraSelected));
  cameraChip.innerHTML = `<i style="background:#121212;color:#121212"></i><span>Cámara</span><small>${cameraModeLabel()}${state.cameraMode === "shot" ? ` · ${state.cameraKeys.length}` : ""}</small>`;
  cameraChip.onclick = () => {
    state.cameraSelected = true;
    renderCast();
  };
  castEl.append(cameraChip);
  renderActorStrip();
}

const cameraModeLabel = () => state.cameraMode === "shot" ? "Toma" : state.cameraMode === "follow" ? "Seguir" : "Libre";

function chipButton(label, active, onClick, title) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "key-chip" + (active ? " key-chip--on" : "");
  button.textContent = label;
  button.setAttribute("aria-pressed", String(active));
  if (title) button.title = title;
  button.onclick = onClick;
  return button;
}

function stripLabel(text) {
  return Object.assign(document.createElement("b"), { className: "strip-label", textContent: text });
}

function renderCameraStrip() {
  const strip = $("actor-strip");
  strip.hidden = false;
  $("strip-dot").style.background = "#121212";
  $("strip-name").textContent = "Cámara";
  const key = selectedCameraKey();
  $("strip-count").textContent = `${state.cameraKeys.length} clave${state.cameraKeys.length === 1 ? "" : "s"} · ${cameraModeLabel()}`;
  $("strip-delete").disabled = state.cameraMode !== "shot" || state.cameraKeys.length <= 1 || !key;
  commandEl.placeholder = "Cámara: pov de Elena, primer plano de Tomás, contrapicado…";
  const box = $("strip-keys");
  box.innerHTML = "";
  if (state.cameraMode !== "shot") {
    const note = document.createElement("span");
    note.className = "key-chip";
    note.textContent = "Vista libre: arrastra y rueda. Pulsa Toma para volver.";
    box.append(note);
    return;
  }

  const typeRow = document.createElement("div");
  typeRow.className = "strip-row";
  typeRow.append(stripLabel("Tipo"));
  for (const [type, label] of CAMERA_TYPES) {
    typeRow.append(chipButton(label, key?.type === type, () => {
      mutateCamera(() => {
        const target = key ?? setCameraKey(state.time, cameraPoseM(state.time), { type });
        target.type = type;
        if (CAMERA_NEEDS_ACTOR.has(type) && !target.actorId) target.actorId = selected()?.id ?? state.actors[0]?.id;
        if (CAMERA_NEEDS_TWO.has(type)) {
          target.actorId ??= state.actors[0]?.id;
          target.actor2Id ??= state.actors.find((actor) => actor.id !== target.actorId)?.id;
        }
        state.cameraKeyId = target.id;
        state.cameraMode = "shot";
      });
    }, `Tipo de cámara: ${label}`));
  }
  box.append(typeRow);

  const keyRow = document.createElement("div");
  keyRow.className = "strip-row";
  keyRow.append(stripLabel("Claves"));
  for (const entry of state.cameraKeys) {
    keyRow.append(chipButton(`${entry.atS.toFixed(1)}s · ${CAMERA_TYPE_LABEL[entry.type] ?? ""}`, entry.id === key?.id, () => {
      state.cameraKeyId = entry.id;
      state.time = clamp(entry.atS, 0, state.duration);
      state.cameraMode = "shot";
      renderCameraStrip();
      updateClock();
    }, "Ir a esta clave de cámara"));
  }
  keyRow.append(chipButton("+ aquí", false, () => {
    mutateCamera(() => setCameraKey(state.time, cameraPoseM(state.time), { type: "free" }));
  }, "Añadir una clave en el segundo actual"));
  keyRow.append(chipButton("limpiar", false, () => {
    mutateCamera(() => {
      const keep = selectedCameraKey();
      if (!keep) return;
      const first = state.cameraKeys[0];
      state.cameraKeys = keep.atS > 0 && first && first.id !== keep.id ? [first, keep] : [keep];
      state.cameraKeyId = keep.id;
    });
  }, "Dejar solo el inicio y esta clave"));
  box.append(keyRow);

  if (key && CAMERA_NEEDS_ACTOR.has(key.type)) {
    const actorRow = document.createElement("div");
    actorRow.className = "strip-row";
    actorRow.append(stripLabel("A"));
    for (const actor of state.actors) {
      actorRow.append(chipButton(actor.name, key.actorId === actor.id, () => {
        mutateCamera(() => {
          key.actorId = actor.id;
          if (key.actor2Id === actor.id) key.actor2Id = state.actors.find((entry) => entry.id !== actor.id)?.id;
        });
      }, `Cámara sobre ${actor.name}`));
    }
    if (CAMERA_NEEDS_TWO.has(key.type)) {
      actorRow.append(stripLabel("B"));
      for (const actor of state.actors) {
        actorRow.append(chipButton(actor.name, key.actor2Id === actor.id, () => {
          mutateCamera(() => { key.actor2Id = actor.id; });
        }, `Segundo actor: ${actor.name}`));
      }
    }
    box.append(actorRow);
  }

  if (key) {
    const lensRow = document.createElement("div");
    lensRow.className = "strip-row";
    lensRow.append(stripLabel("Lente"));
    const input = document.createElement("input");
    input.type = "number";
    input.min = "8";
    input.max = "300";
    input.step = "1";
    input.value = String(Math.round(key.focalLengthMm ?? 32));
    input.className = "lens-input";
    input.setAttribute("aria-label", "Distancia focal en milímetros");
    input.onchange = () => mutateCamera(() => { key.focalLengthMm = clamp(Number(input.value) || 32, 8, 300); });
    lensRow.append(input, Object.assign(document.createElement("span"), { className: "key-chip", textContent: "mm" }));
    box.append(lensRow);
  }
}

/** Plain-language view of the selected character's keyframes. */
function renderActorStrip() {
  if (state.cameraSelected) {
    renderCameraStrip();
    return;
  }
  const actor = selected();
  const strip = $("actor-strip");
  if (!actor) {
    strip.hidden = true;
    return;
  }
  strip.hidden = false;
  $("strip-dot").style.background = actor.color;
  $("strip-name").textContent = actor.name;
  const holder = holderAt(actor, state.time);
  const carrying = state.actors.filter((entry) => holderAt(entry, state.time)?.id === actor.id).map((entry) => entry.name);
  $("strip-count").textContent = `${actor.keys.length} momento${actor.keys.length === 1 ? "" : "s"}${holder ? ` · en ${holder.name}` : carrying.length ? ` · lleva ${carrying.join(", ")}` : ""}`;
  $("strip-delete").disabled = actor.keys.length <= 1;
  commandEl.placeholder = `${actor.name}: espera 2 segundos, camina al reloj…`;
  const box = $("strip-keys");
  box.innerHTML = "";
  const keyRow = document.createElement("div");
  keyRow.className = "strip-row";
  box.append(keyRow);
  actor.keys.forEach((key, index) => {
    const previous = actor.keys[index - 1];
    const same = previous && JSON.stringify(previous.positionM) === JSON.stringify(key.positionM);
    const label = index === 0 ? "inicio" : same ? "espera" : "movimiento";
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "key-chip";
    chip.textContent = `${key.atS.toFixed(1)}s · ${label}`;
    chip.title = `Ir al segundo ${key.atS.toFixed(1)}`;
    chip.onclick = () => {
      state.time = clamp(key.atS, 0, state.duration);
      updateClock();
    };
    keyRow.append(chip);
  });
}

const QUICK_ACTIONS = [
  ["Espera", "espera 2 segundos"],
  ["Camina", "camina a "],
  ["Corre", "corre a "],
  ["Saluda", "saluda a "],
  ["Golpea", "da un puñetazo a "],
  ["Mira", "mira a "],
  ["Aquí", "aquí"],
  ["Lleva", "lleva "],
  ["Suelta", "suelta "],
  ["Borra", "borra lo último"],
];

function renderQuickActions() {
  const box = $("quick-actions");
  for (const [label, text] of QUICK_ACTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = () => {
      commandEl.value = text;
      commandEl.focus();
    };
    box.append(button);
  }
}

const CAMERA_HINT = {
  shot: "La cámara guardada del plano, segundo a segundo.",
  follow: "La cámara sigue a quien tengas seleccionado.",
  orbit: "Mueve la vista tú: arrastra para mirar y usa la rueda para acercarte.",
};
function renderCameraBar() {
  for (const button of document.querySelectorAll("#camera-bar button")) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === state.cameraMode));
  }
  const hint = $("camera-hint");
  if (hint) hint.textContent = CAMERA_HINT[state.cameraMode] ?? "";
}

let placement = null;
const subject = $("subject");
function setPlacement(tool) {
  placement = tool;
  canvas.classList.toggle("placing", !!tool);
  for (const id of ["place", "walk"]) $(id).setAttribute("aria-pressed", String(tool === id));
  $("guide").textContent = tool
    ? (tool === "walk" ? "Toca el suelo donde debe terminar el movimiento." : "Toca el suelo para fijar su posición en este instante.") + " Pulsa Esc para cancelar."
    : state.cameraSelected || !selected()
      ? (state.actors.length ? "Ajusta la cámara o elige a alguien del reparto." : "Añade un personaje al plano para moverlo aquí.")
      : "Toca el suelo para colocarlo, o escribe qué hace.";
}
function syncDirection() {
  subject.replaceChildren(...state.actors.map(actor => new Option(actor.name, actor.id)), new Option("Cámara", ""));
  subject.value = state.cameraSelected ? "" : selected()?.id ?? "";
  $("movement").hidden = !subject.value;
  setPlacement(null);
}
subject.onchange = () => {
  state.cameraSelected = !subject.value;
  if (subject.value) state.selectedId = subject.value;
  renderCast();
};
for (const id of ["place", "walk"]) $(id).onclick = () => {
  state.playing = false;
  updateClock();
  if (id === "walk" && state.duration - state.time < 0.05) return toast("Retrocede en la línea de tiempo para dejar espacio al movimiento.");
  setPlacement(placement === id ? null : id);
};
window.addEventListener("keydown", event => {
  if (event.key === "Escape") setPlacement(null);
});
$("center").onclick = () => {
  const actor = selected();
  if (!actor) return;
  const [x,y,z] = actorPose(actor, state.time).positionM;
  state.cameraMode = "orbit";
  Object.assign(state.orbit, {pivot:[x,y+1,z], radius:4, phi:0.22});
  renderCast();
  updateClock();
};
for (const [id, delta] of [["turn-left", 15], ["turn-right", -15]]) $(id).onclick = () => {
  const actor = selected();
  if (!actor) return;
  state.playing = false;
  const before = snapshot();
  const pose = actorPose(actor, state.time);
  if (holderAt(actor, state.time)) dropCarry(actor);
  setKey(actor, state.time, pose.positionM, (pose.yawDeg ?? 0) + delta);
  commit(before);
  rebuildLanes();
  renderCast();
  updateClock();
};

function rebuildLanes() {
  lanesEl.innerHTML = "";
  const cameraRow = document.createElement("div");
  cameraRow.className = "lane";
  cameraRow.innerHTML = `<b>Cámara</b><div class="lane-track"></div>`;
  const cameraTrack = cameraRow.querySelector(".lane-track");
  for (const key of state.cameraMode === "shot" ? state.cameraKeys : []) {
    const mark = document.createElement("i");
    mark.style.left = `${clamp(key.atS / Math.max(0.1, state.duration), 0, 1) * 100}%`;
    mark.style.background = "#121212";
    cameraTrack.append(mark);
  }
  lanesEl.append(cameraRow);
  for (const actor of state.actors) {
    const row = document.createElement("div");
    row.className = "lane";
    row.innerHTML = `<b>${escapeHtml(actor.name)}</b><div class="lane-track"></div>`;
    const track = row.querySelector(".lane-track");
    for (const key of actor.keys) {
      const mark = document.createElement("i");
      mark.style.left = `${clamp(key.atS / Math.max(0.1, state.duration), 0, 1) * 100}%`;
      mark.style.background = actor.color;
      track.append(mark);
    }
    lanesEl.append(row);
  }
  const playhead = document.createElement("i");
  playhead.id = "playhead";
  lanesEl.append(playhead);
  updateCameraHelper();
}

let cameraHelper = null;

/** In Libre/Seguir, draw the Toma camera path so it can be seen from outside. */
function updateCameraHelper() {
  if (!world) return;
  if (cameraHelper) {
    world.scene.remove(cameraHelper);
    cameraHelper.geometry.dispose();
    cameraHelper.material.dispose();
    cameraHelper = null;
  }
  if (state.cameraMode === "shot" || state.cameraKeys.length < 2) return;
  const geometry = new T.BufferGeometry().setFromPoints(state.cameraKeys.map((key) => place(key.positionM)));
  cameraHelper = new T.Line(geometry, new T.LineBasicMaterial({ color: 0xdb2777, transparent: true, opacity: 0.85 }));
  world.scene.add(cameraHelper);
}

function updateClock() {
  clockEl.innerHTML = `${state.time.toFixed(1).padStart(4, "0")} <span>/ ${state.duration.toFixed(1)} s</span>`;
  scrubEl.value = String(state.time);
  playBtn.textContent = state.playing ? "❚❚" : "▶";
  playBtn.setAttribute("aria-label", state.playing ? "Pausar" : "Reproducir");
  const playhead = document.getElementById("playhead");
  if (playhead) {
    const ratio = clamp(state.time / Math.max(0.1, state.duration), 0, 1);
    playhead.style.left = `${70 + Math.max(0, lanesEl.clientWidth - 70) * ratio}px`;
  }
  renderCameraBar();
}

function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

function showBusy(on, title, cancellable = false) {
  state.busy = on;
  busyEl.hidden = !on;
  exportBtn.disabled = on;
  $("busy-cancel").hidden = !cancellable;
  $("busy-note").textContent = on
    ? "Preparo la escena, guardo la dirección y codifico el MP4. Es local y gratis."
    : "";
  const bar = $("busy-bar");
  bar.classList.remove("live");
  bar.style.width = "";
  if (!on) state.renderController = null;
  if (title) $("busy-title").textContent = title;
}

function setRenderProgress(frame, frames) {
  const bar = $("busy-bar");
  bar.classList.add("live");
  bar.style.width = `${clamp((frame / Math.max(1, frames)) * 100, 0, 100).toFixed(1)}%`;
  $("busy-note").textContent = `Fotograma ${frame} de ${frames} · ${((frame / Math.max(1, frames)) * 100).toFixed(0)}%`;
}

/* ------------------------------------------------------------------ */
/* Edición de la dirección                                             */
/* ------------------------------------------------------------------ */

function setKey(actor, atS, positionM, yawDeg) {
  const t = clamp(atS, 0, state.duration);
  const found = actor.keys.find((key) => Math.abs(key.atS - t) < 0.04);
  if (found) {
    found.positionM = [...positionM];
    found.auto = false;
    if (yawDeg !== undefined) found.yawDeg = yawDeg;
  } else {
    actor.keys.push({ atS: t, positionM: [...positionM], auto: false, ...(yawDeg !== undefined ? { yawDeg } : {}) });
    actor.keys.sort((a, b) => a.atS - b.atS);
  }
}

function moveTo(actor, target, speed = 1.2) {
  if (holderAt(actor, state.time)) dropCarry(actor);
  const from = sample(actor.keys, state.time).positionM;
  setKey(actor, state.time, from);
  const distance = Math.hypot(target[0] - from[0], target[2] - from[2]);
  const travel = Math.max(0.6, distance / speed);
  const end = Math.min(state.duration, state.time + travel);
  setKey(actor, end, [target[0], from[1], target[2]]);
  // Old automatic marks after the arrival would drag the actor back to where
  // the shot used to end. Keep only the marks the user has directed.
  actor.keys = actor.keys.filter((key) => !key.auto || key.atS <= end + 0.04);
  return `${actor.name} llega en ${(end - state.time).toFixed(1)} s (${distance.toFixed(1)} m).`;
}

function hold(actor, seconds) {
  const position = sample(actor.keys, state.time).positionM;
  setKey(actor, state.time, position);
  setKey(actor, Math.min(state.duration, state.time + seconds), position);
  return `${actor.name}: ${seconds.toFixed(1)} s sin moverse.`;
}

function mentionActor(text) {
  return state.actors.find((actor) => actor.aliases.some((alias) => hasWord(text, alias))) ?? null;
}

function pickActor(text) {
  const found = mentionActor(text);
  if (found) state.selectedId = found.id;
  return found ?? selected();
}

function pickLandmark(text) {
  const sorted = [...state.landmarks].sort((a, b) => (b.aliases.join(" ").length) - (a.aliases.join(" ").length));
  return sorted.find((landmark) => landmark.aliases.some((alias) => hasWord(text, alias))) ?? null;
}

function holderAt(actor, t) {
  let holderId = null;
  for (const link of actor.links ?? []) {
    if (link.atS <= t + 1e-6) holderId = link.holderId;
    else break;
  }
  return holderId ? state.actors.find((entry) => entry.id === holderId) ?? null : null;
}

function handOffset(holder) {
  const [, height] = holder.sizeM;
  return holder.shape === "capsule" ? [0.3, height * 0.61, 0.2] : [0, height + 0.08, 0.18];
}

/** A carried prop follows its holder's hand; a free one follows its own keys. */
function actorPose(actor, t) {
  const holder = holderAt(actor, t);
  if (!holder) return sample(actor.keys, t);
  const pose = sample(holder.keys, t);
  const yaw = ((pose.yawDeg ?? 0) * Math.PI) / 180;
  const [ox, oy, oz] = handOffset(holder);
  return {
    positionM: [
      pose.positionM[0] + ox * Math.cos(yaw) + oz * Math.sin(yaw),
      pose.positionM[1] + oy,
      pose.positionM[2] - ox * Math.sin(yaw) + oz * Math.cos(yaw),
    ],
    yawDeg: pose.yawDeg ?? 0,
  };
}

function setCarry(prop, holder, atS = state.time) {
  prop.links = (prop.links ?? []).filter((link) => link.atS < atS - 0.04);
  prop.links.push({ atS: clamp(atS, 0, state.duration), holderId: holder.id });
  prop.links.sort((a, b) => a.atS - b.atS);
}

function dropCarry(prop, atS = state.time) {
  const carried = actorPose(prop, Math.max(0, atS - 0.01));
  prop.links = (prop.links ?? []).filter((link) => link.atS < atS - 0.04);
  prop.links.push({ atS: clamp(atS, 0, state.duration), holderId: null });
  setKey(prop, atS, carried.positionM);
}

/** First whole-word occurrence, so "el" never matches inside "Elena". */
function aliasPosition(text, alias) {
  const needle = normalize(alias);
  if (needle.length < 3) return -1;
  let from = 0;
  while (from <= text.length) {
    const index = text.indexOf(needle, from);
    if (index < 0) return -1;
    const before = text[index - 1];
    const after = text[index + needle.length];
    if ((!before || !/[a-z0-9]/.test(before)) && (!after || !/[a-z0-9]/.test(after))) return index;
    from = index + 1;
  }
  return -1;
}

function mentionedActors(text) {
  return state.actors
    .map((actor) => {
      const positions = actor.aliases.map((alias) => aliasPosition(text, alias)).filter((index) => index >= 0);
      return { actor, at: positions.length ? Math.min(...positions) : Infinity };
    })
    .filter((entry) => Number.isFinite(entry.at))
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.actor);
}

function screenGroundPosition() {
  const raycaster = new T.Raycaster();
  raycaster.setFromCamera(new T.Vector2(0, -0.15), camera);
  const hit = new T.Vector3();
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  if (!raycaster.ray.intersectPlane(plane, hit)) return null;
  return unplace(hit);
}

function scaleActor(actor, factor) {
  const first = actor.keys[0]?.atS ?? 0;
  actor.keys = actor.keys.map((key, index) => index === 0 ? key : { ...key, atS: clamp(first + (key.atS - first) * factor, 0, state.duration) });
  return `${actor.name}: tiempos ×${factor.toFixed(2)}.`;
}

function dedupe(keys) {
  const out = [];
  for (const key of keys) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.atS - key.atS) < 0.04) out[out.length - 1] = key;
    else out.push(key);
  }
  return out;
}

/** Sample a carried prop's resolved path so the exported MP4 follows the hand. */
function bakedKeys(actor) {
  const step = Math.max(0.5, state.duration / 60);
  const times = new Set([0, state.duration]);
  for (let t = step; t < state.duration; t += step) times.add(Number(t.toFixed(2)));
  for (const link of actor.links ?? []) times.add(clamp(link.atS, 0, state.duration));
  return [...times].sort((a, b) => a - b).map((t) => ({ atS: t, positionM: actorPose(actor, t).positionM }));
}

function normalisedKeys(keys) {
  const sorted = dedupe([...keys].sort((a, b) => a.atS - b.atS).map((key) => ({ ...key, atS: clamp(key.atS, 0, state.duration) })));
  if (!sorted.length) return [];
  if (sorted[0].atS > 0.001) sorted.unshift({ ...sorted[0], atS: 0 });
  return sorted;
}

function exportCameraKeys() {
  if (state.cameraMode === "shot" && state.cameraKeys.length) {
    const keys = dedupe([...state.cameraKeys].sort((a, b) => a.atS - b.atS).map((key) => ({ ...key, atS: clamp(key.atS, 0, state.duration) })));
    if (keys[0].atS > 0.001) keys.unshift({ ...keys[0], atS: 0 });
    return keys.slice(0, 48);
  }
  const count = Math.min(47, Math.max(2, Math.ceil(state.duration)));
  return Array.from({ length: count + 1 }, (_, index) => {
    const atS = (index / count) * state.duration;
    const pose = cameraPoseM(atS);
    return { atS, positionM: pose.positionM, targetM: pose.targetM, focalLengthMm: Math.round(pose.lens) };
  });
}

/* ------------------------------------------------------------------ */
/* Órdenes en lenguaje natural                                         */
/* ------------------------------------------------------------------ */

const HELP = "Puedo mover personajes y objetos, cambiar tiempos y cámara, y renderizar la referencia. Ejemplos: «Elena espera 2 segundos», «Tomás camina a la puerta», «cámara sigue a Elena», «primer plano de Tomás», «cámara general», «a los 8 segundos», «haz la animación».";

function dispatch(raw) {
  const text = normalize(raw);
  if (!text) return "";

  if (/(ayuda|que puedo|comandos|help)/.test(text)) return HELP;

  if (/(descarta|borra|tira|olvida).*(borrador)/.test(text)) return resetToShot();

  if (/(reproduce|play|dale|continua|sigue la toma)/.test(text) && !/sigue a/.test(text)) {
    state.playing = true;
    return "Reproduciendo la toma.";
  }
  if (/(pausa|deten|para la toma|stop)/.test(text)) {
    state.playing = false;
    return "Toma en pausa.";
  }
  if (/(reinicia|desde cero|vuelve al principio)/.test(text)) {
    state.time = 0;
    return "De vuelta al inicio.";
  }
  const duration = text.match(/(?:dura|duracion|que dure)\s+([\w.,]+)/);
  if (duration) {
    const value = clamp(parseNumber(duration[1]) ?? state.duration, 1, 30);
    state.duration = value;
    scrubEl.max = String(value);
    state.time = Math.min(state.time, value);
    for (const actor of state.actors) actor.keys = actor.keys.filter((key) => key.atS <= value + 0.001);
    return `La toma dura ${value.toFixed(1)} s.`;
  }
  const seek = text.match(/(?:a los|al segundo|en el segundo|salta a)\s+([\w.,]+)/);
  if (seek && !mentionActor(text)) {
    const value = parseNumber(seek[1]);
    if (value !== null) {
      state.time = clamp(value, 0, state.duration);
      return `En el segundo ${state.time.toFixed(1)}.`;
    }
  }

  if (/camara|encuadre|plano|pov|lateral|mira a|contrapicado|picado/.test(text)) {
    const actor = pickActor(text);
    const other = state.actors.find((entry) => entry.id !== actor?.id && entry.aliases.some((alias) => hasWord(text, alias)));
    const setType = (type) => setCameraKey(state.time, cameraPoseM(state.time), {
      type,
      ...(actor ? { actorId: actor.id } : {}),
      ...(other ? { actor2Id: other.id } : {}),
    });
    if (/(fija|fijar|ancla|guarda|congela).*camara|camara (aqui|en este momento)/.test(text)) {
      setCameraKey(state.time, cameraPoseM(state.time), { type: "free" });
      return `Cámara fijada en el segundo ${state.time.toFixed(1)}.`;
    }
    if (/(borra|quita).*camara/.test(text)) {
      const key = selectedCameraKey();
      if (key && state.cameraKeys.length > 1) state.cameraKeys = state.cameraKeys.filter((entry) => entry.id !== key.id);
      return "He quitado esa clave de cámara.";
    }
    if (/\blibre\b/.test(text)) {
      state.cameraMode = "orbit";
      return "Cámara libre: arrastra para mirar.";
    }
    if (/\b(toma|plano guardado)\b/.test(text)) {
      state.cameraMode = "shot";
      return "Cámara de la toma.";
    }
    if (/(mira|apunta|enfoca) a/.test(text) && actor) {
      const key = selectedCameraKey();
      if (key) {
        if (key.type === "free") {
          const p = actorPose(actor, state.time).positionM;
          key.targetM = [p[0], p[1] + 1.1, p[2]];
        } else key.actor2Id = actor.id;
      }
      return `La cámara mira a ${actor.name}.`;
    }
    if (/(pov|punto de vista|ojos de)/.test(text) && actor) {
      setType("pov");
      return `POV de ${actor.name}.`;
    }
    if (/(plano de dos|dos plano|a dos)/.test(text)) {
      setType("two");
      return "Plano de dos.";
    }
    if (/(primer plano|detalle|close)/.test(text) && actor) {
      setType("close");
      return `Primer plano de ${actor.name}.`;
    }
    if (/(contrapicado|desde abajo|angulo bajo)/.test(text) && actor) {
      setType("low");
      return `Contrapicado de ${actor.name}.`;
    }
    if (/(picado|desde arriba|angulo alto|cenital)/.test(text) && actor) {
      setType("high");
      return `Picado de ${actor.name}.`;
    }
    if (/sigue|seguir/.test(text) && actor) {
      setType("follow");
      return `Seguir a ${actor.name}.`;
    }
    if (/(orbita|gira|roda|alrededor)/.test(text)) {
      setType("orbit");
      return "Órbita alrededor de la escena.";
    }
    if (/(general|amplio|wide|abierto)/.test(text)) {
      setType("wide");
      return "Plano general.";
    }
    if (/(lateral|perfil)/.test(text)) {
      setType("orbit");
      return "Vista lateral en órbita.";
    }
    const landmark = pickLandmark(text);
    if (landmark && /(desde|en|pon|coloca)/.test(text)) {
      const target = actor ? actorPose(actor, state.time).positionM : [0, 0, -5];
      setCameraKey(state.time, { positionM: [landmark.positionM[0], 1.6, landmark.positionM[2]], targetM: target, lens: 32 }, { type: "free" });
      return `Cámara en ${landmark.label}.`;
    }
  }

  const actor = pickActor(text);
  if (actor && /(mas rapido|acelera)/.test(text)) return scaleActor(actor, 0.75);
  if (actor && /(mas lento|frena)/.test(text)) return scaleActor(actor, 1.33);

  if (actor && /(borra|quita|elimina)/.test(text)) {
    if (actor.keys.length > 1) actor.keys.pop();
    return `He quitado la última marca de ${actor.name}.`;
  }
  if (actor && /(espera|quieto|se queda|se detiene)/.test(text)) {
    const seconds = parseNumber(text) ?? 2;
    return hold(actor, seconds);
  }
  if (actor && /(empieza|arranca)/.test(text) && /(en|a los)/.test(text)) {
    const value = parseNumber(text);
    if (value !== null) {
      const delta = value - (actor.keys[0]?.atS ?? 0);
      actor.keys = actor.keys.map((key) => ({ ...key, atS: clamp(key.atS + delta, 0, state.duration) }));
      if (actor.keys[0].atS > 0.001) actor.keys.unshift({ ...actor.keys[0], atS: 0 });
      return `${actor.name} empieza en el segundo ${value.toFixed(1)}.`;
    }
  }

  const mentioned = mentionedActors(text);
  const propAmong = mentioned.find((entry) => entry.kind === "prop");
  if (/(lleva|coge|sostiene|agarra|tiene)/.test(text) && mentioned.length) {
    const prop = propAmong ?? (selected()?.kind === "prop" ? selected() : null);
    const holder = mentioned.find((entry) => entry !== prop) ?? (selected()?.kind === "character" ? selected() : null);
    if (prop && holder) {
      setCarry(prop, holder);
      return `${holder.name} lleva ${prop.name}.`;
    }
    return "Dime quién lleva qué: «Elena lleva la carta».";
  }
  if (/(\bda\b|entrega|pasa|devuelve)/.test(text) && propAmong && !/(punetazo|golpea|abraza|besa|saluda)/.test(text)) {
    const rest = mentioned.filter((entry) => entry !== propAmong);
    const holder = rest[0] ?? holderAt(propAmong, state.time);
    const recipient = rest[1] ?? null;
    if (!recipient) return `¿A quién le da ${propAmong.name}? Di «${holder?.name ?? "Elena"} da ${propAmong.name} a Tomás».`;
    setCarry(propAmong, recipient);
    return `${propAmong.name} pasa de ${holder?.name ?? "su sitio"} a ${recipient.name}.`;
  }
  if (/(suelta|soltar|deja)\b/.test(text) && (propAmong || selected()?.kind === "prop")) {
    const prop = propAmong ?? selected();
    if (prop) {
      dropCarry(prop);
      return `${prop.name} se queda libre donde estaba.`;
    }
  }

  const landmark = pickLandmark(text);
  const moving = /(ve|vaya|camina|corre|mueve|muévete|coloca|entra|sube|baja|lleva|acerca|hasta)/.test(text);
  if (actor && (moving || landmark || /\baqui\b/.test(text))) {
    if (landmark) return moveTo(actor, landmark.positionM);
    if (/\baqui\b/.test(text)) {
      const position = screenGroundPosition();
      if (!position) return "No encuentro el suelo en ese punto del encuadre.";
      return moveTo(actor, position);
    }
    const other = state.actors.find((entry) => entry.id !== actor.id && entry.aliases.some((alias) => hasWord(text, alias)));
    if (other) {
      const target = sample(other.keys, state.time).positionM;
      return moveTo(actor, [target[0] + 0.6, target[1], target[2]]);
    }
  }

  if (actor && /(punetazo|golpea|empuja|abraza|saluda|da la mano|besa|entrega)/.test(text)) {
    const other = state.actors.find((entry) => entry.id !== actor.id && entry.aliases.some((alias) => hasWord(text, alias)));
    const from = sample(actor.keys, state.time).positionM;
    const target = other ? sample(other.keys, state.time).positionM : [from[0] + 1, from[1], from[2] - 1];
    const direction = [target[0] - from[0], target[2] - from[2]];
    const length = Math.hypot(...direction) || 1;
    const lunge = [from[0] + (direction[0] / length) * 0.55, from[1], from[2] + (direction[1] / length) * 0.55];
    setKey(actor, state.time, from);
    setKey(actor, Math.min(state.duration, state.time + 0.35), lunge);
    setKey(actor, Math.min(state.duration, state.time + 0.9), from);
    const verb = /(abraza)/.test(text) ? "embraces" : /(besa)/.test(text) ? "kisses" : /(entrega|da la mano)/.test(text) ? "hands something to" : /(empuja)/.test(text) ? "pushes" : /(saluda)/.test(text) ? "waves at" : "lunges toward";
    state.beats.push(`At ${state.time.toFixed(1)} s ${actor.handle || actor.name} ${verb} ${other?.handle || "the other person"}.`);
    return `${actor.name} ${verb === "lunges toward" ? "va hacia" : verb} ${other?.name ?? "el otro"}.`;
  }

  if (/(mas rapido)/.test(text)) {
    state.actors.forEach((entry) => scaleActor(entry, 0.8));
    return "Toda la toma un poco más rápida.";
  }
  if (/(mas lento)/.test(text)) {
    state.actors.forEach((entry) => scaleActor(entry, 1.25));
    return "Toda la toma un poco más lenta.";
  }
  if (/(haz|genera|saca|exporta|renderiza).*(animacion|video|mp4|referencia)/.test(text)) {
    void exportReference();
    return "Preparando la referencia…";
  }
  if (actor && /(selecciona|elige)/.test(text)) return `Seleccionado: ${actor.name}.`;

  return "No te he entendido. Prueba «Elena espera 2 segundos», «Tomás camina a la puerta», «cámara sigue a Elena» o «haz la animación».";
}

/* ------------------------------------------------------------------ */
/* Historial, borrador y fallback al asistente                          */
/* ------------------------------------------------------------------ */

const history = { past: [], future: [] };

function snapshot() {
  return JSON.stringify({
    duration: state.duration,
    time: state.time,
    actors: Object.fromEntries(state.actors.map((actor) => [actor.id, { keys: actor.keys, links: actor.links ?? [] }])),
    cameraKeys: state.cameraKeys,
    cameraMode: state.cameraMode,
    orbit: state.orbit,
    followDistance: state.followDistance,
    followHeight: state.followHeight,
    selectedId: state.selectedId,
    beats: state.beats,
    shotAction: state.shotAction,
  });
}

function restore(raw) {
  const saved = JSON.parse(raw);
  state.duration = saved.duration ?? state.duration;
  state.time = clamp(saved.time ?? 0, 0, state.duration);
  for (const actor of state.actors) {
    const savedActor = saved.actors?.[actor.id];
    // Older drafts stored the key list directly.
    if (Array.isArray(savedActor)) actor.keys = savedActor;
    else if (savedActor) {
      if (savedActor.keys) actor.keys = savedActor.keys;
      actor.links = savedActor.links ?? [];
    }
  }
  state.cameraKeys = saved.cameraKeys ?? [];
  state.cameraMode = saved.cameraMode ?? "orbit";
  if (saved.orbit) state.orbit = saved.orbit;
  state.followDistance = saved.followDistance ?? 3;
  state.followHeight = saved.followHeight ?? 1.55;
  if (state.actors.some((actor) => actor.id === saved.selectedId)) state.selectedId = saved.selectedId;
  state.beats = saved.beats ?? [];
  state.shotAction = saved.shotAction ?? "";
  state.cameraKeyId = null;
  scrubEl.max = String(state.duration);
  renderCast();
  rebuildLanes();
  updateClock();
}

function commit(before) {
  const after = snapshot();
  if (after === before) return false;
  history.past.push(before);
  if (history.past.length > 40) history.past.shift();
  history.future.length = 0;
  autosave();
  return true;
}

function undo() {
  const previous = history.past.pop();
  if (!previous) return toast("Nada que deshacer.");
  history.future.push(snapshot());
  restore(previous);
  autosave();
}

function redo() {
  const next = history.future.pop();
  if (!next) return toast("Nada que rehacer.");
  history.past.push(snapshot());
  restore(next);
  autosave();
}

const draftKey = () => `riui.studio.${state.projectId || "demo"}.${state.shotId || "shot"}`;

function autosave() {
  if (!state.projectId) return;
  try {
    localStorage.setItem(draftKey(), JSON.stringify({ at: Date.now(), data: snapshot() }));
  } catch {
    /* Sin almacenamiento: el estudio sigue funcionando en memoria. */
  }
}

function restoreDraft() {
  try {
    const raw = localStorage.getItem(draftKey());
    if (!raw) return false;
    const draft = JSON.parse(raw);
    if (!draft?.data) return false;
    restore(draft.data);
    const time = new Date(draft.at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    addMsg("system", `Borrador restaurado (${time}). Di «descarta el borrador» para volver al plano.`);
    return true;
  } catch {
    return false;
  }
}

/** Drop the local draft and read the direction back from the saved shot. */
function resetToShot() {
  if (!state.project) return "Abre el estudio desde un proyecto.";
  const shot = state.project.shots.find((entry) => entry.id === state.shotId);
  if (!shot) return "No encuentro el plano.";
  try {
    localStorage.removeItem(draftKey());
  } catch {}
  hydrateFromShot(shot, state.project, state.assets);
  syncActorMeshes();
  renderCast();
  rebuildLanes();
  updateClock();
  return "Dirección restaurada desde el plano.";
}

async function refreshFromProject() {
  const response = await fetch(`/api/projects/${state.projectId}`);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "No se pudo releer el proyecto.");
  state.project = payload.project;
  state.assets = payload.assets ?? [];
  const shot = payload.project.shots.find((entry) => entry.id === state.shotId);
  if (!shot) return false;
  hydrateFromShot(shot, payload.project, state.assets, { preserve: true });
  syncActorMeshes();
  renderCast();
  rebuildLanes();
  updateClock();
  return true;
}

/**
 * Open-ended orders the local grammar cannot parse go to the RIUI assistant,
 * which knows the project and the directing rules. Direction edits are routine
 * and apply in the same turn; afterwards the studio re-reads the shot.
 */
async function assistantFallback(raw, fallbackReply) {
  if (!state.projectId || state.thinking) {
    if (fallbackReply) addMsg("studio", fallbackReply);
    return;
  }
  state.thinking = true;
  commandEl.disabled = true;
  const before = snapshot();
  addMsg("system", "No lo he pillado. Se lo pido al asistente…");
  try {
    const response = await fetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        projectId: state.projectId,
        messages: [{
          role: "user",
          content: `Estudio 3D en directo, plano ${state.shotId}. Usa direct_motion sobre este plano (no crees otro plano) para: ${raw}`,
        }],
      }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? "El asistente no está disponible.");
    if (payload.reply) addMsg("studio", escapeHtml(payload.reply));
    if (payload.changes?.length) addMsg("system", `Cambios: ${escapeHtml(payload.changes.join(" · "))}`);
    if (payload.actionIds?.length && !payload.changes?.length) addMsg("system", "Hay una propuesta pendiente de confirmar en el panel del asistente del proyecto.");
    await refreshFromProject();
    commit(before);
  } catch (error) {
    addMsg("error", error.message);
    if (fallbackReply) addMsg("studio", fallbackReply);
  } finally {
    state.thinking = false;
    commandEl.disabled = false;
    commandEl.focus();
  }
}

function runCommand(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return;
  const normalized = normalize(value);
  if (/^(deshaz|deshacer|undo)( eso| esto)?$/.test(normalized)) {
    addMsg("user", value);
    undo();
    commandEl.value = "";
    return;
  }
  if (/^(rehaz|rehacer|redo)( eso| esto)?$/.test(normalized)) {
    addMsg("user", value);
    redo();
    commandEl.value = "";
    return;
  }
  addMsg("user", value);
  const before = snapshot();
  const replies = [];
  let fallback = false;
  for (const part of splitCommands(value)) {
    try {
      const reply = dispatch(part);
      if (/^No te he entendido/.test(reply)) fallback = true;
      else if (reply) replies.push(reply);
    } catch (error) {
      addMsg("error", error.message);
    }
  }
  for (const reply of replies) addMsg("studio", reply);
  commit(before);
  commandEl.value = "";
  renderCast();
  rebuildLanes();
  updateClock();
  if (fallback) void assistantFallback(value, "No te he entendido. Prueba con una orden más concreta o reformúlala.");
}

/** «Elena espera y camina al reloj»: each clause keeps the selected actor. */
function splitCommands(value) {
  return value
    .split(/\s*(?:,\s*|\s+y\s+|\s+luego\s+|\s+despues\s+)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* Voz                                                                 */
/* ------------------------------------------------------------------ */

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let listening = false;
if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "es-ES";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result[0].transcript;
      if (result.isFinal) runCommand(transcript);
      else interim += transcript;
    }
    interimEl.textContent = interim;
  };
  recognition.onend = () => {
    listening = false;
    $("mic").classList.remove("on");
    interimEl.textContent = "";
  };
  recognition.onerror = (event) => {
    listening = false;
    $("mic").classList.remove("on");
    if (event.error !== "no-speech" && event.error !== "aborted") addMsg("error", `Voz: ${event.error}`);
  };
}
$("mic").addEventListener("click", () => {
  if (!recognition) return toast("Este navegador no dicta voz. Escribe la orden.");
  if (listening) recognition.stop();
  else {
    recognition.start();
    listening = true;
    $("mic").classList.add("on");
  }
});

/* ------------------------------------------------------------------ */
/* Puntero: seleccionar o colocar                                      */
/* ------------------------------------------------------------------ */

let pointer = null;
canvas.addEventListener("pointerdown", (event) => {
  canvas.setPointerCapture(event.pointerId);
  pointer = { x: event.clientX, y: event.clientY, moved: 0 };
});
canvas.addEventListener("pointermove", (event) => {
  if (!pointer) return;
  const dx = event.clientX - pointer.x;
  const dy = event.clientY - pointer.y;
  pointer.moved += Math.abs(dx) + Math.abs(dy);
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  if (pointer.moved > 6) {
    if (state.cameraMode !== "orbit") {
      state.cameraMode = "orbit";
      addMsg("system", "Cámara en órbita. Arrastra para mirar.");
    }
    state.orbit.theta -= dx * 0.006;
    state.orbit.phi = clamp(state.orbit.phi - dy * 0.004, -0.2, 1.2);
  }
});
canvas.addEventListener("pointerup", (event) => {
  if (!pointer) return;
  const click = pointer.moved <= 6;
  pointer = null;
  if (!click) return;
  const rect = canvas.getBoundingClientRect();
  const ndc = new T.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  const raycaster = new T.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects([...groups.values()], true);
  const hit = hits.find((entry) => entry.object.visible);
  if (hit) {
    let node = hit.object;
    while (node && !node.userData.actorId) node = node.parent;
    if (node?.userData.actorId) {
      state.cameraSelected = false;
      state.selectedId = node.userData.actorId;
      renderCast();
      addMsg("system", `Seleccionado: ${selected()?.name}.`);
      return;
    }
  }
  const actor = selected();
  if (!actor || state.cameraSelected || !placement) return;
  const ground = new T.Vector3();
  if (!raycaster.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), ground)) return toast("Apunta al suelo del andén.");
  const position = unplace(ground);
  const before = snapshot();
  let message;
  if (placement === "walk") {
    message = moveTo(actor, position);
  } else {
    if (holderAt(actor, state.time)) dropCarry(actor);
    const pose = sample(actor.keys, state.time);
    setKey(actor, state.time, [position[0], pose.positionM[1], position[2]], pose.yawDeg);
    message = actor.name + " · posición fijada en el segundo " + state.time.toFixed(1);
  }
  if (commit(before)) toast(message);
  renderCast();
  rebuildLanes();
});
canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  if (state.cameraMode !== "orbit") state.cameraMode = "orbit";
  state.orbit.radius = clamp(state.orbit.radius * (1 + Math.sign(event.deltaY) * 0.08), 2, 30);
}, { passive: false });

/* ------------------------------------------------------------------ */
/* Exportar                                                           */
/* ------------------------------------------------------------------ */

function addVideo(mediaId, tag, note = "Ya está en Recursos.", withActions = true) {
  const div = document.createElement("div");
  div.className = "msg studio";
  div.innerHTML = `<b>${escapeHtml(tag ?? "MP4")}</b> listo. ${escapeHtml(note)}`;
  const video = document.createElement("video");
  video.src = `/api/media/${mediaId}`;
  video.controls = true;
  video.playsInline = true;
  video.style.cssText = "width:100%;border-radius:8px;margin-top:6px;display:block";
  div.append(video);
  if (withActions) {
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-top:8px";
    const download = document.createElement("a");
    download.className = "chip-btn";
    download.href = `/api/media/${mediaId}`;
    download.download = "";
    download.textContent = "Descargar MP4";
    const pack = document.createElement("button");
    pack.type = "button";
    pack.className = "chip-btn";
    pack.textContent = "Descargar paquete";
    pack.onclick = () => void downloadPackage();
    const final = document.createElement("button");
    final.type = "button";
    final.className = "chip-btn";
    final.textContent = "Generar vídeo final";
    final.onclick = () => void requestFinalQuote(final);
    actions.append(download, pack, final);
    div.append(actions);
  }
  logEl.append(div);
  logEl.scrollTop = logEl.scrollHeight;
}

const money = (usd) => usd === null || usd === undefined
  ? "sin precio publicado"
  : usd === 0
    ? "gratis"
    : `~${usd.toLocaleString("es", { style: "currency", currency: "USD", maximumFractionDigits: usd < 1 ? 3 : 2 })}`;

function directionPayload() {
  const tracks = state.actors.map((actor) => ({
    assetId: actor.assetId,
    shape: actor.shape,
    sizeM: actor.sizeM,
    keys: (actor.links ?? []).length ? bakedKeys(actor) : normalisedKeys(actor.keys),
  })).filter((track) => track.assetId && track.keys.length);
  return {
    shotId: state.shotId,
    duration: state.duration,
    // This studio previews the detailed AHA station: export the same set, not
    // whatever proxy environment the shot had before.
    environment: "station",
    cameraPath: exportCameraKeys(),
    tracks,
    action: [state.shotAction, ...state.beats].filter(Boolean).join(" ").slice(0, 4000),
  };
}

/** Read the NDJSON progress stream; aborting the controller cancels the render. */
async function renderMotionStream(projectId, shotId) {
  const controller = new AbortController();
  state.renderController = controller;
  const response = await fetch(`/api/projects/${projectId}/spatial/motion`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ shotId, kind: "rgb", fps: state.exportFps, width: state.exportWidth, stream: true }),
    signal: controller.signal,
  });
  if (!response.ok) throw new Error((await response.json()).error ?? "No se pudo renderizar el MP4.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result = null;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      const event = JSON.parse(line);
      if (event.type === "progress") setRenderProgress(event.frame, event.frames);
      else if (event.type === "done") result = event.result;
      else if (event.type === "error") throw new Error(event.error);
    }
  }
  if (!result) throw new Error("El render terminó sin resultado.");
  return result;
}

async function exportReference() {
  if (state.busy) return;
  if (!state.projectId || !state.shotId) {
    toast("Abre el estudio desde un plano del proyecto para renderizar.");
    return;
  }
  if (state.duration < 4) {
    toast("Seedance necesita al menos 4 segundos.");
    return;
  }
  state.playing = false;
  const before = snapshot();
  showBusy(true, "Preparando la dirección…", true);
  try {
    const payload = directionPayload();
    state.lastDirection = payload;
    const direction = await fetch(`/api/projects/${state.projectId}/spatial/direction`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const saved = await direction.json();
    if (!direction.ok) throw new Error(saved.error ?? "No se pudo guardar la dirección.");
    // The beats are already part of the shot action now; don't append them twice.
    state.shotAction = [state.shotAction, ...state.beats].filter(Boolean).join(" ").slice(0, 4000);
    state.beats = [];
    commit(before);
    addMsg("system", "Dirección guardada en el plano.");
    $("busy-title").textContent = "Renderizando la referencia…";
    const rendered = await renderMotionStream(state.projectId, state.shotId);
    const rgb = rendered.references?.find((entry) => entry.kind === "rgb") ?? rendered.references?.[0];
    if (rgb) {
      addVideo(rgb.mediaId, rendered.attached);
      toast("MP4 listo en Recursos.");
    }
    return rendered;
  } catch (error) {
    if (error.name === "AbortError") {
      addMsg("system", "Render cancelado. La dirección ya está guardada.");
      toast("Render cancelado.");
    } else {
      addMsg("error", error.message);
      toast(error.message);
    }
  } finally {
    showBusy(false);
  }
}

async function downloadPackage() {
  if (!state.projectId || !state.shotId) return toast("Abre el estudio desde un plano del proyecto.");
  try {
    const response = await fetch(`/api/projects/${state.projectId}/spatial/package`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ shotId: state.shotId, direction: state.lastDirection ?? directionPayload() }),
    });
    if (!response.ok) throw new Error((await response.json()).error ?? "No se pudo preparar el paquete.");
    const blob = await response.blob();
    const disposition = response.headers.get("content-disposition") ?? "";
    const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? "riui-seedance.zip";
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    addMsg("system", "Paquete descargado: prompt, dirección, referencias y MP4.");
  } catch (error) {
    addMsg("error", error.message);
    toast(error.message);
  }
}

async function requestFinalQuote(button) {
  if (state.generating) return;
  if (!state.projectId || !state.shotId) return toast("Abre el estudio desde un plano del proyecto.");
  button.disabled = true;
  try {
    const response = await fetch(`/api/projects/${state.projectId}/shots/${state.shotId}/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preview: true, slot: "video" }),
    });
    const quote = await response.json();
    if (!response.ok) throw new Error(quote.error ?? "No se pudo cotizar el vídeo.");
    showQuote(quote);
  } catch (error) {
    addMsg("error", error.message);
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}

function showQuote(quote) {
  state.quote = quote;
  $("quote-title").textContent = quote.title;
  $("quote-meta").textContent = `${quote.modelLabel} · ${state.duration.toFixed(1)} s · ${quote.refs.length} imágenes · ${quote.refVideos.length} vídeo(s) · ${quote.refAudios.length} audio(s)`;
  $("quote-cost").textContent = `Coste estimado: ${money(quote.cost)}`;
  $("quote-issues").innerHTML = (quote.issues ?? [])
    .filter((issue) => issue.severity === "error" || issue.severity === "warning")
    .slice(0, 6)
    .map((issue) => `<li>${escapeHtml(issue.message)}</li>`)
    .join("");
  $("quote").hidden = false;
  $("quote-confirm").focus();
}

async function confirmQuote() {
  const quote = state.quote;
  if (!quote || state.generating) return;
  state.generating = true;
  $("quote-confirm").disabled = true;
  $("quote-confirm").textContent = "Lanzando…";
  try {
    const response = await fetch(`/api/projects/${state.projectId}/shots/${state.shotId}/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quoteId: quote.quoteId }),
    });
    const generation = await response.json();
    if (!response.ok) throw new Error(generation.error ?? "No se pudo lanzar la generación.");
    $("quote").hidden = true;
    addMsg("system", `Generación lanzada con ${escapeHtml(quote.modelLabel)} (${money(quote.cost)}).`);
    await pollFinal(generation.id);
  } catch (error) {
    addMsg("error", error.message);
    toast(error.message);
  } finally {
    state.generating = false;
    $("quote-confirm").disabled = false;
    $("quote-confirm").textContent = "Confirmar generación";
  }
}

async function pollFinal(id) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const response = await fetch(`/api/generations/${id}`);
    const generation = await response.json();
    if (!response.ok) throw new Error(generation.error ?? "No se pudo consultar la generación.");
    if (generation.status === "done" && generation.mediaId) {
      addVideo(generation.mediaId, "Vídeo final", "La toma final está en el proyecto.", false);
      toast("Vídeo final listo.");
      return generation;
    }
    if (generation.status === "failed" || generation.status === "cancelled") {
      throw new Error(`La generación ${generation.status === "failed" ? "falló" : "se canceló"}${generation.error ? `: ${generation.error}` : "."}`);
    }
    if (attempt % 5 === 0) addMsg("system", `Generando… ${generation.status}${generation.progress ? ` · ${generation.progress}` : ""}`);
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  throw new Error("La generación sigue en curso; consúltala en el proyecto.");
}

/* ------------------------------------------------------------------ */
/* Arranque                                                           */
/* ------------------------------------------------------------------ */

$("say").addEventListener("submit", (event) => {
  event.preventDefault();
  runCommand(commandEl.value);
});
playBtn.addEventListener("click", () => {
  setPlacement(null);
  state.playing = !state.playing;
  updateClock();
});
scrubEl.addEventListener("input", () => {
  state.playing = false;
  setPlacement(null);
  state.time = clamp(Number(scrubEl.value) || 0, 0, state.duration);
  updateClock();
});
exportBtn.addEventListener("click", () => void exportReference());
$("busy-cancel").addEventListener("click", () => {
  state.renderController?.abort();
});
$("quote-cancel").addEventListener("click", () => {
  $("quote").hidden = true;
  state.quote = null;
});
$("quote-confirm").addEventListener("click", () => void confirmQuote());
$("help-toggle").addEventListener("click", () => {
  const open = helpEl.classList.toggle("show");
  $("help-toggle").setAttribute("aria-expanded", String(open));
});
{
  const coach = $("coach");
  let seen = "done";
  try { seen = localStorage.getItem("riui.studio.coach") ?? ""; } catch {}
  const closeCoach = () => {
    if (coach) coach.hidden = true;
    try { localStorage.setItem("riui.studio.coach", "done"); } catch {}
  };
  if (coach && seen !== "done") coach.hidden = false;
  $("coach-close")?.addEventListener("click", closeCoach);
  $("coach-start")?.addEventListener("click", closeCoach);
  $("coach-example")?.addEventListener("click", () => {
    closeCoach();
    commandEl.value = "Elena camina al reloj y espera 2 segundos";
    commandEl.focus();
  });
  $("coach-help")?.addEventListener("click", () => {
    closeCoach();
    helpEl.classList.add("show");
    $("help-toggle").setAttribute("aria-expanded", "true");
  });
}
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
for (const button of document.querySelectorAll("#camera-bar button")) {
  button.addEventListener("click", () => {
    const mode = button.dataset.mode;
    if (mode === "shot" && !state.cameraKeys.length) return toast("Este plano no tiene recorrido de cámara guardado.");
    if (mode === "follow" && !selected()) return toast("Elige antes un personaje del reparto.");
    state.cameraMode = mode;
    renderCast();
    updateClock();
  });
}
$("strip-delete").addEventListener("click", () => {
  const before = snapshot();
  if (state.cameraSelected) {
    const key = selectedCameraKey();
    if (state.cameraMode !== "shot" || state.cameraKeys.length <= 1 || !key) return;
    state.cameraKeys = state.cameraKeys.filter((entry) => entry.id !== key.id);
    state.cameraKeyId = null;
    if (commit(before)) addMsg("studio", "He quitado esa clave de cámara.");
  } else {
    const actor = selected();
    if (!actor || actor.keys.length <= 1) return;
    actor.keys.pop();
    if (commit(before)) addMsg("studio", `He quitado el último momento de ${actor.name}.`);
  }
  renderCast();
  rebuildLanes();
  updateClock();
});

function resize() {
  if (!renderer) return;
  camera.aspect = innerWidth / innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5, Math.sqrt(2304000 / (innerWidth * innerHeight))));
  renderer.setSize(innerWidth, innerHeight, false);
}

async function loadProject() {
  if (!state.projectId) {
    seedDemo();
    addMsg("system", "Modo demo sin proyecto: el MP4 se puede previsualizar, pero no guardar.");
    return;
  }
  const response = await fetch(`/api/projects/${state.projectId}`);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? "No se pudo leer el proyecto.");
  state.project = payload.project;
  state.assets = payload.assets ?? [];
  $("project-name").textContent = payload.project.name;
  const shot = payload.project.shots.find((entry) => entry.id === state.shotId) ?? payload.project.shots[0];
  if (!shot) throw new Error("El proyecto no tiene planos.");
  state.shotId = shot.id;
  hydrateFromShot(shot, payload.project, state.assets);
}

async function boot() {
  const loading = addMsg("system", "Preparando el andén en 3D…");
  try {
    await loadProject();
    if (state.projectId) {
      const exit = document.querySelector('a[target="_top"]');
      if (exit) {
        exit.href = "/p/" + encodeURIComponent(state.projectId) + "/storyboard";
        exit.textContent = "Volver al plano";
      }
    }
    if (state.projectId) restoreDraft();
    renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
    world = await station(renderer, () => {});
    world.setDay(0.14);
    camera = new T.PerspectiveCamera(50, innerWidth / innerHeight, 0.045, 300);
    resize();
    window.addEventListener("resize", resize);
    syncActorMeshes();
    renderCast();
    rebuildLanes();
    updateClock();
    state.ready = true;
    loading?.remove();
    addMsg("studio", `Andén listo. Elige una acción o escribe una indicación.`);
    renderQuickActions();

    requestAnimationFrame(frame);
  } catch (error) {
    console.error(error);
    loading?.remove();
    addMsg("error", `No se pudo abrir el estudio: ${error.message}`);
  }
}

// Pequeña API para pruebas automatizadas y para depurar desde la consola.
window.studio = { state, runCommand, exportReference, renderScene, undo, redo, restoreDraft, assistantFallback, downloadPackage, requestFinalQuote, confirmQuote, holderAt, actorPose, cameraPoseM, get world() { return world; } };

boot();
