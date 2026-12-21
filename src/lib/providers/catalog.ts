/**
 * Model catalogue. One entry per model the app can drive, with what it can do
 * and how to price it. The rest of the app only ever reads capabilities from
 * here, so adding a model (or a whole provider) is one entry plus, if needed,
 * one adapter. Field names below were taken from Krea's OpenAPI spec
 * (api.krea.ai/openapi.json, read 2026-12-18).
 */
import { PIXEL_ASPECTS } from "@/lib/domain/reference-aspects";

export type PromptSkill = "scenecraft" | "happydirector" | "shotcaller" | "magicut" | "motion";

/** Conditioning inputs an endpoint actually accepts. Absent = inferred conservatively from ref support. */
export type SpatialConditioningMode = "image-guide" | "depth" | "segmentation" | "pose";

export interface ImageModel {
  id: string;
  provider: "krea" | "mock";
  label: string;
  /** What the guide videos and skills recommend it for. */
  bestFor: string;
  maxRefs: number;
  /** How the size is requested. */
  size: "aspect+resolution" | "width+height";
  resolutions?: string[];
  aspects?: string[];
  /** Reference images go in this field. */
  refsField: "image_urls" | "style_images" | null;
  supportsSeed: boolean;
  /** Whether the endpoint accepts a mask for localized edits. Absent/false = full-frame edit only. */
  supportsMask?: boolean;
  /** Spatial conditioning inputs this endpoint accepts (RGB guide, depth, segmentation, pose). */
  spatialConditioning?: SpatialConditioningMode[];
  /** USD per image, when published. null = not published, shown as unknown. */
  price: number | null;
}

export interface VideoModel {
  id: string;
  provider: "krea" | "mock";
  label: string;
  bestFor: string;
  skill: PromptSkill;
  minDuration: number;
  maxDuration: number;
  resolutions: string[];
  aspects: string[];
  supportsEnd: boolean;
  maxRefImages: number;
  /** Reference audio clips (a voice line, a voice reference). 0 = not accepted. */
  maxRefAudios: number;
  /** Reference video clips (the voicesheet voice video). 0 = not accepted. */
  maxRefVideos: number;
  /** Spatial conditioning inputs this endpoint accepts as reference images. */
  spatialConditioning?: SpatialConditioningMode[];
  /** Whether the model takes a generate_audio switch. */
  audioSwitch: boolean;
  supportsDraft: boolean;
  supportsSeed: boolean;
  /** Characters the prompt may hold, when the model has a documented limit. */
  promptLimit?: number;
  /** Extra characters each @imageN tag costs against promptLimit. */
  tagCost?: number;
  /** USD per second, when published. */
  pricePerSecond: number | null;
}

