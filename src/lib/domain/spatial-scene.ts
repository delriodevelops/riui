/**
 * Lightweight spatial plan, virtual camera optics and physical blocking checks.
 * Pure functions: browser preview and server generation use the same geometry.
 * A 2D plan cannot prove a camera move or photoreal parallax; it only makes the
 * declared staging, scale, axis and framing contradictions visible before spend.
 */
import type {
  Asset,
  BlockingPose,
  Project,
  Shot,
  SpatialAnchor,
  SpatialLightingState,
  SpatialPrimitive,
  SpatialProxy,
  SpatialScene,
  Vec3,
  VirtualCamera,
} from "./types";
import {
  add,
  aspectRatio,
  cameraAzimuthFrom,
  cameraBasis,
  cross,
  dot,
  focalLengthFromLens,
  horizontalFovDeg,
  isVec3,
  layerForDepth,
  mul,
  normalize,
  projectPoint,
  sub,
  vecDistance,
  vecLength,
  verticalFovDeg,
} from "./spatial-math";
import { normalizeSpatialScene, proxyForAsset, suggestProxyScene } from "./spatial-proxy";
import { previousShotEndPoses, spatialContinuityIssues, validateSpatialGeometry } from "./spatial-validation";

export {
  aspectRatio,
  cameraAzimuthFrom,
  cameraBasis,
  focalLengthFromLens,
  horizontalFovDeg,
  isVec3,
  layerForDepth,
  projectPoint,
  vecDistance,
  vecLength,
  verticalFovDeg,
};

export interface SpatialIssue {
  rule: string;
  severity: "warning" | "info";
  message: string;
  entityId?: string;
  /** How reliable the geometry behind this warning is. Unknown never counts as pass. */
  reliability?: "declared" | "estimated" | "unknown";
  evidence?: string;
  fix?: string;
}

export interface ResolvedCamera {
  positionM: Vec3;
  targetM: Vec3;
  focalLengthMm: number;
  sensorWidthMm: number;
  rollDeg?: number;
  source: "shot" | "scene" | "none";
  cameraId?: string;
  azimuth?: number;
  verticalFovDeg?: number;
}

export interface ResolvedEntity {
  assetId: string;
  anchorId?: string;
  anchorLabel?: string;
  positionM: Vec3;
  facing?: Vec3 | string;
  yawDeg?: number;
  pose?: "standing" | "sitting" | "lying";
  lookAt?: string;
  proxy?: SpatialProxy;
  /** Where the position came from: authored in this shot or inherited from the previous shot's end. */
  inherited?: boolean;
}

export interface ProjectedEntity extends ResolvedEntity {
  depthM: number;
  x: number; // normalized -1..1, left to right
  y: number; // normalized -1..1, bottom to top
  visible: boolean;
  occluded?: boolean;
  layer: "foreground" | "midground" | "background";
}

export interface ResolvedSpatial {
  scene: SpatialScene;
  locationId: string;
  camera?: ResolvedCamera;
  before: ResolvedEntity[];
  after: ResolvedEntity[];
  projected: ProjectedEntity[];
  afterProjected: ProjectedEntity[];
  issues: SpatialIssue[];
}

export function sceneForLocation(project: Pick<Project, "spatialScenes">, locationId?: string): SpatialScene | undefined {
  if (!locationId) return undefined;
  const scene = project.spatialScenes?.find((entry) => entry.assetId === locationId);
  return scene ? normalizeSpatialScene(scene) : undefined;
}

