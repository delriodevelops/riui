import "server-only";
import { promises as fs } from "node:fs";
import sharp from "sharp";
import type { SpatialAnchor, SpatialLightingState, SpatialPrimitive, SpatialProxy, SpatialScene, SpatialView, VirtualCamera } from "@/lib/domain/types";
import { isVec3, resolveShotSpatial, validAnchor, validSpatialPrimitive, validVirtualCamera } from "@/lib/domain/spatial-scene";
import { lightingStatesFromBible, normalizeSpatialScene } from "@/lib/domain/spatial-proxy";
import { guidanceFingerprint } from "@/lib/domain/spatial-guidance";
import type { SpatialGuidanceMeta } from "@/lib/domain/types";
import { spatialCacheKey, proxySpatialProvider } from "@/lib/providers/spatial";
import { allSpatialProviders, listSpatialProviderSummaries } from "@/lib/providers/spatial-registry";
import { DEPTH_MODEL_META, depthAnythingV2Provider, depthModelInstalled, depthModelPath, depthProviderEnabled } from "@/lib/providers/spatial-depth";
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
    providerId: "three-js-guide",
    ...(input.legend?.length ? { legend: input.legend.slice(0, 80) } : {}),
    note: input.note?.trim().slice(0, 300) || "Esquema de encuadre renderizado en local con Three.js: geometría y proxies estimados, nunca una plancha fotorrealista ni una referencia canónica.",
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
