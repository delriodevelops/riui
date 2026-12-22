import "server-only";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import type { SpatialAnchor, SpatialLightingState, SpatialMotionReferenceMeta, SpatialPrimitive, SpatialProxy, SpatialReconstructionMeta, SpatialReconstructionRef, SpatialScene, SpatialView, VirtualCamera } from "@/lib/domain/types";
import { isVec3, resolveEffectiveSpatial, resolveShotSpatial, validAnchor, validSpatialPrimitive, validVirtualCamera, type ResolvedCamera, type ResolvedEntity } from "@/lib/domain/spatial-scene";
import { lightingStatesFromBible, normalizeSpatialScene } from "@/lib/domain/spatial-proxy";
import { guidanceFingerprint } from "@/lib/domain/spatial-guidance";
import { spatialGuideSvg } from "@/lib/domain/spatial-guide-render";
import { applyRoomReconstruction } from "@/lib/domain/spatial-reconstruction";
import type { SpatialGuidanceMeta } from "@/lib/domain/types";
import { spatialCacheKey, proxySpatialProvider, type SpatialRoomArtifact, type SpatialRoomMode } from "@/lib/providers/spatial";
import { allSpatialProviders, findSpatialProvider, listSpatialProviderSummaries } from "@/lib/providers/spatial-registry";
import { DEPTH_MODEL_META, depthAnythingV2Provider, depthModelInstalled, depthModelPath, depthProviderEnabled } from "@/lib/providers/spatial-depth";
import { AHA3D_PROVIDER_ID } from "@/lib/providers/spatial-aha3d";
import { AHA3D_MOCK_PROVIDER_ID } from "@/lib/providers/spatial-aha3d-mock";
import { BadRequest, getLibrary, getMedia, getProject, mediaPath, newId, now, saveMedia, updateProject } from "@/lib/store/store";

export async function registerSpatialView(projectId: string, input: Omit<SpatialView, "id">) {
  const asset = (await getLibrary()).assets.find((entry) => entry.id === input.assetId);
  if (!asset || asset.kind !== "location") throw new BadRequest("La vista requiere una localización.");
  return updateProject(projectId, (project) => {
    const valid = asset.refs.some((ref) => ref.mediaId === input.mediaId && (ref.role === "plate" || ref.role === "reverse")) ||
      project.resources.some((resource) => resource.mediaId === input.mediaId && resource.type === "image" &&
        (!resource.sweep || resource.sweep.assetId === asset.id));
    if (!project.assetIds.includes(asset.id) || !valid) throw new BadRequest("La imagen no pertenece a esta localización o al material del proyecto.");
    (project.spatialViews ??= []).push({ ...input, id: newId("view") });
  });
}

export async function verifySpatialView(projectId: string, id: string, verified: boolean) {
  return updateProject(projectId, (project) => {
    const view = project.spatialViews?.find((entry) => entry.id === id);
    if (!view) throw new BadRequest("Vista no encontrada.");
    view.verified = verified;
  });
}

export interface SaveSpatialSceneInput {
  assetId: string;
  anchors: SpatialAnchor[];
  cameras?: VirtualCamera[];
  geometry?: SpatialPrimitive[];
  lightingStates?: SpatialLightingState[];
  subjects?: SpatialProxy[];
  unobserved?: { id: string; label: string; reason: string }[];
  coordinateSystem?: SpatialScene["coordinateSystem"];
  provider?: SpatialScene["provider"];
  reconstruction?: SpatialReconstructionRef;
  notes?: string;
}

