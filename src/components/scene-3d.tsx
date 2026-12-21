"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Asset, Project, Shot, SpatialPrimitive, SpatialScene } from "@/lib/domain/types";
import { resolveEffectiveSpatial, type ResolvedSpatial } from "@/lib/domain/spatial-scene";
import { DEFAULT_COORDINATE_SYSTEM, lightingStatesFromBible, normalizeSpatialScene, proxyForAsset, sceneBoundsSummary, suggestProxyScene } from "@/lib/domain/spatial-proxy";
import { geometryReliability } from "@/lib/domain/spatial-validation";
import { cameraBasis, facingFromYaw, verticalFovDeg, aspectRatio, clamp } from "@/lib/domain/spatial-math";
import { VIDEO_MODELS, videoModel } from "@/lib/providers/catalog";
import { guidanceStatus, videoModelAcceptsSpatialGuide } from "@/lib/domain/spatial-guidance";
import { api, mediaUrl } from "./api";
import { useAssistant } from "./assistant";
import { Icon } from "./icons";
import { useProject } from "./project-context";
import { Field, Modal, NativeDisclosure, Picker } from "./ui";

/**
 * Generic local Three.js previsualization built from the persistent spatial
 * scene (or a deterministic estimated proxy). It is a blocking and framing
 * tool, not a photoreal renderer or a full 3D editor. Guidance passes are
 * schematic and persisted as non-canonical resources.
 */

type GuideKind = "rgb" | "plate" | "depth" | "segmentation" | "placement";

interface GuideResult {
  dataUrl: string;
  width: number;
  height: number;
  legend?: { assetId?: string; label: string; color: string; role: "character" | "prop" | "environment" | "landmark" | "ground" }[];
}

interface ViewerHandle {
  resetView: () => void;
  setFramingMode: (mode: "free" | "shot") => void;
  renderDepth: () => string | null;
  renderGuide: (kind: GuideKind) => GuideResult | null;
}

interface DioramaOptions {
  asset: Asset;
  project: Project;
  scene: SpatialScene;
  resolved?: ResolvedSpatial;
  shot?: Shot;
  assetMap: Record<string, Asset>;
  aspect: string;
}

const ENV_COLORS: Record<string, number> = {
  ground: 0x7c8288, architecture: 0xb6bbc2, obstacle: 0xc7a57a, landmark: 0xd46a8e, backdrop: 0x6f9fb0,
};
const SEG_COLORS: Record<string, number> = {
  ground: 0x7f8c8d, architecture: 0x95a5a6, obstacle: 0xe0a458, landmark: 0xe84393, backdrop: 0x4aa3df,
};
const ENTITY_COLOURS = [0xe11d48, 0x2563eb, 0x059669, 0xd97706, 0x7c3aed, 0x0891b2];
const colourFor = (id: string) => {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return ENTITY_COLOURS[Math.abs(hash) % ENTITY_COLOURS.length];
};
const hexColor = (value: number) => "#" + value.toString(16).padStart(6, "0");

function labelSprite(text: string, accent = false, scale = 1) {
  const canvas = document.createElement("canvas");
  const font = "600 28px system-ui, -apple-system, sans-serif";
  const measure = canvas.getContext("2d")!;
  measure.font = font;
  const padX = 16;
  const width = Math.ceil(measure.measureText(text).width) + padX * 2;
  canvas.width = Math.max(64, width);
  canvas.height = 52;
  const ctx = canvas.getContext("2d")!;
  ctx.font = font;
  ctx.fillStyle = accent ? "rgba(190,24,93,.88)" : "rgba(20,22,26,.82)";
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 14);
  ctx.fill();
  ctx.fillStyle = "#f7f7f5";
  ctx.textBaseline = "middle";
  ctx.fillText(text, padX, canvas.height / 2 + 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  const ratio = canvas.width / canvas.height;
  sprite.scale.set(0.5 * ratio * scale, 0.5 * scale, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function disposeMaterial(material: THREE.Material) {
  const map = (material as unknown as { map?: THREE.Texture | null }).map;
  if (map) map.dispose();
  material.dispose();
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(material)) material.forEach(disposeMaterial);
    else if (material) disposeMaterial(material);
  });
}

function kelvinToHex(kelvin: number): number {
  const t = clamp(kelvin, 1800, 12000) / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const h = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return parseInt(`${h(r)}${h(g)}${h(b)}`, 16);
}

function primitiveMesh(primitive: SpatialPrimitive, segColor: number): THREE.Object3D | undefined {
  const half = primitive.sizeM ? primitive.sizeM.map((v) => Math.max(0.02, v)) as [number, number, number] : [0.5, 0.5, 0.5] as [number, number, number];
  const baseColor = primitive.role === "ground" ? ENV_COLORS.ground : ENV_COLORS[primitive.role] ?? 0xb0b4ba;
  const color = primitive.color ? parseInt(primitive.color.slice(1), 16) : baseColor;
  let mesh: THREE.Mesh | undefined;
  if (primitive.kind === "box") {
    mesh = new THREE.Mesh(
      new THREE.BoxGeometry(half[0], half[1], half[2]),
      new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0.04 }),
    );
  } else if (primitive.kind === "plane") {
    mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(half[0], half[2]),
      new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0.02, side: THREE.DoubleSide }),
    );
    mesh.rotation.x = -Math.PI / 2;
  } else if (primitive.kind === "cylinder") {
    const radius = Math.min(half[0], half[2]) / 2;
    mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, half[1], 20),
      new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.08 }),
    );
  } else if (primitive.kind === "cone") {
    const radius = Math.min(half[0], half[2]) / 2;
    mesh = new THREE.Mesh(
      new THREE.ConeGeometry(radius, half[1], 20),
      new THREE.MeshStandardMaterial({ color, roughness: 0.86, metalness: 0.04 }),
    );
  } else if (primitive.kind === "sphere") {
    const radius = Math.min(half[0], half[1], half[2]) / 2;
    mesh = new THREE.Mesh(
      new THREE.SphereGeometry(Math.max(0.02, radius), 20, 14),
      new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.04 }),
    );
  } else if (primitive.kind === "landmark") {
    const size = primitive.sizeM ? Math.max(0.25, Math.min(1.2, half[0])) : 0.45;
    mesh = new THREE.Mesh(
      new THREE.SphereGeometry(size / 2, 16, 12),
      new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1 }),
    );
  } else if (primitive.kind === "mesh-ref" && primitive.pointsM?.length) {
    const geometry = new THREE.BufferGeometry().setFromPoints(primitive.pointsM.map((p) => new THREE.Vector3(...p)));
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size: 0.12 }));
    points.userData = { group: "env", primitiveRole: primitive.role, segColor };
    return points;
  }
  if (!mesh) return undefined;
  mesh.position.set(...primitive.centerM);
  if (primitive.rotationYDeg) mesh.rotation.y = (primitive.rotationYDeg * Math.PI) / 180;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { group: "env", primitiveRole: primitive.role, segColor, primitiveId: primitive.id };
  return mesh;
}

