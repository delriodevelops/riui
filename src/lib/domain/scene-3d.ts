import { sideMap } from "./directions";
import type { Asset, Project } from "./types";

/**
 * Deterministic local 3D diorama layout derived from the location plate, its description,
 * the bible map and the saved spatial plan. It is a schematic greybox with the plate as a
 * backdrop — not a photogrammetric reconstruction and not a generated 3D model.
 */

export interface Scene3DFeatures {
  canopy: boolean;
  wall: boolean;
  track: boolean;
  sea: boolean;
  bench: boolean;
  clock: boolean;
  columns: boolean;
}

export interface Scene3DAnchor {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
}

export interface Scene3DCamera {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface Scene3DLayout {
  width: number;
  length: number;
  height: number;
  columnsEvery: number;
  features: Scene3DFeatures;
  trackSide: -1 | 1;
  wallSide: -1 | 1;
  anchors: Scene3DAnchor[];
  suggestedAnchors: Scene3DAnchor[];
  cameras: Scene3DCamera[];
  plate?: string;
  reverse?: string;
}

const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function firstMeters(text: string, patterns: RegExp[]): number | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const value = Number(match[1].replace(",", "."));
      if (Number.isFinite(value) && value > 0) return value;
    }
  }
  return undefined;
}

export function scene3DFeatures(text: string): Scene3DFeatures {
  const t = norm(text);
  return {
    canopy: /\b(?:canopy|marquesina|roof|tejado|techo|awning|toldo)\b/.test(t),
    wall: /\b(?:wall|brick|pared|muro|muralla)\b/.test(t),
    track: /\b(?:platform|station|rail|rails|track|tracks|train|locomotive|anden|via|vias|tren|locomotora)\b/.test(t),
    sea: /\b(?:sea|ocean|coast|mar|playa|railing|barandilla)\b/.test(t),
    bench: /\b(?:bench|benches|banco|bancos)\b/.test(t),
    clock: /\b(?:clock|reloj)\b/.test(t),
    columns: /\b(?:column|columns|pillar|pillars|columna|columnas)\b/.test(t),
  };
}

export function buildScene3DLayout(project: Pick<Project, "bible" | "spatialScenes" | "spatialViews">, asset: Asset): Scene3DLayout {
  const rawText = `${asset.description} ${asset.scale ?? ""} ${project.bible.geography}`;
  const text = norm(rawText);
  const features = scene3DFeatures(text);
  const actualLength = firstMeters(text, [
    /(\d+(?:[.,]\d+)?)\s*m\s+(?:long|de largo)\b/,
    /(?:long|length|longitud)\D{0,12}(\d+(?:[.,]\d+)?)\s*m\b/,
  ]);
  const actualWidth = firstMeters(text, [
    /(\d+(?:[.,]\d+)?)\s*m\s+(?:wide|de ancho)\b/,
    /(?:wide|width|anchura)\D{0,12}(\d+(?:[.,]\d+)?)\s*m\b/,
  ]);
  const actualHeight = firstMeters(text, [
    /(?:canopy|marquesina|roof|tejado|techo)[^.;]{0,50}?(\d+(?:[.,]\d+)?)\s*m\s+(?:high|tall|above|de alto)/,
    /(\d+(?:[.,]\d+)?)\s*m\s+(?:high|tall|de alto)\b/,
  ]);
  const actualSpacing = firstMeters(text, [
    /(?:every|each|cada)\s+(\d+(?:[.,]\d+)?)\s*m\b/,
    /(\d+(?:[.,]\d+)?)\s*m\s+apart\b/,
  ]);
  // Display dimensions stay compact for performance; the proportions and landmark positions follow the data.
  const width = actualWidth ? clamp(actualWidth, 5, 9) : 6;
  const length = actualLength ? clamp(actualLength * 0.3, 18, 34) : 20;
  const height = actualHeight ? clamp(actualHeight, 3.2, 7) : 4.2;
  const columnsEvery = actualSpacing ? clamp(actualSpacing * 0.55, 2.6, 6) : 4;
  const sides = sideMap(project.bible).master ?? {};
  const trackSide: -1 | 1 = sides.track === "right" || sides.train === "right" ? 1 : -1;
  let wallSide: -1 | 1 = sides.wall === "left" || sides.column === "left" ? -1 : 1;
  if (wallSide === trackSide) wallSide = trackSide === 1 ? -1 : 1;

  const stored = project.spatialScenes?.find((scene) => scene.assetId === asset.id);
  const anchors: Scene3DAnchor[] = (stored?.anchors ?? []).map((anchor) => ({
    id: anchor.id,
    label: anchor.label,
    x: clamp(anchor.positionM[0], -width / 2 + 0.4, width / 2 - 0.4),
    y: clamp(anchor.positionM[1], 0, height),
    z: clamp(anchor.positionM[2], -length / 2 + 0.6, length / 2 - 0.6),
  }));
  const suggestedAnchors: Scene3DAnchor[] = [
    { id: "platform-centre", label: "platform centre", x: 0, y: 0, z: 0 },
    ...(features.clock ? [{ id: "station-clock", label: "the station clock", x: 0, y: Math.min(3.35, height - 0.4), z: -length / 2 + length * 0.25 }] : []),
    ...(features.canopy ? [{ id: "canopy", label: "under the canopy", x: wallSide * (width / 2 - 1.4), y: 0, z: length * 0.1 }] : []),
    ...(features.columns ? [{ id: "column", label: "the iron column", x: wallSide * (width / 2 - 0.75), y: 0, z: -columnsEvery }] : []),
    ...(features.bench ? [{ id: "bench", label: "the bench", x: wallSide * (width / 2 - 0.55), y: 0, z: -length / 2 + 4.5 }] : []),
    ...(features.track ? [{ id: "track", label: "the track edge", x: trackSide * (width / 2 - 0.35), y: 0, z: -length * 0.15 }] : []),
    ...(features.wall ? [{ id: "wall", label: "the wall", x: wallSide * (width / 2 - 0.6), y: 0, z: length * 0.1 }] : []),
    ...(features.sea ? [{ id: "railing", label: "the railing", x: wallSide * (width / 2 - 0.45), y: 0, z: length * 0.25 }] : []),
    { id: "near-end", label: "the near end", x: 0, y: 0, z: length / 2 - 1.2 },
    { id: "far-end", label: "the far end", x: 0, y: 0, z: -length / 2 + 1.2 },
  ];
  const cameras: Scene3DCamera[] = (stored?.cameras ?? []).map((camera) => ({
    id: camera.id,
    name: camera.name,
    x: clamp(camera.positionM[0], -width / 2 - 4, width / 2 + 4),
    y: clamp(camera.positionM[1], 0.2, height + 2),
    z: clamp(camera.positionM[2], -length / 2 - 4, length / 2 + 4),
    targetX: clamp(camera.targetM[0], -width / 2, width / 2),
    targetY: clamp(camera.targetM[1], 0, height),
    targetZ: clamp(camera.targetM[2], -length / 2, length / 2),
  }));
  const plate = asset.refs.find((ref) => ref.role === "plate" && !ref.light)?.mediaId ?? asset.refs.find((ref) => ref.role === "plate")?.mediaId;
  const reverse = asset.refs.find((ref) => ref.role === "reverse" && !ref.light)?.mediaId ?? asset.refs.find((ref) => ref.role === "reverse")?.mediaId;
  return {
    width, length, height, columnsEvery, features, trackSide, wallSide, anchors, suggestedAnchors, cameras,
    ...(plate ? { plate } : {}), ...(reverse ? { reverse } : {}),
  };
}
