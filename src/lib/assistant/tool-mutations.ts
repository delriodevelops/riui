import "server-only";
import { directMotion } from "./direct-motion";
import { z } from "zod";
import {
  REF_ROLES_BY_KIND,
  syncCutsDuration,
  type Asset,
  type AssetKind,
  type RefRole,
  type Shot,
  type SpatialScene,
} from "@/lib/domain/types";
import { ensureLibrarySlugs, ensureProjectShape } from "@/lib/domain/mentions";
import { lightingStatesFromBible, normalizeSpatialScene } from "@/lib/domain/spatial-proxy";
import { applyWalkthrough } from "@/lib/domain/scene-recipe";
import { newAsset, newId, newShot, now } from "@/lib/store/store";
import type { WorkspaceState } from "@/lib/domain/action-patch";
import { ShotInput, SpatialSceneMutationInput, WalkthroughBriefInput } from "./tool-schemas";

export const MUTATING_TOOLS = new Set([
  "update_script",
  "update_resource",
  "promote_resource",
  "update_bible",
  "create_asset",
  "update_asset",
  "set_voice",
  "add_shot",
  "update_shot",
  "move_shot",
  "update_spatial_scene",
  "create_walkthrough_scene",
  "direct_motion",
]);

const DEFAULT_ROLE: Record<AssetKind, RefRole> = { character: "face", location: "plate", prop: "object", style: "style" };

/**
 * The assistant's write semantics, applied to a throwaway workspace for
 * preview and then stored as a concrete patch. No provider or media work is
 * performed here.
 */