/** Create or replace the persistent plan, geometry and reusable cameras for one location. */
export async function saveSpatialScene(projectId: string, input: SaveSpatialSceneInput) {
  const asset = (await getLibrary()).assets.find((entry) => entry.id === input.assetId);
  if (!asset || asset.kind !== "location") throw new BadRequest("El plano espacial requiere una localización.");
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  if (!project.assetIds.includes(asset.id)) throw new BadRequest("La localización no está en este proyecto.");
  const existingRaw = project.spatialScenes?.find((scene) => scene.assetId === asset.id);
  const existing = existingRaw ? normalizeSpatialScene(existingRaw, lightingStatesFromBible(project.bible)) : undefined;
  const previousAnchors = new Map((existing?.anchors ?? []).map((anchor) => [anchor.id, anchor]));
  const next: SpatialScene = {
    schemaVersion: 2,
    assetId: input.assetId,
    coordinateSystem: input.coordinateSystem ?? existing?.coordinateSystem,
    anchors: [],
    cameras: [],
    geometry: [],
    lightingStates: input.lightingStates ?? existing?.lightingStates ?? lightingStatesFromBible(project.bible),
    subjects: input.subjects ?? existing?.subjects ?? [],
    unobserved: input.unobserved ?? existing?.unobserved,
    provider: input.provider ?? existing?.provider,
    reconstruction: input.reconstruction ?? existing?.reconstruction,
    notes: input.notes?.trim() || existing?.notes,
    updatedAt: now(),
  };
  for (const anchor of input.anchors ?? []) {
    if (!anchor.id?.trim() || !anchor.label?.trim() || !isVec3(anchor.positionM)) throw new BadRequest("Cada ancla necesita id, nombre y posición en metros.");
    const previous = previousAnchors.get(anchor.id.trim());
    const clean: SpatialAnchor = {
      ...anchor,
      id: anchor.id.trim(),
      label: anchor.label.trim(),
      provenance: anchor.provenance ?? previous?.provenance ?? "estimated",
      confidence: anchor.confidence ?? previous?.confidence ?? (anchor.provenance === "manual" ? "unverified" : "estimated"),
      ...(anchor.source ?? previous?.source ? { source: anchor.source ?? previous?.source } : {}),
    };
    if (!validAnchor(clean, next)) throw new BadRequest("Ancla duplicada, vacía o fuera de rango.");
    next.anchors.push(clean);
  }
  const cameraIds = new Set<string>();
  for (const camera of input.cameras ?? []) {
    if (!validVirtualCamera(camera) || cameraIds.has(camera.id)) throw new BadRequest("Cada cámara necesita id único, nombre, posición y objetivo distintos.");
    cameraIds.add(camera.id);
    next.cameras!.push(camera);
  }
  const geometry = input.geometry ?? existing?.geometry ?? [];
  for (const primitive of geometry) {
    const clean: SpatialPrimitive = { ...primitive, id: primitive.id.trim(), label: primitive.label.trim() };
    if (!validSpatialPrimitive(clean, next)) throw new BadRequest(`Geometría inválida o duplicada: «${primitive.id}».`);
    next.geometry!.push(clean);
  }
  for (const subject of next.subjects ?? []) {
    if (!subject.assetId || !subject.dimensionsM?.every((value) => Number.isFinite(value) && value > 0 && value <= 300)) {
      throw new BadRequest("Cada proxy necesita un asset y dimensiones positivas en metros.");
    }
  }
  return updateProject(projectId, (current) => {
    const scenes = current.spatialScenes ??= [];
    const index = scenes.findIndex((scene) => scene.assetId === asset.id);
    if (index >= 0) scenes[index] = next;
    else scenes.push(next);
  });
}

const GUIDANCE_KIND_LABEL: Record<SpatialGuidanceMeta["kind"], string> = {
  rgb: "encuadre", plate: "decorado vacío", depth: "profundidad", segmentation: "segmentación", placement: "reparto",
};

export interface SaveSpatialGuidanceInput {
  shotId: string;
  kind: SpatialGuidanceMeta["kind"];
  /** PNG data URL rendered by the optional Three.js viewer. */
  dataUrl: string;
  width: number;
  height: number;
  legend?: SpatialGuidanceMeta["legend"];
  note?: string;
  /** "three-js-guide" (viewer) or "server-svg-guide" (deterministic server render). */
  providerId?: string;
}

/**
 * Persist a schematic guidance render for a shot. The server recomputes the
 * scene/camera/blocking fingerprint so a stale render can never masquerade as
 * fresh. Guidance resources are complementary and never replace canonical refs.
 */