function rotatePointY(point: Vec3, degrees: number): Vec3 {
  if (!degrees) return point;
  const r = (degrees * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [point[0] * c + point[2] * s, point[1], -point[0] * s + point[2] * c];
}

function transformPoint(point: Vec3, offset: Vec3, rotationDeg = 0): Vec3 {
  const rotated = rotatePointY(point, rotationDeg);
  return [rotated[0] + offset[0], rotated[1] + offset[1], rotated[2] + offset[2]];
}

/**
 * Combine the saved scenes listed in shot.locationJourney into one world-space
 * scene. Each stop is rotated around +Y and translated by offsetM; ids that
 * collide get the location id as prefix. Returns undefined when the shot has no
 * journey or none of its locations has a saved scene.
 */
export function journeySceneForShot(
  project: Pick<Project, "spatialScenes">,
  shot: Pick<Shot, "locationJourney">,
  assets: Record<string, Asset> = {},
): { scene: SpatialScene; locationId: string } | undefined {
  if (!shot.locationJourney?.length) return undefined;
  const stops: { stop: NonNullable<Shot["locationJourney"]>[number]; scene: SpatialScene; location: Asset | undefined }[] = [];
  for (const stop of shot.locationJourney) {
    const location = assets[stop.assetId];
    if (location && location.kind !== "location") continue;
    const scene = sceneForLocation(project, stop.assetId);
    if (!scene) continue;
    stops.push({ stop, scene, location });
  }
  if (!stops.length) return undefined;
  const anchors: SpatialAnchor[] = [];
  const anchorIds = new Set<string>();
  const geometry: SpatialPrimitive[] = [];
  const cameras: VirtualCamera[] = [];
  const cameraIds = new Set<string>();
  const lightingStates = new Map<string, SpatialLightingState>();
  const subjects: NonNullable<SpatialScene["subjects"]> = [];
  const subjectIds = new Set<string>();
  const unobserved: NonNullable<SpatialScene["unobserved"]> = [];
  for (const { stop, scene } of stops) {
    const rotation = stop.rotationYDeg ?? 0;
    for (const anchor of scene.anchors) {
      const id = anchorIds.has(anchor.id) ? `${stop.assetId}:${anchor.id}` : anchor.id;
      anchorIds.add(id);
      anchors.push({ ...anchor, id, positionM: transformPoint(anchor.positionM, stop.offsetM, rotation) });
    }
    for (const primitive of scene.geometry ?? []) {
      geometry.push({
        ...primitive,
        id: `${stop.assetId}:${primitive.id}`,
        centerM: transformPoint(primitive.centerM, stop.offsetM, rotation),
        ...(primitive.rotationYDeg ? { rotationYDeg: primitive.rotationYDeg + rotation } : rotation ? { rotationYDeg: rotation } : {}),
        ...(primitive.pointsM ? { pointsM: primitive.pointsM.map((point) => transformPoint(point, stop.offsetM, rotation)) } : {}),
      });
    }
    for (const camera of scene.cameras ?? []) {
      const id = cameraIds.has(camera.id) ? `${stop.assetId}:${camera.id}` : camera.id;
      cameraIds.add(id);
      cameras.push({
        ...camera,
        id,
        positionM: transformPoint(camera.positionM, stop.offsetM, rotation),
        targetM: transformPoint(camera.targetM, stop.offsetM, rotation),
      });
    }
    for (const light of scene.lightingStates ?? []) {
      if (!lightingStates.has(light.name)) lightingStates.set(light.name, light);
    }
    for (const subject of scene.subjects ?? []) {
      if (subjectIds.has(subject.assetId)) continue;
      subjectIds.add(subject.assetId);
      subjects.push(subject);
    }
    for (const zone of scene.unobserved ?? []) {
      unobserved.push({ ...zone, id: `${stop.assetId}:${zone.id}`, label: zone.label });
    }
  }
  const primary = stops[0];
  const scene: SpatialScene = {
    schemaVersion: 2,
    assetId: primary.stop.assetId,
    coordinateSystem: primary.scene.coordinateSystem,
    anchors,
    geometry,
    cameras,
    lightingStates: [...lightingStates.values()],
    subjects,
    ...(unobserved.length ? { unobserved } : {}),
    ...(primary.scene.provider ? { provider: primary.scene.provider } : {}),
    ...(primary.scene.reconstruction ? { reconstruction: primary.scene.reconstruction } : {}),
    notes: stops.map(({ stop, location }) => location?.name ?? stop.assetId).join(" → "),
    updatedAt: primary.scene.updatedAt,
  };
  return { scene, locationId: primary.stop.assetId };
}

export function resolveCamera(project: Pick<Project, "settings">, shot: Shot, scene: SpatialScene): ResolvedCamera | undefined {
  const intent = shot.blocking?.camera;
  const saved = intent?.cameraId ? scene.cameras?.find((entry) => entry.id === intent.cameraId) : undefined;
  const pathStart = intent?.path?.length ? [...intent.path].sort((a, b) => a.atS - b.atS)[0] : undefined;
  if (intent) {
    const positionM = intent.positionM ?? pathStart?.positionM ?? saved?.positionM;
    const targetM = intent.targetM ?? pathStart?.targetM ?? saved?.targetM;
    if (positionM && targetM) {
      const focalLengthMm = intent.focalLengthMm ?? pathStart?.focalLengthMm ?? saved?.focalLengthMm ?? focalLengthFromLens(shot.lens);
      const sensorWidthMm = intent.sensorWidthMm ?? saved?.sensorWidthMm ?? 36;
      const rollDeg = intent.rollDeg ?? saved?.rollDeg;
      return {
        positionM,
        targetM,
        focalLengthMm,
        sensorWidthMm,
        ...(rollDeg !== undefined ? { rollDeg } : {}),
        source: "shot",
        cameraId: saved?.id,
        azimuth: cameraAzimuthFrom(positionM, targetM),
        verticalFovDeg: verticalFovDeg(focalLengthMm, sensorWidthMm, project.settings.aspect),
      };
    }
  }
  const match = scene.cameras?.find((entry) => entry.id === shot.cameraViewId) ?? scene.cameras?.[0];
  if (match) {
    const focalLengthMm = match.focalLengthMm ?? focalLengthFromLens(shot.lens);
    const sensorWidthMm = match.sensorWidthMm ?? 36;
    return {
      positionM: match.positionM,
      targetM: match.targetM,
      focalLengthMm,
      sensorWidthMm,
      ...(match.rollDeg !== undefined ? { rollDeg: match.rollDeg } : {}),
      source: "scene",
      cameraId: match.id,
      azimuth: cameraAzimuthFrom(match.positionM, match.targetM),
      verticalFovDeg: verticalFovDeg(focalLengthMm, sensorWidthMm, project.settings.aspect),
    };
  }
  return undefined;
}

function resolvePose(
  pose: BlockingPose,
  scene: SpatialScene,
  anchors: Map<string, SpatialAnchor>,
  assets: Record<string, Asset> = {},
  inherited = false,
): ResolvedEntity | undefined {
  const anchor = pose.anchorId ? anchors.get(pose.anchorId) : undefined;
  const positionM = pose.positionM ?? anchor?.positionM;
  if (!positionM || !isVec3(positionM)) return undefined;
  const asset = assets[pose.assetId];
  const proxy = asset ? proxyForAsset(asset, scene.subjects?.find((entry) => entry.assetId === pose.assetId)) : undefined;
  return {
    assetId: pose.assetId,
    anchorId: pose.anchorId,
    anchorLabel: anchor?.label,
    positionM,
    facing: pose.facing,
    ...(pose.yawDeg !== undefined ? { yawDeg: pose.yawDeg } : {}),
    ...(pose.pose ? { pose: pose.pose } : {}),
    ...(pose.lookAt ? { lookAt: pose.lookAt } : {}),
    ...(proxy ? { proxy } : {}),
    ...(inherited ? { inherited: true } : {}),
  };
}

export function validateBlocking(
  project: Project,
  shot: Shot,
  assets: Record<string, Asset>,
  scene: SpatialScene,
  camera: ResolvedCamera | undefined,
  before: ResolvedEntity[],
  after: ResolvedEntity[],
  aspect: string,
  options: { derived?: boolean } = {},
): SpatialIssue[] {
  const issues: SpatialIssue[] = [];
  const anchors = new Map(scene.anchors.map((anchor) => [anchor.id, anchor]));
  for (const pose of [...(shot.blocking?.before ?? []), ...(shot.blocking?.after ?? [])]) {
    if (!assets[pose.assetId]) issues.push({ rule: "blocking-unknown-entity", severity: "warning", entityId: pose.assetId, message: "La puesta en escena menciona un elemento que no está en el proyecto." });
    if (pose.anchorId && !anchors.has(pose.anchorId)) issues.push({ rule: "blocking-anchor-missing", severity: "warning", entityId: pose.assetId, message: "El ancla de posición no existe en el plano del lugar." });
    if (pose.anchorId && !pose.positionM && !anchors.has(pose.anchorId)) continue;
  }
  // Two bodies cannot occupy the same ground point.
  for (let i = 0; i < before.length; i++) {
    if (assets[before[i].assetId]?.kind !== "character") continue;
    for (let j = i + 1; j < before.length; j++) {
      if (assets[before[j].assetId]?.kind !== "character") continue;
      if (vecDistance(before[i].positionM, before[j].positionM) < 0.35) issues.push({
        rule: "blocking-overlap", severity: "warning", entityId: before[i].assetId,
        message: "Dos personajes comparten la misma posición de inicio. Sepáralos en el lugar.",
      });
    }
  }
  // Physical travel speed: walking/turning is plausible; crossing the place in one shot is not.
  const durations = shot.duration > 0 ? shot.duration : 1;
  for (const end of after) {
    const start = before.find((entry) => entry.assetId === end.assetId);
    if (!start) continue;
    const distance = vecDistance(start.positionM, end.positionM);
    if (distance / durations > 2.5) issues.push({
      rule: "blocking-unreachable", severity: "warning", entityId: end.assetId,
      message: `El desplazamiento de ${distance.toFixed(1)} m en ${durations.toFixed(1)} s supera un ritmo físico creíble. Revisa la duración o la posición final.`,
    });
  }
  // A held prop must be within reach of its holder when both have world positions.
  const beforeById = new Map(before.map((entry) => [entry.assetId, entry]));
  const state = shot.propStates ?? {};
  for (const prop of before) {
    if (assets[prop.assetId]?.kind !== "prop") continue;
    const text = state[prop.assetId]?.toLowerCase() ?? "";
    for (const holder of [...before, ...after]) {
      if (assets[holder.assetId]?.kind !== "character") continue;
      const handle = (assets[holder.assetId]?.handle ?? "").toLowerCase();
      if (!handle && !text.includes("hand")) continue;
      if (text.includes(handle) || /\b(held|in .* hands?|carried)\b/.test(text)) {
        const distance = vecDistance(prop.positionM, holder.positionM);
        if (distance > 1.8) issues.push({
          rule: "blocking-holder-distance", severity: "warning", entityId: prop.assetId,
          message: "El objeto está a más de 1,8 m de quien lo lleva. Acerca la posición o el ancla.",
        });
        break;
      }
    }
  }
  if (camera) {
    if (camera.positionM[1] < 0.2 || camera.positionM[1] > 6) issues.push({
      rule: "blocking-camera-height", severity: "warning",
      message: "La cámara está fuera de una altura humana o de grúa razonable (0,2–6 m).",
    });
    for (const entity of before) {
      if (assets[entity.assetId]?.kind === "location") continue;
      const projected = projectPoint(entity.positionM, camera, aspect);
      if (!projected.visible && shot.assetIds.includes(entity.assetId)) {
        const inFrame = assets[entity.assetId]?.kind === "character" || assets[entity.assetId]?.kind === "prop";
        if (inFrame) issues.push({
          rule: "blocking-out-of-frame", severity: "info", entityId: entity.assetId,
          message: "Un elemento del plano queda fuera del encuadre calculado. Comprueba que realmente no debe verse o ajusta la cámara.",
        });
      }
    }
    // Framing scale: the shot size implies a working distance range for a standing person.
    const sizeRange: Record<string, [number, number]> = {
      GPG: [8, 120], PG: [4, 50], PA: [2.5, 15], PM: [1.2, 9], PMC: [0.8, 5],
      PP: [0.4, 3], PPP: [0.15, 1.5], PD: [0.2, 4], INSERTO: [0.2, 4],
    };
    const range = sizeRange[shot.size];
    if (range) {
      for (const entity of before) {
        if (assets[entity.assetId]?.kind !== "character") continue;
        const projected = projectPoint(entity.positionM, camera, aspect);
        if (projected.depthM <= 0.05) continue;
        if (projected.depthM > range[1] * 2.2 || projected.depthM < range[0] * 0.5) {
          issues.push({
            rule: "blocking-framing-scale", severity: "warning", entityId: entity.assetId,
            message: `La distancia calculada (${projected.depthM.toFixed(1)} m) no encaja con el tamaño de plano declarado (${shot.size}). Revisa escala, lente o distancia.`,
          });
        }
      }
    }
    // Axis geometry: with two characters, the side of their line where the camera sits defines A/B.
    const cast = before.filter((entry) => assets[entry.assetId]?.kind === "character");
    if (cast.length >= 2 && shot.axisSide && shot.axisSide !== "on-axis") {
      const line = sub(cast[1].positionM, cast[0].positionM);
      const toCamera = sub(camera.positionM, cast[0].positionM);
      const side = line[0] * toCamera[2] - line[2] * toCamera[0];
      const inferred = Math.abs(side) < 1e-4 ? "on-axis" : side > 0 ? "A" : "B";
      if (inferred !== shot.axisSide && !shot.axisReason?.trim()) issues.push({
        rule: "blocking-axis-mismatch", severity: "warning",
        message: `La cámara está en el lado ${inferred} del eje entre personajes, pero el plano declara ${shot.axisSide}. Corrige el eje o indica la motivación.`,
      });
    }
  }
  issues.push(...validateSpatialGeometry(project, shot, assets, scene, camera, before, after, aspect, options));
  issues.push(...spatialContinuityIssues(project, shot, assets, scene, camera, before, after, aspect));
  return issues;
}

function resolveWithScene(
  project: Project,
  shot: Shot,
  assets: Record<string, Asset>,
  scene: SpatialScene,
  locationId: string,
  options: { aspect?: string; apply?: boolean; derived?: boolean } = {},
): ResolvedSpatial {
  const anchors = new Map(scene.anchors.map((anchor) => [anchor.id, anchor]));
  const before = (shot.blocking?.before ?? [])
    .map((pose) => resolvePose(pose, scene, anchors, assets))
    .filter((entry): entry is ResolvedEntity => !!entry);
  // A shot without an explicit start inherits where the previous shot in the same
  // location left each asset. The stored shot is never mutated.
  const previous = previousShotEndPoses(project, shot, scene, assets);
  if (previous?.positions.length) {
    for (const end of previous.positions) {
      if (!shot.assetIds.includes(end.assetId)) continue;
      if ((shot.blocking?.before ?? []).some((pose) => pose.assetId === end.assetId)) continue;
      if (before.some((entry) => entry.assetId === end.assetId)) continue;
      const asset = assets[end.assetId];
      if (!asset) continue;
      const proxy = proxyForAsset(asset, scene.subjects?.find((entry) => entry.assetId === end.assetId));
      before.push({ assetId: end.assetId, positionM: end.positionM, proxy, inherited: true });
    }
  }
  const after = (shot.blocking?.after ?? [])
    .map((pose) => resolvePose(pose, scene, anchors, assets))
    .filter((entry): entry is ResolvedEntity => !!entry);
  const camera = resolveCamera(project, shot, scene);
  const aspect = options.aspect ?? project.settings.aspect;
  const projectEntity = (entry: ResolvedEntity): ProjectedEntity => {
    const p = projectPoint(entry.positionM, camera!, aspect);
    return { ...entry, ...p, layer: layerForDepth(p.depthM) };
  };
  const projected = camera ? before.map(projectEntity) : [];
  const afterProjected = camera ? after.map(projectEntity) : [];
  const issues = options.apply === false ? [] : validateBlocking(project, shot, assets, scene, camera, before, after, aspect, { derived: options.derived });
  return { scene, locationId, camera, before, after, projected, afterProjected, issues };
}

/** Resolve against the saved spatial scene only (prompts stay unchanged without one). */
export function resolveShotSpatial(
  project: Project,
  shot: Shot,
  assets: Record<string, Asset> = {},
  options: { aspect?: string; apply?: boolean } = {},
): ResolvedSpatial | undefined {
  const journey = journeySceneForShot(project, shot, assets);
  if (journey) return resolveWithScene(project, shot, assets, journey.scene, journey.locationId, options);
  const locationId = shot.assetIds.find((id) => assets[id]?.kind === "location");
  const scene = sceneForLocation(project, locationId);
  if (!scene) return undefined;
  return resolveWithScene(project, shot, assets, scene, locationId!, options);
}

/**
 * Resolve with the saved scene or, when there is none, with a deterministic
 * estimated proxy derived from the location description and map. Used for
 * validation and the optional spatial UI, never to force a prompt change.
 */
export function resolveEffectiveSpatial(
  project: Project,
  shot: Shot,
  assets: Record<string, Asset> = {},
  options: { aspect?: string; apply?: boolean } = {},
): ResolvedSpatial | undefined {
  const journey = journeySceneForShot(project, shot, assets);
  if (journey) return resolveWithScene(project, shot, assets, journey.scene, journey.locationId, options);
  const locationId = shot.assetIds.find((id) => assets[id]?.kind === "location");
  const location = locationId ? assets[locationId] : undefined;
  if (!locationId || !location) return undefined;
  const saved = sceneForLocation(project, locationId);
  if (saved) return resolveWithScene(project, shot, assets, saved, locationId, options);
  const derived = suggestProxyScene({ bible: project.bible, spatialScenes: project.spatialScenes, updatedAt: project.updatedAt }, location);
  return resolveWithScene(project, shot, assets, derived, locationId, { ...options, derived: true });
}

const frameSide = (x: number) => (x < -0.33 ? "frame-left" : x > 0.33 ? "frame-right" : "center");

/** Prompt-ready staging paragraph. Empty until a spatial scene exists for the location. */
export function spatialPromptLine(resolved: ResolvedSpatial | undefined, assets: Record<string, Asset>, moving = false): string {
  if (!resolved) return "";
  if (!resolved.projected.length) {
    return resolved.scene.anchors.length
      ? "PLACE PLAN: the fixed landmarks in this location are " + resolved.scene.anchors.map((anchor) => `${anchor.label} at (${anchor.positionM[0].toFixed(1)}, ${anchor.positionM[2].toFixed(1)}) m`).join("; ") + "."
      : "";
  }
  const label = (entry: ProjectedEntity) => {
    const asset = assets[entry.assetId];
    const handle = asset?.handle || (asset?.kind === "character" ? "the person" : "the object");
    const place = entry.anchorLabel ? ` at ${entry.anchorLabel}` : "";
    return `${handle}${place} (${entry.depthM.toFixed(1)} m from camera, ${frameSide(entry.x)})`;
  };
  const groups: [ProjectedEntity["layer"], string][] = [["foreground", "foreground"], ["midground", "midground"], ["background", "background"]];
  const parts = groups
    .map(([layer, name]) => {
      const entries = resolved.projected.filter((entry) => entry.layer === layer);
      return entries.length ? `${name}: ${entries.map(label).join("; ")}` : "";
    })
    .filter(Boolean);
  const ends = resolved.afterProjected.length
    ? " Ends: " + resolved.afterProjected.map((entry) => `${assets[entry.assetId]?.handle || "it"} ${entry.anchorLabel ? "at " + entry.anchorLabel : `at (${entry.positionM[0].toFixed(1)}, ${entry.positionM[2].toFixed(1)})`}`).join("; ") + "."
    : "";
  const camera = resolved.camera
    ? ` Camera at (${resolved.camera.positionM[0].toFixed(1)}, ${resolved.camera.positionM[1].toFixed(1)}, ${resolved.camera.positionM[2].toFixed(1)}) m looking at (${resolved.camera.targetM[0].toFixed(1)}, ${resolved.camera.targetM[2].toFixed(1)}) m, ${horizontalFovDeg(resolved.camera.focalLengthMm, resolved.camera.sensorWidthMm)}° horizontal field of view.`
    : "";
  const direction = moving ? "opening positions and depth layers before movement" : "keep these world positions and depth layers consistent";
  return `BLOCKING AND LAYERS — ${direction}: ${parts.join("; ")}.${ends}${camera}`;
}

/** Top-down SVG plan of the location with optional shot camera, frustum and blocking. */
export function planSvg(
  scene: SpatialScene,
  resolved?: { camera?: ResolvedCamera; before?: ResolvedEntity[]; after?: ResolvedEntity[] },
  options: { width?: number; height?: number } = {},
): string {
  const width = options.width ?? 420;
  const height = options.height ?? 280;
  const points: [number, number][] = scene.anchors.map((anchor) => [anchor.positionM[0], anchor.positionM[2]]);
  for (const primitive of scene.geometry ?? []) {
    if (!primitive.sizeM) continue;
    const half = mul(primitive.sizeM, 0.5);
    points.push(
      [primitive.centerM[0] - half[0], primitive.centerM[2] - half[2]],
      [primitive.centerM[0] + half[0], primitive.centerM[2] + half[2]],
    );
  }
  for (const camera of scene.cameras ?? []) {
    points.push([camera.positionM[0], camera.positionM[2]], [camera.targetM[0], camera.targetM[2]]);
  }
  if (resolved?.camera) {
    points.push([resolved.camera.positionM[0], resolved.camera.positionM[2]], [resolved.camera.targetM[0], resolved.camera.targetM[2]]);
  }
  for (const entry of [...(resolved?.before ?? []), ...(resolved?.after ?? [])]) points.push([entry.positionM[0], entry.positionM[2]]);
  if (!points.length) points.push([0, 0], [6, 4]);
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  let minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const span = Math.max(maxX - minX, maxZ - minZ, 4);
  const margin = span * 0.18 + 1;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const half = span / 2 + margin;
  minX = cx - half; maxX = cx + half; minZ = cz - half; maxZ = cz + half;
  const scale = Math.min(width / (maxX - minX), height / (maxZ - minZ));
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxZ - minZ) * scale) / 2;
  // Top-down: +x goes right, +z goes down (camera looks "up" the plan when facing -z? Keep z down).
  const px = (x: number) => +(offsetX + (x - minX) * scale).toFixed(1);
  const py = (z: number) => +(offsetY + (z - minZ) * scale).toFixed(1);
  const esc = (text: string) => text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[ch]!));
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Planta del lugar">`,
    `<rect width="${width}" height="${height}" fill="#f4f4f2"/>`,
  ];
  // 1 m grid
  for (let x = Math.ceil(minX); x <= Math.floor(maxX); x++) parts.push(`<line x1="${px(x)}" y1="0" x2="${px(x)}" y2="${height}" stroke="#e3e3df" stroke-width="1"/>`);
  for (let z = Math.ceil(minZ); z <= Math.floor(maxZ); z++) parts.push(`<line x1="0" y1="${py(z)}" x2="${width}" y2="${py(z)}" stroke="#e3e3df" stroke-width="1"/>`);
  const roleFill: Record<string, string> = { ground: "#e9e8e3", architecture: "#d2d0c8", obstacle: "#dfcfb9", landmark: "#f3d4df", backdrop: "#dbe7ea" };
  for (const primitive of scene.geometry ?? []) {
    if (!primitive.sizeM) continue;
    const half = mul(primitive.sizeM, 0.5);
    const r = ((primitive.rotationYDeg ?? 0) * Math.PI) / 180;
    const c = Math.cos(r), s = Math.sin(r);
    const corners: Vec3[] = ([[-half[0], -half[2]], [half[0], -half[2]], [half[0], half[2]], [-half[0], half[2]]] as [number, number][])
      .map(([lx, lz]) => [primitive.centerM[0] + lx * c + lz * s, 0, primitive.centerM[2] - lx * s + lz * c] as Vec3);
    const pts = corners.map((corner) => `${px(corner[0])},${py(corner[2])}`).join(" ");
    const fill = primitive.color ?? roleFill[primitive.role] ?? "#d9d9d9";
    const dash = primitive.provenance === "estimated" ? ` stroke-dasharray="3 2"` : "";
    parts.push(`<polygon points="${pts}" fill="${fill}" fill-opacity="0.72" stroke="#8f8f88" stroke-width="0.8"${dash}/>`);
  }
  for (const anchor of scene.anchors) {
    const x = px(anchor.positionM[0]), y = py(anchor.positionM[2]);
    parts.push(`<circle cx="${x}" cy="${y}" r="3.5" fill="#1c1c1c"/>`);
    parts.push(`<text x="${x + 6}" y="${y - 4}" font-size="10" fill="#333">${esc(anchor.label)}</text>`);
  }
  for (const camera of scene.cameras ?? []) {
    const x = px(camera.positionM[0]), y = py(camera.positionM[2]);
    parts.push(`<rect x="${x - 3}" y="${y - 3}" width="6" height="6" fill="#8d8d8d"/>`);
  }
  if (resolved?.camera) {
    const { positionM, targetM, focalLengthMm, sensorWidthMm } = resolved.camera;
    const camX = px(positionM[0]), camY = py(positionM[2]);
    const tx = px(targetM[0]), ty = py(targetM[2]);
    const dirX = targetM[0] - positionM[0], dirZ = targetM[2] - positionM[2];
    const len = Math.hypot(dirX, dirZ) || 1;
    const angle = Math.atan2(dirZ, dirX);
    const halfFov = Math.atan(sensorWidthMm / (2 * focalLengthMm));
    const radius = 100;
    const a1 = angle - halfFov, a2 = angle + halfFov;
    const x1 = camX + Math.cos(a1) * radius, y1 = camY + Math.sin(a1) * radius;
    const x2 = camX + Math.cos(a2) * radius, y2 = camY + Math.sin(a2) * radius;
    parts.push(`<path d="M ${camX} ${camY} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="#c2185b" fill-opacity="0.10" stroke="#c2185b" stroke-opacity="0.5"/>`);
    parts.push(`<line x1="${camX}" y1="${camY}" x2="${tx}" y2="${ty}" stroke="#c2185b" stroke-dasharray="4 3" stroke-width="1.5"/>`);
    parts.push(`<circle cx="${camX}" cy="${camY}" r="5" fill="#c2185b"/>`);
    parts.push(`<text x="${camX + 8}" y="${camY - 7}" font-size="10" fill="#c2185b">Cámara</text>`);
  }
  for (const entry of resolved?.before ?? []) {
    const x = px(entry.positionM[0]), y = py(entry.positionM[2]);
    parts.push(`<circle cx="${x}" cy="${y}" r="5" fill="#2b6cb0"/><text x="${x + 7}" y="${y + 4}" font-size="9" fill="#2b6cb0">${esc(entry.assetId.slice(-4))}</text>`);
  }
  for (const entry of resolved?.after ?? []) {
    const x = px(entry.positionM[0]), y = py(entry.positionM[2]);
    parts.push(`<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="#2b6cb0" stroke-width="2"/>`);
  }
  parts.push("</svg>");
  return parts.join("");
}

