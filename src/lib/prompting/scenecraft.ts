import type { Asset, Bible, Shot } from "@/lib/domain/types";
import { lightFor } from "./light";
import { COMPOSITION, DEFAULT_FINISH, NO_TEXT_IMAGE } from "./blocks";
import {
  absentCharacters,
  assetLine,
  byKind,
  joinParas,
  sentence,
  shotRefs,
  sizeEn,
  type PromptContext,
  type RefSlot,
} from "./context";

/**
 * scenecraft-v1 compiler: shot keyframes, location plates and prop plates.
 * Five-paragraph prose: scene & framing · overlay line · what each reference
 * gives · light & geography · finish (skills/scenecraft-v1/SKILL.md).
 */

function referenceParagraph(refs: RefSlot[]): string {
  if (!refs.length) return "";
  const lines = refs.map((r, i) => `Image ${i + 1}: ${r.scope}.`);
  return `The attached references, in this exact order: ${lines.join(" ")}`;
}

function peopleParagraph(ctx: PromptContext): string {
  const chars = byKind(ctx, "character");
  const absent = absentCharacters(ctx);
  const props = byKind(ctx, "prop");
  const out: string[] = [];
  for (const c of chars) out.push(assetLine(c));
  for (const p of props) out.push(assetLine(p, ctx.shot.propStates[p.id]));
  if (chars.length === 0) out.push("No people anywhere in the frame.");
  else out.push(`Exactly ${chars.length === 1 ? "one person is" : `${chars.length} people are`} in the frame. Nobody else anywhere.`);
  for (const a of absent) {
    const where = ctx.shot.propStates[a.id];
    out.push(`${capitalize(a.handle || "the other character")} is not visible in this shot${where ? `: ${where.replace(/\.$/, "")}` : ""}.`);
  }
  return out.join(" ");
}

/** A still has no sound: rules about audio or music are noise in an image prompt. */
const SOUND_RULE = /\b(audio|music|sound|diegetic|voice)/i;

function lightParagraph(bible: Bible, shot?: Shot, still = false): string {
  const light = lightFor(bible, shot);
  const rules = still ? bible.rules.filter((r) => !SOUND_RULE.test(r)) : bible.rules;
  return joinParas(
    light && sentence(light),
    bible.geography && `The place is fixed and identical in every shot: ${sentence(bible.geography)}`,
    rules.length > 0 && rules.map(sentence).join(" "),
  ).replace(/\n\n/g, " ");
}

export function compileKeyframe(ctx: PromptContext): { prompt: string; refs: RefSlot[] } {
  const { shot, project } = ctx;
  const refs = shotRefs(ctx);

  if (shot.editOf && ctx.editBaseMediaId) {
    // Target / Change / Protected: the edit keeps the place identical to the pixel.
    const prompt = joinParas(
      `Edit the first attached image. TARGET: the frame of a ${sizeEn(shot)} — ${sentence(shot.action || shot.description)}`,
      `CHANGE: ${sentence(shot.notes || shot.action || "apply the action described above")} ${shot.camera ? `Camera: ${sentence(shot.camera)}` : ""}`.trim(),
      `PROTECTED: everything else stays exactly as in the first attached image — the location, its architecture and every object's position, the light direction, temperature and time of day, the colour grade and grain, every person's identity and wardrobe. Nothing is added or removed beyond the change.`,
      referenceParagraph(refs.slice(1)),
      peopleParagraph(ctx),
      NO_TEXT_IMAGE,
    );
    return { prompt, refs };
  }

  // HANAMI: with the camera at the end of a long action, the model ignored it (a "tracking from
  // behind" shot came out frontal, a high angle came out at eye level). The camera goes first.
  const camera = [
    `A cinematic still photograph, ${sizeEn(shot)}.`,
    shot.camera && `CAMERA: ${sentence(shot.camera)}`,
    shot.lens && `Lens: ${sentence(shot.lens)}`,
  ]
    .filter(Boolean)
    .join(" ");

  // The action is written for the video, with timed beats; a still can show only one instant: the first.
  const timed = /\b\d+(?:\.\d+)?\s*s\b/.test(shot.action);
  const people = byKind(ctx, "character").length;
  const prompt = joinParas(
    camera,
    people >= 2 && COMPOSITION,
    `IN THE FRAME: ${sentence(shot.action || shot.description)}`,
    timed &&
      "THE MOMENT: this still is the opening frame of the shot, at 0 s. Everyone is in their starting position and starting pose, already alive, caught mid-breath; none of the timed beats above has happened yet. Exactly one instant is shown.",
    NO_TEXT_IMAGE,
    joinParas(referenceParagraph(refs), peopleParagraph(ctx)).replace(/\n\n/g, " "),
    lightParagraph(project.bible, shot, true),
    shot.notes && sentence(shot.notes),
    project.bible.look ? sentence(project.bible.look) : DEFAULT_FINISH,
  );
  return { prompt, refs };
}

/** Plate A: the empty location, master view (scenecraft). */
export function compileLocationPlate(asset: Asset, bible: Bible, view: "master" | "reverse" = "master"): string {
  return joinParas(
    view === "master"
      ? `A cinematic still photograph of ${asset.handle || "the location"}, empty, establishing the master view: ${sentence(asset.description)}`
      : `A cinematic still photograph of the same location as the attached plate, the reverse angle: the camera now looks back toward where the attached view was shot from, so left and right swap. The place, as seen from the master view: ${sentence(asset.description)}`,
    // HANAMI: the description and locks are written from the master view; unless the mirror is spelled out, the model repaints the master.
    view === "reverse" &&
      "REVERSE VIEW — CRITICAL: mirror the description above. Everything it puts on the left is now on the right of the frame, and everything on the right is now on the left. Whatever it places at the far end is now behind the camera, out of frame and never visible; the far end of this view is the end the master view was shot from.",
    view === "reverse" && bible.geography && `The map, with its reverse view: ${sentence(bible.geography)}`,
    NO_TEXT_IMAGE,
    asset.locks.length > 0 && `${view === "reverse" ? "Facts written for the master view (mirror them): " : ""}${asset.locks.map(sentence).join(" ")}`,
    "No people anywhere, no luggage, nothing left behind.",
    lightFor(bible) && sentence(lightFor(bible)),
    bible.look ? sentence(bible.look) : DEFAULT_FINISH,
  );
}

/** A prop on flat grey: design only, size stated in text. */
export function compilePropPlate(asset: Asset): string {
  return joinParas(
    `A product-reference photograph of one object, shown twice side by side: a straight front view and a three-quarter view. The object: ${sentence(asset.description)}`,
    asset.scale && `Real size: ${sentence(asset.scale)}`,
    asset.locks.length > 0 && asset.locks.map(sentence).join(" "),
    "Plain flat seamless 18% neutral grey background, evenly lit, no floor line, no cast shadows, no baked-in lighting.",
    NO_TEXT_IMAGE,
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
