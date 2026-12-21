/**
 * Pure spatial math shared by the browser previsualization, the server
 * validators, the proxy provider and prompt compilation. No Node or DOM APIs.
 *
 * Canonical RIUI world convention:
 *   right-handed, units in metres, +X right in the master view, +Y up,
 *   +Z toward the master camera (so the master camera looks along -Z).
 *   Azimuth 0 looks toward -Z; positive azimuth is clockwise (toward +X).
 */
import type { CameraPathKeyframe, Vec3 } from "./types";

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vecLength = (a: Vec3) => Math.sqrt(dot(a, a));
export const vecDistance = (a: Vec3, b: Vec3) => vecLength(sub(a, b));
export const normalize = (a: Vec3): Vec3 => {
  const l = vecLength(a);
  return l > 1e-6 ? mul(a, 1 / l) : [0, 0, 1];
};

export const isVec3 = (value: unknown): value is Vec3 =>
  Array.isArray(value) && value.length === 3 && value.every((entry) => typeof entry === "number" && Number.isFinite(entry));

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const degToRad = (deg: number) => (deg * Math.PI) / 180;
export const radToDeg = (rad: number) => (rad * 180) / Math.PI;

export function aspectRatio(aspect: string): number {
  const [w, h] = aspect.split(":").map(Number);
  return w > 0 && h > 0 ? w / h : 16 / 9;
}

