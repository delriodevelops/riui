import type { Asset, Bible } from "@/lib/domain/types";
import { stripRosterFromLook } from "./bible";
import { lightFor } from "./light";
import { baseRef, EMPTY_BIBLE } from "@/lib/domain/types";
import type { VideoModel } from "@/lib/providers/catalog";
import { IF_ANY, MUSIC_TAIL, NO_TEXT_SHORT, NO_TEXT_VIDEO } from "./blocks";
import { joinParas, sentence } from "./context";
import { lintPrompt, type Issue } from "./lint";

/**
 * The 360° sweep of a location (production bible §9): one continuous pan
 * around the empty place, starting on its master plate. Text alone does not
 * hold spatial relations; one clip of one space does. Angle plates for any
 * axis are then taken from its frames (src/lib/generation/sweep.ts), so every
 * shot, whatever its direction, sees the same canal, the same trees, the same
 * gate.
 *
 * A pan is the risky move in the bible (it reveals unseen areas and the model
 * invents them). Here that is the point: it invents them once, in one clip,
 * and the invention becomes the reference for every shot.
 */

/** Always 5 s (user decision): short enough to stay cheap and keep the place from drifting. */
export const SWEEP_SECONDS = 5;

/** Compass angles taken from the sweep, clockwise from the master view. */
export const SWEEP_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];

export interface SweepCompiled {
  prompt: string;
  duration: number;
  /** Media id of the master plate used as the first frame. */
  startFrame?: string;
  skill: VideoModel["skill"];
  issues: Issue[];
}

/** Clip length within what the model accepts. */
export function sweepDuration(model: Pick<VideoModel, "minDuration" | "maxDuration">): number {
  return Math.min(Math.max(SWEEP_SECONDS, model.minDuration), model.maxDuration);
}

/** Second of the clip that faces a given angle (constant-speed pan). */
export const secondForAngle = (angle: number, duration: number) => +(((angle % 360) / 360) * duration).toFixed(2);

export function compileSweep(asset: Asset, model: VideoModel, bible: Bible = EMPTY_BIBLE): SweepCompiled {
  const duration = sweepDuration(model);
  const plate = baseRef(asset, "plate")?.mediaId;
  const perSecond = Math.round(360 / duration);
  const place = asset.handle || "the location";
  const happy = model.skill === "happydirector";

  const prompt = joinParas(
    `One continuous ${duration}-second shot, no cuts. The camera stands still at one fixed point in the middle of ${place}, lens at 160 cm, horizon level, and pans one full 360° turn clockwise at a perfectly constant speed — ${perSecond}° every second — from the opening view all the way round until it lands exactly back on the opening view at ${duration} s. No zoom, no tilt, no dolly, no handheld shake; only the pan.`,
    happy ? NO_TEXT_SHORT : NO_TEXT_VIDEO,
    plate
      ? "FIRST FRAME: the attached image is the opening view, the master plate of this place. The first frame reproduces it exactly — same architecture, materials, colours and light direction — and every direction revealed by the turn belongs to that same place."
      : "FIRST FRAME: the master view of this place, as described below.",
    `THE PLACE: ${plate ? "the exact place in the attached opening view — keep its architecture, materials, colours and fixed landmarks unchanged; do not redesign or add to them." : sentence(asset.description)}${asset.scale ? ` Size: ${asset.scale.trim().replace(/\.?$/, ".")}` : ""}${asset.locks.length ? ` ${asset.locks.map(sentence).join(" ")}` : ""}`,
    bible.geography && `GEOGRAPHY, fixed as the camera turns: ${sentence(bible.geography)}`,
    "No people, animals or moving traffic enter the place. Any parked vehicle already in the opening plate stays exactly where it is throughout the turn. Only what the air moves may move — leaves, petals, water — slowly. Every object keeps its place; nothing appears or disappears during the turn.",
    lightFor(bible) && `LIGHT: ${sentence(lightFor(bible))} The light direction stays fixed in the world, so it swings across the frame as the camera turns.`,
    stripRosterFromLook(bible.look) && sentence(stripRosterFromLook(bible.look)),
    `AUDIO: only the room tone of the place. Nobody speaks. ${MUSIC_TAIL}`,
    happy &&
      `${IF_ANY}\n- A cut, a zoom or a camera that moves off its fixed point.\n- A person, an animal, moving traffic or a new vehicle appears.\n- The turn stops short of 360° or does not land back on the opening view.\n- Any text, letters or logos anywhere.`,
  );

  const issues = lintPrompt({ prompt, kind: "video", skill: model.skill, names: [asset.name], refCount: plate ? 1 : 0, videoModel: model, duration });
  if (!plate)
    issues.unshift({
      rule: "sweep-needs-plate",
      severity: "warning",
      message: "Sin plancha el barrido parte de cero y no coincidirá con los planos ya hechos. Genera o sube antes la plancha principal.",
      source: "biblia §3 y §9",
    });
  return { prompt, duration, startFrame: plate, skill: model.skill, issues };
}
