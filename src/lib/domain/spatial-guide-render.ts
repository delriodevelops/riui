/**
 * Server-side schematic perspective render of a spatial scene to SVG.
 * Pure TypeScript, no WebGL: used to materialise a fresh spatial guidance
 * image (PNG via sharp) when the interactive Three.js viewer is not open.
 * It is a painter-sorted greybox with clipped faces, never a photoreal render.
 */
import type { ResolvedCamera, ResolvedEntity } from "./spatial-scene";
import type { SpatialPrimitive, SpatialScene, Vec3 } from "./types";
import { cameraBasis, dot, normalize, sub, vecLength } from "./spatial-math";

interface Face {
  points: Vec3[];
  color: string;
  opacity: number;
  stroke: string;
  strokeWidth: number;
  depth: number;
  /** Figures and reference objects keep a distinct colour in depth-map mode. */
  highlight?: boolean;
}

interface RenderOptions {
  width?: number;
  height?: number;
  aspect?: string;
  entities?: ResolvedEntity[];
  mode?: "rgb" | "plate" | "placement";
  /** Grayscale depth map: brighter = closer; highlight faces stay cyan as references. */
  depth?: boolean;
}

const NEAR = 0.08;

function hexToRgb(hex: string): [number, number, number] {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.slice(1) : "9ca3af";
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}
function rgbToHex(rgb: [number, number, number]) {
  return `#${rgb.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
}
function shade(hex: string, factor: number) {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex([r * factor, g * factor, b * factor]);
}

function rotatePoint(point: Vec3, center: Vec3, deg: number): Vec3 {
  if (!deg) return [point[0] + center[0], point[1] + center[1], point[2] + center[2]];
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [point[0] * c + point[2] * s + center[0], point[1] + center[1], -point[0] * s + point[2] * c + center[2]];
}

function clipNear(points: Vec3[], camera: { positionM: Vec3; targetM: Vec3 }, forward: Vec3): Vec3[] {
  const depth = (point: Vec3) => dot(sub(point, camera.positionM), forward);
  const out: Vec3[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const da = depth(a);
    const db = depth(b);
    const aIn = da >= NEAR;
    const bIn = db >= NEAR;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (NEAR - da) / (db - da);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

function pushFace(faces: Face[], points: Vec3[], normal: Vec3 | undefined, color: string, camera: ResolvedCamera, cull: boolean, opacity = 0.94, stroke = "#1f2937", strokeWidth = 0.7, highlight = false) {
  if (points.length < 3) return;
  const centroid = points.reduce<Vec3>((acc, point) => [acc[0] + point[0] / points.length, acc[1] + point[1] / points.length, acc[2] + point[2] / points.length], [0, 0, 0]);
  if (cull && normal) {
    const toCamera = sub(camera.positionM, centroid);
    if (dot(normal, toCamera) <= 0) return;
  }
  const light = normalize([-0.42, 0.82, 0.38]);
  const brightness = normal ? 0.62 + 0.42 * Math.abs(dot(normal, light)) : 0.86;
  const forward = cameraBasis(camera).forward;
  faces.push({ points, color: shade(color, brightness), opacity, stroke, strokeWidth, depth: dot(sub(centroid, camera.positionM), forward), highlight });
}

function addPrimitiveFaces(faces: Face[], primitive: SpatialPrimitive, camera: ResolvedCamera, mode: NonNullable<RenderOptions["mode"]>, highlight = false) {
  if (mode === "placement" && primitive.role !== "ground" && primitive.role !== "landmark") return;
  const baseColor = primitive.color ?? (primitive.role === "ground" ? "#cbd5e1" : primitive.role === "architecture" ? "#94a3b8" : primitive.role === "obstacle" ? "#d6a56f" : primitive.role === "landmark" ? "#f472b6" : "#7dd3fc");
  if (!primitive.sizeM) {
    // Landmark without extents: a small diamond marker.
    const p = primitive.centerM;
    const r = 0.16;
    const pts: Vec3[] = [[p[0] - r, p[1] - r, p[2]], [p[0] + r, p[1] - r, p[2]], [p[0] + r, p[1] + r, p[2]], [p[0] - r, p[1] + r, p[2]]];
    pushFace(faces, pts, undefined, baseColor, camera, false, 0.94, "#1f2937", 0.7, highlight);
    return;
  }
  const [w, h, d] = primitive.sizeM;
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const c = primitive.centerM;
  const rot = primitive.rotationYDeg ?? 0;
  const P = (x: number, y: number, z: number): Vec3 => rotatePoint([x, y, z], c, rot);
  const N = (x: number, y: number, z: number): Vec3 => {
    const r = (rot * Math.PI) / 180;
    const cs = Math.cos(r), sn = Math.sin(r);
    return [x * cs + z * sn, y, -x * sn + z * cs];
  };
  if (primitive.kind === "sphere") {
    const segments = 12;
    const rings = 7;
    const radius = Math.min(hx, hy, hz);
    const point = (theta: number, phi: number): Vec3 => {
      const x = Math.sin(theta) * Math.cos(phi) * hx;
      const y = Math.cos(theta) * hy;
      const z = Math.sin(theta) * Math.sin(phi) * hz;
      return P(x, y, z);
    };
    for (let i = 0; i < rings; i++) {
      const t0 = (Math.PI * i) / rings;
      const t1 = (Math.PI * (i + 1)) / rings;
      for (let j = 0; j < segments; j++) {
        const p0 = (2 * Math.PI * j) / segments;
        const p1 = (2 * Math.PI * (j + 1)) / segments;
        const quad = [point(t0, p0), point(t0, p1), point(t1, p1), point(t1, p0)];
        const centroid = quad.reduce<Vec3>((acc, p) => [acc[0] + p[0] / 4, acc[1] + p[1] / 4, acc[2] + p[2] / 4], [0, 0, 0]);
        const normal = normalize(sub(centroid, c));
        pushFace(faces, quad, normal, baseColor, camera, true, 0.94, "#1f2937", 0.7, highlight);
      }
    }
    return;
  }
  if (primitive.kind === "cylinder" || primitive.kind === "cone") {
    const sides = 14;
    const rx = hx, rz = hz;
    const bottom: Vec3[] = [];
    const top: Vec3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (2 * Math.PI * i) / sides;
      bottom.push(P(Math.cos(a) * rx, -hy, Math.sin(a) * rz));
      top.push(primitive.kind === "cone" ? P(0, hy, 0) : P(Math.cos(a) * rx, hy, Math.sin(a) * rz));
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = (2 * Math.PI * i) / sides;
      const midAngle = a + Math.PI / sides;
      const normal = N(Math.cos(midAngle), primitive.kind === "cone" ? 0.35 : 0, Math.sin(midAngle));
      const quad = primitive.kind === "cone" ? [bottom[i], bottom[j], top[i]] : [bottom[i], bottom[j], top[j], top[i]];
      pushFace(faces, quad, normalize(normal), baseColor, camera, true, 0.94, "#1f2937", 0.7, highlight);
    }
    if (primitive.kind === "cylinder") {
      pushFace(faces, [...top], N(0, 1, 0), baseColor, camera, true, 0.94, "#1f2937", 0.7, highlight);
    }
    pushFace(faces, [...bottom].reverse(), N(0, -1, 0), baseColor, camera, true, 0.94, "#1f2937", 0.7, highlight);
    return;
  }
  if (primitive.kind === "plane") {
    const quad = [P(-hx, 0, -hz), P(hx, 0, -hz), P(hx, 0, hz), P(-hx, 0, hz)];
    pushFace(faces, quad, N(0, 1, 0), baseColor, camera, false, 0.9, "#1f2937", 0.7, highlight);
    return;
  }
  // Box and mesh-ref previews render as a box (mesh-ref points are drawn separately below).
  const corners = [
    P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz),
    P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz),
  ];
  const facesSpec: { idx: number[]; normal: Vec3; cull: boolean }[] = [
    { idx: [0, 1, 2, 3], normal: N(0, 0, -1), cull: true },
    { idx: [4, 5, 6, 7], normal: N(0, 0, 1), cull: true },
    { idx: [0, 4, 7, 3], normal: N(-1, 0, 0), cull: true },
    { idx: [1, 5, 6, 2], normal: N(1, 0, 0), cull: true },
    { idx: [3, 2, 6, 7], normal: N(0, 1, 0), cull: true },
    { idx: [0, 1, 5, 4], normal: N(0, -1, 0), cull: true },
  ];
  for (const face of facesSpec) pushFace(faces, face.idx.map((i) => corners[i]), face.normal, baseColor, camera, face.cull, 0.94, "#1f2937", 0.7, highlight);
}

export function spatialGuideSvg(scene: SpatialScene, camera: ResolvedCamera, options: RenderOptions = {}): string {
  const width = Math.max(64, Math.round(options.width ?? 1280));
  const height = Math.max(64, Math.round(options.height ?? Math.round(width / (options.aspect === "9:16" ? 9 / 16 : options.aspect === "1:1" ? 1 : options.aspect === "4:3" ? 4 / 3 : options.aspect === "2.35:1" ? 2.35 : 16 / 9))));
  const aspect = options.aspect ?? "16:9";
  const mode = options.mode ?? "rgb";
  const { forward } = cameraBasis(camera);
  const faces: Face[] = [];
  for (const primitive of scene.geometry ?? []) addPrimitiveFaces(faces, primitive, camera, mode);
  if (mode !== "plate") {
    for (const entity of options.entities ?? []) {
      const proxy = entity.proxy;
      const dims = proxy?.dimensionsM ?? [0.5, 1.72, 0.35];
      const [w, h, d] = dims;
      const x = entity.positionM[0], z = entity.positionM[2];
      // Articulated human silhouette (head, torso, arms, legs) instead of a plain block.
      const figure: SpatialPrimitive[] = [
        { id: "head", label: "head", kind: "sphere", role: "obstacle", centerM: [x, h * 0.93, z], sizeM: [w * 0.42, w * 0.46, w * 0.42], color: "#2563eb", provenance: "estimated", confidence: "estimated" },
        { id: "torso", label: "torso", kind: "box", role: "obstacle", centerM: [x, h * 0.68, z], sizeM: [w * 0.8, h * 0.34, d * 0.78], color: "#1d4ed8", provenance: "estimated", confidence: "estimated" },
        { id: "leg-left", label: "leg", kind: "cylinder", role: "obstacle", centerM: [x - w * 0.2, h * 0.26, z], sizeM: [w * 0.22, h * 0.52, d * 0.3], color: "#1e3a8a", provenance: "estimated", confidence: "estimated" },
        { id: "leg-right", label: "leg", kind: "cylinder", role: "obstacle", centerM: [x + w * 0.2, h * 0.26, z], sizeM: [w * 0.22, h * 0.52, d * 0.3], color: "#1e3a8a", provenance: "estimated", confidence: "estimated" },
        { id: "arm-left", label: "arm", kind: "cylinder", role: "obstacle", centerM: [x - w * 0.52, h * 0.64, z], sizeM: [w * 0.16, h * 0.38, d * 0.22], color: "#1d4ed8", provenance: "estimated", confidence: "estimated" },
        { id: "arm-right", label: "arm", kind: "cylinder", role: "obstacle", centerM: [x + w * 0.52, h * 0.64, z], sizeM: [w * 0.16, h * 0.38, d * 0.22], color: "#1d4ed8", provenance: "estimated", confidence: "estimated" },
      ];
      for (const part of figure) addPrimitiveFaces(faces, part, camera, "rgb", true);
    }
  }
  // Mesh-ref point clouds are drawn as small dots on top.
  const dots: { x: number; y: number; color: string }[] = [];
  const basis = cameraBasis(camera);
  const project = (point: Vec3) => {
    const rel = sub(point, camera.positionM);
    const depth = dot(rel, forward);
    if (depth < NEAR) return undefined;
    const tanH = camera.sensorWidthMm / (2 * camera.focalLengthMm);
    const tanV = tanH / (1 / (height / width));
    const x = dot(rel, basis.right) / (depth * tanH);
    const y = dot(rel, basis.up) / (depth * tanV);
    return { x: (x * 0.5 + 0.5) * width, y: (0.5 - y * 0.5) * height };
  };
  for (const primitive of scene.geometry ?? []) {
    if (primitive.kind !== "mesh-ref" || !primitive.pointsM?.length) continue;
    for (const point of primitive.pointsM) {
      const p = project(point);
      if (p) dots.push({ ...p, color: primitive.color ?? "#475569" });
    }
  }
  void aspect;
  const depthMode = !!options.depth;
  const depthGray = (depth: number) => {
    const closeness = Math.max(0.06, Math.min(1, 1 - (depth - 0.8) / 18));
    const value = Math.round(closeness * 255).toString(16).padStart(2, "0");
    return `#${value}${value}${value}`;
  };
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    ...(depthMode
      ? [`<rect width="${width}" height="${height}" fill="#000000"/>`]
      : [`<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8ecef"/><stop offset="0.62" stop-color="#dfe4e8"/><stop offset="1" stop-color="#cfd5da"/></linearGradient></defs>`, `<rect width="${width}" height="${height}" fill="url(#sky)"/>`]),
  ];
  faces.sort((a, b) => b.depth - a.depth);
  for (const face of faces) {
    const clipped = clipNear(face.points, camera, forward);
    if (clipped.length < 3) continue;
    const pts = clipped.map((point) => {
      const p = project(point);
      return p ? `${p.x.toFixed(1)},${p.y.toFixed(1)}` : undefined;
    }).filter((value): value is string => !!value);
    if (pts.length < 3) continue;
    const fill = depthMode ? (face.highlight ? "#38bdf8" : depthGray(face.depth)) : face.color;
    const stroke = depthMode ? "#000000" : face.stroke;
    const strokeOpacity = depthMode ? "0.35" : "0.55";
    parts.push(`<polygon points="${pts.join(" ")}" fill="${fill}" fill-opacity="${depthMode ? 1 : face.opacity}" stroke="${stroke}" stroke-opacity="${strokeOpacity}" stroke-width="${depthMode ? 0.4 : face.strokeWidth}" stroke-linejoin="round"/>`);
  }
  if (!depthMode) {
    for (const dot of dots) parts.push(`<circle cx="${dot.x.toFixed(1)}" cy="${dot.y.toFixed(1)}" r="1.6" fill="${dot.color}" fill-opacity="0.8"/>`);
  }
  parts.push("</svg>");
  void vecLength;
  return parts.join("");
}