/** Focal length from a lens string such as "47° (50mm)" or from an explicit value. */
export function focalLengthFromLens(lens: string): number {
  const mm = /\(?\s*(\d+(?:\.\d+)?)\s*mm/i.exec(lens)?.[1];
  const value = mm ? Number(mm) : 50;
  return value > 4 && value < 1000 ? value : 50;
}

export function horizontalFovDeg(focalLengthMm: number, sensorWidthMm = 36): number {
  const fov = 2 * Math.atan(sensorWidthMm / (2 * focalLengthMm)) * (180 / Math.PI);
  return Math.round(fov * 10) / 10;
}

export function verticalFovDeg(focalLengthMm: number, sensorWidthMm = 36, aspect = "16:9"): number {
  const tanH = sensorWidthMm / (2 * focalLengthMm);
  const tanV = tanH / aspectRatio(aspect);
  return Math.round((2 * Math.atan(tanV) * 180) / Math.PI * 10) / 10;
}

/** Azimuth in degrees clockwise from master (-Z is 0, +X is 90). */
export function cameraAzimuthFrom(origin: Vec3, target: Vec3): number {
  const deg = Math.atan2(target[0] - origin[0], -(target[2] - origin[2])) * (180 / Math.PI);
  return (Math.round(deg) + 360) % 360;
}

export function shortestAngleDelta(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** Direction vector for a yaw around +Y; yaw 0 looks toward -Z, positive turns toward +X. */
export function facingFromYaw(yawDeg: number): Vec3 {
  const r = degToRad(yawDeg);
  return [Math.sin(r), 0, -Math.cos(r)];
}

export function yawFromFacing(facing: Vec3): number | undefined {
  const planar = Math.hypot(facing[0], facing[2]);
  if (planar < 1e-6) return undefined;
  const deg = radToDeg(Math.atan2(facing[0], -facing[2]));
  return ((Math.round(deg) % 360) + 360) % 360;
}

/** Camera basis: +x right, +y up, forward points at the target; optional roll around forward. */
export function cameraBasis(camera: { positionM: Vec3; targetM: Vec3; rollDeg?: number }) {
  const forward = normalize(sub(camera.targetM, camera.positionM));
  const worldUp: Vec3 = [0, 1, 0];
  let right = cross(forward, worldUp);
  if (vecLength(right) < 1e-6) right = [1, 0, 0];
  right = normalize(right);
  let up = normalize(cross(right, forward));
  const roll = camera.rollDeg ? degToRad(camera.rollDeg) : 0;
  if (roll) {
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    const r2: Vec3 = add(mul(right, c), mul(up, s));
    const u2: Vec3 = sub(mul(up, c), mul(right, s));
    right = r2;
    up = u2;
  }
  return { forward, right, up };
}

export function projectPoint(
  point: Vec3,
  camera: { positionM: Vec3; targetM: Vec3; focalLengthMm: number; sensorWidthMm: number; rollDeg?: number },
  aspect = "16:9",
) {
  const { forward, right, up } = cameraBasis(camera);
  const rel = sub(point, camera.positionM);
  const depthM = dot(rel, forward);
  const tanH = camera.sensorWidthMm / (2 * camera.focalLengthMm);
  const tanV = tanH / aspectRatio(aspect);
  if (depthM <= 0.05) return { depthM, x: 0, y: 0, visible: false };
  const x = dot(rel, right) / (depthM * tanH);
  const y = dot(rel, up) / (depthM * tanV);
  return { depthM, x, y, visible: Math.abs(x) <= 1 && Math.abs(y) <= 1 };
}

/** Fraction of the frame height a vertical object of heightM covers at depthM. */
export function projectedHeightFraction(heightM: number, depthM: number, focalLengthMm: number, sensorWidthMm: number, aspect = "16:9"): number {
  if (depthM <= 0.05) return 0;
  const frameHeightAtDepth = (depthM * sensorWidthMm) / (focalLengthMm * aspectRatio(aspect));
  return heightM / frameHeightAtDepth;
}

export function layerForDepth(depthM: number): "foreground" | "midground" | "background" {
  if (depthM < 3) return "foreground";
  if (depthM <= 8) return "midground";
  return "background";
}

/* ---------- boxes, rays, occlusion ---------- */

export interface AxisBox {
  centerM: Vec3;
  sizeM: Vec3;
  rotationYDeg?: number;
}

function toLocal(point: Vec3, box: AxisBox): Vec3 {
  const rel = sub(point, box.centerM);
  const rot = box.rotationYDeg ? -degToRad(box.rotationYDeg) : 0;
  if (!rot) return rel;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return [rel[0] * c - rel[2] * s, rel[1], rel[0] * s + rel[2] * c];
}

function toWorld(point: Vec3, box: AxisBox): Vec3 {
  const rot = degToRad(box.rotationYDeg ?? 0);
  if (!rot) return add(point, box.centerM);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return add([point[0] * c + point[2] * s, point[1], -point[0] * s + point[2] * c], box.centerM);
}

export function pointInBox(point: Vec3, box: AxisBox): boolean {
  const local = toLocal(point, box);
  const half = mul(box.sizeM, 0.5);
  return Math.abs(local[0]) <= half[0] && Math.abs(local[1]) <= half[1] && Math.abs(local[2]) <= half[2];
}

/** Slab ray/box intersection. Returns the nearest positive distance along dir, or null. */
export function rayBoxIntersection(origin: Vec3, dir: Vec3, box: AxisBox, maxDistance = Infinity): number | null {
  const localOrigin = toLocal(origin, box);
  const rot = box.rotationYDeg ? -degToRad(box.rotationYDeg) : 0;
  let localDir = dir;
  if (rot) {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    localDir = [dir[0] * c - dir[2] * s, dir[1], dir[0] * s + dir[2] * c];
  }
  const half = mul(box.sizeM, 0.5);
  let tmin = 0;
  let tmax = maxDistance;
  for (let axis = 0; axis < 3; axis++) {
    const o = localOrigin[axis];
    const d = localDir[axis];
    if (Math.abs(d) < 1e-9) {
      if (o < -half[axis] || o > half[axis]) return null;
      continue;
    }
    let t1 = (-half[axis] - o) / d;
    let t2 = (half[axis] - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin >= 0 ? tmin : tmax >= 0 ? 0 : null;
}

export function boxesOverlap(a: AxisBox, b: AxisBox, marginM = 0): boolean {
  // Separating-axis test for two oriented boxes around +Y.
  const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const deg of [a.rotationYDeg ?? 0, b.rotationYDeg ?? 0]) {
    const r = degToRad(deg);
    const ex: Vec3 = [Math.cos(r), 0, Math.sin(r)];
    const ez: Vec3 = [-Math.sin(r), 0, Math.cos(r)];
    axes.push(ex, ez);
  }
  const corners = (box: AxisBox): Vec3[] => {
    const half = mul(add(box.sizeM, [marginM, marginM, marginM]), 0.5);
    const out: Vec3[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      out.push(toWorld([sx * half[0], sy * half[1], sz * half[2]], box));
    }
    return out;
  };
  const ca = corners(a);
  const cb = corners(b);
  for (const axis of axes) {
    if (vecLength(axis) < 1e-6) continue;
    const proj = (points: Vec3[]) => {
      let min = Infinity, max = -Infinity;
      for (const p of points) {
        const v = dot(p, axis);
        if (v < min) min = v;
        if (v > max) max = v;
      }
      return [min, max] as const;
    };
    const [amin, amax] = proj(ca);
    const [bmin, bmax] = proj(cb);
    if (amax < bmin - 1e-6 || bmax < amin - 1e-6) return false;
  }
  return true;
}

/**
 * Distance along a polyline segment path to the first box hit. Used for camera
 * paths: a camera move may not pass through fixed geometry.
 */
export function segmentBlocked(start: Vec3, end: Vec3, box: AxisBox): boolean {
  const length = vecDistance(start, end);
  if (length < 1e-6) return pointInBox(start, box);
  return rayBoxIntersection(start, mul(sub(end, start), 1 / length), box, length) !== null;
}

export function cameraPathAt(path: CameraPathKeyframe[], atS: number): CameraPathKeyframe | undefined {
  if (!path?.length) return undefined;
  const sorted = [...path].sort((a, b) => a.atS - b.atS);
  if (atS <= sorted[0].atS) return sorted[0];
  if (atS >= sorted[sorted.length - 1].atS) return sorted[sorted.length - 1];
  for (let i = 1; i < sorted.length; i++) {
    if (atS <= sorted[i].atS) {
      const a = sorted[i - 1];
      const b = sorted[i];
      const t = (atS - a.atS) / Math.max(1e-6, b.atS - a.atS);
      const lerp = (p: Vec3, q: Vec3): Vec3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      return { atS, positionM: lerp(a.positionM, b.positionM), targetM: lerp(a.targetM, b.targetM), focalLengthMm: a.focalLengthMm };
    }
  }
  return sorted[sorted.length - 1];
}

/* ---------- stable hashing (browser + server) ---------- */

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + stableStringify(v)).join(",") + "}";
}

/** cyrb53-based deterministic digest; not cryptographic, used for cache keys and fingerprints. */
export function stableHash(value: unknown): string {
  const text = typeof value === "string" ? value : stableStringify(value);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
  return hex(h2) + hex(h1);
}
