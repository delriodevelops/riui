import type { Asset, Project, RefRole } from "@/lib/domain/types";
import { IMAGE_MODELS, VIDEO_MODELS, imageModel, videoModel, type ImageModel, type VideoModel } from "@/lib/providers/catalog";
import { buildContext, recommendShotImage } from "@/lib/prompting";
import { sweepDuration } from "@/lib/prompting/sweep";

/**
 * What is left to generate in a project and what it would cost, worked out
 * from the data alone (no provider call), then set against what is left in
 * each account: what fits, in production order, and what would make the rest
 * fit. Pure: balances come in from the caller.
 */

export type EstimateGroup = "refs" | "sweep" | "keyframes" | "videos" | "voices";

/** One unit of work, in the order the production bible recommends. */
export interface EstimateUnit {
  group: EstimateGroup;
  label: string;
  provider: string;
  model: string;
  /** USD from the catalogue; null when the model has no published price. */
  usd: number | null;
  /** Voice providers bill in credits (≈ one per character). */
  credits?: number;
  assetId?: string;
  shotId?: string;
  seconds?: number;
}

export interface EstimateLine {
  group: EstimateGroup;
  label: string;
  count: number;
  detail: string;
  provider: string;
  model: string;
  usd: number | null;
  /** Units in this line with no published price. */
  unpriced: number;
  credits?: number;
}

export interface Balance {
  provider: string;
  label: string;
  unit: "usd" | "credits";
  /** null: unknown (no balance API and none entered in Ajustes). */
  remaining: number | null;
  limit?: number;
  resetsAt?: string;
  /** live: read from the provider; manual: entered in Ajustes minus what RIUI spent since. */
  source: "live" | "manual" | "none";
  spent?: number;
  note?: string;
}

export interface ProviderPlan {
  provider: string;
  label: string;
  unit: "usd" | "credits";
  need: number;
  unpriced: number;
  remaining: number | null;
  fits: boolean | null;
  /** In production order: what the balance covers, then what is left out. */
  covers: string;
  missing: string;
  /** Concrete changes that would make it fit (or cost less). */
  suggestions: string[];
}

export interface ProjectEstimate {
  units: EstimateUnit[];
  lines: EstimateLine[];
  totals: { usd: number; unpriced: number; credits: number };
  plans: ProviderPlan[];
}

const GROUP_LABEL: Record<EstimateGroup, string> = {
  refs: "Referencias (caras, vestuario, hojas, planchas, objetos)",
  sweep: "Barridos 360° de los lugares",
  keyframes: "Fotogramas de los planos",
  videos: "Vídeos de los planos",
  voices: "Voces y frases",
};

const ROLE_LABEL: Partial<Record<RefRole, string>> = { face: "cara", outfit: "vestuario", sheet: "hoja", plate: "plancha", object: "objeto" };

const has = (a: Asset, role: RefRole) => a.refs.some((r) => r.role === role);
const round = (n: number) => Math.round(n * 10000) / 10000;

/** The refs still missing for an asset, in castkit / scenecraft order. */
function missingRefs(a: Asset): RefRole[] {
  if (a.kind === "character") {
    const out: RefRole[] = [];
    if (!has(a, "sheet")) {
      if (!has(a, "face")) out.push("face");
      if (!has(a, "outfit")) out.push("outfit");
      out.push("sheet");
    }
    return out;
  }
  if (a.kind === "location") return has(a, "plate") ? [] : ["plate"];
  if (a.kind === "prop") return has(a, "object") ? [] : ["object"];
  return [];
}

export interface EstimateOptions {
  /** Voice provider that would read the lines ("elevenlabs", "krea" or null when none is configured). */
  voiceProvider?: string | null;
}

