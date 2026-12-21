/**
 * Deterministic spatial checks. Every rule says how reliable its geometry is:
 * declared manual geometry is stronger than estimated/proxy geometry, and a
 * missing scene is reported as unknown, never as pass.
 */
import type { Asset, Project, Shot, SpatialPrimitive, SpatialScene, Vec3 } from "./types";
import type { ResolvedCamera, ResolvedEntity } from "./spatial-scene";
import {
  boxesOverlap,
  cameraAzimuthFrom,
  clamp,
  dot,
  facingFromYaw,
  normalize,
  pointInBox,
  projectPoint,
  projectedHeightFraction,
  rayBoxIntersection,
  segmentBlocked,
  shortestAngleDelta,
  sub,
  vecDistance,
  yawFromFacing,
  type AxisBox,
} from "./spatial-math";
import { geometryBounds, parseDimensionsFromScale } from "./spatial-proxy";

type Issue = {
  rule: string;
  severity: "warning" | "info";
  message: string;
  entityId?: string;
  reliability?: "declared" | "estimated" | "unknown";
  evidence?: string;
  fix?: string;
};

const fmt = (value: number) => (Math.round(value * 10) / 10).toFixed(1);

export function geometryReliability(scene: SpatialScene): "declared" | "estimated" | "unknown" {
  if (!scene.geometry?.length) return "unknown";
  if (scene.geometry.some((entry) => entry.provenance === "reconstructed" && entry.confidence === "verified")) return "declared";
  if (scene.geometry.some((entry) => entry.provenance === "manual")) return "declared";
  return "estimated";
}

function fixedBoxes(scene: SpatialScene): (SpatialPrimitive & { sizeM: Vec3 })[] {
  return (scene.geometry ?? []).filter(
    (entry): entry is SpatialPrimitive & { sizeM: Vec3 } =>
      (entry.kind === "box" || entry.kind === "plane") && !!entry.sizeM &&
      (entry.role === "architecture" || entry.role === "obstacle"),
  );
}

function groundPrimitive(scene: SpatialScene): (SpatialPrimitive & { sizeM: Vec3 }) | undefined {
  return (scene.geometry ?? []).find(
    (entry): entry is SpatialPrimitive & { sizeM: Vec3 } =>
      (entry.kind === "box" || entry.kind === "plane") && !!entry.sizeM && entry.role === "ground",
  );
}

function entityBox(entity: ResolvedEntity, asset: Asset | undefined): AxisBox {
  const dims = entity.proxy?.dimensionsM ?? (asset?.kind === "character" ? [0.5, 1.72, 0.35] as Vec3 : [0.45, 0.45, 0.45] as Vec3);
  const pose = entity.pose ?? "standing";
  const height = pose === "sitting" ? Math.min(dims[1], 1.25) : pose === "lying" ? Math.min(dims[1], 0.55) : dims[1];
  const depth = pose === "lying" ? Math.max(dims[2], dims[1]) : dims[2];
  const yaw = entity.yawDeg ?? (Array.isArray(entity.facing) ? yawFromFacing(entity.facing) : undefined) ?? 0;
  return {
    centerM: [entity.positionM[0], entity.positionM[1] + height / 2, entity.positionM[2]],
    sizeM: [dims[0], height, depth],
    rotationYDeg: yaw,
  };
}

function headPoint(entity: ResolvedEntity, asset: Asset | undefined): Vec3 {
  const dims = entity.proxy?.dimensionsM ?? (asset?.kind === "character" ? [0.5, 1.72, 0.35] as Vec3 : [0.45, 0.45, 0.45] as Vec3);
  const pose = entity.pose ?? "standing";
  const height = pose === "sitting" ? Math.min(dims[1], 1.25) : pose === "lying" ? 0.4 : dims[1];
  return [entity.positionM[0], entity.positionM[1] + height * 0.85, entity.positionM[2]];
}

function facingDir(entity: ResolvedEntity): Vec3 | undefined {
  if (Array.isArray(entity.facing)) return normalize(entity.facing);
  if (entity.yawDeg !== undefined) return facingFromYaw(entity.yawDeg);
  return undefined;
}

