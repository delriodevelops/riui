/**
 * Generic, deterministic spatial proxy derivation for any location.
 *
 * It reads the location description, real scale, the bible map side rules and
 * the light states, and produces a lightweight primitive scene with explicit
 * provenance ("estimated") and confidence ("estimated"). It never claims to be
 * a reconstruction or verified physical truth. Nothing here is specific to one
 * station: new location types are driven by vocabulary rules and, above all,
 * by geometry the user or a real provider declares in the scene.
 */
import { sideMap } from "./directions";
import { suggestRealScale } from "./real-size";
import { clamp, stableHash } from "./spatial-math";
import type {
  Asset,
  Bible,
  Project,
  SpatialAnchor,
  SpatialCoordinateSystem,
  SpatialLightingState,
  SpatialPrimitive,
  SpatialProxy,
  SpatialScene,
  Vec3,
} from "./types";

export const DEFAULT_COORDINATE_SYSTEM: SpatialCoordinateSystem = {
  handedness: "right",
  right: "+X",
  up: "+Y",
  towardMasterCamera: "+Z",
  units: "m",
  azimuthZero: "looks toward -Z, clockwise positive",
  origin: { kind: "manual", note: "Origin declared by the user; +Z toward the master camera." },
};

export const PROVENANCE_LABEL: Record<string, string> = {
  reconstructed: "Reconstruido",
  estimated: "Estimado",
  manual: "Definido a mano",
  unobserved: "No observado",
};

export const CONFIDENCE_LABEL: Record<string, string> = {
  verified: "Verificado",
  estimated: "Estimado",
  unverified: "Sin verificar",
  unknown: "Desconocido",
};

const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Bring legacy scenes (anchors + cameras only) to schema 2 without inventing verified geometry. */
export function normalizeSpatialScene(scene: SpatialScene, fallbackLightStates?: SpatialLightingState[]): SpatialScene {
  const anchors: SpatialAnchor[] = (scene.anchors ?? []).map((anchor) => ({
    ...anchor,
    provenance: anchor.provenance ?? "estimated",
    confidence: anchor.confidence ?? "unverified",
    source: anchor.source ?? "legacy-or-suggested",
  }));
  return {
    ...scene,
    schemaVersion: 2,
    coordinateSystem: scene.coordinateSystem ?? DEFAULT_COORDINATE_SYSTEM,
    anchors,
    geometry: scene.geometry ?? [],
    lightingStates: scene.lightingStates ?? fallbackLightStates ?? [],
    subjects: scene.subjects ?? [],
    cameras: scene.cameras ?? [],
  };
}

/** Stable hash of the geometry/camera/lighting content used for guidance freshness. */
export function sceneHash(scene: SpatialScene): string {
  return stableHash({
    coordinateSystem: scene.coordinateSystem ?? DEFAULT_COORDINATE_SYSTEM,
    anchors: scene.anchors,
    geometry: scene.geometry ?? [],
    lightingStates: scene.lightingStates ?? [],
    subjects: scene.subjects ?? [],
    cameras: scene.cameras ?? [],
  });
}

export function geometryBounds(geometry: SpatialPrimitive[]): { min: Vec3; max: Vec3 } | undefined {
  const boxes = geometry.filter((entry) => entry.kind === "box" || entry.kind === "plane");
  if (!boxes.length) return undefined;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const entry of boxes) {
    const half = entry.sizeM ? entry.sizeM.map((v) => Math.abs(v) / 2) as Vec3 : [0.5, 0.5, 0.5] as Vec3;
    // Rotation-aware AABB around +Y.
    const r = ((entry.rotationYDeg ?? 0) * Math.PI) / 180;
    const c = Math.abs(Math.cos(r));
    const s = Math.abs(Math.sin(r));
    const hx = half[0] * c + half[2] * s;
    const hz = half[0] * s + half[2] * c;
    const lo: Vec3 = [entry.centerM[0] - hx, entry.centerM[1] - half[1], entry.centerM[2] - hz];
    const hi: Vec3 = [entry.centerM[0] + hx, entry.centerM[1] + half[1], entry.centerM[2] + hz];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], lo[i]);
      max[i] = Math.max(max[i], hi[i]);
    }
  }
  return { min, max };
}