export async function saveSpatialGuidance(projectId: string, input: SaveSpatialGuidanceInput) {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const shot = project.shots.find((entry) => entry.id === input.shotId);
  if (!shot) throw new BadRequest("Plano no encontrado.");
  const assets = Object.fromEntries(library.assets.map((asset) => [asset.id, asset]));
  const fingerprint = guidanceFingerprint(project, shot, assets);
  if (!fingerprint) throw new BadRequest("El plano no tiene una localización con plano espacial.");
  if (!fingerprint.canRender) throw new BadRequest("El plano no tiene cámara espacial: elige una cámara guardada o una posición de cámara en la puesta en escena.");
  const locationId = fingerprint.resolved!.locationId;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/.exec(input.dataUrl.trim());
  if (!match) throw new BadRequest("La guía espacial debe ser una imagen PNG.");
  const bytes = Buffer.from(match[1].replace(/\s+/g, ""), "base64");
  if (!bytes.length || bytes.length > 12 * 1024 * 1024) throw new BadRequest("La guía espacial está vacía o supera 12 MB.");
  const meta = await sharp(bytes).metadata();
  if (meta.format !== "png" || !meta.width || !meta.height) throw new BadRequest("La guía espacial no es un PNG válido.");
  if (meta.width > 4096 || meta.height > 2048) throw new BadRequest("La guía espacial es demasiado grande (máximo 4096 × 2048).");
  const media = await saveMedia(bytes, "image/png");
  const guidance: SpatialGuidanceMeta = {
    shotId: shot.id,
    locationId,
    kind: input.kind,
    sceneHash: fingerprint.sceneHash,
    cameraHash: fingerprint.cameraHash,
    blockingHash: fingerprint.blockingHash,
    ...(fingerprint.lightState ? { lightState: fingerprint.lightState } : {}),
    aspect: fingerprint.aspect,
    width: meta.width,
    height: meta.height,
    provenance: "estimated",
    providerId: input.providerId ?? "three-js-guide",
    ...(input.legend?.length ? { legend: input.legend.slice(0, 80) } : {}),
    note: input.note?.trim().slice(0, 300) || "Esquema de encuadre renderizado en local: geometría y proxies estimados, nunca una plancha fotorrealista ni una referencia canónica.",
  };
  let resourceId = "";
  await updateProject(projectId, (current) => {
    // One current guidance resource per shot and kind; old media stays on disk for generation history.
    current.resources = current.resources.filter((resource) =>
      !(resource.spatialGuidance?.shotId === shot.id && resource.spatialGuidance.kind === input.kind));
    const resource = {
      id: newId("res"),
      slug: "",
      name: `Guía espacial · ${shot.title} · ${GUIDANCE_KIND_LABEL[input.kind]}`,
      mediaId: media.id,
      type: "image" as const,
      note: guidance.note ?? "",
      spatialGuidance: guidance,
      createdAt: now(),
    };
    current.resources.push(resource);
    resourceId = resource.id;
  });
  return { resourceId, mediaId: media.id, guidance };
}

export interface ReconstructLocationInput {
  assetId: string;
  sourceMediaIds?: string[];
  providerId?: string;
  mode?: SpatialRoomMode;
  rounds?: number;
  shellStage?: boolean;
}

const RECONSTRUCTION_MAX_SOURCES = 60;
const RECONSTRUCTION_MAX_SOURCE_BYTES = 500 * 1024 * 1024;
const RECONSTRUCTION_MAX_ARTIFACT_BYTES = 400 * 1024 * 1024;

/**
 * Run a room reconstruction (AHA-3D or its contract mock) on a location's
 * video/photos, persist its artifacts and merge the returned layout, geometry
 * and cameras into the location's spatial scene. Free local/external call: the
 * user chooses the provider explicitly and no generation credits are spent.
 */