export function validAnchor(anchor: SpatialAnchor, scene: SpatialScene) {
  return anchor.id.trim().length > 0 && anchor.label.trim().length > 0 && isVec3(anchor.positionM) &&
    vecLength(anchor.positionM) <= 500 && !scene.anchors.some((entry) => entry.id === anchor.id);
}

/**
 * Recommend how to build the still: edit an existing frame when action/camera continue,
 * build the empty set first when blocking/scale matter, or use references only when
 * neither an approved set nor a playable edit exists. Never forces a paid step.
 */
export function compositionStrategy(
  project: Pick<Project, "shots">,
  shot: Shot,
  assets: Record<string, Asset>,
): { mode: "edit-existing" | "set-first" | "refs-only"; ready: boolean; reason: string; layers: ResolvedSpatial["projected"] } {
  const resolved = resolveShotSpatial(project as Project, shot, assets, { apply: false });
  const layers = resolved?.projected ?? [];
  const base = shot.editOf ? project.shots.find((entry) => entry.id === shot.editOf) : undefined;
  if (base?.keyframe?.status === "done" && base.keyframe.mediaId) {
    return { mode: "edit-existing", ready: true, reason: "Continúa una acción o cámara ya aprobada: editar conserva el lugar al píxel.", layers };
  }
  if (shot.set?.status === "done" && shot.setApproved !== false) {
    return { mode: "set-first", ready: true, reason: "El decorado ya está aprobado: añade solo el reparto.", layers };
  }
  const location = shot.assetIds.map((id) => assets[id]).find((asset) => asset?.kind === "location");
  if (location?.refs.some((ref) => ref.role === "plate" || ref.role === "reverse")) {
    return { mode: "set-first", ready: false, reason: "Hay plancha del lugar: preparar primero el decorado fija escala, posiciones y encuadre antes del reparto.", layers };
  }
  return { mode: "refs-only", ready: false, reason: "No hay plancha ni encuadre base: se compondrá desde referencias y texto.", layers };
}