export const IMAGE_MODELS: ImageModel[] = [
  {
    id: "google/nano-banana-pro",
    provider: "krea",
    label: "Nano Banana Pro",
    bestFor: "Caras (face lock), hojas de personaje y planos con referencias. Recomendado por el muestreo de prompts para la hoja base.",
    maxRefs: 14,
    size: "aspect+resolution",
    resolutions: ["1K", "2K", "4K"],
    aspects: ["21:9", "1:1", "4:3", "3:2", "2:3", "5:4", "4:5", "3:4", "16:9", "9:16"],
    refsField: "image_urls",
    supportsSeed: false,
    // Billed by Krea in HANAMI (18/12): $2.25 for 15 images.
    price: 0.15,
  },
  {
    id: "google/nano-banana-3",
    provider: "krea",
    label: "Nano Banana 3",
    bestFor: "Caras, hojas de personaje y planos con varias referencias: identidad fiel y ediciones precisas.",
    maxRefs: 14,
    size: "aspect+resolution",
    resolutions: ["1K", "2K", "4K"],
    aspects: ["21:9", "1:1", "4:3", "3:2", "2:3", "5:4", "4:5", "3:4", "16:9", "9:16"],
    refsField: "image_urls",
    supportsSeed: false,
    price: 0.0336,
  },
  {
    id: "bytedance/seedream-5-pro",
    provider: "krea",
    label: "Seedream 5 Pro",
    bestFor: "Vestuario, texturas y localizaciones. Ojo: dedos y deriva de cara (corregir con Nano Banana Pro).",
    maxRefs: 10,
    size: "width+height",
    refsField: "style_images",
    supportsSeed: true,
    // Billed by Krea in HANAMI (18/12): $0.54 for 9 images.
    price: 0.06,
  },
  {
    // Krea takes Seedream references only as style_images (look, not content), like 5 Pro.
    id: "bytedance/seedream-5-5",
    provider: "krea",
    label: "Seedream 5.5",
    bestFor: "Fotogramas iniciales, planchas de lugar, vestuario y objetos. Sus referencias guían el look, no copian el contenido.",
    maxRefs: 10,
    size: "width+height",
    refsField: "style_images",
    supportsSeed: true,
    price: null,
  },
  {
    id: "openai/gpt-image-2.5-sunburst",
    provider: "krea",
    label: "GPT Image 2.5 Sunburst",
    bestFor: "Fotorrealismo de detalle (el look del guion de EL ANDÉN).",
    maxRefs: 10,
    size: "aspect+resolution",
    resolutions: ["1K", "2K", "4K"],
    aspects: ["16:9", "2:1", "3:2", "4:3", "1:1", "3:4", "2:3", "1:2", "9:16"],
    refsField: "image_urls",
    supportsSeed: false,
    price: null,
  },
  {
    id: "kling/kling-4-image",
    provider: "krea",
    label: "Kling 4 Image",
    bestFor: "Alternativa con referencias, salida a 2K o más.",
    maxRefs: 10,
    size: "aspect+resolution",
    resolutions: ["2k", "4k"],
    aspects: ["21:9", "16:9", "3:2", "4:3", "1:1", "3:4", "2:3", "9:16"],
    refsField: "image_urls",
    supportsSeed: false,
    price: null,
  },
  {
    id: "mock/placeholder",
    provider: "mock",
    label: "Simulado (sin coste)",
    bestFor: "Probar el flujo sin gastar créditos: devuelve una imagen de prueba.",
    maxRefs: 50,
    size: "aspect+resolution",
    refsField: "image_urls",
    supportsSeed: true,
    supportsMask: true,
    price: 0,
  },
];

