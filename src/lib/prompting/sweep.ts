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

// A production bible may mix fixed landmarks and light with story or camera cues.
function staticDetails(text: string): string {
  return text.split(/(?<=[.!?])\s+/).filter(line =>
    !/\b(she|he|his|her|departs?|hurries|tracking shot|two[- ]shot|dolly|push in|pull back|orbit|travelling|ella|ellos|ellas|tren (?:parte|sale|arranca))\b/i.test(line)
  ).join(" ").trim();
}

export function compileSweep(asset: Asset, model: VideoModel, bible: Bible = EMPTY_BIBLE): SweepCompiled {
  const duration = sweepDuration(model);
  const plate = baseRef(asset, "plate")?.mediaId;
  const perSecond = Math.round(360 / duration);
  const place = asset.handle || "the location";
  const happy = model.skill === "happydirector";
  const geography = staticDetails(bible.geography);
  const light = staticDetails(lightFor(bible));
  const look = !plate && staticDetails(stripRosterFromLook(bible.look));
  const pivot = plate ? "the exact optical centre of the opening image" : `one fixed point in the middle of ${place}, lens at 160 cm`;

  const prompt = joinParas(
    `One continuous ${duration}-second shot, no cuts. PANNING ONLY. Pivot in place at ${pivot}. Pan right through one full 360° clockwise turn at constant speed — ${perSecond}° every second — from the first frame to the last. Face right at ${duration / 4} s, directly behind the opening view at ${duration / 2} s, left at ${3 * duration / 4} s, then match the opening composition exactly at ${duration} s. Keep the horizon level and focal length fixed. No tilt, no roll, no push, no pull, no orbit or zoom.`,
    happy ? NO_TEXT_SHORT : NO_TEXT_VIDEO,
    plate
      ? "FIRST FRAME: the attached image is the opening view, the master plate of this place. The first frame reproduces it exactly — same architecture, materials, colours and light direction — and every direction revealed by the turn belongs to that same place."
      : "FIRST FRAME: the master view of this place, as described below.",
    `THE PLACE: ${plate ? "the exact place in the attached opening view — keep its architecture, materials, colours and fixed landmarks unchanged; do not redesign or add to them." : sentence(asset.description)}${asset.scale ? ` Size: ${asset.scale.trim().replace(/\.?$/, ".")}` : ""}${asset.locks.length ? ` ${asset.locks.map(sentence).join(" ")}` : ""}`,
    geography && `GEOGRAPHY, fixed as the camera turns: ${sentence(geography)}`,
    "No people, animals or moving traffic enter the place. Any parked vehicle already in the opening plate stays exactly where it is throughout the turn. Only the camera rotates. Landmarks enter and leave the frame naturally as the lens turns past them. Keep each one unique and fixed in world space.",
    light && `LIGHT: ${sentence(light)} The light direction stays fixed in the world, so it swings across the frame as the camera turns.`,
    look && sentence(look),
    `AUDIO: only the room tone of the place. Nobody speaks. ${MUSIC_TAIL}`,
    happy &&
      `${IF_ANY}\n- A cut, a zoom or a camera that moves off its fixed point.\n- A person, an animal, moving traffic or a new vehicle appears.\n- The turn stops short of 360° or does not land back on the opening view.\n- Any text, letters or logos anywhere.`,
  );

  const issues = lintPrompt({ prompt, kind: "video", skill: model.skill, names: [asset.name], refCount: plate ? 1 : 0, videoModel: model, duration });
  const pan = issues.find(issue => issue.rule === "safe-camera");
  if (pan) {
    pan.message = "El giro revela zonas fuera de la plancha. Comprueba los hitos en cada ángulo y que el final coincide con el inicio. La velocidad puede variar.";
    pan.source = "Biblia §9 · barrido 360° y prueba HANAMI";
  }
  if (!plate)
    issues.unshift({
      rule: "sweep-needs-plate",
      severity: "warning",
      message: "Sin plancha el barrido parte de cero y no coincidirá con los planos ya hechos. Genera o sube antes la plancha principal.",
      source: "biblia §3 y §9",
    });
  return { prompt, duration, startFrame: plate, skill: model.skill, issues };
}