export function lightingStatesFromBible(bible: Pick<Bible, "lightStates">): SpatialLightingState[] {
  return (bible.lightStates ?? []).map((state) => ({
    name: state.name,
    provenance: "estimated" as const,
    confidence: "estimated" as const,
  }));
}

/* ---------- scale parsing ---------- */

const UNIT_TO_M: Record<string, number> = {
  m: 1, metre: 1, metres: 1, meter: 1, meters: 1,
  cm: 0.01, mm: 0.001, km: 1000,
  ft: 0.3048, feet: 0.3048, in: 0.0254, inch: 0.0254, inches: 0.0254,
};

function toMetres(value: number, unit: string): number {
  return value * (UNIT_TO_M[unit.toLowerCase()] ?? 1);
}

export interface ParsedDimensions {
  widthM?: number;
  heightM?: number;
  depthM?: number;
}

/** Parse "about 65 cm wide, 45 cm tall and 25 cm deep" or "1.5 m long" from a scale sentence. */
export function parseDimensionsFromScale(scaleText: string): ParsedDimensions {
  const text = norm(scaleText);
  const dims: ParsedDimensions = {};
  const re = /(\d+(?:[.,]\d+)?)\s*(cm|mm|m|metres?|meters?|ft|feet|inches?|in)\b/g;
  const matches = [...text.matchAll(re)];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const value = toMetres(Number(match[1].replace(",", ".")), match[2]);
    if (!Number.isFinite(value) || value <= 0) continue;
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : Math.min(text.length, start + 28);
    const after = text.slice(start, end);
    const isPair = /^\s*(?:by|x|×)\s*$/.test(after);
    const sentenceStart = (match.index ?? 0) - 24;
    const before = text.slice(Math.max(0, sentenceStart), Math.max(0, match.index ?? 0));
    if (/\b(long|length|longitud|deep|depth|profundidad)\b/.test(after)) dims.depthM ??= value;
    else if (/\b(wide|width|across|diameter|anchura|ancho)\b/.test(after)) dims.widthM ??= value;
    else if (/\b(tall|high|height|alto|altura)\b/.test(after)) dims.heightM ??= value;
    else if (isPair) {
      if (dims.widthM === undefined && (dims.heightM === undefined || dims.depthM !== undefined)) dims.widthM = value;
      else dims.heightM ??= value;
    } else if (/\b(long|length)\b/.test(before)) dims.depthM ??= value;
    else if (/\b(wide|width|across)\b/.test(before)) dims.widthM ??= value;
    else if (/\b(tall|high|height)\b/.test(before)) dims.heightM ??= value;
    else if (dims.widthM === undefined) dims.widthM = value;
    else if (dims.heightM === undefined) dims.heightM = value;
    else dims.depthM ??= value;
  }
  return dims;
}