export function estimateProject(project: Project, assets: Record<string, Asset>, opts: EstimateOptions = {}): Omit<ProjectEstimate, "plans"> {
  const im = imageModel(project.settings.imageModel) ?? IMAGE_MODELS[0];
  const vm = videoModel(project.settings.videoModel) ?? VIDEO_MODELS[0];
  const used = project.assetIds.map((id) => assets[id]).filter((a): a is Asset => !!a);
  const units: EstimateUnit[] = [];
  const image = (group: EstimateGroup, label: string, extra: Partial<EstimateUnit> = {}) => units.push({ group, label, provider: im.provider, model: im.id, usd: im.price, ...extra });
  const video = (group: EstimateGroup, label: string, seconds: number, extra: Partial<EstimateUnit> = {}) =>
    units.push({ group, label, provider: vm.provider, model: vm.id, usd: vm.pricePerSecond === null ? null : round(vm.pricePerSecond * seconds), seconds, ...extra });

  for (const a of used) for (const role of missingRefs(a)) image("refs", `${a.name}: ${ROLE_LABEL[role] ?? role}`, { assetId: a.id });

  // A sweep pays off when a place is seen from more than one axis.
  for (const a of used.filter((x) => x.kind === "location" && !has(x, "sweep"))) {
    const shots = project.shots.filter((s) => s.assetIds.includes(a.id));
    if (shots.length >= 3 || shots.some((s) => s.view && s.view !== "master")) video("sweep", `${a.name}: barrido 360°`, sweepDuration(vm), { assetId: a.id });
  }

  project.shots.forEach((s, i) => {
    const n = String(i + 1).padStart(2, "0");
    if (s.fromKeyframe !== false && !s.chainFromPrevious && s.keyframe?.status !== "done") {
      const { model } = recommendShotImage(buildContext(project, assets, s), "keyframe");
      image("keyframes", "Plano " + n + ": fotograma", { shotId: s.id, provider: model.provider, model: model.id, usd: model.price });
    }
  });
  project.shots.forEach((s, i) => {
    const n = String(i + 1).padStart(2, "0");
    if (s.video?.status !== "done") video("videos", `Plano ${n}: vídeo`, s.duration, { shotId: s.id });
  });

  const vp = opts.voiceProvider ?? null;
  const speech = (label: string, text: string, extra: Partial<EstimateUnit>) =>
    units.push({ group: "voices", label, provider: vp ?? "voz", model: "voice", usd: null, credits: vp === "elevenlabs" ? text.length : undefined, ...extra });
  const speakers = new Set(project.shots.flatMap((s) => s.dialogue.map((d) => d.assetId)));
  for (const a of used.filter((x) => x.kind === "character" && (speakers.has(x.id) || x.tags.includes("habla")) && !x.voice?.clipMediaId))
    speech(`${a.name}: voz de referencia`, a.voice?.sample || "x".repeat(180), { assetId: a.id });
  project.shots.forEach((s, i) =>
    s.dialogue.forEach((d) => {
      if (d.line.trim() && !d.audioMediaId) speech(`Plano ${String(i + 1).padStart(2, "0")}: frase de ${assets[d.assetId]?.name ?? "?"}`, d.line, { shotId: s.id });
    }),
  );

  const lines: EstimateLine[] = [];
  for (const group of Object.keys(GROUP_LABEL) as EstimateGroup[]) {
    const g = units.filter((u) => u.group === group);
    if (!g.length) continue;
    const seconds = g.reduce((t, u) => t + (u.seconds ?? 0), 0);
    const credits = g.reduce((t, u) => t + (u.credits ?? 0), 0);
    const unpriced = g.filter((u) => u.usd === null && u.credits === undefined).length;
    lines.push({
      group,
      label: GROUP_LABEL[group],
      count: g.length,
      detail: seconds ? `${g.length} ${group === "sweep" ? "barrido" : "vídeo"}${g.length === 1 ? "" : "s"} · ${seconds} s` : group === "voices" ? `${g.reduce((t, u) => t + (u.credits ?? 0), 0) || "?"} caracteres` : `${g.length} imágenes`,
      provider: g[0].provider,
      model: g[0].model,
      usd: g.some((u) => u.usd !== null) ? round(g.reduce((t, u) => t + (u.usd ?? 0), 0)) : null,
      unpriced,
      credits: credits || undefined,
    });
  }
  return {
    units,
    lines,
    totals: {
      usd: round(units.reduce((t, u) => t + (u.usd ?? 0), 0)),
      unpriced: units.filter((u) => u.usd === null && u.credits === undefined).length,
      credits: units.reduce((t, u) => t + (u.credits ?? 0), 0),
    },
  };
}

/** Group consecutive labels of the same group into one readable phrase. */
function describe(units: EstimateUnit[]): string {
  if (!units.length) return "nada";
  const parts: string[] = [];
  for (const group of Object.keys(GROUP_LABEL) as EstimateGroup[]) {
    const g = units.filter((u) => u.group === group);
    if (!g.length) continue;
    if (group === "refs") parts.push(`${g.length} referencia${g.length === 1 ? "" : "s"}`);
    else if (group === "sweep") parts.push(`${g.length} barrido${g.length === 1 ? "" : "s"}`);
    else if (group === "voices") parts.push(`${g.length} audio${g.length === 1 ? "" : "s"} de voz`);
    else {
      const nums = g.map((u) => u.label.match(/Plano (\d+)/)?.[1] ?? "?");
      const what = group === "keyframes" ? "fotograma" : "vídeo";
      parts.push(`${g.length === 1 ? `el ${what}` : `los ${what}s`} de ${nums.length === 1 ? "el plano" : "los planos"} ${nums.length > 2 ? `${nums[0]}–${nums[nums.length - 1]}` : nums.join(" y ")}`);
    }
  }
  return parts.join(", ");
}