export const VIDEO_MODELS: VideoModel[] = [
  {
    // Krea schema (18/12): 4–30 s, 720p/1080p/4k (no 480p, no draft), 30 images, 10 audios, 10 videos.
    id: "bytedance/seedance-2-6",
    provider: "krea",
    label: "Seedance 2.6",
    bestFor: "Lo más nuevo de Seedance: acción más nítida, sigue mejor el prompt y es más rápido que 2.5. Desde 720p.",
    skill: "shotcaller",
    minDuration: 4,
    maxDuration: 30,
    resolutions: ["720p", "1080p", "4k"],
    aspects: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    supportsEnd: true,
    maxRefImages: 30,
    maxRefAudios: 10,
    maxRefVideos: 10,
    audioSwitch: true,
    supportsDraft: false,
    supportsSeed: true,
    // ElevenLabs Image & Video (18/12) cuts a Seedance prompt at 12,000 characters without warning.
    promptLimit: 12000,
    tagCost: 0,
    pricePerSecond: null,
  },
  {
    id: "bytedance/seedance-2-5",
    provider: "krea",
    label: "Seedance 2.5",
    bestFor: "Diálogo y actuación; hasta 30 s y 30 imágenes de referencia.",
    skill: "shotcaller",
    minDuration: 4,
    maxDuration: 30,
    resolutions: ["480p", "720p", "1080p"],
    aspects: ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"],
    supportsEnd: true,
    maxRefImages: 30,
    maxRefAudios: 10,
    maxRefVideos: 10,
    audioSwitch: true,
    supportsDraft: true,
    supportsSeed: true,
    // ElevenLabs Image & Video (18/12) cuts a Seedance prompt at 12,000 characters without warning.
    promptLimit: 12000,
    tagCost: 0,
    pricePerSecond: 0.1028,
  },
  {
    id: "alibaba/happywan",
    provider: "krea",
    label: "HappyWan",
    bestFor: "VFX, cámara y clips largos (hasta 45 s, 50 referencias). Flojo en diálogo.",
    skill: "happydirector",
    minDuration: 2,
    maxDuration: 45,
    resolutions: ["480p", "720p", "1080p"],
    aspects: ["16:9", "21:9", "4:3", "1:1", "3:4", "9:16"],
    supportsEnd: true,
    maxRefImages: 50,
    maxRefAudios: 5,
    maxRefVideos: 5,
    audioSwitch: true,
    supportsDraft: false,
    supportsSeed: false,
    promptLimit: 20000,
    tagCost: 12,
    pricePerSecond: null,
  },
  {
    id: "sand-ai/magi-2",
    provider: "krea",
    label: "MAGI-2",
    bestFor: "Secuencias multiplano de hasta 30 s con cortes limpios; 10 imágenes, 5 vídeos y 5 audios de referencia. Tarda más que Seedance.",
    skill: "magicut",
    minDuration: 4,
    maxDuration: 30,
    resolutions: ["1080p"],
    aspects: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    supportsEnd: true,
    maxRefImages: 10,
    maxRefAudios: 5,
    maxRefVideos: 5,
    audioSwitch: true,
    supportsDraft: false,
    supportsSeed: true,
    promptLimit: 15000,
    tagCost: 0,
    pricePerSecond: null,
  },
  {
    id: "kling/kling-4-5-preview",
    provider: "krea",
    label: "Kling 4.5 Preview",
    bestFor: "Movimiento natural; primer y último fotograma; borrador a 480p.",
    skill: "motion",
    minDuration: 3,
    maxDuration: 45,
    resolutions: ["480p", "1080p"],
    aspects: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    supportsEnd: true,
    maxRefImages: 0,
    maxRefAudios: 0,
    maxRefVideos: 0,
    audioSwitch: false,
    supportsDraft: true,
    supportsSeed: false,
    pricePerSecond: null,
  },
  {
    id: "kling/kling-4",
    provider: "krea",
    label: "Kling 4",
    bestFor: "Primer/último fotograma y hasta 10 referencias.",
    skill: "motion",
    minDuration: 3,
    maxDuration: 30,
    resolutions: ["720p", "1080p"],
    aspects: ["16:9", "9:16", "1:1", "21:9"],
    supportsEnd: true,
    maxRefImages: 10,
    maxRefAudios: 0,
    maxRefVideos: 5,
    audioSwitch: false,
    supportsDraft: false,
    supportsSeed: false,
    pricePerSecond: null,
  },
  {
    id: "minimax/h3-max",
    provider: "krea",
    label: "MiniMax H3 Max",
    bestFor: "El que se usó en ComfyUI local; primer + último fotograma, 5–15 s.",
    skill: "motion",
    minDuration: 5,
    maxDuration: 15,
    resolutions: ["480p", "768p", "1080p"],
    aspects: ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"],
    supportsEnd: true,
    maxRefImages: 9,
    maxRefAudios: 5,
    maxRefVideos: 5,
    audioSwitch: false,
    supportsDraft: false,
    supportsSeed: true,
    pricePerSecond: 0.1144,
  },
  {
    id: "mock/still-motion",
    provider: "mock",
    label: "Simulado (sin coste)",
    bestFor: "Probar el montaje: convierte el fotograma en un clip fijo con ffmpeg.",
    skill: "motion",
    minDuration: 1,
    maxDuration: 60,
    resolutions: ["480p", "720p", "1080p"],
    aspects: ["16:9", "9:16", "1:1", "4:3", "21:9"],
    supportsEnd: false,
    maxRefImages: 50,
    maxRefAudios: 0,
    maxRefVideos: 0,
    audioSwitch: false,
    supportsDraft: false,
    supportsSeed: false,
    pricePerSecond: 0,
  },
];

/** Text-to-speech models for character voices and dialogue lines. */
export interface VoiceModel {
  id: string;
  provider: "elevenlabs" | "krea";
  label: string;
  bestFor: string;
  /** ElevenLabs model id sent with the request. */
  modelId: string;
  /** Whether it reads audio tags like [whispers] (voicesheet stage 3). */
  audioTags: boolean;
  maxChars: number;
}