function buildDiorama(container: HTMLDivElement, options: DioramaOptions): ViewerHandle & { dispose: () => void } {
  const { scene: sceneData, resolved, shot, assetMap, project, aspect } = options;
  let disposed = false;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.className = "scene3d__canvas";
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const VIEWER_BG = 0x17191c;
  const GUIDE_BG = 0xd9dde2;
  scene.background = new THREE.Color(VIEWER_BG);

  const bounds = (() => {
    const xs: number[] = [], ys: number[] = [], zs: number[] = [];
    for (const primitive of sceneData.geometry ?? []) {
      const half = primitive.sizeM ?? [1, 1, 1];
      xs.push(primitive.centerM[0] - half[0], primitive.centerM[0] + half[0]);
      ys.push(primitive.centerM[1] - half[1], primitive.centerM[1] + half[1]);
      zs.push(primitive.centerM[2] - half[2], primitive.centerM[2] + half[2]);
    }
    for (const anchor of sceneData.anchors) {
      xs.push(anchor.positionM[0]); ys.push(anchor.positionM[1]); zs.push(anchor.positionM[2]);
    }
    for (const camera of sceneData.cameras ?? []) {
      xs.push(camera.positionM[0]); ys.push(camera.positionM[1]); zs.push(camera.positionM[2]);
    }
    if (resolved?.camera) {
      xs.push(resolved.camera.positionM[0]); zs.push(resolved.camera.positionM[2]);
    }
    if (!xs.length) return { minX: -5, maxX: 5, minY: 0, maxY: 4, minZ: -6, maxZ: 6 };
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
  })();
  const spanX = Math.max(4, bounds.maxX - bounds.minX);
  const spanZ = Math.max(4, bounds.maxZ - bounds.minZ);
  const spanY = Math.max(2.5, bounds.maxY - bounds.minY);
  const span = Math.max(spanX, spanZ, spanY);
  const far = Math.max(180, span * 8);
  const centre = new THREE.Vector3((bounds.minX + bounds.maxX) / 2, Math.max(1, (bounds.minY + bounds.maxY) / 2), (bounds.minZ + bounds.maxZ) / 2);

  const baseFov = 52;
  const camera = new THREE.PerspectiveCamera(baseFov, 1, 0.05, far);
  const firstSaved = resolved?.camera ?? sceneData.cameras?.[0];
  const home = firstSaved
    ? { pos: new THREE.Vector3(...firstSaved.positionM), target: new THREE.Vector3(...firstSaved.targetM) }
    : { pos: new THREE.Vector3(centre.x, Math.max(1.7, centre.y + spanY * 0.45), bounds.maxZ + Math.max(3, spanZ * 0.45)), target: centre.clone() };
  camera.position.copy(home.pos);
  camera.lookAt(home.target);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(home.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.minDistance = 0.6;
  controls.maxDistance = Math.max(60, span * 3);
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.update();

  // Lighting state: uses declared spatial lighting when present, otherwise neutral studio light.
  const lightStateName = (shot?.lightState ?? "").trim().toLowerCase();
  const lighting = (sceneData.lightingStates ?? []).find((entry) => entry.name.trim().toLowerCase() === lightStateName) ?? sceneData.lightingStates?.[0];
  const keyHex = lighting?.keyColorK ? kelvinToHex(lighting.keyColorK) : 0xffe7c4;
  const hemi = new THREE.HemisphereLight(0xe4ebff, 0x2b2723, lighting?.ambient ?? 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(keyHex, 1.55);
  if (lighting?.sunAzimuthDeg !== undefined) {
    const az = (lighting.sunAzimuthDeg * Math.PI) / 180;
    const el = ((lighting.sunElevationDeg ?? 35) * Math.PI) / 180;
    const r = span * 0.8 + 8;
    sun.position.set(centre.x + Math.sin(az) * Math.cos(el) * r, centre.y + Math.sin(el) * r, centre.z - Math.cos(az) * Math.cos(el) * r);
  } else {
    sun.position.set(centre.x - span * 0.4, centre.y + spanY + 6, centre.z + span * 0.5);
  }
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const shadowExtent = Math.max(12, span * 0.8);
  sun.shadow.camera.left = -shadowExtent;
  sun.shadow.camera.right = shadowExtent;
  sun.shadow.camera.top = shadowExtent;
  sun.shadow.camera.bottom = -shadowExtent;
  sun.shadow.camera.far = far;
  sun.shadow.bias = -0.0005;
  sun.target.position.copy(centre);
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0x9fb8d8, 0.55);
  fill.position.set(centre.x + span * 0.5, centre.y + 4, centre.z - span * 0.4);
  scene.add(fill);

  const envGroup = new THREE.Group();
  const entityGroup = new THREE.Group();
  const ghostGroup = new THREE.Group();
  const helpersGroup = new THREE.Group();
  scene.add(envGroup, entityGroup, ghostGroup, helpersGroup);

  // Environment primitives (persistent geometry or deterministic estimated proxy).
  for (const primitive of sceneData.geometry ?? []) {
    const mesh = primitiveMesh(primitive, SEG_COLORS[primitive.role] ?? 0x95a5a6);
    if (!mesh) continue;
    envGroup.add(mesh);
    if (primitive.kind === "landmark" || primitive.role === "architecture" || primitive.role === "obstacle") {
      const label = labelSprite(primitive.label, primitive.role === "landmark", 0.7);
      label.position.set(primitive.centerM[0], primitive.centerM[1] + (primitive.sizeM?.[1] ? primitive.sizeM[1] / 2 + 0.35 : 0.5), primitive.centerM[2]);
      helpersGroup.add(label);
    }
  }
  if (!envGroup.children.length) {
    const ground = new THREE.Mesh(new THREE.BoxGeometry(spanX + 4, 0.1, spanZ + 4), new THREE.MeshStandardMaterial({ color: ENV_COLORS.ground, roughness: 0.95 }));
    ground.position.set(centre.x, -0.05, centre.z);
    ground.receiveShadow = true;
    ground.userData = { group: "env", primitiveRole: "ground", segColor: SEG_COLORS.ground };
    envGroup.add(ground);
  }

  // Grid and anchors live only in the viewer helpers, never in guidance renders.
  const gridSize = Math.max(spanX, spanZ) + 6;
  const grid = new THREE.GridHelper(gridSize, Math.max(8, Math.min(80, Math.round(gridSize))), 0x3b4048, 0x2a2e34);
  grid.position.set(centre.x, 0.01, centre.z);
  helpersGroup.add(grid);
  for (const anchor of sceneData.anchors) {
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 12, 10),
      new THREE.MeshStandardMaterial({ color: anchor.provenance === "manual" ? 0x38bdf8 : 0xe11d48, roughness: 0.4 }),
    );
    marker.position.set(...anchor.positionM);
    helpersGroup.add(marker);
    const label = labelSprite(anchor.label, false, 0.78);
    label.position.set(anchor.positionM[0], anchor.positionM[1] + 0.38, anchor.positionM[2]);
    helpersGroup.add(label);
  }
  for (const entry of sceneData.cameras ?? []) {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.38), new THREE.MeshStandardMaterial({ color: 0x7c3aed, roughness: 0.4, metalness: 0.3 }));
    marker.position.set(...entry.positionM);
    helpersGroup.add(marker);
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...entry.positionM), new THREE.Vector3(...entry.targetM)]);
    helpersGroup.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.7 })));
    const sprite = labelSprite(`Cámara · ${entry.name}`, true, 0.78);
    sprite.position.set(entry.positionM[0], entry.positionM[1] + 0.42, entry.positionM[2]);
    helpersGroup.add(sprite);
  }
  const shotCam = resolved?.camera;
  if (shotCam) {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.42), new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.35, metalness: 0.3 }));
    marker.position.set(...shotCam.positionM);
    helpersGroup.add(marker);
    const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...shotCam.positionM), new THREE.Vector3(...shotCam.targetM)]);
    helpersGroup.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })));
    const sprite = labelSprite("Cámara del plano", true, 0.8);
    sprite.position.set(shotCam.positionM[0], shotCam.positionM[1] + 0.45, shotCam.positionM[2]);
    helpersGroup.add(sprite);
  }
  const cameraPath = shot?.blocking?.camera?.path;
  if (cameraPath?.length) {
    const sorted = [...cameraPath].sort((a, b) => a.atS - b.atS);
    const geometry = new THREE.BufferGeometry().setFromPoints(sorted.map((k) => new THREE.Vector3(...k.positionM)));
    helpersGroup.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x38bdf8 })));
    for (const key of sorted) {
      const dotMesh = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0x38bdf8 }));
      dotMesh.position.set(...key.positionM);
      helpersGroup.add(dotMesh);
    }
  }

  // Entity proxies (before, and after as ghosts).
  const addEntity = (group: THREE.Group, entity: ResolvedSpatial["before"][number], ghost: boolean) => {
    const asset = assetMap[entity.assetId];
    const proxy = entity.proxy ?? (asset ? proxyForAsset(asset) : { assetId: entity.assetId, shape: "box" as const, dimensionsM: [0.45, 0.45, 0.45] as [number, number, number], provenance: "estimated" as const, confidence: "estimated" as const });
    const [w, h, d] = proxy.dimensionsM;
    const color = colourFor(entity.assetId);
    const opacity = ghost ? 0.38 : 1;
    const yaw = (entity.yawDeg ?? (Array.isArray(entity.facing) ? Math.atan2(entity.facing[0], -entity.facing[2]) * 180 / Math.PI : 0)) * Math.PI / 180;
    const holder = new THREE.Group();
    holder.position.set(entity.positionM[0], entity.positionM[1], entity.positionM[2]);
    // Canonical yaw is clockwise from -Z; Three.js +Y rotation turns -Z toward -X.
    holder.rotation.y = -yaw;
    if (asset?.kind === "character") {
      const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.62, transparent: ghost, opacity });
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xe8c2a0, roughness: 0.75, transparent: ghost, opacity });
      const radius = Math.max(0.12, w / 2);
      const torsoHeight = Math.max(0.4, h - radius * 2);
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(radius, torsoHeight, 6, 12), bodyMat);
      body.position.y = h / 2;
      const head = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.1, radius * 0.62), 14, 12), skinMat);
      head.position.y = h - Math.max(0.1, radius * 0.5);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 8), skinMat);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, h - Math.max(0.1, radius * 0.5), -radius * 0.65);
      body.castShadow = true;
      holder.add(body, head, nose);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.7, transparent: ghost, opacity }));
      box.position.y = h / 2;
      box.castShadow = true;
      holder.add(box);
    }
    holder.traverse((child) => {
      child.userData = { group: "entity", assetId: entity.assetId, segColor: color, label: asset?.name ?? entity.assetId, entityRole: asset?.kind === "character" ? "character" : "prop" };
    });
    group.add(holder);
  };
  for (const entity of resolved?.before ?? []) addEntity(entityGroup, entity, false);
  for (const entity of resolved?.after ?? []) {
    const start = resolved?.before.find((entry) => entry.assetId === entity.assetId);
    if (start && Math.hypot(start.positionM[0] - entity.positionM[0], start.positionM[2] - entity.positionM[2]) < 0.08) continue;
    addEntity(ghostGroup, entity, true);
  }
  for (const entity of resolved?.before ?? []) {
    const h = entity.proxy?.dimensionsM[1] ?? 1.72;
    const label = labelSprite(assetMap[entity.assetId]?.name ?? entity.assetId, entity.inherited === true, 0.75);
    label.position.set(entity.positionM[0], entity.positionM[1] + h + 0.35, entity.positionM[2]);
    helpersGroup.add(label);
  }
  const guideLegend: NonNullable<GuideResult["legend"]> = [
    { label: "suelo", color: hexColor(SEG_COLORS.ground), role: "ground" },
    { label: "arquitectura", color: hexColor(SEG_COLORS.architecture), role: "environment" },
    { label: "obstáculo", color: hexColor(SEG_COLORS.obstacle), role: "environment" },
    { label: "hito", color: hexColor(SEG_COLORS.landmark), role: "landmark" },
    ...(resolved?.before ?? []).map((entity) => ({
      assetId: entity.assetId,
      label: assetMap[entity.assetId]?.name ?? entity.assetId,
      color: hexColor(colourFor(entity.assetId)),
      role: (assetMap[entity.assetId]?.kind === "character" ? "character" : "prop") as "character" | "prop",
    })),
  ];

  // Linear view-distance shader: brighter = closer. Using the built-in depth
  // material with a long camera far plane crushed everything to near-black.
  const depthMaterial = new THREE.ShaderMaterial({
    uniforms: { uFar: { value: Math.max(10, far) } },
    vertexShader: `
      varying float vViewDepth;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vViewDepth = -viewPosition.z;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform float uFar;
      varying float vViewDepth;
      void main() {
        float closeness = 1.0 - clamp(vViewDepth / max(uFar, 0.001), 0.0, 1.0);
        gl_FragColor = vec4(vec3(closeness), 1.0);
      }
    `,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
  const depthBox = new THREE.Box3();
  const depthCentre = new THREE.Vector3();
  const depthSize = new THREE.Vector3();
  const depthFarFor = (cam: THREE.PerspectiveCamera) => {
    depthBox.setFromObject(envGroup);
    if (entityGroup.children.length) depthBox.expandByObject(entityGroup);
    depthBox.getCenter(depthCentre);
    depthBox.getSize(depthSize);
    const radius = depthSize.length() / 2;
    return Math.max(6, cam.position.distanceTo(depthCentre) + radius);
  };
  const guideCamera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, far);

  const applyGuideCamera = () => {
    if (!shotCam) return false;
    guideCamera.fov = verticalFovDeg(shotCam.focalLengthMm, shotCam.sensorWidthMm, aspect);
    guideCamera.aspect = aspectRatio(aspect);
    const basis = cameraBasis(shotCam);
    guideCamera.up.set(basis.up[0], basis.up[1], basis.up[2]);
    guideCamera.position.set(shotCam.positionM[0], shotCam.positionM[1], shotCam.positionM[2]);
    guideCamera.lookAt(shotCam.targetM[0], shotCam.targetM[1], shotCam.targetM[2]);
    guideCamera.updateProjectionMatrix();
    return true;
  };

  const renderGuide = (kind: GuideKind): GuideResult | null => {
    if (!shotCam || !applyGuideCamera()) return null;
    try {
      const ratio = aspectRatio(aspect);
      let width = 1280;
      let height = Math.round(width / ratio);
      if (height > 1280) { height = 1280; width = Math.round(height * ratio); }
      if (width < 32 || height < 32) return null;
      const prevPixelRatio = renderer.getPixelRatio();
      const prevSize = renderer.getSize(new THREE.Vector2());
      const prevBackground = scene.background;
      const prevOverride = scene.overrideMaterial;
      const prevTone = renderer.toneMapping;
      const prevHelpers = helpersGroup.visible;
      const prevGhost = ghostGroup.visible;
      const prevEnv = envGroup.visible;
      const prevEntity = entityGroup.visible;
      const envVisibility = envGroup.children.map((child) => child.visible);
      const entityVisibility = entityGroup.children.map((child) => child.visible);
      const swapped: { mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }[] = [];

      helpersGroup.visible = false;
      ghostGroup.visible = false;
      envGroup.visible = true;
      entityGroup.visible = kind !== "plate";
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      scene.fog = null;

      if (kind === "segmentation") {
        scene.background = new THREE.Color(0x14171a);
        renderer.toneMapping = THREE.NoToneMapping;
        scene.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh || !mesh.userData?.segColor) return;
          swapped.push({ mesh, material: mesh.material });
          mesh.material = new THREE.MeshBasicMaterial({ color: mesh.userData.segColor });
        });
      } else if (kind === "depth") {
        scene.background = new THREE.Color(0x000000);
        depthMaterial.uniforms.uFar.value = depthFarFor(guideCamera);
        scene.overrideMaterial = depthMaterial;
      } else {
        scene.background = new THREE.Color(GUIDE_BG);
        if (kind === "placement") {
          envGroup.children.forEach((child) => {
            child.visible = child.userData.primitiveRole === "ground" || child.userData.primitiveRole === "landmark";
          });
        }
      }

      renderer.render(scene, guideCamera);
      const dataUrl = renderer.domElement.toDataURL("image/png");

      for (const entry of swapped) entry.mesh.material = entry.material;
      scene.overrideMaterial = prevOverride;
      scene.background = prevBackground;
      renderer.toneMapping = prevTone;
      helpersGroup.visible = prevHelpers;
      ghostGroup.visible = prevGhost;
      envGroup.visible = prevEnv;
      entityGroup.visible = prevEntity;
      envGroup.children.forEach((child, i) => { child.visible = envVisibility[i] ?? true; });
      entityGroup.children.forEach((child, i) => { child.visible = entityVisibility[i] ?? true; });
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, prevSize.x, prevSize.y);
      renderer.setPixelRatio(prevPixelRatio);
      renderer.setSize(prevSize.x, prevSize.y, false);
      resize();
      return {
        dataUrl, width, height,
        ...(kind === "segmentation" ? { legend: guideLegend } : {}),
      };
    } catch {
      return null;
    }
  };

  const renderDepth = () => {
    try {
      const prevHelpers = helpersGroup.visible;
      const prevGhost = ghostGroup.visible;
      const prevBackground = scene.background;
      const prevOverride = scene.overrideMaterial;
      helpersGroup.visible = false;
      ghostGroup.visible = false;
      scene.background = new THREE.Color(0x000000);
      depthMaterial.uniforms.uFar.value = depthFarFor(camera);
      scene.overrideMaterial = depthMaterial;
      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL("image/png");
      scene.overrideMaterial = prevOverride;
      scene.background = prevBackground;
      helpersGroup.visible = prevHelpers;
      ghostGroup.visible = prevGhost;
      draw();
      return dataUrl;
    } catch {
      return null;
    }
  };

  let framingMode: "free" | "shot" = "free";
  const freePose = { position: new THREE.Vector3(), target: new THREE.Vector3(), saved: false };
  const setFramingMode = (mode: "free" | "shot") => {
    if (mode === "shot") {
      if (!shotCam) return;
      if (framingMode === "free") {
        freePose.position.copy(camera.position);
        freePose.target.copy(controls.target);
        freePose.saved = true;
      }
      framingMode = "shot";
      controls.enabled = false;
      camera.fov = verticalFovDeg(shotCam.focalLengthMm, shotCam.sensorWidthMm, aspect);
      camera.aspect = aspectRatio(aspect);
      const basis = cameraBasis(shotCam);
      camera.up.set(basis.up[0], basis.up[1], basis.up[2]);
      camera.position.set(shotCam.positionM[0], shotCam.positionM[1], shotCam.positionM[2]);
      camera.lookAt(shotCam.targetM[0], shotCam.targetM[1], shotCam.targetM[2]);
      camera.updateProjectionMatrix();
    } else {
      framingMode = "free";
      controls.enabled = true;
      camera.fov = baseFov;
      camera.up.set(0, 1, 0);
      if (freePose.saved) {
        camera.position.copy(freePose.position);
        controls.target.copy(freePose.target);
      }
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      controls.update();
    }
  };

  let viewWidth = 1, viewHeight = 1;
  const resize = () => {
    const w = container.clientWidth || 640;
    const h = container.clientHeight || 420;
    viewWidth = w;
    viewHeight = h;
    renderer.setSize(w, h, false);
    if (framingMode === "free") {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  const pressed = new Set<string>();
  const onKeyDown = (event: KeyboardEvent) => {
    if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
      if (framingMode === "shot") return;
      pressed.add(event.code);
      event.preventDefault();
    }
  };
  const onKeyUp = (event: KeyboardEvent) => pressed.delete(event.code);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const move = new THREE.Vector3();
  const draw = () => {
    if (framingMode === "shot" && shotCam) {
      const ratio = aspectRatio(aspect);
      let vw = viewWidth;
      let vh = Math.round(vw / ratio);
      if (vh > viewHeight) { vh = viewHeight; vw = Math.round(vh * ratio); }
      const x = Math.round((viewWidth - vw) / 2);
      const y = Math.round((viewHeight - vh) / 2);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, viewWidth, viewHeight);
      renderer.setClearColor(0x111317, 1);
      renderer.clear();
      renderer.setViewport(x, y, vw, vh);
      renderer.setScissor(x, y, vw, vh);
      renderer.setScissorTest(true);
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
    } else {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, viewWidth, viewHeight);
      renderer.render(scene, camera);
    }
  };

  let frame = 0;
  let last = performance.now();
  const tick = (now: number) => {
    if (disposed) return;
    const delta = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (framingMode === "free") {
      camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() > 0.0001) forward.normalize();
      right.crossVectors(forward, camera.up).normalize();
      move.set(0, 0, 0);
      if (pressed.has("KeyW") || pressed.has("ArrowUp")) move.add(forward);
      if (pressed.has("KeyS") || pressed.has("ArrowDown")) move.sub(forward);
      if (pressed.has("KeyD") || pressed.has("ArrowRight")) move.add(right);
      if (pressed.has("KeyA") || pressed.has("ArrowLeft")) move.sub(right);
      if (pressed.has("KeyE")) move.y += 1;
      if (pressed.has("KeyQ")) move.y -= 1;
      if (move.lengthSq() > 0) {
        move.normalize().multiplyScalar(delta * 4.2);
        camera.position.add(move);
        controls.target.add(move);
      }
      controls.update();
    }
    draw();
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);

  return {
    resetView: () => {
      setFramingMode("free");
      camera.position.copy(home.pos);
      controls.target.copy(home.target);
      controls.update();
    },
    setFramingMode,
    renderDepth,
    renderGuide,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      controls.dispose();
      depthMaterial.dispose();
      disposeScene(scene);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}