const PROVIDER_LABEL: Record<string, string> = { krea: "Krea", elevenlabs: "ElevenLabs", mock: "Simulado" };

/** Set the estimate against each account: what fits in production order, and what would make the rest fit. */
export function planBudget(est: Omit<ProjectEstimate, "plans">, balances: Balance[], project: Project): ProviderPlan[] {
  const providers = [...new Set(est.units.map((u) => u.provider))].filter((p) => p !== "mock");
  return providers.map((provider) => {
    const mine = est.units.filter((u) => u.provider === provider);
    const bal = balances.find((b) => b.provider === provider);
    const unit: "usd" | "credits" = bal?.unit ?? (mine.some((u) => u.credits !== undefined) ? "credits" : "usd");
    const cost = (u: EstimateUnit) => (unit === "credits" ? u.credits ?? 0 : u.usd ?? 0);
    const need = round(mine.reduce((t, u) => t + cost(u), 0));
    const unpriced = mine.filter((u) => (unit === "credits" ? u.credits === undefined : u.usd === null)).length;
    const remaining = bal?.remaining ?? null;
    const suggestions: string[] = [];

    let fits: boolean | null = null;
    let covered: EstimateUnit[] = mine;
    let left: EstimateUnit[] = [];
    if (remaining !== null) {
      let acc = 0;
      const idx = mine.findIndex((u) => (acc += cost(u)) > remaining + 1e-9);
      if (idx >= 0) {
        covered = mine.slice(0, idx);
        left = mine.slice(idx);
      }
      fits = idx < 0 && unpriced === 0 ? true : idx >= 0 ? false : null;
    }

    if (unit === "usd") {
      const im = imageModel(project.settings.imageModel);
      const vm = videoModel(project.settings.videoModel);
      const images = mine.filter((u) => u.model === im?.id).length;
      const seconds = mine.filter((u) => u.model === vm?.id).reduce((t, u) => t + (u.seconds ?? 0), 0);
      const cheapestImage = IMAGE_MODELS.filter((m) => m.provider === provider && m.price !== null && m.price > 0).sort((a, b) => a.price! - b.price!)[0] as ImageModel | undefined;
      const cheapestVideo = VIDEO_MODELS.filter((m) => m.provider === provider && m.pricePerSecond !== null && m.pricePerSecond > 0).sort((a, b) => a.pricePerSecond! - b.pricePerSecond!)[0] as VideoModel | undefined;
      if (im && im.price === null && images && cheapestImage)
        suggestions.push(`${im.label} no tiene precio publicado. Con ${cheapestImage.label} las ${images} imágenes costarían ~$${round(images * cheapestImage.price!)}.`);
      if (vm && cheapestVideo && cheapestVideo.id !== vm.id && seconds && (vm.pricePerSecond === null || cheapestVideo.pricePerSecond! < vm.pricePerSecond))
        suggestions.push(`Con ${cheapestVideo.label} los ${seconds} s de vídeo costarían ~$${round(seconds * cheapestVideo.pricePerSecond!)}.`);
      if (fits === false) {
        const videos = left.filter((u) => u.group === "videos");
        if (videos.length) suggestions.push(`Anima primero los planos clave: cada segundo de vídeo cuesta ~$${vm?.pricePerSecond ?? "?"}. Lo que no se anime se monta con el fotograma fijo.`);
        if (left.some((u) => u.group === "sweep")) suggestions.push("El barrido 360° es opcional: sin él, el contraplano se hace editando la plancha (una imagen).");
      }
      if (remaining === null && provider === "krea") suggestions.push("Krea no da el saldo por API: escríbelo en Ajustes y RIUI le irá restando lo que genere.");
    } else if (fits === false) {
      suggestions.push("Acorta las frases de muestra o lee solo las frases que se oyen en el montaje.");
    }

    return {
      provider,
      label: bal?.label ?? PROVIDER_LABEL[provider] ?? provider,
      unit,
      need,
      unpriced,
      remaining,
      fits,
      covers: remaining === null ? "" : describe(covered),
      missing: remaining === null || !left.length ? "" : describe(left),
      suggestions,
    };
  });
}