const DEFAULT_ROOM = { widthM: 7, heightM: 3.2, depthM: 10 };
const OBJECT_PRESETS: { pattern: RegExp; dims: [number, number, number]; label: string }[] = [
  { pattern: /\b(?:full[- ]size\s+)?(?:steam\s+)?(?:train|locomotive|locomotora|tren|railcar|tram)\b/, dims: [3.2, 4.2, 60], label: "train" },
  { pattern: /\b(?:bus|autobus)\b/, dims: [2.5, 3, 12], label: "bus" },
  { pattern: /\b(?:car|automobile|coche|sedan|taxi|van|truck|camion)\b/, dims: [1.9, 1.6, 4.6], label: "vehicle" },
  { pattern: /\b(?:bench|banco)\b/, dims: [1.8, 0.85, 0.55], label: "bench" },
  { pattern: /\b(?:table|mesa|desk|escritorio|counter|mostrador)\b/, dims: [1.5, 0.76, 0.8], label: "table" },
  { pattern: /\b(?:chair|silla|stool|taburete)\b/, dims: [0.5, 0.9, 0.5], label: "chair" },
  { pattern: /\b(?:bed|cama)\b/, dims: [1.6, 0.6, 2.05], label: "bed" },
  { pattern: /\b(?:sofa|sofa|couch)\b/, dims: [2, 0.85, 0.9], label: "sofa" },
  { pattern: /\b(?:shelf|shelves|estanteria|bookcase)\b/, dims: [1, 1.8, 0.35], label: "shelf" },
  { pattern: /\b(?:door|puerta|gate|porton)\b/, dims: [0.95, 2.05, 0.08], label: "door" },
  { pattern: /\b(?:window|ventana)\b/, dims: [1.2, 1.3, 0.08], label: "window" },
  { pattern: /\b(?:suitcase|maleta|valise|luggage)\b/, dims: [0.65, 0.45, 0.25], label: "suitcase" },
  { pattern: /\b(?:briefcase|maletin)\b/, dims: [0.45, 0.33, 0.14], label: "briefcase" },
  { pattern: /\b(?:backpack|mochila|duffel|bolsa|bag)\b/, dims: [0.32, 0.5, 0.22], label: "bag" },
  { pattern: /\b(?:envelope|letter|sobre|carta)\b/, dims: [0.16, 0.11, 0.02], label: "envelope" },
  { pattern: /\b(?:station\s+clock|wall\s+clock|reloj\s+de\s+estacion)\b/, dims: [0.9, 0.9, 0.16], label: "clock" },
  { pattern: /\b(?:clock|reloj)\b/, dims: [0.3, 0.3, 0.1], label: "clock" },
  { pattern: /\b(?:lantern|farol|farolillo|lamp|lampara|streetlight)\b/, dims: [0.3, 3.2, 0.3], label: "lamp" },
  { pattern: /\b(?:recorder|grabadora)\b/, dims: [0.22, 0.13, 0.08], label: "recorder" },
  { pattern: /\b(?:bottle|botella|flask|jar)\b/, dims: [0.08, 0.3, 0.08], label: "bottle" },
  { pattern: /\b(?:cup|taza|mug|vaso|glass|bowl)\b/, dims: [0.1, 0.1, 0.1], label: "cup" },
  { pattern: /\b(?:book|libro|notebook|cuaderno)\b/, dims: [0.15, 0.22, 0.04], label: "book" },
  { pattern: /\b(?:tree|arbol|pine|pino|palm|palmera)\b/, dims: [1.8, 5, 1.8], label: "tree" },
  { pattern: /\b(?:statue|estatua|monument)\b/, dims: [0.9, 2.2, 0.9], label: "statue" },
];

/** Approximate proxy dimensions for any asset: stored scene proxy wins, then parsed scale text, then presets. */
export function proxyForAsset(asset: Pick<Asset, "id" | "kind" | "name" | "slug" | "handle" | "description" | "scale">, stored?: SpatialProxy): SpatialProxy {
  if (stored) return stored;
  if (asset.kind === "character") {
    return {
      assetId: asset.id, shape: "capsule", dimensionsM: [0.5, 1.72, 0.35],
      provenance: "estimated", confidence: "estimated",
      note: "Default adult body proxy; edit dimensions or facing in the scene if known.",
    };
  }
  const text = norm(`${asset.description ?? ""} ${asset.name ?? ""} ${asset.handle ?? ""}`);
  const preset = OBJECT_PRESETS.find((entry) => entry.pattern.test(text));
  const scale = asset.scale?.trim() || (asset.kind === "prop" ? suggestRealScale(asset as Asset) : undefined) || "";
  const parsed = parseDimensionsFromScale(scale);
  let dims: [number, number, number];
  if (preset) {
    dims = [
      parsed.widthM ?? preset.dims[0],
      parsed.heightM ?? preset.dims[1],
      parsed.depthM ?? preset.dims[2],
    ];
  } else {
    dims = [parsed.widthM ?? 0.45, parsed.heightM ?? 0.45, parsed.depthM ?? 0.45];
  }
  const rounded: Vec3 = dims.map((v) => Math.round(clamp(v, 0.01, 200) * 100) / 100) as Vec3;
  const declared = !!asset.scale?.trim();
  return {
    assetId: asset.id, shape: "box", dimensionsM: rounded,
    provenance: declared ? "manual" : "estimated",
    confidence: "estimated",
    note: declared
      ? "Proxy derived from the written scale text; still an approximation, not a measurement."
      : preset ? `Proxy derived from ${preset.label} defaults; no written scale, so the size is estimated.` : "Proxy derived from the asset description; not a measured size.",
  };
}