function effectiveSceneFor(project: Project, asset: Asset): SpatialScene {
  const saved = project.spatialScenes?.find((entry) => entry.assetId === asset.id);
  return saved ? normalizeSpatialScene(saved, lightingStatesFromBible(project.bible)) : suggestProxyScene(project, asset);
}

function DioramaModal({
  open, onClose, asset, shot, title, sidebar, footerExtra,
}: {
  open: boolean;
  onClose: () => void;
  asset: Asset;
  shot?: Shot;
  title: string;
  sidebar?: ReactNode;
  footerExtra?: ReactNode;
}) {
  const { project, assetMap, reload } = useProject();
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [framing, setFraming] = useState<"free" | "shot">("free");
  const [guideBusy, setGuideBusy] = useState<GuideKind | "">("");
  const [message, setMessage] = useState("");
  const [downloaded, setDownloaded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<ViewerHandle | null>(null);

  const resolved = useMemo(() => (shot ? resolveEffectiveSpatial(project, shot, assetMap, { aspect: project.settings.aspect }) : undefined), [project, shot, assetMap]);
  const sceneData = useMemo(() => resolved?.scene ?? effectiveSceneFor(project, asset), [project, asset, resolved]);
  const guidance = useMemo(() => (shot ? guidanceStatus(project, shot, assetMap, { aspect: project.settings.aspect }) : undefined), [project, shot, assetMap]);
  const boundsSummary = sceneBoundsSummary(sceneData);
  const reliability = geometryReliability(sceneData);
  const canRenderShot = !!resolved?.camera;

  useEffect(() => {
    setFraming("free");
    setDownloaded(false);
    setMessage("");
  }, [asset.id, shot?.id]);

  useEffect(() => {
    if (!open) return;
    setError("");
    setReady(false);
    setDownloaded(false);
    const container = containerRef.current;
    if (!container) return;
    let handle: (ViewerHandle & { dispose: () => void }) | undefined;
    try {
      handle = buildDiorama(container, { asset, project, scene: sceneData, resolved, shot, assetMap, aspect: project.settings.aspect });
      viewerRef.current = handle;
      setReady(true);
    } catch (e) {
      setError((e as Error).message || "No se pudo iniciar la vista 3D.");
      container.replaceChildren();
    }
    return () => {
      viewerRef.current = null;
      handle?.dispose();
    };
  }, [open, asset, project, sceneData, resolved, shot, assetMap]);

  const chooseFraming = (mode: "free" | "shot") => {
    setFraming(mode);
    viewerRef.current?.setFramingMode(mode);
  };

  const downloadDepth = () => {
    const data = viewerRef.current?.renderDepth();
    if (!data) { setError("No se pudo exportar el mapa de profundidad."); return; }
    const link = document.createElement("a");
    link.href = data;
    link.download = `${asset.slug || "escenario"}-${shot ? shot.slug : "escena"}-profundidad.png`;
    link.click();
    setDownloaded(true);
  };

  const saveGuide = async (kind: GuideKind) => {
    if (!shot || !resolved) return;
    setGuideBusy(kind);
    setMessage("");
    setError("");
    try {
      const result = viewerRef.current?.renderGuide(kind);
      if (!result) throw new Error("No se pudo renderizar la guía. Comprueba que el plano tiene cámara espacial.");
      await api(`/api/projects/${project.id}/spatial/guidance`, {
        body: { shotId: shot.id, kind, dataUrl: result.dataUrl, width: result.width, height: result.height, ...(result.legend ? { legend: result.legend } : {}) },
      });
      await reload();
      const label = { rgb: "encuadre", plate: "decorado vacío", depth: "profundidad", segmentation: "segmentación", placement: "reparto" }[kind];
      setMessage(kind === "rgb"
        ? "Guía de encuadre guardada. Se adjuntará a las próximas generaciones de modelos compatibles, sin sustituir las referencias canónicas."
        : `Guía de ${label} guardada como recurso esquemático del plano.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuideBusy("");
    }
  };

  const guideStatusText = guidance?.fresh
    ? "Guía de encuadre al día"
    : guidance?.reason === "stale" ? "Guía desactualizada" : guidance?.reason === "off" ? "Guía desactivada en este plano" : canRenderShot ? "Sin guía de encuadre" : "Sin cámara espacial";
  const guideModelNames = VIDEO_MODELS.filter((model) => videoModelAcceptsSpatialGuide(model)).slice(0, 3).map((model) => model.label).join(", ");

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      className="modal--3d"
      footer={
        <>
          <span className="modal__foot-note">Diorama local esquemático desde la geometría del lugar ({reliability === "declared" ? "definida" : reliability === "estimated" ? "estimada" : "sin geometría"}). No es una reconstrucción fotorrealista; las guías son diagramas de bloqueo.</span>
          {footerExtra}
          <Button variant="default" size="sm" onClick={onClose}>Cerrar</Button>
        </>
      }
    >
      <div className="scene3d">
        <div className="scene3d__bar">
          <div className="seg" role="group" aria-label="Modo de cámara">
            <Button variant="custom" aria-pressed={framing === "free"} onClick={() => chooseFraming("free")}>Vista libre</Button>
            <Button variant="custom" aria-pressed={framing === "shot"} onClick={() => chooseFraming("shot")} disabled={!canRenderShot || !ready}>Vista del plano</Button>
          </div>
          <Button variant="default" size="sm" onClick={() => { setFraming("free"); viewerRef.current?.resetView(); }}>Centrar vista</Button>
          <Button variant="default" size="sm" onClick={downloadDepth} disabled={!ready}>
            <Icon name="download" size={13} /> Mapa de profundidad
          </Button>
          {downloaded && <span className="scene3d__hint">PNG descargado</span>}
          <span className="scene3d__hint">Arrastra para orbitar · rueda zoom · clic derecho desplazar · WASD caminar</span>
        </div>
        {shot && (
          <div className="scene3d__bar scene3d__bar--guides">
            <span className="label" style={{ margin: 0 }}>Guías espaciales</span>
            <Button variant="primary" size="sm" disabled={!ready || !canRenderShot || !!guideBusy} onClick={() => saveGuide("rgb")}>
              {guideBusy === "rgb" ? "Generando…" : "Guía de encuadre"}
            </Button>
            <Button variant="default" size="sm" disabled={!ready || !canRenderShot || !!guideBusy} onClick={() => saveGuide("plate")}>{guideBusy === "plate" ? "…" : "Decorado vacío"}</Button>
            <Button variant="default" size="sm" disabled={!ready || !canRenderShot || !!guideBusy} onClick={() => saveGuide("depth")}>{guideBusy === "depth" ? "…" : "Profundidad"}</Button>
            <Button variant="default" size="sm" disabled={!ready || !canRenderShot || !!guideBusy} onClick={() => saveGuide("segmentation")}>{guideBusy === "segmentation" ? "…" : "Segmentación"}</Button>
            <Button variant="default" size="sm" disabled={!ready || !canRenderShot || !!guideBusy} onClick={() => saveGuide("placement")}>{guideBusy === "placement" ? "…" : "Reparto"}</Button>
            <span className={`badge ${guidance?.fresh ? "badge--ok" : guidance?.reason === "stale" ? "badge--warn" : ""}`}>{guideStatusText}</span>
            {guidance?.fresh && <a className="btn btn--ghost btn--sm" href={mediaUrl(guidance.fresh.mediaId)} target="_blank" rel="noreferrer">Ver guía</a>}
            {guideModelNames && <span className="scene3d__hint">Compatible: {guideModelNames}{VIDEO_MODELS.filter(videoModelAcceptsSpatialGuide).length > 3 ? "…" : ""}</span>}
          </div>
        )}
        {(message || error) && <p className={error ? "hint" : "hint"} role={error ? "alert" : "status"} style={{ margin: "4px 12px" }}>{error || message}</p>}
        <div className={`scene3d__layout${sidebar ? " has-side" : ""}`}>
          {error && !ready ? (
            <div className="scene3d__empty" role="alert">{error}</div>
          ) : (
            <div className="scene3d__stage" ref={containerRef} tabIndex={0} aria-label={`Escena 3D explorable de ${asset.name}`}>
              {!ready && <div className="scene3d__empty">Generando escena 3D…</div>}
              {ready && framing === "shot" && (
                <span className="scene3d__hint scene3d__hint--overlay">Encuadre del plano · {resolved?.camera?.focalLengthMm ?? 50} mm · {project.settings.aspect}</span>
              )}
            </div>
          )}
          {sidebar && (
            <aside className="scene3d__side">
              <span className="hint mono">
                {boundsSummary ? `${boundsSummary.widthM} × ${boundsSummary.lengthM} × ${boundsSummary.heightM} m · ` : ""}
                {sceneData.geometry?.length ?? 0} primitivas · {sceneData.anchors.length} anclas · {PROVENANCE_LABEL_LOCAL[reliability === "declared" ? "manual" : reliability === "estimated" ? "estimated" : "unknown"]}
              </span>
              <span className="hint">Proveedor: {sceneData.provider?.mode === "proxy" ? "proxy determinista (estimado)" : sceneData.provider?.id ?? "plano guardado"}. Los colores y volúmenes son proxies de bloqueo, no la apariencia final.</span>
              {sidebar}
            </aside>
          )}
        </div>
      </div>
    </Modal>
  );
}

const PROVENANCE_LABEL_LOCAL: Record<string, string> = {
  manual: "definido a mano", estimated: "estimado", unknown: "desconocido", verified: "verificado",
};

/* ---------- location modal ---------- */

export function Scene3DModal({ asset, open, onClose }: { asset: Asset; open: boolean; onClose: () => void }) {
  return <DioramaModal open={open} onClose={onClose} asset={asset} title={`Escena 3D · ${asset.name}`} />;
}

/* ---------- shot controls ---------- */

function NumField({ label, value, onChange, step = 0.1 }: { label: string; value: number; onChange: (value: number) => void; step?: number }) {
  return (
    <label className="field" style={{ minWidth: 62 }}>
      <span className="label">{label}</span>
      <InputControl className="input" type="number" step={step} value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
    </label>
  );
}

function CameraControls({ shot, resolved }: { shot: Shot; resolved?: ResolvedSpatial }) {
  const { patchShot } = useProject();
  const camera = resolved?.camera;
  const path = shot.blocking?.camera?.path;
  const [start, setStart] = useState(() => ({
    x: camera?.positionM[0] ?? 0, y: camera?.positionM[1] ?? 1.6, z: camera?.positionM[2] ?? 6,
    tx: camera?.targetM[0] ?? 0, ty: camera?.targetM[1] ?? 1.4, tz: camera?.targetM[2] ?? 0,
    focal: camera?.focalLengthMm ?? 35,
  }));
  const lastKey = path?.length ? [...path].sort((a, b) => a.atS - b.atS)[path.length - 1] : undefined;
  const [end, setEnd] = useState(() => ({
    x: lastKey?.positionM[0] ?? start.x, y: lastKey?.positionM[1] ?? start.y, z: lastKey?.positionM[2] ?? start.z,
    tx: lastKey?.targetM[0] ?? start.tx, ty: lastKey?.targetM[1] ?? start.ty, tz: lastKey?.targetM[2] ?? start.tz,
  }));
  const [withPath, setWithPath] = useState(!!path?.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const apply = async () => {
    setBusy(true); setError("");
    try {
      const nextCamera = {
        positionM: [start.x, start.y, start.z] as [number, number, number],
        targetM: [start.tx, start.ty, start.tz] as [number, number, number],
        focalLengthMm: clamp(start.focal, 4, 1000),
        sensorWidthMm: camera?.sensorWidthMm ?? 36,
        ...(withPath ? {
          path: [
            { atS: 0, positionM: [start.x, start.y, start.z] as [number, number, number], targetM: [start.tx, start.ty, start.tz] as [number, number, number], focalLengthMm: clamp(start.focal, 4, 1000) },
            { atS: shot.duration, positionM: [end.x, end.y, end.z] as [number, number, number], targetM: [end.tx, end.ty, end.tz] as [number, number, number], focalLengthMm: clamp(start.focal, 4, 1000) },
          ],
        } : {}),
      };
      await patchShot(shot.id, { blocking: { ...(shot.blocking ?? {}), camera: nextCamera } });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const clear = async () => {
    setBusy(true); setError("");
    try {
      const blocking = { ...(shot.blocking ?? {}) };
      delete blocking.camera;
      await patchShot(shot.id, { blocking });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="stack-s">
      <span className="label">Cámara del plano (metros)</span>
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <NumField label="X" value={start.x} onChange={(x) => setStart({ ...start, x })} />
        <NumField label="Y" value={start.y} onChange={(y) => setStart({ ...start, y })} />
        <NumField label="Z" value={start.z} onChange={(z) => setStart({ ...start, z })} />
        <NumField label="Mira X" value={start.tx} onChange={(tx) => setStart({ ...start, tx })} />
        <NumField label="Mira Y" value={start.ty} onChange={(ty) => setStart({ ...start, ty })} />
        <NumField label="Mira Z" value={start.tz} onChange={(tz) => setStart({ ...start, tz })} />
        <NumField label="Lente mm" value={start.focal} step={1} onChange={(focal) => setStart({ ...start, focal })} />
      </div>
      <label className="row" style={{ gap: 6 }}>
        <InputControl type="checkbox" checked={withPath} onChange={(e) => setWithPath(e.target.checked)} />
        <span className="hint">Añadir movimiento de cámara (inicio → final, {shot.duration} s)</span>
      </label>
      {withPath && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <NumField label="Fin X" value={end.x} onChange={(x) => setEnd({ ...end, x })} />
          <NumField label="Fin Y" value={end.y} onChange={(y) => setEnd({ ...end, y })} />
          <NumField label="Fin Z" value={end.z} onChange={(z) => setEnd({ ...end, z })} />
          <NumField label="Mira X" value={end.tx} onChange={(tx) => setEnd({ ...end, tx })} />
          <NumField label="Mira Y" value={end.ty} onChange={(ty) => setEnd({ ...end, ty })} />
          <NumField label="Mira Z" value={end.tz} onChange={(tz) => setEnd({ ...end, tz })} />
        </div>
      )}
      {error && <p className="hint" role="alert">{error}</p>}
      <div className="row">
        <Button variant="primary" size="sm" disabled={busy} onClick={apply}>{busy ? "Guardando…" : withPath ? "Aplicar cámara y recorrido" : "Aplicar cámara"}</Button>
        {camera && <Button variant="ghost" size="sm" disabled={busy} onClick={clear}>Quitar cámara</Button>}
      </div>
    </div>
  );
}

function EntityPlacement({ shot, entity, anchors, resolved }: { shot: Shot; entity: Asset; anchors: { id: string; label: string }[]; resolved?: ResolvedSpatial }) {
  const { patchShot } = useProject();
  const beforePose = shot.blocking?.before?.find((pose) => pose.assetId === entity.id);
  const afterPose = shot.blocking?.after?.find((pose) => pose.assetId === entity.id);
  const beforeResolved = resolved?.before.find((entry) => entry.assetId === entity.id);
  const [anchorBefore, setAnchorBefore] = useState(beforePose?.anchorId ?? "");
  const [anchorAfter, setAnchorAfter] = useState(afterPose?.anchorId ?? "");
  const [x, setX] = useState(beforeResolved?.positionM[0] ?? 0);
  const [z, setZ] = useState(beforeResolved?.positionM[2] ?? 0);
  const [yaw, setYaw] = useState(beforePose?.yawDeg ?? 0);
  const [lookAt, setLookAt] = useState(beforePose?.lookAt ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const apply = async () => {
    setBusy(true); setError("");
    try {
      const blocking = { ...(shot.blocking ?? {}) };
      const before = [...(blocking.before ?? [])].filter((pose) => pose.assetId !== entity.id);
      before.push(anchorBefore
        ? { assetId: entity.id, anchorId: anchorBefore, yawDeg: yaw, ...(lookAt.trim() ? { lookAt: lookAt.trim() } : {}) }
        : { assetId: entity.id, positionM: [x, 0, z], yawDeg: yaw, ...(lookAt.trim() ? { lookAt: lookAt.trim() } : {}) });
      const after = [...(blocking.after ?? [])].filter((pose) => pose.assetId !== entity.id);
      if (anchorAfter) after.push({ assetId: entity.id, anchorId: anchorAfter });
      await patchShot(shot.id, { blocking: { ...blocking, before, after } });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const options = [{ value: "", label: "Posición X/Z" }, ...anchors.map((anchor) => ({ value: anchor.id, label: anchor.label }))];
  return (
    <div className="scene3d__entity stack-s">
      <b>{entity.name}</b>
      <div className="row">
        <Picker value={anchorBefore} onChange={(value) => setAnchorBefore(value)} label={`Inicio de ${entity.name}`} size="sm" options={options} />
        <Picker value={anchorAfter} onChange={(value) => setAnchorAfter(value)} label={`Final de ${entity.name}`} size="sm" options={[{ value: "", label: "Sin final" }, ...anchors.map((anchor) => ({ value: anchor.id, label: anchor.label }))]} />
      </div>
      {!anchorBefore && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <NumField label="X" value={x} onChange={setX} />
          <NumField label="Z" value={z} onChange={setZ} />
          <NumField label="Giro°" value={yaw} step={5} onChange={setYaw} />
          <label className="field" style={{ minWidth: 96 }}>
            <span className="label">Mira a</span>
            <InputControl className="input" placeholder="ancla, id o camera" value={lookAt} onChange={(e) => setLookAt(e.target.value)} />
          </label>
        </div>
      )}
      {anchorBefore && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          <NumField label="Giro°" value={yaw} step={5} onChange={setYaw} />
          <label className="field" style={{ minWidth: 96 }}>
            <span className="label">Mira a</span>
            <InputControl className="input" placeholder="ancla, id o camera" value={lookAt} onChange={(e) => setLookAt(e.target.value)} />
          </label>
        </div>
      )}
      {error && <p className="hint" role="alert">{error}</p>}
      <Button variant="default" size="sm" disabled={busy} onClick={apply}>{busy ? "Guardando…" : "Guardar posición"}</Button>
    </div>
  );
}

/** Scene 3D modal for a shot: persistent geometry, shot camera framing, path and placement controls. */
export function ShotScene3DModal({ shot, open, onClose }: { shot: Shot; open: boolean; onClose: () => void }) {
  const { project, assetMap, patchShot, reload } = useProject();
  const assistant = useAssistant();
  const location = shot.assetIds.map((id) => assetMap[id]).find((entry) => entry?.kind === "location");
  const scene = location ? project.spatialScenes?.find((entry) => entry.assetId === location.id) : undefined;
  const resolved = useMemo(() => resolveEffectiveSpatial(project, shot, assetMap, { aspect: project.settings.aspect }), [project, shot, assetMap]);
  const anchors = (resolved?.scene.anchors ?? []).map((anchor) => ({ id: anchor.id, label: anchor.label }));
  const entities = shot.assetIds.map((id) => assetMap[id]).filter((entry): entry is Asset => !!entry && entry.kind !== "location" && entry.kind !== "style");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sceneKey, setSceneKey] = useState(0);

  const saveEstimatedScene = async () => {
    if (!location) return;
    setBusy(true); setMessage("");
    try {
      const proxy = suggestProxyScene(project, location);
      await api(`/api/projects/${project.id}/spatial`, {
        body: {
          action: "scene", assetId: location.id,
          anchors: proxy.anchors,
          cameras: scene?.cameras ?? [],
          geometry: proxy.geometry,
          lightingStates: proxy.lightingStates,
          subjects: scene?.subjects ?? [],
          unobserved: proxy.unobserved,
          coordinateSystem: proxy.coordinateSystem ?? DEFAULT_COORDINATE_SYSTEM,
          provider: { ...(proxy.provider ?? { id: "proxy-auto", mode: "proxy", generatedAt: "" }), generatedAt: new Date().toISOString() },
        },
      });
      await reload();
      setSceneKey((k) => k + 1);
      setMessage("Plano estimado guardado (geometría y anclas marcadas como estimadas). Puedes colocar personajes, objetos y cámara.");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const askAnimate = () => {
    if (!location) return;
    const modelLabel = videoModel(project.settings.videoModel)?.label ?? project.settings.videoModel;
    const placed = entities.filter((entry) => (shot.blocking?.before ?? []).some((pose) => pose.assetId === entry.id));
    const missing = entities.filter((entry) => !placed.includes(entry)).map((entry) => entry.name);
    assistant.ask(
      `Anima el plano «${shot.title}» (id ${shot.id}) usando como guía la puesta en escena 3D del lugar «${location.name}» y las referencias del proyecto, sin necesidad de fotograma inicial si no hay uno aprobado (fromKeyframe: false). ` +
        `Revisa el bloqueo (posiciones de inicio y final, cámara y acción), compila el prompt de vídeo para ${modelLabel} con el modelo elegido y prepáralo para que yo lo lance; no generes sin mi confirmación.` +
        (missing.length ? ` Aún no tienen posición: ${missing.join(", ")}; propón dónde colocarlos según el mapa.` : ""),
    );
    onClose();
  };

  if (!location) return null;
  const sidebar = (
    <div className="stack-s">
      {message && <p className="hint" role="status">{message}</p>}
      {!scene ? (
        <>
          <p className="hint" style={{ margin: 0 }}>El lugar aún no tiene plano espacial guardado. Se está usando un proxy estimado a partir de la descripción y el mapa; guárdalo para colocar personas, objetos y cámara.</p>
          <Button variant="default" size="sm" disabled={busy} onClick={saveEstimatedScene}>
            <Icon name="sparkle" size={13} /> {busy ? "Guardando…" : "Guardar plano estimado del lugar"}
          </Button>
        </>
      ) : (
        <>
          <span className="label">Colocar en la escena</span>
          {entities.map((entry) => (
            <EntityPlacement key={`${shot.id}-${entry.id}-${sceneKey}`} shot={shot} entity={entry} anchors={anchors} resolved={resolved} />
          ))}
          {entities.length === 0 && <span className="hint">Este plano no tiene personajes ni objetos que colocar.</span>}
        </>
      )}
      <CameraControls key={`${shot.id}-cam-${sceneKey}-${shot.blocking?.camera?.positionM?.join(",") ?? ""}`} shot={shot} resolved={resolved} />
      <NativeDisclosure title="Ajustes de la escena" className="disc--inner">
        <div className="stack-s">
          <Button variant="default" size="sm" disabled={busy || !location} onClick={saveEstimatedScene}>Regenerar anclas sugeridas (estimadas)</Button>
          <span className="hint">Regenerar sustituye las anclas por las sugeridas del proxy actual; la geometría se conserva si ya existía.</span>
        </div>
      </NativeDisclosure>
      <Button variant="primary" size="sm" onClick={askAnimate}>
        <Icon name="chat" size={13} /> Pedir animación al asistente
      </Button>
      <span className="hint">El asistente revisará el bloqueo y compilará el prompt de vídeo con las referencias y el movimiento; no gasta hasta que tú lo lances.</span>
    </div>
  );

  return (
    <DioramaModal
      open={open}
      onClose={onClose}
      asset={location}
      shot={shot}
      title={`Escena 3D del plano · ${shot.title}`}
      sidebar={sidebar}
      footerExtra={
        <Button variant="default" size="sm" onClick={askAnimate}>
          <Icon name="chat" size={13} /> Pedir animación al asistente
        </Button>
      }
    />
  );
}

/** Panel for the shot inspector: opens the shot's spatial staging scene. */
export function ShotScene3DPanel({ shot }: { shot: Shot }) {
  const { project, assetMap } = useProject();
  const [open, setOpen] = useState(false);
  const location = shot.assetIds.map((id) => assetMap[id]).find((entry) => entry?.kind === "location");
  if (!location) return null;
  const scene = project.spatialScenes?.find((entry) => entry.assetId === location.id);
  const resolved = resolveEffectiveSpatial(project, shot, assetMap, { aspect: project.settings.aspect });
  const placed = shot.assetIds.filter((id) => id !== location.id && (shot.blocking?.before ?? []).some((pose) => pose.assetId === id)).length;
  const bounds = resolved ? sceneBoundsSummary(resolved.scene) : undefined;
  const guidance = guidanceStatus(project, shot, assetMap, { aspect: project.settings.aspect });
  return (
    <>
      <NativeDisclosure
        title="Encuadre espacial (3D)"
        peek={scene
          ? `${placed} colocado${placed === 1 ? "" : "s"} · ${guidance.fresh ? "guía al día" : guidance.reason === "stale" ? "guía desactualizada" : "sin guía"}${bounds ? ` · ${bounds.widthM} × ${bounds.lengthM} m` : ""}`
          : "Proxy estimado · sin plano guardado"}
      >
        <div className="stack-s">
          <span className="hint">Previsualización local y gratuita del lugar con la cámara del plano, personas y objetos colocados. Desde aquí puedes revisar el encuadre, ajustar cámara o bloqueo si hace falta y generar guías espaciales esquemáticas. El resto del flujo funciona sin abrirlo.</span>
          <div className="row">
            <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
              <Icon name="cube" size={14} /> Abrir encuadre 3D
            </Button>
            <span className="hint">{scene ? `${resolved?.scene.anchors.length ?? 0} anclas · ${resolved?.scene.geometry?.length ?? 0} primitivas` : "Geometría estimada automática"}</span>
          </div>
        </div>
      </NativeDisclosure>
      <ShotScene3DModal shot={shot} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
