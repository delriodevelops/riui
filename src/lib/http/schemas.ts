import { z } from "zod";
import { SHOT_SIZES, type ShotSize } from "@/lib/domain/types";

const sizes = SHOT_SIZES.map((s) => s.id) as [ShotSize, ...ShotSize[]];

export const BiblePatch = z
  .object({
    logline: z.string(),
    look: z.string(),
    light: z.string(),
    lightStates: z.array(z.object({ name: z.string(), light: z.string(), transition: z.boolean().optional() })),
    geography: z.string(),
    rules: z.array(z.string()),
    forbidden: z.array(z.string()),
  })
  .partial();

export const SettingsPatch = z
  .object({
    imageModel: z.string(),
    videoModel: z.string(),
    aspect: z.enum(["16:9", "2.35:1", "9:16", "1:1", "4:3"]),
    videoResolution: z.enum(["480p", "720p", "1080p"]),
    draft: z.boolean(),
    voiceSheets: z.boolean(),
  })
  .partial();

export const ProjectPatch = z
  .object({ name: z.string().min(1), script: z.string(), bible: BiblePatch, settings: SettingsPatch, assetIds: z.array(z.string()) })
  .partial();

const Slug = z.string().trim().toLowerCase();

export const ShotPatch = z
  .object({
    slug: Slug,
    title: z.string(),
    size: z.enum(sizes),
    description: z.string(),
    action: z.string(),
    camera: z.string(),
    lens: z.string(),
    duration: z.number().min(1).max(60),
    assetIds: z.array(z.string()),
    view: z.string(),
    lightState: z.string(),
    propStates: z.record(z.string(), z.string()),
    endStates: z.record(z.string(), z.string()),
    dialogue: z.array(z.object({ assetId: z.string(), line: z.string(), delivery: z.string().optional(), audioMediaId: z.string().optional() })),
    editOf: z.string().nullable(),
    fromKeyframe: z.boolean(),
    cuts: z.array(z.object({ size: z.enum(["GPG", "PG", "PA", "PM", "PMC", "PP", "PPP", "PD", "INSERTO"]), camera: z.string(), lens: z.string().optional(), duration: z.number().min(0.5).max(30), action: z.string() })).max(14),
    notes: z.string(),
    approved: z.boolean(),
  })
  .partial();

export const ResourcePatch = z.object({ slug: Slug, name: z.string().min(1), note: z.string() }).partial();

export const AssetPatch = z
  .object({
    kind: z.enum(["character", "location", "prop", "style"]),
    name: z.string().min(1),
    slug: Slug,
    handle: z.string(),
    description: z.string(),
    locks: z.array(z.string()),
    scale: z.string(),
    tags: z.array(z.string()),
    refs: z.array(z.object({ role: z.enum(["face", "outfit", "sheet", "plate", "reverse", "object", "style", "sweep"]), mediaId: z.string(), view: z.string().optional(), light: z.string().optional() })),
    voice: z
      .object({ provider: z.string(), voiceId: z.string().optional(), design: z.string(), sample: z.string(), clipMediaId: z.string().optional(), videoMediaId: z.string().optional(), sheetVideoMediaId: z.string().optional() })
      .nullable(),
  })
  .partial();