/* ---------- generic location vocabulary ---------- */

interface Features {
  enclosed: boolean;
  wall: boolean;
  ceiling: boolean;
  columns: boolean;
  trackLike: boolean;
  water: boolean;
  railing: boolean;
  platform: boolean;
  bench: boolean;
  table: boolean;
  chair: boolean;
  bed: boolean;
  sofa: boolean;
  shelf: boolean;
  door: boolean;
  window: boolean;
  clock: boolean;
  stationClock: boolean;
  lamp: boolean;
  tree: boolean;
  statue: boolean;
  rail: boolean; // station/track (kept for stable anchors)
}

export function proxyFeatures(raw: string): Features {
  const t = norm(raw);
  const enclosed = /\b(?:room|bedroom|bathroom|kitchen|office|studio|apartment|house interior|indoor|interior|habitacion|cuarto|salon|oficina|cocina|dormitorio|pasillo|hall|warehouse|nave|garaje|garage)\b/.test(t);
  const rail = /\b(?:platform|station|railway|rail|rails|track|tracks|train|locomotive|anden|via|vias|tren|locomotora|estacion)\b/.test(t);
  return {
    enclosed,
    wall: /\b(?:wall|brick|pared|muro|muralla|partition|tabique)\b/.test(t) || enclosed,
    ceiling: /\b(?:ceiling|roof|tejado|techo|canopy|marquesina|awning|toldo|vault|boveda)\b/.test(t),
    columns: /\b(?:column|columns|pillar|pillars|columna|columnas|pilar|pilares)\b/.test(t),
    trackLike: rail,
    water: /\b(?:sea|ocean|lake|river|canal|mar|playa|rio|laguna|water|waterfront)\b/.test(t),
    railing: /\b(?:railing|railings|barandilla|barandillas|banister|fence|valla)\b/.test(t),
    platform: /\b(?:platform|anden)\b/.test(t),
    bench: /\b(?:bench|benches|banco|bancos)\b/.test(t),
    table: /\b(?:table|desk|counter|mesa|escritorio|mostrador)\b/.test(t),
    chair: /\b(?:chair|stool|silla|taburete)\b/.test(t),
    bed: /\b(?:bed|cama)\b/.test(t),
    sofa: /\b(?:sofa|couch)\b/.test(t),
    shelf: /\b(?:shelf|shelves|estanteria|bookcase)\b/.test(t),
    door: /\b(?:door|puerta|gate|porton)\b/.test(t),
    window: /\b(?:window|ventana)\b/.test(t),
    stationClock: /\b(?:station\s+clock|reloj\s+de\s+estacion)\b/.test(t),
    clock: /\b(?:clock|reloj)\b/.test(t),
    lamp: /\b(?:lamp|lantern|streetlight|lampara|farol|farolillo)\b/.test(t),
    tree: /\b(?:tree|trees|arbol|arboles|pine|camposanto|forest|bosque)\b/.test(t),
    statue: /\b(?:statue|estatua|monument|monumento)\b/.test(t),
    rail,
  };
}

function firstMetres(raw: string, patterns: RegExp[]): number | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(raw);
    if (match) {
      const value = Number(match[1].replace(",", "."));
      if (Number.isFinite(value) && value > 0) return value;
    }
  }
  return undefined;
}

function addPrimitive(list: SpatialPrimitive[], entry: Omit<SpatialPrimitive, "provenance" | "confidence" | "source"> & { provenance?: SpatialPrimitive["provenance"] }) {
  if (list.some((item) => item.id === entry.id)) return;
  list.push({ ...entry, provenance: entry.provenance ?? "estimated", confidence: "estimated", source: "description/map proxy" });
}

/**
 * Derive a generic proxy scene for a location with no saved geometry. Works for
 * rooms, streets, natural places and station-like places alike; every primitive
 * is explicitly estimated.
 */