export const VOICE_MODELS: VoiceModel[] = [
  {
    id: "elevenlabs/eleven-v4",
    provider: "elevenlabs",
    label: "ElevenLabs v4 (cuenta propia)",
    bestFor: "Voces diseñadas o clonadas en tu cuenta; lee etiquetas de emoción. Es lo que pide voicesheet.",
    modelId: "eleven_v4",
    audioTags: true,
    maxChars: 5000,
  },
  {
    id: "krea/elevenlabs-tts",
    provider: "krea",
    label: "ElevenLabs v4 vía Krea",
    bestFor: "La misma voz con tu clave de Krea, pero solo con las voces de la biblioteca de ElevenLabs.",
    modelId: "eleven_v4",
    audioTags: true,
    maxChars: 2000,
  },
];

export const voiceModel = (id: string) => VOICE_MODELS.find((m) => m.id === id);

export const imageModel = (id: string) => IMAGE_MODELS.find((m) => m.id === id);
export const videoModel = (id: string) => VIDEO_MODELS.find((m) => m.id === id);

export function estimateImageCost(model: ImageModel): number | null {
  return model.price;
}

export function estimateVideoCost(model: VideoModel, seconds: number): number | null {
  return model.pricePerSecond === null ? null : +(model.pricePerSecond * seconds).toFixed(4);
}

/** Width/height for models that take pixels, from an aspect ratio. */
export function pixelsFor(aspect: string, long = 2048): { width: number; height: number } {
  const [w, h] = aspect.split(":").map(Number);
  if (!w || !h) return { width: long, height: Math.round((long * 9) / 16) };
  return w >= h
    ? { width: long, height: Math.round((long * h) / w / 8) * 8 }
    : { width: Math.round((long * w) / h / 8) * 8, height: long };
}

export function recommendImageModel(preferred: string, required: number, styleOnly = false) {
  const current = imageModel(preferred);
  const compatible = (model: ImageModel) => model.maxRefs >= required &&
    (required === 0 || styleOnly || model.refsField === "image_urls" || model.provider === "mock");
  if (current && compatible(current)) return { model: current, reason: required ? "Admite las referencias del plano." : "Modelo de imagen del proyecto." };
  const alternative = IMAGE_MODELS.find((model) => model.provider === (current?.provider ?? "krea") && compatible(model));
  return { model: alternative ?? current ?? IMAGE_MODELS[0], reason: alternative
    ? "Admite referencias de contenido para conservar identidad y composición."
    : "Revisa las referencias y los límites del modelo." };
}

export function recommendReferenceModel(role: string, preferred: string, required: number) {
  const model = imageModel(preferred);
  if (model?.provider === "mock") return recommendImageModel(preferred, required);
  const roleDefault = role === "face" || role === "sheet" ? "google/nano-banana-3" :
    role === "outfit" || role === "object" || role === "plate" ? "bytedance/seedream-5-5" : undefined;
  if (!roleDefault) return recommendImageModel(preferred, required);
  const choice = IMAGE_MODELS.find((entry) => entry.id === roleDefault);
  if (choice && choice.maxRefs >= required) {
    const reason = role === "face" ? "Recomendado para la cara: identidad fiel."
      : role === "outfit" ? "Recomendado para el vestuario: ropa y materiales."
      : role === "sheet" ? "Recomendado para la hoja: conserva las referencias en orden."
      : role === "plate" ? "Recomendado para localizaciones y planchas."
      : "Recomendado para atrezo y objetos.";
    return { model: choice, reason };
  }
  return recommendImageModel(roleDefault, required);
}

/** Aspect ratios a model accepts. Pixel-size models take the common list. */
export function imageAspectOptions(model?: ImageModel | null): string[] {
  if (model?.aspects?.length) return model.aspects;
  return PIXEL_ASPECTS;
}

export function isImageAspectSupported(model: ImageModel, aspect: string): boolean {
  if (model.size === "width+height") {
    const match = /^(\d+):(\d+)$/.exec(aspect);
    if (!match) return false;
    const width = Number(match[1]);
    const height = Number(match[2]);
    return width > 0 && height > 0 && width <= 32 && height <= 32 && width / height >= 0.25 && width / height <= 4;
  }
  return imageAspectOptions(model).includes(aspect);
}

/** Suggested division of work for the guided demo, separate from historical generation metadata. */
export const demoWorkflow = {
  identity: imageModel("google/nano-banana-3")!.label,
  texture: imageModel("bytedance/seedream-5-5")!.label,
  animation: videoModel("bytedance/seedance-2-6")!.label,
};