function targetPoint(
  entity: ResolvedEntity,
  lookAt: string,
  scene: SpatialScene,
  entities: ResolvedEntity[],
  camera: ResolvedCamera | undefined,
  assets: Record<string, Asset>,
): Vec3 | undefined {
  if (lookAt === "camera") return camera?.positionM;
  const anchor = scene.anchors.find((entry) => entry.id === lookAt || entry.label.toLowerCase() === lookAt.toLowerCase());
  if (anchor) return anchor.positionM;
  const other = entities.find((entry) => entry.assetId === lookAt);
  if (other) return headPoint(other, assets[other.assetId]);
  return undefined;
}

/** A ray from the camera to an entity is blocked by fixed geometry or another proxy before reaching it. */
export function entityOccluded(
  entity: ResolvedEntity,
  scene: SpatialScene,
  entities: ResolvedEntity[],
  camera: ResolvedCamera,
  assets: Record<string, Asset>,
): { occluded: boolean; by?: string } {
  const target = headPoint(entity, assets[entity.assetId]);
  const delta = sub(target, camera.positionM);
  const distance = Math.hypot(delta[0], delta[1], delta[2]);
  if (distance < 0.2) return { occluded: false };
  const dir = normalize(delta);
  for (const box of fixedBoxes(scene)) {
    const hit = rayBoxIntersection(camera.positionM, dir, box, Math.max(0, distance - 0.15));
    if (hit !== null) return { occluded: true, by: box.label };
  }
  for (const other of entities) {
    if (other.assetId === entity.assetId) continue;
    const box = entityBox(other, assets[other.assetId]);
    const hit = rayBoxIntersection(camera.positionM, dir, box, Math.max(0, distance - 0.15));
    if (hit !== null) return { occluded: true, by: assets[other.assetId]?.handle || other.assetId };
  }
  return { occluded: false };
}

const sideRange = (x: number): "left" | "right" | undefined => (x < -0.22 ? "left" : x > 0.22 ? "right" : undefined);

/**
 * All spatial checks for a shot. Called after the existing blocking checks so
 * the classic rules keep their messages and identifiers.
 */
