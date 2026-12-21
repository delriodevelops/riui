import "server-only";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { DepthResult, SpatialImageRequest, SpatialProvider } from "./spatial";

/**
 * Optional local Depth Anything V2 Small provider (relative monocular depth).
 * Weights: Apache-2.0 (Small checkpoint only) from the pinned ONNX export of
 * depth-anything/Depth-Anything-V2-Small. Inference runs through onnxruntime-node
 * on CPU by default; no Python and no GPU are required. If the optional package
 * or the model file is missing the provider reports unavailable and RIUI keeps
 * working without it.
 */

export const DEPTH_MODEL_META = {
  id: "depth-anything-v2-small",
  repo: "onnx-community/depth-anything-v2-small",
  baseModel: "depth-anything/Depth-Anything-V2-Small",
  revision: "4472b7362082ad9968fee890ca0f1e5aca36b93d",
  file: "onnx/model.onnx",
  sha256: "afb6a5c28f3b6bf1618c6e43f02073ef9dfdc70e937502d51603e57b0a1df10c",
  bytes: 99060839,
  license: "Apache-2.0",
  modelId: "depth-anything-v2-small@4472b736",
} as const;

export const DEPTH_LIMITATIONS = [
  "Profundidad relativa monocular (más claro = más cerca): no tiene escala métrica ni pose de cámara.",
  "Una sola imagen no revela zonas ocultas; cualquier geometría inferida es estimada y no verificada.",
  "No sustituye las referencias canónicas ni pruebas de continuidad; es una guía opcional.",
  "Modelo Small Apache-2.0; los checkpoints Base/Large/Giant son CC-BY-NC y no se usan.",
];

const INPUT_SIZE_DEFAULT = 518;
const MULTIPLE_OF = 14;
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

export function depthModelPath(): string {
  return process.env.RIUI_SPATIAL_DEPTH_MODEL?.trim() || path.join(process.cwd(), "data", "models", `${DEPTH_MODEL_META.id}.onnx`);
}

export function depthProviderEnabled(): boolean {
  return process.env.RIUI_SPATIAL_DEPTH?.trim().toLowerCase() !== "off";
}

export function depthModelInstalled(): boolean {
  try {
    return existsSync(depthModelPath());
  } catch {
    return false;
  }
}

interface OrtTensorLike { data: Float32Array | BigInt64Array | Int32Array | number[]; dims: readonly number[] }
interface OrtSessionLike {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensorLike>>;
  release?: () => Promise<void>;
}
interface OrtModuleLike {
  Tensor: new (type: "float32", data: Float32Array, dims: number[]) => unknown;
  InferenceSession: { create(path: string): Promise<OrtSessionLike> };
}

const globalCache = globalThis as typeof globalThis & {
  riuiDepthSession?: { path: string; mtimeMs: number; session: OrtSessionLike; ort: OrtModuleLike };
};

async function loadOrt(): Promise<OrtModuleLike> {
  // Dynamic import keeps the optional native package out of the standard bundle.
  const mod = (await import("onnxruntime-node")) as unknown as OrtModuleLike & { default?: OrtModuleLike };
  return (mod.default ?? mod) as OrtModuleLike;
}

async function getSession(): Promise<{ session: OrtSessionLike; ort: OrtModuleLike }> {
  const modelPath = depthModelPath();
  const stat = statSync(modelPath);
  const cached = globalCache.riuiDepthSession;
  if (cached && cached.path === modelPath && cached.mtimeMs === stat.mtimeMs) {
    return { session: cached.session, ort: cached.ort };
  }
  const ort = await loadOrt();
  const session = await ort.InferenceSession.create(modelPath);
  if (cached?.session.release) await cached.session.release().catch(() => undefined);
  globalCache.riuiDepthSession = { path: modelPath, mtimeMs: stat.mtimeMs, session, ort };
  return { session, ort };
}

export interface RawDepthOutput {
  values: Float32Array;
  width: number;
  height: number;
  inputWidth: number;
  inputHeight: number;
  stats: { min: number; max: number; mean: number };
}

