import { baseRef, type Asset, type Project } from "./types";

export const CHARACTER_ROLES = ["face", "outfit", "sheet"] as const;
export type PreparationRole = (typeof CHARACTER_ROLES)[number];

export function characterPlan(asset: Asset, project?: Project | null) {
  const hasSheet = !!baseRef(asset, "sheet");
  const steps = CHARACTER_ROLES.map((role) => ({
    role,
    ready: hasSheet || !!baseRef(asset, role),
    mediaId: baseRef(asset, role)?.mediaId,
  }));
  const speaks = asset.tags.includes("habla") || !!project?.shots.some((shot) =>
    shot.dialogue.some((line) => line.assetId === asset.id && line.line.trim()));
  return { steps, next: steps.find((step) => !step.ready)?.role, needsVoice: speaks && !asset.voice?.clipMediaId };
}