export function validateSpatialGeometry(
  project: Project,
  shot: Shot,
  assets: Record<string, Asset>,
  scene: SpatialScene,
  camera: ResolvedCamera | undefined,
  before: ResolvedEntity[],
  after: ResolvedEntity[],
  aspect: string,
  options: { derived?: boolean } = {},
): Issue[] {
  const issues: Issue[] = [];
  const reliability = geometryReliability(scene);
  const fixed = fixedBoxes(scene);
  const ground = groundPrimitive(scene);
  const knownAssets = new Set(shot.assetIds);

  // Uncertainty: confirm what could not be checked instead of silently passing.
  if (scene.geometry?.length && reliability !== "declared") {
    issues.push({
      rule: "spatial-geometry-estimated", severity: "info", reliability,
      message: "La geometría de este lugar es un proxy estimado (descripción, mapa o estimación monocular), no una reconstrucción verificada. Las comprobaciones de escala, colisión y oclusión son orientativas.",
    });
  }
  const glued = [...before, ...after].filter((entry) => !entry.inherited);
  for (const id of shot.assetIds) {
    const asset = assets[id];
    if (!asset || asset.kind === "location" || asset.kind === "style") continue;
    if (!glued.some((entry) => entry.assetId === id)) {
      issues.push({
        rule: "spatial-missing-pose", severity: "info", entityId: id, reliability: "unknown",
        message: `«${asset.name}» aparece en el plano sin posición espacial declarada: no se comprueban solape, escala, mirada ni oclusión.`,
        fix: "Colócalo en una ancla del lugar desde Puesta en escena espacial.",
      });
    }
  }
  if (scene.unobserved?.length && reliability !== "declared") {
    issues.push({
      rule: "spatial-unobserved", severity: "info", reliability: "unknown",
      message: "Las zonas del lugar fuera de las vistas verificadas no están observadas. No se presenta geometría inventada como verdad física.",
    });
  }

  // Object scale: declared size text and proxy dimensions must not contradict each other.
  for (const entity of glued) {
    const asset = assets[entity.assetId];
    if (!asset) continue;
    const proxyDims = entity.proxy?.dimensionsM;
    if (asset.kind === "prop") {
      if (!asset.scale?.trim()) {
        if (!entity.proxy || entity.proxy.provenance === "estimated") {
          issues.push({
            rule: "spatial-scale-unknown", severity: "info", entityId: asset.id, reliability: "unknown",
            message: `«${asset.name}» no tiene medida escrita: su tamaño en el espacio es estimado y no se puede verificar.`,
            fix: "Escribe la escala real del objeto en su ficha.",
          });
        }
      } else if (proxyDims) {
        const parsed = parseDimensionsFromScale(asset.scale);
        const checks: [string, number | undefined, number][] = [
          ["ancho", parsed.widthM, proxyDims[0]],
          ["alto", parsed.heightM, proxyDims[1]],
          ["fondo", parsed.depthM, proxyDims[2]],
        ];
        for (const [label, declared, actual] of checks) {
          if (declared === undefined || actual <= 0) continue;
          const ratio = actual / declared;
          if (ratio > 1.5 || ratio < 0.67) {
            issues.push({
              rule: "spatial-scale-mismatch", severity: "warning", entityId: asset.id, reliability,
              message: `El ${label} del proxy de «${asset.name}» (${fmt(actual)} m) no coincide con la medida escrita (${fmt(declared)} m).`,
              evidence: asset.scale, fix: "Ajusta el proxy del objeto o su escala escrita.",
            });
            break;
          }
        }
      }
    }
  }

  // Character placement: ground contact, scene bounds and fixed-geometry intersections.
  for (const entity of glued) {
    const asset = assets[entity.assetId];
    if (!asset || asset.kind === "location" || asset.kind === "style") continue;
    const y = entity.positionM[1];
    if (asset.kind === "character" && (entity.pose ?? "standing") === "standing" && (y < -0.05 || y > 0.6)) {
      issues.push({
        rule: "spatial-character-floating", severity: "warning", entityId: asset.id, reliability,
        message: `«${asset.name}» no está apoyado en el suelo (y = ${fmt(y)} m).`,
        fix: "Pon la posición en el suelo (y = 0) o elige una ancla a nivel del suelo.",
      });
    }
    if (ground && asset.kind === "character") {
      const half = [ground.sizeM[0] / 2, ground.sizeM[2] / 2];
      const dx = Math.abs(entity.positionM[0] - ground.centerM[0]) - half[0];
      const dz = Math.abs(entity.positionM[2] - ground.centerM[2]) - half[1];
      if (dx > 0.6 || dz > 0.6) {
        issues.push({
          rule: "spatial-out-of-bounds", severity: "warning", entityId: asset.id, reliability,
          message: `«${asset.name}» está fuera de los límites del lugar.`,
          evidence: `x=${fmt(entity.positionM[0])}, z=${fmt(entity.positionM[2])} m`,
        });
      }
    }
    const box = entityBox(entity, asset);
    for (const obstacle of fixed) {
      if (!boxesOverlap(box, { centerM: obstacle.centerM, sizeM: obstacle.sizeM, rotationYDeg: obstacle.rotationYDeg }, -0.02)) continue;
      issues.push({
        rule: "spatial-obstacle-overlap", severity: "warning", entityId: asset.id, reliability,
        message: `«${asset.name}» se solapa con «${obstacle.label}».`,
        fix: "Separa la posición del elemento fijo o elige otra ancla.",
      });
      break;
    }
  }

  // Character/object collisions at start and at end.
  for (const [phase, list] of [["inicio", before], ["final", after]] as const) {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!assets[a.assetId] || !assets[b.assetId]) continue;
        if (!boxesOverlap(entityBox(a, assets[a.assetId]), entityBox(b, assets[b.assetId]), -0.02)) continue;
        issues.push({
          rule: "spatial-collision", severity: "warning", entityId: a.assetId, reliability,
          message: `«${assets[a.assetId].name}» y «${assets[b.assetId].name}» se cruzan en el ${phase} del plano.`,
        });
      }
    }
  }

  // Camera orientation, geometry collision and path.
  if (camera) {
    if (camera.focalLengthMm < 4 || camera.focalLengthMm > 1000 || camera.sensorWidthMm < 4 || camera.sensorWidthMm > 100) {
      issues.push({ rule: "spatial-camera-optics", severity: "warning", reliability: "declared", message: "La lente o el sensor de la cámara virtual están fuera de rango." });
    }
    if (camera.rollDeg !== undefined && Math.abs(camera.rollDeg) > 12) {
      issues.push({ rule: "spatial-camera-tilt", severity: "info", reliability: "declared", message: `La cámara virtual tiene una inclinación de horizonte de ${fmt(camera.rollDeg)}°. Revisa que sea intencional.` });
    }
    const camPoint = camera.positionM;
    for (const obstacle of fixed) {
      if (!pointInBox(camPoint, { centerM: obstacle.centerM, sizeM: obstacle.sizeM, rotationYDeg: obstacle.rotationYDeg })) continue;
      issues.push({
        rule: "spatial-camera-inside-geometry", severity: "warning", reliability,
        message: `La cámara virtual está dentro de «${obstacle.label}». Muévela a una zona libre.`,
      });
      break;
    }
    const az = cameraAzimuthFrom(camera.positionM, camera.targetM);
    if (shot.cameraAzimuth !== undefined && shortestAngleDelta(shot.cameraAzimuth, az) > 30) {
      issues.push({
        rule: "spatial-camera-azimuth-mismatch", severity: "warning", reliability,
        message: `La orientación declarada del plano (${Math.round(shot.cameraAzimuth)}°) no coincide con la cámara virtual (${Math.round(az)}°).`,
        evidence: `cámara virtual ${Math.round(az)}°`,
      });
    }
    const view = shot.view === "reverse" ? "reverse" : "master";
    const expected = view === "reverse" ? 180 : 0;
    if (shortestAngleDelta(az, expected) > 100) {
      issues.push({
        rule: "spatial-view-orientation", severity: "info", reliability,
        message: `La cámara mira hacia ${Math.round(az)}°, lejos del lado ${view === "reverse" ? "del contraplano" : "principal"}. Revisa la vista o declara la orientación.`,
      });
    }
    const path = shot.blocking?.camera?.path;
    if (path?.length) {
      const sorted = [...path].sort((a, b) => a.atS - b.atS);
      for (let i = 1; i < sorted.length; i++) {
        for (const obstacle of fixed) {
          if (!segmentBlocked(sorted[i - 1].positionM, sorted[i].positionM, { centerM: obstacle.centerM, sizeM: obstacle.sizeM, rotationYDeg: obstacle.rotationYDeg })) continue;
          issues.push({
            rule: "spatial-camera-path-collision", severity: "warning", reliability,
            message: `El recorrido de cámara atraviesa «${obstacle.label}» entre ${sorted[i - 1].atS} s y ${sorted[i].atS} s.`,
          });
          break;
        }
      }
      const last = sorted[sorted.length - 1];
      if (last.atS > shot.duration + 0.05) {
        issues.push({ rule: "spatial-camera-path-timing", severity: "warning", reliability: "declared", message: `El recorrido de cámara termina en ${last.atS} s y el plano dura ${shot.duration} s.` });
      }
    }
  }

  // Visibility, occlusion, screen sides, eyelines and anchor proximity.
  if (camera) {
    for (const entity of before) {
      const asset = assets[entity.assetId];
      if (!asset || asset.kind === "location" || asset.kind === "style") continue;
      const projected = projectPoint(headPoint(entity, asset), camera, aspect);
      if (projected.depthM > 0.05 && projected.visible) {
        const occlusion = entityOccluded(entity, scene, before.filter((entry) => entry.assetId !== entity.assetId), camera, assets);
        if (occlusion.occluded) {
          const state = (shot.propStates?.[entity.assetId] ?? "").toLowerCase();
          const declaresUnseen = /\b(not in (?:this|the) (?:shot|frame)|out of (?:frame|crop)|off[- ]?(?:screen|frame)|unseen|not visible|hidden|behind)\b/.test(state);
          if (!declaresUnseen) {
            issues.push({
              rule: "spatial-occluded", severity: "warning", entityId: entity.assetId, reliability,
              message: `«${asset.name}» queda oculto desde la cámara por «${occlusion.by}» con la geometría actual.`,
              fix: "Mueve la cámara, el personaje o declara que queda fuera de cuadro.",
            });
          }
        }
      }
      // Explicit frame-side claims in propStates/endStates must agree with the projection.
      for (const [field, map] of [["propStates", shot.propStates], ["endStates", shot.endStates]] as const) {
        const text = (map?.[entity.assetId] ?? "").toLowerCase();
        const claim = /\b(?:frame|screen)[- ](left|right)\b/.exec(text)?.[1];
        if (!claim) continue;
        const body = projectPoint(entity.positionM, camera, aspect);
        const actual = body.depthM > 0.05 ? sideRange(body.x) : undefined;
        if (actual && actual !== claim) {
          issues.push({
            rule: "spatial-side-mismatch", severity: "warning", entityId: entity.assetId, reliability,
            message: `El estado de «${asset.name}» dice ${claim === "left" ? "lado izquierdo" : "lado derecho"} del encuadre, pero la geometría lo sitúa a la ${actual === "left" ? "izquierda" : "derecha"}.`,
            evidence: `${field}: ${text.slice(0, 80)}`,
          });
        }
      }
      // Anchor proximity when the state names an anchor label ("at the station clock").
      const stateText = `${shot.propStates?.[entity.assetId] ?? ""} ${shot.endStates?.[entity.assetId] ?? ""}`.toLowerCase();
      if (stateText.trim()) {
        for (const anchor of scene.anchors) {
          const label = anchor.label.toLowerCase().replace(/^the\s+/, "");
          if (label.length < 4) continue;
          if (!new RegExp(`\\b(?:at|under|by|beside|near|next to)\\s+(?:the\\s+)?${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(stateText)) continue;
          if (entity.anchorId === anchor.id) continue;
          const distance = Math.hypot(entity.positionM[0] - anchor.positionM[0], entity.positionM[2] - anchor.positionM[2]);
          if (distance > 2.5) {
            issues.push({
              rule: "spatial-anchor-state-mismatch", severity: "warning", entityId: entity.assetId, reliability,
              message: `«${asset.name}» se describe en «${anchor.label}», pero está a ${fmt(distance)} m de esa ancla.`,
              fix: "Acerca su posición o usa el ancla correspondiente.",
            });
          }
          break;
        }
      }
      // Eyelines.
      if (entity.lookAt) {
        const target = targetPoint(entity, entity.lookAt, scene, before, camera, assets);
        const dir = facingDir(entity);
        if (!target) {
          issues.push({ rule: "spatial-eyeline-unknown", severity: "info", entityId: entity.assetId, reliability: "unknown", message: `No se puede comprobar hacia dónde mira «${asset.name}»: el objetivo «${entity.lookAt}» no está en la escena.` });
        } else if (!dir) {
          issues.push({ rule: "spatial-eyeline-unknown", severity: "info", entityId: entity.assetId, reliability: "unknown", message: `«${asset.name}» declara mirada a «${entity.lookAt}», pero no tiene orientación de cuerpo declarada; la mirada no se puede comprobar.` });
        } else {
          const toTarget = normalize(sub(target, headPoint(entity, asset)));
          const angle = (Math.acos(clamp(dot(dir, toTarget), -1, 1)) * 180) / Math.PI;
          if (angle > 50) {
            issues.push({
              rule: "spatial-eyeline-mismatch", severity: "warning", entityId: entity.assetId, reliability,
              message: `El cuerpo de «${asset.name}» está girado ${Math.round(angle)}° respecto a su objetivo de mirada.`,
              fix: "Gira su orientación (yaw) o cambia el objetivo de mirada.",
            });
          }
        }
      }
    }
  }

  // Selected view vs camera orientation (before combining references).
  if (camera && shot.cameraViewId) {
    const view = project.spatialViews?.find((entry) => entry.id === shot.cameraViewId);
    if (view?.azimuth !== undefined) {
      const az = cameraAzimuthFrom(camera.positionM, camera.targetM);
      if (shortestAngleDelta(view.azimuth, az) > 75) {
        issues.push({
          rule: "spatial-view-incompatible", severity: "warning", reliability: "estimated",
          message: `La vista verificada «${view.name}» (${Math.round(view.azimuth)}°) no encaja con la orientación de la cámara virtual (${Math.round(az)}°).`,
          fix: "Elige otra vista verificada o ajusta la cámara antes de combinar referencias.",
        });
      }
    } else if (view && !view.verified) {
      issues.push({ rule: "spatial-view-unverified", severity: "info", reliability: "unknown", message: `La vista «${view.name}» aún no está verificada; la orientación no se puede comprobar.` });
    }
  }

  if (options.derived) {
    issues.push({
      rule: "spatial-derived-scene", severity: "info", reliability: "estimated",
      message: "Este lugar no tiene plano espacial guardado: se usa un proxy automático a partir de la descripción y el mapa. Guarda el plano para editarlo.",
    });
  }
  return issues;
}

/* ---------- cross-shot continuity ---------- */

interface EndPose { assetId: string; positionM: Vec3 }

/** Resolve the ending positions of the previous shot with the same scene (pure, no recursion). */
export function previousShotEndPoses(project: Pick<Project, "shots">, shot: Shot, scene: SpatialScene, assets: Record<string, Asset>): { previousId: string; positions: EndPose[]; locationId?: string } | undefined {
  const index = project.shots.findIndex((entry) => entry.id === shot.id);
  if (index < 1) return undefined;
  const locationId = shot.assetIds.find((id) => assets[id]?.kind === "location");
  if (!locationId) return undefined;
  const anchors = new Map(scene.anchors.map((anchor) => [anchor.id, anchor]));
  for (let i = index - 1; i >= 0; i--) {
    const previous = project.shots[i];
    if (previous.resetContinuity) break;
    if (!previous.assetIds.includes(locationId)) continue;
    const source = previous.blocking?.after?.length ? previous.blocking.after : previous.blocking?.before ?? [];
    const positions: EndPose[] = [];
    for (const pose of source) {
      const positionM = pose.positionM ?? (pose.anchorId ? anchors.get(pose.anchorId)?.positionM : undefined);
      if (positionM) positions.push({ assetId: pose.assetId, positionM });
    }
    // Skip shots that declare no positions at all: the last known staging still holds.
    if (!positions.length) continue;
    return { previousId: previous.id, positions, locationId };
  }
  return undefined;
}

/**
 * Continuity checks between this shot and the previous shot in the same
 * location: inferred camera side (180-degree rule) and unexplained teleports.
 */
export function spatialContinuityIssues(
  project: Pick<Project, "shots">,
  shot: Shot,
  assets: Record<string, Asset>,
  scene: SpatialScene,
  camera: ResolvedCamera | undefined,
  before: ResolvedEntity[],
  after: ResolvedEntity[],
  _aspect: string,
): Issue[] {
  const issues: Issue[] = [];
  const reliability = geometryReliability(scene);
  const index = project.shots.findIndex((entry) => entry.id === shot.id);
  if (index < 1) return issues;
  const locationId = shot.assetIds.find((id) => assets[id]?.kind === "location");
  if (!locationId) return issues;
  // Find the previous shot in the same location without a declared continuity reset.
  let previous: Shot | undefined;
  for (let i = index - 1; i >= 0; i--) {
    const candidate = project.shots[i];
    if (candidate.resetContinuity) break;
    if (candidate.assetIds.includes(locationId)) { previous = candidate; break; }
  }
  if (!previous) return issues;
  const anchors = new Map(scene.anchors.map((anchor) => [anchor.id, anchor]));
  const resolveList = (poses: { assetId: string; anchorId?: string; positionM?: Vec3 }[] | undefined): ResolvedEntity[] =>
    (poses ?? []).map((pose) => {
      const positionM = pose.positionM ?? (pose.anchorId ? anchors.get(pose.anchorId)?.positionM : undefined);
      return positionM ? { assetId: pose.assetId, positionM } as ResolvedEntity : undefined;
    }).filter((entry): entry is ResolvedEntity => !!entry);

  // Teleport: an author-declared start far from the last known staging in the location.
  // Search back past shots that declare no positions of their own.
  let lastKnown: { shotId: string; positions: ResolvedEntity[] } | undefined;
  for (let i = index - 1; i >= 0; i--) {
    const candidate = project.shots[i];
    if (candidate.resetContinuity) break;
    if (!candidate.assetIds.includes(locationId)) continue;
    const list = candidate.blocking?.after?.length ? resolveList(candidate.blocking.after) : resolveList(candidate.blocking?.before);
    if (list.length) { lastKnown = { shotId: candidate.id, positions: list }; break; }
  }
  for (const start of before) {
    if (start.inherited) continue;
    const prev = lastKnown?.positions.find((entry) => entry.assetId === start.assetId);
    if (!prev) continue;
    const distance = vecDistance(prev.positionM, start.positionM);
    if (distance > 3 && !shot.propStates?.[start.assetId] && !shot.resetContinuity) {
      issues.push({
        rule: "blocking-teleport", severity: "warning", entityId: start.assetId, reliability,
        message: `«${assets[start.assetId]?.name ?? start.assetId}» salta ${fmt(distance)} m respecto al último bloqueo conocido (plano ${lastKnown?.shotId}). Declara el movimiento, el motivo del corte o ajusta la posición inicial.`,
        evidence: `anterior: ${prev.positionM.map(fmt).join(", ")} m · actual: ${start.positionM.map(fmt).join(", ")} m`,
        fix: "Ajusta la posición inicial o indica la elipsis narrativa en las notas del plano.",
      });
    }
  }

  // Inferred axis side from world geometry: compare camera side of the cast line in both shots.
  const sideOf = (cameraPos: Vec3 | undefined, cast: ResolvedEntity[]): "A" | "B" | "on-axis" | undefined => {
    if (!cameraPos || cast.length < 2) return undefined;
    const line = sub(cast[1].positionM, cast[0].positionM);
    const toCamera = sub(cameraPos, cast[0].positionM);
    const side = line[0] * toCamera[2] - line[2] * toCamera[0];
    return Math.abs(side) < 1e-3 ? "on-axis" : side > 0 ? "A" : "B";
  };
  const prevCast = (previous.blocking?.after?.length ? resolveList(previous.blocking.after) : resolveList(previous.blocking?.before))
    .filter((entry) => assets[entry.assetId]?.kind === "character");
  const currCast = before.filter((entry) => assets[entry.assetId]?.kind === "character");
  const prevCamera = previous.blocking?.camera
    ? (() => {
      const saved = previous.blocking?.camera?.cameraId ? scene.cameras?.find((entry) => entry.id === previous!.blocking!.camera!.cameraId) : undefined;
      const pos = previous.blocking?.camera?.positionM ?? saved?.positionM;
      return pos;
    })()
    : scene.cameras?.find((entry) => entry.id === previous!.cameraViewId)?.positionM ?? scene.cameras?.[0]?.positionM;
  const prevSide = sideOf(prevCamera, prevCast);
  const currSide = sideOf(camera?.positionM, currCast);
  const sameCast = prevCast.length >= 2 && currCast.length >= 2 && prevCast.slice(0, 2).every((entry) => currCast.some((other) => other.assetId === entry.assetId));
  if (sameCast && prevSide && currSide && prevSide !== "on-axis" && currSide !== "on-axis" && prevSide !== currSide && !shot.axisReason?.trim()) {
    issues.push({
      rule: "spatial-axis-continuity", severity: "warning", reliability,
      message: `La cámara cambia de lado del eje entre personajes respecto al plano anterior (${prevSide} → ${currSide}) sin motivo declarado.`,
      fix: "Mantén el lado del eje o escribe por qué se cruza en «Motivo del eje».",
    });
  }
  // Keep `after` referenced for future end-state checks without changing existing rules.
  void after;
  return issues;
}