export function suggestProxyScene(project: Pick<Project, "bible" | "spatialScenes" | "updatedAt">, asset: Asset): SpatialScene {
  const raw = `${asset.description} ${asset.scale ?? ""} ${project.bible.geography}`;
  const text = norm(raw);
  const f = proxyFeatures(text);
  const actualLength = firstMetres(text, [
    /(\d+(?:[.,]\d+)?)\s*m\s+(?:long|de largo)\b/,
    /(?:long|length|longitud)\D{0,12}(\d+(?:[.,]\d+)?)\s*m\b/,
  ]);
  const actualWidth = firstMetres(text, [
    /(\d+(?:[.,]\d+)?)\s*m\s+(?:wide|de ancho)\b/,
    /(?:wide|width|anchura)\D{0,12}(\d+(?:[.,]\d+)?)\s*m\b/,
  ]);
  const actualHeight = firstMetres(text, [
    /(?:ceiling|roof|canopy|marquesina|tejado|techo|wall|pared)[^.;]{0,50}?(\d+(?:[.,]\d+)?)\s*m\s+(?:high|tall|above|de alto)/,
    /(\d+(?:[.,]\d+)?)\s*m\s+(?:high|tall|de alto)\b/,
  ]);
  const actualSpacing = firstMetres(text, [
    /(?:every|each|cada)\s+(\d+(?:[.,]\d+)?)\s*m\b/,
    /(\d+(?:[.,]\d+)?)\s*m\s+apart\b/,
  ]);
  const width = clamp(actualWidth ?? DEFAULT_ROOM.widthM, 2, 120);
  const length = clamp(actualLength ?? (f.enclosed ? DEFAULT_ROOM.depthM : 14), 2, 300);
  const height = clamp(actualHeight ?? (f.enclosed ? DEFAULT_ROOM.heightM : 4.2), 2, 40);
  const columnsEvery = clamp(actualSpacing ?? 4, 1.5, 25);

  const sides = sideMap(project.bible).master ?? {};
  const trackSide: -1 | 1 = sides.track === "right" || sides.train === "right" ? 1 : -1;
  let wallSide: -1 | 1 = sides.wall === "left" || sides.column === "left" ? -1 : 1;
  if (wallSide === trackSide) wallSide = trackSide === 1 ? -1 : 1;

  const geometry: SpatialPrimitive[] = [];
  const anchors: SpatialAnchor[] = [];
  const addAnchor = (id: string, label: string, positionM: Vec3) => {
    if (anchors.some((a) => a.id === id)) return;
    anchors.push({ id, label, positionM, provenance: "estimated", confidence: "estimated", source: "description/map proxy" });
  };

  // Ground: the universal base. Its top surface is y = 0.
  addPrimitive(geometry, {
    id: "ground", label: "ground", kind: "box", role: "ground",
    centerM: [0, -0.05, 0], sizeM: [width + 4, 0.1, length + 4],
    description: "Ground plane of the location.",
  });

  if (f.enclosed) {
    const t = 0.2;
    addPrimitive(geometry, { id: "wall-back", label: "back wall", kind: "box", role: "architecture", centerM: [0, height / 2, -length / 2 - t / 2], sizeM: [width + 2 * t, height, t] });
    addPrimitive(geometry, { id: "wall-front", label: "front wall", kind: "box", role: "architecture", centerM: [0, height / 2, length / 2 + t / 2], sizeM: [width + 2 * t, height, t] });
    addPrimitive(geometry, { id: "wall-left", label: "left wall", kind: "box", role: "architecture", centerM: [-width / 2 - t / 2, height / 2, 0], sizeM: [t, height, length] });
    addPrimitive(geometry, { id: "wall-right", label: "right wall", kind: "box", role: "architecture", centerM: [width / 2 + t / 2, height / 2, 0], sizeM: [t, height, length] });
    addPrimitive(geometry, { id: "ceiling", label: "ceiling", kind: "box", role: "architecture", centerM: [0, height + 0.06, 0], sizeM: [width + 0.4, 0.12, length + 0.4] });
  } else {
    if (f.wall) {
      const wallHeight = f.water && !f.enclosed ? Math.min(height, 1.2) : height;
      const wallX = wallSide * (width / 2 + 0.25);
      addPrimitive(geometry, {
        id: "wall", label: "wall", kind: "box", role: "architecture",
        centerM: [wallX, wallHeight / 2, 0], sizeM: [0.4, wallHeight, length + 2],
        description: "Fixed wall on the side declared by the map.",
      });
      addAnchor("wall", "the wall", [wallX - wallSide * 0.2, Math.min(1.4, wallHeight * 0.5), length * 0.1]);
    }
    if (f.ceiling) {
      addPrimitive(geometry, {
        id: "canopy", label: "canopy or roof", kind: "box", role: "architecture",
        centerM: [0, height + 0.08, 0], sizeM: [width + 0.6, 0.16, length + 1.4],
        description: "Overhead roof or canopy.",
      });
      addAnchor("canopy", "under the canopy", [wallSide * (width / 2 - 1.4), 0, length * 0.1]);
    }
  }

  if (f.trackLike) {
    const tx = trackSide * (width / 2 + 1.6);
    addPrimitive(geometry, {
      id: "track", label: "track or rails", kind: "box", role: "architecture",
      centerM: [tx, -0.35, 0], sizeM: [3, 0.12, length + 6],
      description: "Track or rail corridor beside the walkable floor.",
    });
    addAnchor("track", "the track edge", [trackSide * (width / 2 - 0.35), 0, -length * 0.15]);
  }
  if (f.platform || f.rail) addAnchor("platform-centre", "platform centre", [0, 0, 0]);
  else addAnchor("centre", "the centre of the place", [0, 0, 0]);

  if (f.water) {
    const wx = wallSide * (width / 2 + 3);
    addPrimitive(geometry, {
      id: "water", label: "water", kind: "plane", role: "backdrop",
      centerM: [wx, -0.6, 0], sizeM: [8, 0.04, length + 12],
      description: "Water body beyond the walkable edge.",
    });
    if (f.railing || f.wall) addAnchor("railing", "the railing", [wallSide * (width / 2 - 0.45), 0, length * 0.25]);
  }
  if (f.railing) {
    const rx = wallSide * (width / 2 - 0.1);
    addPrimitive(geometry, {
      id: "railing", label: "railing", kind: "box", role: "architecture",
      centerM: [rx, 0.5, 0], sizeM: [0.08, 1, length],
      description: "Railing along the edge.",
    });
  }

  if (f.columns) {
    const columnX = wallSide * (width / 2 - 0.75);
    let index = 0;
    for (let z = -length / 2 + 1.8; z <= length / 2 - 1.6 && index < 24; z += columnsEvery, index++) {
      addPrimitive(geometry, {
        id: `column-${index + 1}`, label: "column", kind: "box", role: "architecture",
        centerM: [columnX, height / 2, z], sizeM: [0.24, height, 0.24],
        description: "Fixed column.",
      });
    }
    addAnchor("column", "the column", [columnX, 0, -length / 2 + 1.8 + columnsEvery]);
  }

  if (f.bench) {
    const bx = wallSide * (width / 2 - 0.55);
    for (const [i, z] of [-length * 0.28, length * 0.12].entries()) {
      addPrimitive(geometry, {
        id: `bench-${i + 1}`, label: "bench", kind: "box", role: "obstacle",
        centerM: [bx, 0.45, z], sizeM: [0.6, 0.9, 1.8],
        description: "Fixed bench.",
      });
    }
    addAnchor("bench", "the bench", [bx, 0, -length * 0.28]);
  }

  const furniture: { present: boolean; id: string; size: Vec3; x: number; z: number }[] = [
    { present: f.table, id: "table", size: [1.5, 0.76, 0.8], x: wallSide * (width / 2 - 0.9), z: length * 0.08 },
    { present: f.chair, id: "chair", size: [0.5, 0.9, 0.5], x: wallSide * (width / 2 - 1.2), z: 0 },
    { present: f.bed, id: "bed", size: [1.6, 0.6, 2.05], x: wallSide * (width / 2 - 1.1), z: -length * 0.16 },
    { present: f.sofa, id: "sofa", size: [2, 0.85, 0.9], x: wallSide * (width / 2 - 0.7), z: length * 0.16 },
    { present: f.shelf, id: "shelf", size: [1, 1.8, 0.35], x: wallSide * (width / 2 - 0.35), z: -length * 0.12 },
  ];
  for (const { present, id, size, x, z } of furniture) {
    if (!present) continue;
    addPrimitive(geometry, {
      id, label: id, kind: "box", role: "obstacle",
      centerM: [x, size[1] / 2, z], sizeM: size,
      description: `Fixed ${id}.`,
    });
    addAnchor(id, `the ${id}`, [x, 0, z]);
  }

  if (f.door) {
    const x = f.enclosed ? wallSide * (width / 2 - 0.02) : wallSide * (width / 2 - 0.25);
    addPrimitive(geometry, {
      id: "door", label: "door", kind: "box", role: "architecture",
      centerM: [x, 1.02, length * 0.2], sizeM: [0.08, 2.05, 0.95],
      description: "Door on the fixed wall.",
    });
    addAnchor("door", "the door", [x - wallSide * 0.5, 0, length * 0.2]);
  }
  if (f.window) {
    const x = wallSide * (width / 2 - 0.02);
    addPrimitive(geometry, {
      id: "window", label: "window", kind: "box", role: "architecture",
      centerM: [x, 1.5, -length * 0.15], sizeM: [0.06, 1.3, 1.2],
      description: "Window on the fixed wall.",
    });
    addAnchor("window", "the window", [x - wallSide * 0.6, 0, -length * 0.15]);
  }

  if (f.stationClock || f.clock) {
    const clockZ = -length / 2 + length * 0.25;
    const clockY = Math.min(height - 0.6, 3.35);
    addPrimitive(geometry, {
      id: "clock", label: "clock", kind: "landmark", role: "landmark",
      centerM: [0, clockY, clockZ], sizeM: f.stationClock ? [0.9, 0.9, 0.16] : [0.3, 0.3, 0.1],
      description: "Fixed clock landmark.",
    });
    addAnchor("station-clock", f.stationClock ? "the station clock" : "the clock", [0, clockY, clockZ]);
  }
  if (f.lamp) {
    addPrimitive(geometry, { id: "lamp", label: "lamp post", kind: "landmark", role: "landmark", centerM: [wallSide * (width / 2 - 0.8), 1.6, -length * 0.05], sizeM: [0.3, 3.2, 0.3], description: "Fixed lamp." });
    addAnchor("lamp", "the lamp", [wallSide * (width / 2 - 0.8), 0, -length * 0.05]);
  }
  if (f.tree) {
    addPrimitive(geometry, { id: "tree", label: "tree", kind: "landmark", role: "landmark", centerM: [wallSide * (width / 2 - 1.2), 2.5, -length * 0.3], sizeM: [1.8, 5, 1.8], description: "Fixed tree." });
    addAnchor("tree", "the tree", [wallSide * (width / 2 - 1.2), 0, -length * 0.3]);
  }
  if (f.statue) {
    addPrimitive(geometry, { id: "statue", label: "statue", kind: "landmark", role: "landmark", centerM: [0, 1.1, -length * 0.1], sizeM: [0.9, 2.2, 0.9], description: "Fixed statue or monument." });
    addAnchor("statue", "the statue", [0, 0, -length * 0.1]);
  }

  addAnchor("near-end", "the near end", [0, 0, length / 2 - 1.2]);
  addAnchor("far-end", "the far end", [0, 0, -length / 2 + 1.2]);

  return {
    schemaVersion: 2,
    assetId: asset.id,
    coordinateSystem: DEFAULT_COORDINATE_SYSTEM,
    anchors,
    geometry,
    lightingStates: lightingStatesFromBible(project.bible),
    subjects: [],
    cameras: [],
    unobserved: [{
      id: "beyond-verified-views",
      label: "Areas outside verified views",
      reason: "Proxy geometry is derived from the description and map. Anything not shown in a verified view is unobserved and must not be treated as measured truth.",
    }],
    provider: { id: "proxy-auto", mode: "proxy", license: "built-in deterministic proxy", generatedAt: project.updatedAt ?? "" },
  };
}

/** Dimensions/bounds summary for UI headers. */
export function sceneBoundsSummary(scene: SpatialScene): { widthM: number; heightM: number; lengthM: number } | undefined {
  const bounds = geometryBounds(scene.geometry ?? []);
  if (!bounds) return undefined;
  return {
    widthM: Math.round((bounds.max[0] - bounds.min[0]) * 10) / 10,
    heightM: Math.round((bounds.max[1] - bounds.min[1]) * 10) / 10,
    lengthM: Math.round((bounds.max[2] - bounds.min[2]) * 10) / 10,
  };
}