export function applyToolMutation(
  state: WorkspaceState,
  name: string,
  args: Record<string, unknown>,
): { changed?: string } {
  const p = state.project;
  const lib = state.library;
  let changed: string | undefined;

  switch (name) {
    case "update_script": {
      const script = z.string().parse(args.script);
      p.script = script;
      changed = "guion";
      break;
    }
    case "update_resource": {
      const r = z.object({ id: z.string(), name: z.string().min(1).optional(), note: z.string().optional() }).parse(args);
      const t = p.resources.find((x) => x.id === r.id);
      if (!t) throw new Error("recurso no encontrado");
      if (r.name !== undefined) t.name = r.name;
      if (r.note !== undefined) t.note = r.note;
      changed = "recurso";
      break;
    }
    case "promote_resource": {
      const r = z
        .object({
          id: z.string(),
          kind: z.enum(["character", "location", "prop", "style"]).optional(),
          assetId: z.string().optional(),
          role: z.enum(["face", "outfit", "sheet", "plate", "reverse", "object", "style"]).optional(),
        })
        .parse(args);
      const res = p.resources.find((x) => x.id === r.id);
      if (!res) throw new Error("recurso no encontrado");
      if (res.spatialGuidance || res.spatialAnalysis) {
        throw new Error("Una guía o un análisis espacial es material auxiliar no canónico (estimado): no puede convertirse en referencia canónica de un asset.");
      }
      let assetId = r.assetId;
      if (!assetId) {
        if (!r.kind) throw new Error("Di si es un personaje, un lugar, un objeto o un estilo");
        if (res.type !== "image") throw new Error("Solo una imagen puede empezar un asset");
        const asset = newAsset({ kind: r.kind as AssetKind, name: res.name, description: res.note, slug: res.slug });
        if (lib.assets.some((a) => a.slug === asset.slug)) asset.slug = "";
        lib.assets.push(asset);
        if (!p.assetIds.includes(asset.id)) p.assetIds.push(asset.id);
        p.resources = p.resources.filter((x) => x.id !== r.id);
        assetId = asset.id;
      }
      const t = lib.assets.find((x) => x.id === assetId);
      if (!t) throw new Error("asset no encontrado");
      if (res.type === "audio") {
        if (t.kind !== "character") throw new Error("Un audio solo puede ser la voz de un personaje");
        // The existing manual promotion may also build a voice video with
        // ffmpeg. It is deliberately not run by a preview; the clip is attached
        // now and the normal preparation flow can build the video later.
        t.voice = {
          provider: t.voice?.provider ?? "upload",
          design: t.voice?.design ?? "",
          sample: t.voice?.sample ?? "",
          ...t.voice,
          clipMediaId: res.mediaId,
        };
      } else if (res.type === "image") {
        const role = r.role && REF_ROLES_BY_KIND[t.kind].includes(r.role) ? r.role : DEFAULT_ROLE[t.kind];
        t.refs = [{ role, mediaId: res.mediaId, view: role === "reverse" ? "reverse" : role === "plate" ? "master" : undefined }, ...t.refs.filter((x) => x.role !== role)];
      } else {
        throw new Error("Solo una imagen o un audio pueden incorporarse a un asset");
      }
      t.updatedAt = now();
      p.resources = p.resources.filter((x) => x.id !== r.id);
      if (!p.assetIds.includes(t.id)) p.assetIds.push(t.id);
      changed = `asset «${t.name}»`;
      break;
    }
    case "update_bible": {
      const patch = z
        .object({
          logline: z.string(),
          look: z.string(),
          light: z.string(),
          lightStates: z.array(z.object({ name: z.string().min(1), light: z.string(), transition: z.boolean().optional() })),
          geography: z.string(),
          rules: z.array(z.string()),
          forbidden: z.array(z.string()),
        })
        .partial()
        .parse(args);
      Object.assign(p.bible, patch);
      changed = "biblia";
      break;
    }
    case "create_asset": {
      const a = z
        .object({
          kind: z.enum(["character", "location", "prop", "style"]),
          name: z.string(),
          slug: z.string().optional(),
          handle: z.string(),
          description: z.string(),
          locks: z.array(z.string()).optional(),
          scale: z.string().optional(),
        })
        .parse(args);
      const asset = newAsset({ ...a, kind: a.kind as AssetKind, locks: a.locks ?? [] });
      lib.assets.push(asset);
      if (!p.assetIds.includes(asset.id)) p.assetIds.push(asset.id);
      changed = `asset «${asset.name}»`;
      break;
    }
    case "update_asset": {
      const a = z
        .object({
          id: z.string(),
          name: z.string(),
          handle: z.string(),
          description: z.string(),
          locks: z.array(z.string()),
          scale: z.string(),
          dentalReference: z.enum(["closed", "slightly-parted"]),
        })
        .partial()
        .required({ id: true })
        .parse(args);
      const t = lib.assets.find((x) => x.id === a.id);
      if (!t) throw new Error("asset no encontrado");
      Object.assign(t, a, { updatedAt: now() });
      changed = "asset";
      break;
    }
    case "set_voice": {
      const v = z.object({ id: z.string(), design: z.string(), sample: z.string(), voiceId: z.string().optional() }).parse(args);
      const t = lib.assets.find((x) => x.id === v.id);
      if (!t || t.kind !== "character") throw new Error("solo los personajes tienen voz");
      t.voice = { provider: t.voice?.provider ?? "elevenlabs", ...t.voice, design: v.design, sample: v.sample, voiceId: v.voiceId ?? t.voice?.voiceId };
      t.updatedAt = now();
      changed = "voz";
      break;
    }
    case "add_shot": {
      const input = ShotInput.parse(args);
      const after = typeof args.afterShotId === "string" ? args.afterShotId : undefined;
      const shot = newShot(input as never);
      const i = after ? p.shots.findIndex((s) => s.id === after) : -1;
      if (i >= 0) p.shots.splice(i + 1, 0, shot);
      else p.shots.push(shot);
      changed = `plano «${shot.title}»`;
      break;
    }
    case "update_shot": {
      const id = z.string().parse(args.id);
      const input = ShotInput.parse(args);
      const s = p.shots.find((x) => x.id === id);
      if (!s) throw new Error("plano no encontrado");
      Object.assign(s, input);
      syncCutsDuration(s as Shot);
      changed = "plano";
      break;
    }
    case "move_shot": {
      const { id, index } = z.object({ id: z.string(), index: z.number() }).parse(args);
      const from = p.shots.findIndex((s) => s.id === id);
      if (from < 0) throw new Error("plano no encontrado");
      const [s] = p.shots.splice(from, 1);
      p.shots.splice(Math.max(0, Math.min(index, p.shots.length)), 0, s);
      changed = "orden de planos";
      break;
    }
    case "update_spatial_scene": {
      const input = SpatialSceneMutationInput.parse(args);
      const asset = lib.assets.find((x) => x.id === input.assetId);
      if (!asset) throw new Error("asset no encontrado");
      if (asset.kind !== "location") throw new Error("solo los lugares tienen plano espacial");
      const scenes = p.spatialScenes ?? [];
      const existing = scenes.find((scene) => scene.assetId === input.assetId);
      const { assetId, ...patch } = input;
      const anchors = patch.anchors?.map((anchor) => ({
        ...anchor,
        provenance: anchor.provenance ?? ("manual" as const),
        confidence: anchor.confidence ?? ("unverified" as const),
        source: anchor.source ?? "assistant",
      }));
      const next = normalizeSpatialScene(
        {
          schemaVersion: 2,
          assetId,
          anchors: [],
          geometry: [],
          lightingStates: [],
          subjects: [],
          cameras: [],
          ...(existing ?? {}),
          ...patch,
          ...(anchors ? { anchors } : {}),
          // Any content edit invalidates the old provider claim: this is now a manual/estimated edit.
          ...(existing || anchors || patch.geometry || patch.subjects || patch.cameras || patch.lightingStates || patch.unobserved || patch.coordinateSystem
            ? { provider: { id: "assistant-manual", mode: "proxy" as const, generatedAt: now() } }
            : {}),
          updatedAt: now(),
        },
        lightingStatesFromBible(p.bible),
      );
      p.spatialScenes = existing ? scenes.map((scene) => (scene.assetId === assetId ? next : scene)) : [...scenes, next];
      changed = `plano espacial de «${asset.name}»`;
      break;
    }
    case "direct_motion":
      changed = directMotion(state, args);
      break;
    case "create_walkthrough_scene": {
      const brief = WalkthroughBriefInput.parse(args);
      applyWalkthrough(state, brief, { newId, newAsset, newShot, now: now() });
      changed = `escena 3D «${brief.title}»`;
      break;
    }
    default:
      throw new Error(`Herramienta desconocida: ${name}`);
  }

  // Saving normally fills deterministic slugs. Do the same in the preview so
  // the patch we store is exactly the state that will be read back.
  ensureProjectShape(p);
  ensureLibrarySlugs(lib);
  return { changed };
}

export function clonedWorkspace(state: WorkspaceState): WorkspaceState {
  return { project: structuredClone(state.project), library: structuredClone(state.library) };
}