/** Run Depth Anything V2 Small on an encoded image and return relative inverse depth (higher = closer). */
export async function inferDepthRaw(bytes: Uint8Array, options: { inputSize?: number } = {}): Promise<RawDepthOutput> {
  const targetSize = Math.max(MULTIPLE_OF * 2, Math.min(1024, options.inputSize ?? INPUT_SIZE_DEFAULT));
  const meta = await sharp(Buffer.from(bytes)).rotate().metadata();
  const orientationSwap = !!meta.orientation && meta.orientation >= 5;
  const displayW = orientationSwap ? meta.height ?? 0 : meta.width ?? 0;
  const displayH = orientationSwap ? meta.width ?? 0 : meta.height ?? 0;
  if (!displayW || !displayH) throw new Error("No se pudo leer la imagen para estimar profundidad.");
  const scale = targetSize / Math.min(displayW, displayH);
  const round14 = (value: number) => Math.max(MULTIPLE_OF, Math.round(value / MULTIPLE_OF) * MULTIPLE_OF);
  const inputWidth = round14(displayW * scale);
  const inputHeight = round14(displayH * scale);
  const { data, info } = await sharp(Buffer.from(bytes))
    .rotate()
    .resize(inputWidth, inputHeight, { fit: "fill" })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels < 3) throw new Error("La imagen no tiene tres canales de color.");
  const { session, ort } = await getSession();
  const plane = inputWidth * inputHeight;
  const tensorData = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    const r = data[i * info.channels] / 255;
    const g = data[i * info.channels + 1] / 255;
    const b = data[i * info.channels + 2] / 255;
    tensorData[i] = (r - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
    tensorData[plane + i] = (g - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
    tensorData[2 * plane + i] = (b - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
  }
  const inputName = session.inputNames[0];
  const tensor = new ort.Tensor("float32", tensorData, [1, 3, inputHeight, inputWidth]);
  const output = await session.run({ [inputName]: tensor });
  const outTensor = output[session.outputNames[0]];
  if (!outTensor) throw new Error("El modelo de profundidad no devolvió salida.");
  const outDims = outTensor.dims;
  const height = Number(outDims[outDims.length - 2]);
  const width = Number(outDims[outDims.length - 1]);
  const values = outTensor.data as Float32Array;
  if (!width || !height || values.length < width * height) throw new Error("Salida de profundidad con forma inesperada.");
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < width * height; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    count++;
  }
  if (!count) throw new Error("La profundidad estimada no contiene valores finitos.");
  return { values, width, height, inputWidth: info.width, inputHeight: info.height, stats: { min, max, mean: sum / count } };
}

/** Encode normalized near-bright grayscale PNG from raw relative inverse depth. */
export async function depthPngFromRaw(raw: RawDepthOutput): Promise<{ png: Buffer; stats: RawDepthOutput["stats"] }> {
  const { values, width, height } = raw;
  const { min, max } = raw.stats;
  const span = max - min || 1;
  const out = Buffer.alloc(width * height);
  for (let i = 0; i < width * height; i++) {
    const v = Number.isFinite(values[i]) ? (values[i] - min) / span : 0;
    out[i] = Math.max(0, Math.min(255, Math.round(v * 255)));
  }
  const png = await sharp(out, { raw: { width, height, channels: 1 } }).png({ compressionLevel: 9 }).toBuffer();
  return { png, stats: raw.stats };
}

/** Full local analysis: raw inference + grayscale PNG + metadata. */
export async function estimateDepthLocal(bytes: Uint8Array, options: { inputSize?: number } = {}): Promise<DepthResult> {
  const raw = await inferDepthRaw(bytes, options);
  const { png, stats } = await depthPngFromRaw(raw);
  return {
    providerId: "depth-anything-v2-small",
    model: DEPTH_MODEL_META.modelId,
    format: "png",
    data: new Uint8Array(png),
    mime: "image/png",
    width: raw.width,
    height: raw.height,
    inputWidth: raw.inputWidth,
    inputHeight: raw.inputHeight,
    depthKind: "relative-inverse",
    stats,
    provenance: "estimated",
    confidence: "estimated",
    limitations: DEPTH_LIMITATIONS,
  };
}

export const depthAnythingV2Provider: SpatialProvider & {
  estimateDepth: NonNullable<SpatialProvider["estimateDepth"]>;
} = {
  id: "depth-anything-v2-small",
  label: "Depth Anything V2 Small (profundidad relativa, local)",
  info: {
    license: DEPTH_MODEL_META.license,
    licenseClass: "commercial",
    provenance: "estimated",
    requirements: {
      python: false,
      accelerator: "cpu",
      note: "ONNX Runtime Node opcional; CPU suficiente (~0.2–0.8 s por imagen, ~1 GB RAM). Pesos ~95 MB no versionados.",
    },
  },
  available: () => depthProviderEnabled() && depthModelInstalled(),
  async probe() {
    if (!depthProviderEnabled() || !depthModelInstalled()) return false;
    try {
      await getSession();
      return true;
    } catch {
      return false;
    }
  },
  capabilities: {
    plates: false,
    depth: true,
    pointMap: false,
    normals: false,
    cameraEstimate: false,
    reconstruction: false,
    objectReconstruction: false,
    novelView: false,
    segmentation: false,
    geometryExport: false,
    pose: false,
    schematic: false,
  },
  async estimateDepth(req: SpatialImageRequest): Promise<DepthResult> {
    if (!req.bytes?.length) throw new Error("El proveedor de profundidad necesita los bytes de la imagen.");
    return estimateDepthLocal(req.bytes, { inputSize: req.inputSize });
  },
};