export async function reconstructLocation(projectId: string, input: ReconstructLocationInput) {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const asset = library.assets.find((entry) => entry.id === input.assetId);
  if (!asset || asset.kind !== "location") throw new BadRequest("La reconstrucción requiere una localización.");
  if (!project.assetIds.includes(asset.id)) throw new BadRequest("La localización no está en este proyecto.");

  const provider = findSpatialProvider(
    input.providerId ?? (findSpatialProvider(AHA3D_PROVIDER_ID)?.available() ? AHA3D_PROVIDER_ID : AHA3D_MOCK_PROVIDER_ID),
  );
  if (!provider?.reconstructRoom) throw new BadRequest("El proveedor espacial indicado no reconstruye habitaciones.");
  if (!provider.available()) {
    const why = provider.id === AHA3D_PROVIDER_ID
      ? "AHA-3D no está configurado. Define RIUI_AHA3D_URL (y RIUI_AHA3D_TOKEN si tu puente lo pide) o usa la simulación de contrato."
      : "El proveedor de reconstrucción no está disponible en este entorno.";
    throw new BadRequest(why);
  }

  const allowedResource = (resource: (typeof project.resources)[number]) =>
    (resource.type === "image" || resource.type === "video") &&
    !resource.spatialGuidance && !resource.spatialAnalysis && !resource.spatialReconstruction &&
    (!resource.sweep || resource.sweep.assetId === asset.id);
  const refMediaIds = asset.refs.map((ref) => ref.mediaId);
  const defaultIds = [
    ...refMediaIds,
    ...project.resources.filter((resource) =>
      allowedResource(resource) && (resource.type === "video" || resource.sweep?.assetId === asset.id)).map((resource) => resource.mediaId),
  ];
  const sourceIds = [...new Set(input.sourceMediaIds?.length ? input.sourceMediaIds : defaultIds)];
  if (!sourceIds.length) throw new BadRequest("La localización no tiene vídeo ni fotos para reconstruir.");
  if (sourceIds.length > RECONSTRUCTION_MAX_SOURCES) throw new BadRequest(`Demasiadas fuentes (máximo ${RECONSTRUCTION_MAX_SOURCES}).`);

  const sources = [];
  let totalBytes = 0;
  for (const mediaId of sourceIds) {
    const allowed = refMediaIds.includes(mediaId) || project.resources.some((resource) => resource.mediaId === mediaId && allowedResource(resource));
    if (!allowed) throw new BadRequest("Una de las fuentes no pertenece a esta localización.");
    const media = await getMedia(mediaId);
    if (!media || (media.type !== "image" && media.type !== "video")) throw new BadRequest("Cada fuente debe ser una imagen o un vídeo.");
    const bytes = new Uint8Array(await fs.readFile(mediaPath(media)));
    totalBytes += bytes.length;
    if (totalBytes > RECONSTRUCTION_MAX_SOURCE_BYTES) throw new BadRequest("Las fuentes superan 500 MB; usa un vídeo más corto o menos fotos.");
    sources.push({
      mediaId,
      kind: media.type === "video" ? "video" as const : "image" as const,
      mime: media.mime,
      ...(media.originalName ? { filename: media.originalName } : {}),
      bytes,
    });
  }

  const mode = input.mode ?? "minimum";
  const params = { kind: "room-reconstruction", mode, rounds: input.rounds ?? null, shellStage: input.shellStage ?? null };
  const cacheKey = spatialCacheKey(provider.id, sourceIds.join(","), params);
  const cached = project.resources.find((resource) =>
    resource.spatialReconstruction?.cacheKey === cacheKey && resource.spatialReconstruction.assetId === asset.id);
  if (cached?.spatialReconstruction) {
    const meta = cached.spatialReconstruction;
    return {
      resourceId: cached.id, mediaId: cached.mediaId,
      blendMediaId: meta.blendMediaId, viewerMediaId: meta.viewerMediaId, artifacts: meta.artifacts ?? [],
      ...meta, cached: true, latencyMs: 0, provider: meta.providerId,
      scene: sceneSummary(project.spatialScenes?.find((scene) => scene.assetId === asset.id)),
    };
  }

  const started = Date.now();
  const result = await provider.reconstructRoom({
    assetId: asset.id, sources, mode, rounds: input.rounds, shellStage: input.shellStage,
  });
  const latencyMs = Date.now() - started;

  // Save every artifact as a project file and keep its media id in the reconstruction metadata.
  const savedArtifacts: NonNullable<SpatialReconstructionMeta["artifacts"]> = [];
  for (const artifact of result.artifacts.slice(0, 24)) {
    if (!artifact.bytes.length || artifact.bytes.length > RECONSTRUCTION_MAX_ARTIFACT_BYTES) continue;
    const safeName = artifact.filename.replace(/[\\/:*?"<>|]+/g, "_");
    const media = await saveMedia(Buffer.from(artifact.bytes), "application/octet-stream", { type: "document", originalName: safeName });
    savedArtifacts.push({ kind: artifact.kind, mediaId: media.id, filename: safeName, mime: artifact.mime });
  }
  const artifactOf = (kind: SpatialRoomArtifact["kind"]) => savedArtifacts.find((entry) => entry.kind === kind);
  const blend = artifactOf("blend");
  const viewer = artifactOf("viewer-html");
  const generatedAt = now();
  const reconstruction: SpatialReconstructionRef = {
    providerId: result.providerId,
    model: result.model,
    mode: result.mode,
    license: result.license,
    sourceMediaIds: sourceIds,
    ...(savedArtifacts.length ? { artifacts: savedArtifacts } : {}),
    ...(blend ? { blendMediaId: blend.mediaId } : {}),
    ...(viewer ? { viewerMediaId: viewer.mediaId } : {}),
    generatedAt,
    limitations: result.limitations,
  };
  const existingRaw = project.spatialScenes?.find((scene) => scene.assetId === asset.id);
  const existing = existingRaw ? normalizeSpatialScene(existingRaw, lightingStatesFromBible(project.bible)) : undefined;
  const scene = applyRoomReconstruction({
    assetId: asset.id,
    existing,
    result,
    providerMode: provider.id === AHA3D_PROVIDER_ID ? "external" : "local",
    reconstruction,
    updatedAt: generatedAt,
    fallbackLighting: lightingStatesFromBible(project.bible),
  });
  const isMock = provider.id === AHA3D_MOCK_PROVIDER_ID;
  const reconstructionMeta: SpatialReconstructionMeta = {
    ...reconstruction,
    assetId: asset.id,
    locationId: asset.id,
    provenance: result.provenance,
    confidence: result.confidence,
    cacheKey,
  };
  const primaryArtifact = blend ?? viewer ?? savedArtifacts[0];
  const primaryMedia = primaryArtifact ? await getMedia(primaryArtifact.mediaId) : await getMedia(sourceIds[0]);
  let resourceId = "";
  let resourceMediaId = primaryMedia?.id ?? sourceIds[0];
  await updateProject(projectId, (current) => {
    const scenes = current.spatialScenes ??= [];
    const index = scenes.findIndex((entry) => entry.assetId === asset.id);
    if (index >= 0) scenes[index] = scene;
    else scenes.push(scene);
    const resource = {
      id: newId("res"),
      slug: "",
      name: `${isMock ? "Simulación AHA-3D" : "Reconstrucción AHA-3D"} · ${asset.name}`,
      mediaId: resourceMediaId,
      type: primaryArtifact ? "document" as const : (primaryMedia?.type ?? "document" as const),
      note: isMock
        ? "Contract mock of an AHA-3D room reconstruction: deterministic estimated room, cameras and placeholder artifacts for testing the integration; not a real reconstruction."
        : "Room reconstruction by AHA-3D mapped to RIUI coordinates: geometry, cameras and lighting aid. Non-canonical spatial data; never replaces plates, faces, wardrobe, props or location references.",
      ...(primaryArtifact ? { file: primaryArtifact.filename } : {}),
      spatialReconstruction: reconstructionMeta,
      createdAt: generatedAt,
    };
    current.resources.push(resource);
    resourceId = resource.id;
    resourceMediaId = resource.mediaId;
  });
  return {
    resourceId, mediaId: resourceMediaId,
    blendMediaId: blend?.mediaId, viewerMediaId: viewer?.mediaId, artifacts: savedArtifacts,
    ...reconstructionMeta,
    cached: false, latencyMs, provider: result.providerId,
    scene: sceneSummary(scene),
  };
}

function sceneSummary(scene?: SpatialScene) {
  return scene ? {
    anchors: scene.anchors.length,
    geometry: scene.geometry?.length ?? 0,
    cameras: scene.cameras?.length ?? 0,
  } : undefined;
}

/**
 * Render a fresh schematic perspective guide on the server (no browser, no
 * WebGL, no spend) and persist it as a spatial guidance resource. It uses the
 * same fingerprint as the interactive viewer, so it becomes stale automatically
 * when the scene, camera, blocking or light changes.
 */
export async function renderSpatialGuideResource(
  projectId: string,
  shotId: string,
  options: { kind?: "rgb" | "plate" | "placement"; width?: number; height?: number } = {},
) {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const shot = project.shots.find((entry) => entry.id === shotId);
  if (!shot) throw new BadRequest("Plano no encontrado.");
  const assets = Object.fromEntries(library.assets.map((asset) => [asset.id, asset]));
  const resolved = resolveEffectiveSpatial(project, shot, assets, { aspect: project.settings.aspect, apply: false });
  if (!resolved?.camera) throw new BadRequest("El plano no tiene cámara espacial: elige una cámara o una posición en la puesta en escena.");
  const kind = options.kind ?? "rgb";
  const width = options.width ?? 1280;
  const height = options.height ?? Math.round(width / (project.settings.aspect === "9:16" ? 9 / 16 : project.settings.aspect === "1:1" ? 1 : project.settings.aspect === "4:3" ? 4 / 3 : project.settings.aspect === "2.35:1" ? 2.35 : 16 / 9));
  const svg = spatialGuideSvg(resolved.scene, resolved.camera, {
    width, height, aspect: project.settings.aspect, mode: kind,
    entities: kind === "rgb" ? resolved.before : [],
  });
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const saved = await saveSpatialGuidance(projectId, {
    shotId,
    kind,
    dataUrl: `data:image/png;base64,${png.toString("base64")}`,
    width,
    height,
    providerId: "server-svg-guide",
    note: "Guía espacial esquemática renderizada en el servidor desde el plano espacial (geometría diseñada o estimada, nunca una plancha fotorrealista ni una referencia canónica). Se adjunta a modelos compatibles solo mientras siga al día.",
  });
  return { ...saved, provider: "server-svg-guide", width, height, camera: resolved.camera.positionM };
}

export interface RenderMotionReferenceInput {
  kind?: "depth" | "rgb" | "both";
  fps?: number;
  width?: number;
}

export interface RenderMotionOptions {
  onProgress?: (frame: number, frames: number) => void;
  /** Aborting stops the browser render and closes Chrome and FFmpeg. */
  signal?: AbortSignal;
}

const execFileAsync = promisify(execFile);

function lerpVec3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function cameraAtTime(shotId: string, shot: { blocking?: { camera?: { path?: { atS: number; positionM: [number, number, number]; targetM: [number, number, number]; focalLengthMm?: number }[]; focalLengthMm?: number; sensorWidthMm?: number; rollDeg?: number } } }, base: ResolvedCamera, t: number): ResolvedCamera {
  const keys = [...(shot.blocking?.camera?.path ?? [])].sort((a, b) => a.atS - b.atS);
  if (keys.length >= 2) {
    const clamped = Math.max(keys[0].atS, Math.min(keys[keys.length - 1].atS, t));
    let index = 0;
    while (index < keys.length - 2 && clamped > keys[index + 1].atS) index++;
    const from = keys[index];
    const to = keys[index + 1];
    const span = Math.max(1e-6, to.atS - from.atS);
    const u = Math.max(0, Math.min(1, (clamped - from.atS) / span));
    const positionM = lerpVec3(from.positionM, to.positionM, u);
    const targetM = lerpVec3(from.targetM, to.targetM, u);
    const focalLengthMm = (from.focalLengthMm ?? base.focalLengthMm) + ((to.focalLengthMm ?? from.focalLengthMm ?? base.focalLengthMm) - (from.focalLengthMm ?? base.focalLengthMm)) * u;
    return { ...base, positionM, targetM, focalLengthMm, source: "shot" };
  }
  void shotId;
  return base;
}

/**
 * Render the shot's 3D scene along its camera path to an MP4 motion reference:
 * a grayscale depth map (brighter = closer, moving figure highlighted in cyan)
 * or the schematic colour blocking guide. Local, free and deterministic with
 * sharp + ffmpeg; no provider spend and no browser/WebGL.
 */
export async function renderSpatialMotionReference(projectId: string, shotId: string, input: RenderMotionReferenceInput = {}, options: RenderMotionOptions = {}) {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const shot = project.shots.find((entry) => entry.id === shotId);
  if (!shot) throw new BadRequest("Plano no encontrado.");
  const assets = Object.fromEntries(library.assets.map((asset) => [asset.id, asset]));
  const fingerprint = guidanceFingerprint(project, shot, assets, { aspect: project.settings.aspect });
  if (!fingerprint) throw new BadRequest("El plano no tiene una localización con plano espacial.");
  if (!fingerprint.canRender) throw new BadRequest("El plano no tiene cámara espacial: añade una cámara o un recorrido en la puesta en escena.");
  const resolved = resolveEffectiveSpatial(project, shot, assets, { aspect: project.settings.aspect, apply: false });
  if (!resolved?.camera) throw new BadRequest("El plano no tiene cámara espacial.");
  const fps = Math.max(4, Math.min(30, Math.round(input.fps ?? 24)));
  const width = Math.max(320, Math.min(1920, Math.round(input.width ?? 1280)));
  const ratio = project.settings.aspect === "9:16" ? 9 / 16 : project.settings.aspect === "1:1" ? 1 : project.settings.aspect === "4:3" ? 4 / 3 : project.settings.aspect === "2.35:1" ? 2.35 : 16 / 9;
  const height = Math.max(180, Math.round(width / ratio / 2) * 2);
  const durationS = Math.max(1, Math.round(shot.duration * 100) / 100);
  const frames = Math.max(2, Math.ceil(durationS * fps));
  const kinds: ("depth" | "rgb")[] = input.kind === "rgb" ? ["rgb"] : input.kind === "depth" ? ["depth"] : ["depth", "rgb"];
  if (options.signal?.aborted) throw new BadRequest("Render cancelado.");
  if (shot.motion) {
    const { exportDirected } = await import("./directed");
    return exportDirected(project,shot,assets,fingerprint,{fps,width:width - width%2,height,frames,kinds},options);
  }
  const locationId = resolved.locationId;
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "riui-motion-"));
  const out: { resourceId: string; mediaId: string; kind: "depth" | "rgb"; width: number; height: number; fps: number; durationS: number; frames: number }[] = [];
  try {
    // Render each kind's PNG sequence and encode it in the same pass to keep temp disk small.
    for (const [kindIndex, kind] of kinds.entries()) {
      const frameDir = path.join(tmp, kind);
      await fs.mkdir(frameDir, { recursive: true });
      for (let frame = 0; frame < frames; frame++) {
        if (options.signal?.aborted) throw new BadRequest("Render cancelado.");
        const t = (durationS * frame) / Math.max(1, frames - 1);
        const camera = cameraAtTime(shot.id, shot, resolved.camera, t);
        const u = t / durationS;
        const entities: ResolvedEntity[] = resolved.before.map((entry) => {
          const end = resolved.after.find((candidate) => candidate.assetId === entry.assetId);
          return end ? { ...entry, positionM: lerpVec3(entry.positionM, end.positionM, u) } : entry;
        });
        const svg = spatialGuideSvg(resolved.scene, camera, {
          width, height, aspect: project.settings.aspect, entities,
          mode: "rgb", depth: kind === "depth",
        });
        const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 1 }).toBuffer();
        await fs.writeFile(path.join(frameDir, `frame-${String(frame + 1).padStart(4, "0")}.png`), png);
        options.onProgress?.(kindIndex * frames + frame + 1, kinds.length * frames);
      }
      const mp4Path = path.join(tmp, `${kind}.mp4`);
      try {
        await execFileAsync("ffmpeg", [
          "-y", "-v", "error", "-framerate", String(fps),
          "-i", path.join(frameDir, "frame-%04d.png"),
          "-c:v", "libx264", "-preset", "veryfast", "-crf", kind === "depth" ? "16" : "18",
          "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4Path,
        ], { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        throw new BadRequest(code === "ENOENT" ? "Falta ffmpeg en el PATH para renderizar el vídeo de referencia 3D." : `ffmpeg no pudo codificar el vídeo de referencia: ${String((error as Error).message).slice(0, 200)}`);
      }
      const bytes = await fs.readFile(mp4Path);
      const media = await saveMedia(bytes, "video/mp4", { originalName: `${shot.slug || shot.id}-${kind}-reference.mp4` });
      const meta: SpatialMotionReferenceMeta = {
        shotId: shot.id,
        locationId,
        kind,
        format: "mp4",
        durationS,
        fps,
        width,
        height,
        sceneHash: fingerprint.sceneHash,
        cameraHash: fingerprint.cameraHash,
        blockingHash: fingerprint.blockingHash,
        ...(fingerprint.lightState ? { lightState: fingerprint.lightState } : {}),
        aspect: fingerprint.aspect,
        provenance: "estimated",
        providerId: "server-svg-motion",
        note: kind === "depth"
          ? "Schematic depth-map motion reference from the 3D scene along the shot camera path: brighter = closer, cyan = moving figure. Camera motion, depth and blocking only; not photoreal and not a canonical reference."
          : "Schematic colour blocking motion reference from the 3D scene along the shot camera path. Camera motion, perspective and blocking only; not photoreal and not a canonical reference.",
      };
      let resourceId = "";
      await updateProject(projectId, (current) => {
        current.resources = current.resources.filter((resource) =>
          !(resource.spatialMotionReference?.shotId === shot.id && resource.spatialMotionReference.kind === kind));
        const resource = {
          id: newId("res"),
          slug: "",
          name: `${kind === "depth" ? "Mapa de profundidad 3D" : "Guía de movimiento 3D"} · ${shot.title}`,
          mediaId: media.id,
          type: "video" as const,
          file: `${shot.slug || shot.id}-${kind}-reference.mp4`,
          note: meta.note ?? "",
          spatialMotionReference: meta,
          createdAt: now(),
        };
        current.resources.push(resource);
        resourceId = resource.id;
      });
      out.push({ resourceId, mediaId: media.id, kind, width, height, fps, durationS, frames });
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
  return { shotId: shot.id, provider: "server-svg-motion", references: out, sceneHash: fingerprint.sceneHash };
}

export function spatialProviders() {
  return allSpatialProviders().map((provider) => ({ id: provider.id, label: provider.label, available: provider.available(), capabilities: provider.capabilities, info: provider.info }));
}

export async function spatialProviderSummaries() {
  return listSpatialProviderSummaries();
}

/**
 * Estimate relative depth of a location plate with the optional local provider.
 * Free, local, cached by content key and reused across locations/shots. Never
 * stores or presents the result as metric geometry or verified reconstruction.
 */
export async function analyzeLocationDepth(projectId: string, input: { assetId: string; mediaId?: string }) {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const asset = library.assets.find((entry) => entry.id === input.assetId);
  if (!asset || asset.kind !== "location") throw new BadRequest("El análisis de profundidad requiere una localización.");
  if (!project.assetIds.includes(asset.id)) throw new BadRequest("La localización no está en este proyecto.");
  const sourceMediaId = input.mediaId
    ?? asset.refs.find((ref) => ref.role === "plate" && !ref.light)?.mediaId
    ?? asset.refs.find((ref) => ref.role === "plate" || ref.role === "reverse")?.mediaId;
  if (!sourceMediaId) throw new BadRequest("La localización no tiene plancha ni imagen para analizar.");
  const belongs = asset.refs.some((ref) => ref.mediaId === sourceMediaId) ||
    project.resources.some((resource) => resource.mediaId === sourceMediaId && resource.type === "image");
  if (!belongs) throw new BadRequest("La imagen no pertenece a esta localización.");
  if (!depthAnythingV2Provider.available()) {
    const why = !depthProviderEnabled()
      ? "El proveedor de profundidad está desactivado (RIUI_SPATIAL_DEPTH=off)."
      : !depthModelInstalled()
        ? "Falta el modelo local Depth Anything V2 Small. Ejecuta «npm run spatial:fetch-depth» para descargarlo (Apache-2.0, ~95 MB)."
        : "El proveedor de profundidad no está disponible en este entorno.";
    throw new BadRequest(why);
  }
  const media = await getMedia(sourceMediaId);
  if (!media || media.type !== "image") throw new BadRequest("La imagen de la localización no existe.");
  const params = { kind: "depth", model: DEPTH_MODEL_META.modelId, inputSize: 518 };
  const cacheKey = spatialCacheKey(depthAnythingV2Provider.id, sourceMediaId, params);
  const cached = (project.resources ?? []).find((resource) =>
    resource.spatialAnalysis?.cacheKey === cacheKey && resource.spatialAnalysis?.assetId === asset.id && resource.spatialAnalysis?.kind === "depth");
  if (cached?.spatialAnalysis) {
    return {
      resourceId: cached.id, mediaId: cached.mediaId,
      ...cached.spatialAnalysis, cached: true, latencyMs: 0, provider: depthAnythingV2Provider.id,
    };
  }
  const bytes = await fs.readFile(mediaPath(media));
  const started = Date.now();
  const result = await depthAnythingV2Provider.estimateDepth({ mediaId: sourceMediaId, bytes: new Uint8Array(bytes) });
  const latencyMs = Date.now() - started;
  const saved = await saveMedia(Buffer.from(result.data), "image/png");
  const analysis = {
    assetId: asset.id,
    locationId: asset.id,
    kind: "depth" as const,
    providerId: result.providerId,
    model: result.model,
    provenance: result.provenance,
    confidence: result.confidence,
    limitations: result.limitations,
    sourceMediaId,
    cacheKey,
    stats: result.stats,
  };
  let resourceId = "";
  await updateProject(projectId, (current) => {
    const resource = {
      id: newId("res"),
      slug: "",
      name: `Profundidad relativa estimada · ${asset.name}`,
      mediaId: saved.id,
      type: "image" as const,
      note: "Estimated relative depth (brighter = closer) from Depth Anything V2 Small, Apache-2.0. Not metric geometry, pose or verified reconstruction.",
      spatialAnalysis: analysis,
      createdAt: now(),
    };
    current.resources.push(resource);
    resourceId = resource.id;
  });
  return {
    resourceId, mediaId: saved.id, ...analysis,
    cached: false, latencyMs, provider: result.providerId, width: result.width, height: result.height,
    modelPath: depthModelPath(),
  };
}

/** Export a schematic camera/plan plate as a project resource. Local, free, clearly labelled schematic. */
export async function renderSpatialProxy(projectId: string, shotId: string) {
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const shot = project.shots.find((entry) => entry.id === shotId);
  if (!shot) throw new BadRequest("Plano no encontrado.");
  const library = await getLibrary();
  const assets = Object.fromEntries(library.assets.map((asset) => [asset.id, asset]));
  const resolved = resolveShotSpatial(project, shot, assets, { apply: false });
  if (!resolved) throw new BadRequest("Este plano no tiene un lugar con plano espacial.");
  const rendered = await proxySpatialProvider.renderView({
    scene: resolved.scene, camera: resolved.camera, before: resolved.before, after: resolved.after,
    lightState: shot.lightState, aspect: project.settings.aspect,
  });
  if (rendered.format !== "svg") throw new BadRequest("El proveedor espacial no devolvió un esquema utilizable.");
  const bytes = await sharp(Buffer.from(String(rendered.data))).png().toBuffer();
  const media = await saveMedia(bytes, "image/png");
  let savedId = media.id;
  await updateProject(projectId, (current) => {
    const resource = {
      id: newId("res"),
      slug: "",
      name: `Planta esquemática · ${shot.title}`,
      mediaId: media.id,
      type: "image" as const,
      note: "Schematic top-down plan with virtual camera frustum; not a photoreal plate or metric map.",
      createdAt: now(),
    };
    current.resources.push(resource);
    savedId = resource.id;
  });
  return { mediaId: media.id, resourceId: savedId, provider: proxySpatialProvider.id, confidence: rendered.confidence, limitations: rendered.limitations };
}