export function validVirtualCamera(camera: VirtualCamera) {
  return camera.id.trim().length > 0 && camera.name.trim().length > 0 && isVec3(camera.positionM) && isVec3(camera.targetM) &&
    vecDistance(camera.positionM, camera.targetM) > 0.05 &&
    (camera.focalLengthMm === undefined || (camera.focalLengthMm >= 4 && camera.focalLengthMm <= 1000)) &&
    (camera.sensorWidthMm === undefined || (camera.sensorWidthMm >= 4 && camera.sensorWidthMm <= 100)) &&
    (camera.rollDeg === undefined || Math.abs(camera.rollDeg) <= 180);
}

export function validSpatialPrimitive(primitive: SpatialPrimitive, scene: SpatialScene) {
  const okRole = ["ground", "architecture", "landmark", "obstacle", "backdrop"].includes(primitive.role);
  const okKind = ["box", "plane", "cylinder", "sphere", "cone", "landmark", "mesh-ref"].includes(primitive.kind);
  const okColor = primitive.color === undefined || /^#[0-9a-fA-F]{6}$/.test(primitive.color);
  const okProv = ["reconstructed", "estimated", "manual", "unobserved"].includes(primitive.provenance);
  const okConf = ["verified", "estimated", "unverified", "unknown"].includes(primitive.confidence);
  const okSize = primitive.sizeM === undefined
    ? primitive.kind === "landmark" || primitive.kind === "mesh-ref"
    : isVec3(primitive.sizeM) && primitive.sizeM.every((v) => v > 0 && v <= 500);
  return primitive.id.trim().length > 0 && primitive.label.trim().length > 0 && okRole && okKind && okProv && okConf && okColor &&
    isVec3(primitive.centerM) && primitive.centerM.every((v) => Math.abs(v) <= 500) && okSize &&
    (primitive.rotationYDeg === undefined || Math.abs(primitive.rotationYDeg) <= 360) &&
    !scene.geometry?.some((entry) => entry.id === primitive.id);
}
