import type { Asset, Project, Shot } from "@/lib/domain/types";
import { DEFAULT_SETTINGS } from "@/lib/domain/types";

const t = "2026-12-18T00:00:00.000Z";
const base = { tags: [], createdAt: t, updatedAt: t };

export const elena: Asset = {
  ...base,
  id: "a_elena",
  kind: "character",
  name: "Elena",
  slug: "elena",
  handle: "the woman in the garnet coat",
  description: "A woman with dark hair in a low bun and a long garnet wool coat.",
  locks: ["The coat stays buttoned"],
  refs: [{ role: "sheet", mediaId: "m_sheet" }],
};
export const tomas: Asset = {
  ...base,
  id: "a_tomas",
  kind: "character",
  name: "Tomás",
  slug: "tomas",
  handle: "the man in the grey overcoat",
  description: "A tall man with short brown hair in a grey overcoat.",
  locks: [],
  refs: [{ role: "face", mediaId: "m_tface" }, { role: "outfit", mediaId: "m_toutfit" }],
};
export const anden: Asset = {
  ...base,
  id: "a_anden",
  kind: "location",
  name: "Andén",
  slug: "anden",
  handle: "the station platform",
  description: "A 1940s stone station platform with an iron canopy.",
  locks: [],
  refs: [{ role: "plate", mediaId: "m_plate" }, { role: "reverse", mediaId: "m_reverse" }],
};
export const maleta: Asset = {
  ...base,
  id: "a_maleta",
  kind: "prop",
  name: "Maleta",
  slug: "maleta",
  handle: "the brown leather suitcase",
  description: "One brown leather suitcase with a single strap.",
  scale: "knee-high, 60 cm wide",
  locks: [],
  refs: [{ role: "object", mediaId: "m_maleta" }],
};

export const ASSETS = [elena, tomas, anden, maleta];

export function shot(partial: Partial<Shot> = {}): Shot {
  return {
    id: "s1",
    slug: "elena-espera",
    title: "Elena espera",
    size: "PM",
    description: "Elena espera bajo el reloj.",
    action: "She stands still under the clock, glancing at the train doors.",
    camera: "Locked-off at eye level, 4 m away",
    lens: "47° (50mm)",
    duration: 5,
    assetIds: ["a_elena", "a_anden", "a_maleta"],
    view: "master",
    propStates: { a_maleta: "standing upright on the stone between her and the platform edge", a_tomas: "inside the train, unseen" },
    dialogue: [],
    notes: "",
    keyframeVersions: [],
    videoVersions: [],
    approved: true,
    keyframe: { id: "g1", kind: "image", provider: "mock", model: "m", prompt: "", refs: [], params: {}, status: "done", mediaId: "m_kf", createdAt: t },
    ...partial,
  };
}

export function project(shots: Shot[] = [shot()]): Project {
  return {
    id: "p1",
    name: "EL ANDÉN",
    script: "",
    bible: {
      logline: "A farewell on a station platform.",
      look: "",
      light: "Late-afternoon winter sun from frame-left, low and warm.",
      geography: "The clock hangs at 0 m; the train door is 12 m down the platform toward the locomotive.",
      rules: ["Exactly one suitcase exists"],
      forbidden: ["a second suitcase appears"],
    },
    assetIds: ASSETS.map((a) => a.id),
    shots,
    resources: [],
    settings: { ...DEFAULT_SETTINGS, imageModel: "google/nano-banana-pro" },
    createdAt: t,
    updatedAt: t,
  };
}
