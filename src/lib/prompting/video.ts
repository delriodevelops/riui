import { setLayout, setMotion } from "./set-layout";
import { setObjects } from "@/lib/domain/set-objects";
import { emptyPlaceLayout } from "@/lib/domain/directions";
import { voiceSheetScope } from "./voicesheet";
import { spatialPromptLine } from "@/lib/domain/spatial-scene";
import { SPATIAL_GUIDE_BLOCK } from "@/lib/domain/spatial-guidance";
import { performanceLines } from "./performance";
import { endFrameOf, startFrameOf } from "@/lib/domain/types";
import type { Asset } from "@/lib/domain/types";
import { lightFor, lightIsFixed, lightStateOf } from "./light";
import { resolveLocationView } from "@/lib/domain/spatial";
import type { VideoModel } from "@/lib/providers/catalog";
import {
  ATMOSPHERE,
  CAUSALITY,
  ENSEMBLE,
  EYELINES,
  SCREEN_POSITIONS,
  SCRIPT_RULE,
  IF_ANY,
  MUSIC_TAIL,
  NO_TEXT_SHORT,
  NO_TEXT_VIDEO,
  PHYSICS,
  SKIN_TAIL,
  STYLE_PREFIX,
} from "./blocks";
import { SHOT_SIZES } from "@/lib/domain/types";
import { scopeBibleToShot } from "./bible";
import { clockRules } from "./clocks";
import { absentCharacters, assetLine, byKind, castStateLines, fitImageRefs, hairstyleLock, joinParas, sentence, shotAssets, shotRefs, sizeEn, type PromptContext, type RefSlot } from "./context";

/**
 * Video compilers, one per skill. Every shot is animated from its approved
 * keyframe (the start frame), so the prompt describes motion and what must
 * hold; the place is already fixed in the image (PRODUCTION_BIBLE §2).
 * Identity references (character sheets, props) are attached as @image1… in
 * the order of videoRefs().
 */

export function videoRefs(ctx: PromptContext, model: VideoModel): RefSlot[] {
  const start = hasStart(ctx);
  const prepared = !start && setObjects(ctx).length ? ctx.setMediaId : undefined;
  const candidates = shotRefs({ ...ctx, editBaseMediaId: undefined, setMediaId: prepared })
    .filter((r) => !start || (r.role !== "plate" && r.role !== "reverse"));
  return fitImageRefs(candidates, model.maxRefImages, ctx.referenceIssues);
}

/** Start frame: the shot's own keyframe, or the previous shot's final frame when it is chained. */
export const startFrameId = (ctx: PromptContext) =>
  ctx.shot.fromKeyframe === false ? undefined : ctx.chainStartFrame ?? startFrameOf(ctx.shot);

/** Law 6 is the recommended path, not a wall: a shot can be animated without its keyframe, from references and text. */
export const hasStart = (ctx: PromptContext) => !!startFrameId(ctx);

/** Final frame attached to this video take (the shot's end frame). */
export const hasEnd = (ctx: PromptContext) => !!endFrameOf(ctx.shot);

/** The place, when there is no start frame to hold it: the plate gives geography, never framing. */
const placeBlock = (ctx: PromptContext, refs: RefSlot[]) => {
  const prepared = refs.findIndex(r => r.role === "set");
  if (prepared >= 0) return "THE PLACE: @image" + (prepared + 1) + " is the prepared location at the opening. Preserve its occupied surfaces, use the specified camera, add the cast once and allow the scripted movement.";
  const plate = refs.findIndex((r) => r.role === "plate" || r.role === "reverse");
  const locationId = refs[plate]?.assetId;
  const location = locationId ? ctx.assets[locationId] : undefined;
  const view = location ? resolveLocationView(ctx.project, ctx.shot, location) : undefined;
  const bible = ctx.project.bible;
  const plateLight = view?.ref?.light ?? lightStateOf(bible);
  const relight = view?.ref?.mediaId === refs[plate]?.mediaId && plate >= 0
    && plateLight?.trim().toLowerCase() !== lightStateOf(bible, ctx.shot)?.trim().toLowerCase();
  return plate >= 0
    ? `THE PLACE — CRITICAL: @image${plate + 1} governs the location's architecture, fixed landmarks, their spatial relationships, materials${relight ? ". LIGHT OVERRIDE: apply the shot's LIGHT instructions to these same surfaces" : " and light"}. Reframe from the specified camera while maintaining this geography. Add the people and objects described at their stated positions; they occupy or obscure surfaces as appropriate. Resolve explicit conflicts with the written geography.`
    : `THE PLACE — CRITICAL: build the location from the written geography and preserve its layout, scale and light throughout.`;
};

/** Audio and video references for speech, in @audio / @video order. */
export interface SpeechRefs {
  audios: { mediaId: string; assetId: string }[];
  videos: { mediaId: string; assetId: string; sheet: boolean }[];
}

export function speechRefs(ctx: PromptContext, model: VideoModel): SpeechRefs {
  const audios: SpeechRefs["audios"] = [];
  const videos: SpeechRefs["videos"] = [];
  for (const d of ctx.shot.dialogue) {
    if (d.audioMediaId && audios.length < model.maxRefAudios) audios.push({ mediaId: d.audioMediaId, assetId: d.assetId });
  }
  for (const id of new Set(ctx.shot.dialogue.map((d) => d.assetId))) {
    // The generated speaking sheet, when there is one, replaces the black voice video.
    const voice = ctx.assets[id]?.voice;
    const v = voice?.sheetVideoMediaId ?? voice?.videoMediaId;
    if (v && ctx.project.settings.voiceSheets !== false && videos.length < model.maxRefVideos) videos.push({ mediaId: v, assetId: id, sheet: !!voice?.sheetVideoMediaId });
  }
  return { audios, videos };
}

/** The spoken part of a prompt. With no dialogue, nobody speaks. */
function speech(ctx: PromptContext, model: VideoModel, refs: RefSlot[]): { lines: string[]; silent: boolean } {
  if (!ctx.shot.dialogue.length) return { lines: [], silent: true };
  const sp = speechRefs(ctx, model);
  const lines = ctx.shot.dialogue.map((d) => {
    const a = ctx.assets[d.assetId];
    const who = tag(refs, d.assetId) ?? cap(a?.handle || "the speaker");
    const audioIdx = sp.audios.findIndex((x) => x.mediaId === d.audioMediaId);
    const videoIdx = sp.videos.findIndex((x) => x.assetId === d.assetId);
    const voice =
      audioIdx >= 0
        ? ` (@audio${audioIdx + 1})`
        : videoIdx >= 0
          ? ` The voice is the one in @video${videoIdx + 1}.`
          : a?.voice?.design
            ? ` Voice: ${a.voice.design.replace(/\.$/, "")}.`
            : "";
    return `${who} says${d.delivery ? `, ${d.delivery.replace(/\.$/, "")}` : ""}: "${d.line.trim()}"${voice}`;
  });
  const speakers = new Set(ctx.shot.dialogue.map((d) => d.assetId));
  const quiet = byKind(ctx, "character").filter((c) => !speakers.has(c.id));
  if (quiet.length) lines.push(`${quiet.map((c) => tag(refs, c.id) ?? cap(c.handle)).join(" and ")} ${quiet.length === 1 ? "keeps the mouth closed and says" : "keep their mouths closed and say"} nothing.`);
  // HANAMI: one line per sheet repeated the same scope three times and pushed the clip past the
  // ElevenLabs composer's 12,000 characters. The pairs go first, the scope once.
  const sheets = sp.videos
    .map((v, i) => ({ v: `@video${i + 1}`, who: v.sheet ? tag(refs, v.assetId) : null }))
    .filter((x): x is { v: string; who: string } => !!x.who);
  if (sheets.length === 1) lines.push(`${sheets[0].v} is ${voiceSheetScope(sheets[0].who)}.`);
  else if (sheets.length > 1)
    lines.push(`${sheets.map((x) => `${x.v} → ${x.who}`).join(", ")}: each video is ${voiceSheetScope("that image").replace("a video character reference", "the video character reference")}.`);
  lines.push(SCRIPT_RULE, EYELINES);
  if (ctx.shot.cuts && ctx.shot.cuts.length > 1) lines.push("Cut between spoken lines. Finish each word before the cut.");
  if (sp.audios.length) lines.push("Each line lip-syncs exactly to the @audio after it, which is that line in that person's voice.");
  if (sp.audios.length) lines.push("Every closed consonant lands as a complete, visible lip seal; the speaking mouth stays visible and readable, hands below the collarbone.");
  return { lines, silent: false };
}

const tag = (refs: RefSlot[], assetId: string) => {
  const i = refs.findIndex((r) => r.assetId === assetId);
  return i >= 0 ? `@image${i + 1}` : null;
};

/** What a reference governs, from its scope ("handle — governs…"). */
const governs = (refs: RefSlot[], assetId: string) => {
  const r = refs.find((x) => x.assetId === assetId);
  if (!r) return "";
  const part = r.scope.split(" — ").slice(1).join(" — ");
  return part ? ` This reference governs: ${part.replace(/\.$/, "")}.` : "";
};

/** Screen-side lock when two or more people share the frame. */
// HANAMI: in a multi-shot clip the camera changes side between cuts, so a frame-side lock would
// fight the découpage; the sides are anchored to the place instead.
const screenLock = (ctx: PromptContext) => {
  if (byKind(ctx, "character").length < 2) return "";
  const base = ctx.shot.cuts?.length
    ? "SCREEN POSITIONS: carry each character's last position in the location into the next cut. Change that position only through the action. Each camera angle determines screen sides from the same geography."
    : hasStart(ctx)
      ? SCREEN_POSITIONS
      : SCREEN_POSITIONS.replace("they hold in the start frame", "they take in the first frame");
  const order = sideRules(ctx);
  return order.length ? `${base} ${order.map(sentence).join(" ")}` : base;
};

/**
 * Bible rules about who stands on which side (left / right). They are the only thing that keeps the
 * order of the cast from one clip to the next.
 */
// HANAMI 07: shotcaller only took the bible rules that count things, so "raincoat by the canal, the
// man in the middle, the yukata by the stalls" never reached Seedance and the yukata changed sides.
export const isSideRule = (r: string) => /\b(left|right)\b/i.test(r) && !/^\s*(audio|sound|music)\b/i.test(r);
const sideRules = (ctx: PromptContext) => scopeBibleToShot(ctx.project.bible, ctx).rules.filter(isSideRule);

/** Bible rules about where a character's body or eyes are turned (not the left/right screen-order rules). */
export const isGazeRule = (r: string) =>
  !isSideRule(r) && !/^\s*(audio|sound|music)\b/i.test(r) &&
  /\b(?:gaze|eyes?\s+turned|never\s+turns?\s+to\s+face|turns?\s+to\s+face|faces?\s+(?:east|west|north|south|left|right|toward|away)|facing\s+(?:east|west|north|south|left|right|toward|away)|looks?\s+(?:east|west|north|south|at|toward|back)|looking\s+(?:east|west|north|south|at|toward|back))\b/i.test(r);
const gazeLock = (ctx: PromptContext) => {
  const rules = scopeBibleToShot(ctx.project.bible, ctx).rules.filter(isGazeRule);
  return rules.length ? `EYELINES — WHERE THEY LOOK: ${rules.map(sentence).join(" ")}` : false;
};

/** Where each person and prop ends up by the last frame: the next shot starts there. */
function endLine(ctx: PromptContext): string {
  const ends = ctx.shot.endStates ?? {};
  const items = shotAssets(ctx)
    .filter((a) => a.kind === "character" || a.kind === "prop")
    .filter((a) => ends[a.id]?.trim())
    .map((a) => `${cap(a.handle)}: ${ends[a.id].trim().replace(/\.$/, "")}.`);
  return items.length ? `WHERE EACH ONE ENDS — CRITICAL: by the last frame, ${items.join(" ")} They get there by moving through the place as the action says; nobody jumps.` : "";
}

const isStatic = (camera: string) => !camera || /\b(locked|static|fixed|tripod|fija|fijo)\b/i.test(camera);

// HANAMI: "on a tripod" put tripods in the frame. The camera is described by what the frame does.
function cameraText(camera: string): string {
  const c = camera.trim();
  return isStatic(c)
    ? `Locked-off camera${c ? ` — ${c.replace(/\.$/, "")}` : ""}: the frame stays completely still, no pan, no tilt, no push, no zoom, no shake. Only the people and the elements of the scene move.`
    : sentence(c);
}

const cameraLine = (ctx: PromptContext) => cameraText(ctx.shot.camera);

function motionLock(cut: import("@/lib/domain/types").Cut) {
  if (!cut.travel || !cut.mover?.trim()) return "";
  const direction = cut.travel === "right" ? "SCREEN LEFT TO SCREEN RIGHT" : "SCREEN RIGHT TO SCREEN LEFT";
  return `MOTION — CRITICAL: ${cut.mover.trim()} moves from ${direction} relative to ${cut.landmark?.trim() || "fixed landmarks in this view"}. Maintain this direction throughout the movement.`;
}

/** Timecodes of a multi-shot clip: [start, end] of every cut. */
export function cutTimes(cuts: { duration: number }[]): [number, number][] {
  let t = 0;
  return cuts.map((c) => [t, (t = Math.round((t + c.duration) * 10) / 10)] as [number, number]);
}

const fmt = (n: number) => n.toFixed(1);
const SIZE_EN = (id: string) => SHOT_SIZES.find((x) => x.id === id)?.en ?? "shot";

function stateLines(ctx: PromptContext): string[] {
  return byKind(ctx, "prop")
    .filter((p) => ctx.shot.propStates[p.id])
    .map((p) => `${cap(p.handle)}: ${ctx.shot.propStates[p.id].replace(/\.$/, "")}.`);
}

function absentLines(ctx: PromptContext): string[] {
  return absentCharacters(ctx).map((a) => `${cap(a.handle || "the other character")} is not in this shot${ctx.shot.propStates[a.id] ? ` (${ctx.shot.propStates[a.id].replace(/\.$/, "")})` : ""}.`);
}

/** Count and object rules of the bible that concern this shot. Sound rules are AUDIO's job, and a
 *  rule about a prop that is not in the shot only costs characters (HANAMI: the clips ran past the
 *  ElevenLabs composer's 12,000). */
function objectRules(ctx: PromptContext): string[] {
  const here = new Set(byKind(ctx, "prop").map((p) => p.id));
  const away = ctx.project.assetIds
    .map((id) => ctx.assets[id])
    .filter((a) => a?.kind === "prop" && !here.has(a.id) && a.handle)
    .map((a) => a.handle.trim().split(/\s+/).pop()!.toLowerCase());
  const absent = (t: string) => away.some((w) => new RegExp(`\\b${w}\\b`, "i").test(t));
  return scopeBibleToShot(ctx.project.bible, ctx).rules
    .filter((r) => /\b(one|single|exactly|only)\b/i.test(r) && !/^\s*(audio|sound|music)\b/i.test(r) && !isSideRule(r))
    .map((r) => (r.match(/[^.!?]+[.!?]*/g) ?? [r]).filter((x) => !absent(x)).join("").trim())
    .filter(Boolean);
}

// HANAMI: the closing tail repeated what STYLE_PREFIX already says (no CGI, no render look, no frame
// interpolation, no high-shutter crispness) and the Skin line said what the tail says. Each once.
const STYLE_ONCE = STYLE_PREFIX.split("\n\n").filter((p) => !p.startsWith("Skin:")).join("\n\n");
const TAIL_ONCE = `${SKIN_TAIL.split(" No CGI")[0]} No AI smoothness, no frozen posing, no stabilized glide, no dropped frames.`;

function sequenceTiming(shot: PromptContext["shot"]) {
  const d = shot.duration;
  const cuts = shot.cuts?.length ? shot.cuts : null;
  const times = cuts ? cutTimes(cuts) : [];
  const total = cuts ? times[times.length - 1][1] : d;
  const header = cuts
    ? `${cuts.length} shots. Total ${total} seconds — ${times.map(([a, b], i) => `shot ${i + 1} runs ${fmt(a)}–${fmt(b)}s`).join(", ")}. Hard cuts only, no transitions or dissolves. Real-time, no slow motion or speed ramps.`
    : `1 continuous shot. Total ${d} seconds, no cuts. Real-time throughout, no slow motion, no speed ramping.`;
  const fixed = cuts && cuts.length > 1 && cuts.every(c => isStatic(c.camera.trim()));
  const timing = cuts
    ? `ACTION TIMING (no focal drift mid-shot):\n${fixed ? "Locked-off camera in every shot. No pan, tilt, push, zoom or shake. Only subjects and elements of the scene move.\n" : ""}${cuts.map((cut, i) => {
      const optics = cut.lens || shot.lens;
      const framing = optics ? `${SIZE_EN(cut.size)}, ${optics.replace(/\.$/, "")}` : SIZE_EN(cut.size);
      return `SHOT ${i + 1} (${fmt(times[i][0])}–${fmt(times[i][1])}s, ${framing}): ${sentence(fixed ? cut.camera || "Locked-off" : cameraText(cut.camera))} ${sentence(cut.action)} ${motionLock(cut)}`.trim();
    }).join("\n")}${shot.notes ? `\n${sentence(shot.notes)}` : ""}`
    : `ACTION TIMING (${sizeEn(shot)}, 0.0–${d.toFixed(1)}s): ${sentence(shot.action || shot.description)}${shot.notes ? ` ${sentence(shot.notes)}` : ""}`;

  return { header, timing, total };
}

/* ---------------- shotcaller-v2 (Seedance) ---------------- */

export function compileShotcaller(ctx: PromptContext, model: VideoModel): string {
  const { shot, project } = ctx;
  const bible = scopeBibleToShot(project.bible, ctx);
  const clocks = clockRules(ctx).join(" ");
  const refs = videoRefs(ctx, model);
  const chars = byKind(ctx, "character");
  const props = byKind(ctx, "prop");
  const critical: string[] = [
    hasStart(ctx) && setMotion(ctx)
      ? "THE START FRAME — CRITICAL: open exactly on the attached frame. " + setMotion(ctx)
      : hasStart(ctx)
      ? `THE START FRAME — CRITICAL: the take opens exactly on the attached start frame and stays in its world — the same people, the same positions, the same geography and scale, the same light. Nothing in the place is rebuilt, moved, added or removed; only the action below happens.`
      : [placeBlock(ctx, refs), setLayout(ctx), setMotion(ctx)].filter(Boolean).join(" "),
  ];
  const talk = speech(ctx, model, refs);
  const transfer = shot.performance?.transfer;
  const blockingVideo = ctx.performanceVideoTag && !shot.cuts?.length && transfer?.govern === "motion" &&
    (project.resources ?? []).some(r => r.mediaId === transfer.mediaId && r.spatialMotionReference?.shotId === shot.id &&
      r.spatialMotionReference.kind === "rgb");
  const capsules = blockingVideo && project.resources.find(r => r.mediaId === transfer?.mediaId &&
    (r.spatialMotionReference?.providerId === "local-aha-capsules" || r.spatialMotionReference?.providerId === "directed-3d"))?.spatialMotionReference;
  const mapping = capsules && capsules.markers?.map(({ label, assetId }) => {
    const image = tag(refs, assetId);
    const handle = ctx.assets[assetId]?.handle;
    return image ? `${label} = ${image} (${handle || "match this reference"}).` : handle ? `${label} = ${handle}.` : "";
  }).filter(Boolean).join("\n");
  const perf = blockingVideo ? joinParas(
    mapping && `MARKERS IN ${ctx.performanceVideoTag} — keep these assignments throughout, including after occlusions:\n${mapping}`,
    capsules ?
    `Follow ${ctx.performanceVideoTag} for the continuous camera path, framing, ground positions, travel direction and timing of story events. Preserve the same physical set throughout the turn. Use the location image for architecture, materials and light, and the video for how landmarks pass through the frame. Continue the same platform, roof, columns and track into the reverse angle. Objects outside the frame stay in world space and reappear as the camera reveals them. Each capsule marks one person's position and height. Replace them completely with live actors from frame one. Invent anatomically natural poses and gait independently of the markers. Match stride length and cadence to distance, with alternating weight transfer, planted feet during stance, heel-to-toe roll and relaxed counter-swing. Turn the body before moving off.` :
    `Follow ${ctx.performanceVideoTag} from first to last frame for the continuous camera path, framing, pacing, trajectories, occlusions and prop handoffs. Keep the same timing and screen crossings throughout. Use the images for appearance, materials and light. Replace each coloured figure with its live-action counterpart from frame one. Preserve identity through turns and occlusions. Reconstruct natural anatomy, planted footsteps, weight shifts, fabric motion and facial acting. Proxy colours identify roles only.`,
    performanceLines({...ctx, shot:{...shot, performance:{...shot.performance, transfer:undefined}}}, refs),
  ) : performanceLines(ctx, refs);
  const spatial = spatialPromptLine(ctx.spatial, ctx.assets, !!blockingVideo);
  const placements = castStateLines(ctx);
  const placementLine = placements.length
    ? `WHERE THEY ARE — CRITICAL: ${placements.join(" ")} ${blockingVideo || shot.cuts?.length
      ? "These are opening positions and eyelines in the location. Follow the movements timed below."
      : "Their positions, body directions and eyelines stay exactly as written, anchored to the place and independent of the camera; nobody turns to face the camera."}`
    : "";
  const nobody = chars.length
    ? `NOBODY ELSE IS IN THE FRAME — CRITICAL: ${chars.some((c) => shot.propStates[c.id]?.trim()) ? `no one appears beyond the ${chars.length === 1 ? "one person" : `${chars.length} people`} of this shot, each only where the ASSETS lines place them (in person, or only inside an image in the frame), for the whole take.` : `only ${chars.length === 1 ? "this one person is" : `these ${chars.length} people are`} in the frame for the whole take.`}${placementLine ? ` ${placementLine}` : ""} ${absentLines(ctx).join(" ")} ${talk.silent ? "Nobody speaks: every mouth stays closed, never forming a word." : ""}`
    : "NOBODY IS IN THE FRAME — CRITICAL: no people appear at any point.";
  critical.push(nobody.replace(/\s+/g, " "));
  const states = stateLines(ctx);
  if (states.length) critical.push(`THE OBJECTS — CRITICAL: ${states.join(" ")} ${objectRules(ctx).map(sentence).join(" ")}`.trim());
  if (bible.geography) {
    const layout = !shot.cuts?.length && shot.view ? emptyPlaceLayout(bible, shot.view === "reverse" ? "reverse" : "master") : "";
    critical.push(`THE GEOGRAPHY — CRITICAL: ${sentence(bible.geography)}${layout ? ` ${layout}` : ""}`);
  }

  // Keep each reference instruction beside its own tag. Grouped scopes blur which image controls
  // which asset, especially when several props have the same generic reference role.
  const listed = [...chars, ...props];
  const assets = [
    ...listed.map((a) => {
      const assetTag = tag(refs, a.id) ?? cap(a.handle);
      const state = (a.kind === "character" && placements.length) || (states.length && a.kind === "prop")
        ? undefined : shot.propStates[a.id];
      const reference = governs(refs, a.id).replace(/^ This reference governs: /, "").replace(/\.$/, "");
      const size = a.kind === "prop" && a.scale ? ` Size: ${a.scale.trim().replace(/\.?$/, ".")}` : "";
      if (blockingVideo && reference) {
        return `${assetTag} = ${a.handle || `the ${a.kind}`}.${size} ${a.kind === "character" ? `Governs face, hair and wardrobe only. ${hairstyleLock(a) || ""}` : "Governs object appearance only."}`.trim();
      }
      return reference
        ? `${assetTag} = ${a.handle || `the ${a.kind}`}.${size} ${assetTag} governs this asset's visual appearance only — copy it unchanged, never redesign or recolour it. Use the shot description for its placement, state and action.${a.kind === "character" && hairstyleLock(a) ? ` ${hairstyleLock(a)}` : ""}`
        : `${assetTag} = ${assetLine(a, state)}`;
    }),
  ]
    .filter(Boolean)
    .join("\n");

  const forbidden = project.bible.forbidden.map((f) => f.replace(/\.$/, "")).join("; ");

  const cuts = shot.cuts?.length ? shot.cuts : null;
  const { header, timing, total } = sequenceTiming(shot);
  const lens = !cuts && shot.lens && `LENS LOCK = ${sentence(shot.lens)} No focal drift.`;
  const camera = !cuts && `CAMERA: ${cameraLine(ctx)}`;
  const full = (drop: Set<string>) => joinParas(
    blockingVideo && perf,
    header,
    blockingVideo ? "Photoreal live action, 24 fps, natural motion blur, grounded contact shadows." : STYLE_ONCE,
    // HANAMI: without this the bible's look (handheld, the film rendition) never reached the clip.
    bible.look && `LOOK: ${sentence(bible.look)}`,
    blockingVideo ? NO_TEXT_SHORT : NO_TEXT_VIDEO,
    blockingVideo && timing,
    blockingVideo && camera,
    critical.slice(0, 4).join("\n\n"),
    assets && `ASSETS:\n${assets}`,
    clocks,
    // The map goes once: among the critical blocks when it fits in the first four, here otherwise.
    bible.geography && !critical.slice(0, 4).some((c) => c.startsWith("THE GEOGRAPHY")) && `GEOGRAPHY MAP: ${sentence(bible.geography)}`,
    !blockingVideo && screenLock(ctx),
    !blockingVideo && gazeLock(ctx),
    hasStart(ctx) ? "FIRST FRAME: open on the attached start frame exactly, already in motion. No empty establishing hold." : "FIRST FRAME: already in motion. No empty establishing hold.",
    hasEnd(ctx) && "THE END FRAME — CRITICAL: the take lands exactly on the attached end frame; the action ends in its pose, position and framing, with no further action after it.",
    lens,
    !blockingVideo && camera,
    spatial && sentence(spatial),
    refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_GUIDE_BLOCK,
    lightFor(project.bible, ctx.shot) && `LIGHT: ${sentence(lightFor(project.bible, ctx.shot))} ${lightIsFixed(project.bible, ctx.shot) ? "Light direction and temperature never change during the take." : "The light changes only as described, nothing else about it."}`,
    !blockingVideo && !drop.has("atmosphere") && ATMOSPHERE,
    !blockingVideo && timing,
    cuts && cuts.length > 1 && `${total} s, ${cuts.length} shots, ${cuts.length - 1} hard cuts. Carry the last visible state across each cut.`,
    !blockingVideo && perf,
    endLine(ctx),
    !blockingVideo && !drop.has("physics") && `${PHYSICS} ${CAUSALITY}`,
    blockingVideo && !talk.silent && "Match lip movement precisely to each assigned line at its scripted time. Keep the listener silent and responsive.",
    `ACTING: uneven blinks, subtle expressions, alert eyes. No frozen faces or looks into the lens.${chars.length >= 2 && !drop.has("ensemble") ? ` ${ENSEMBLE}` : ""}`,
    !talk.silent && `DIALOGUE:\n${talk.lines.filter((l) => !(drop.has("eyelines") && l === EYELINES)).join("\n")}`,
    `AUDIO: fully diegetic — only the sounds of this place and of the action${talk.silent ? ". No words are spoken by anyone." : ", and the dialogue above."} ${MUSIC_TAIL}`,
    blockingVideo
      ? `Maintain identity, wardrobe, scale and light throughout. Change object states only on the scripted beats.${forbidden ? ` Never: ${forbidden}.` : ""}`
      : cuts
      ? `LOCKS: preserve identities and carry positions, wardrobe, objects and light across cuts. Apply changes only at their scripted beats.${forbidden ? ` Never: ${forbidden}.` : ""} ${TAIL_ONCE}`
      : `LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light ${hasStart(ctx) ? "as the start frame " : ""}for the whole take; every lock in ASSETS holds.${forbidden ? ` Never: ${forbidden}.` : ""} ${TAIL_ONCE}`,
    cuts && motionLock(cuts[cuts.length - 1]).replace("MOTION — CRITICAL", "FINAL MOTION LOCK — LAST SHOT ONLY"),
  );
  return fitPrompt(full, model);
}

/** Generic blocks a prompt can lose, least needed first, when it runs past the model's limit
 *  (HANAMI: the ElevenLabs composer silently cut a 13,900-character clip at 12,000, LOCKS included).
 *  The shot's own data never goes: if it still does not fit, the linter stops it. */
const OPTIONAL = ["eyelines", "atmosphere", "ensemble", "physics"] as const;
export function fitPrompt(build: (drop: Set<string>) => string, model: Pick<VideoModel, "promptLimit">): string {
  const drop = new Set<string>();
  let out = build(drop);
  for (const k of OPTIONAL) {
    if (!model.promptLimit || out.length <= model.promptLimit) break;
    drop.add(k);
    out = build(drop);
  }
  return out;
}

/* ---------------- happydirector-v1 (HappyWan) ---------------- */

export function compileHappydirector(ctx: PromptContext, model: VideoModel): string {
  const { shot, project } = ctx;
  const bible = scopeBibleToShot(project.bible, ctx);
  const clocks = clockRules(ctx);
  const refs = videoRefs(ctx, model);
  const chars = byKind(ctx, "character");
  const props = byKind(ctx, "prop");
  const d = shot.duration;

  const talk = speech(ctx, model, refs);
  const perf = performanceLines(ctx, refs);
  const placements = castStateLines(ctx);
  const refTagged = new Set(refs.map((r) => r.assetId).filter((id): id is string => !!id));
  const references = refs
    .map((r, i) => {
      const a = r.assetId ? ctx.assets[r.assetId] : undefined;
      const govern = r.scope.includes(" — ")
        ? ` This reference governs: ${r.scope.split(" — ").slice(1).join(" — ").trim().replace(/\.$/, "")}.`
        : "";
      if (!a) return `@image${i + 1} = ${r.scope.trim().replace(/\.$/, "")}. Exactly one.`;
      const detail = a.kind === "prop"
        ? `visual reference for this object — copy its design unchanged, never redesign or recolour it${a.scale ? `. Size: ${a.scale}` : ""}`
        : a.kind === "character"
          ? `the exact person of the attached reference — face, hair, skin and outfit match it 100% and stay unchanged; placement and action come from the shot description${hairstyleLock(a) ? `. ${hairstyleLock(a)}` : ""}`
          : `the exact place of the attached reference — architecture, materials, colours and light direction match it unchanged; its camera and framing are never reproduced`;
      return `@image${i + 1} = ${cap(a.handle || `the ${a.kind}`)} — ${detail.replace(/\.?$/, ".")}${govern} Exactly one.`;
    })
    .join("\n");
  const unreferenced = [...chars, ...props].filter((a) => !refTagged.has(a.id));

  const locks = [
    !hasStart(ctx) && setLayout(ctx),
    setMotion(ctx),
    ...unreferenced.map((a) => `${a.kind === "character" ? "CHARACTER" : "OBJECT"} (no reference attached) — ${sentence(assetLine(a))}`),
    chars.length ? `PEOPLE — exactly ${chars.length} ${chars.length === 1 ? "person" : "people"} in frame. ${absentLines(ctx).join(" ")} Nobody else anywhere.` : "PEOPLE — nobody in frame.",
    placements.length && `WHERE THEY ARE — ${placements.join(" ")} Their positions, body directions and eyelines are anchored to the place and hold for the whole take; nobody turns to face the camera.`,
    bible.geography && `THE MAP — ${sentence(bible.geography)}`,
    ...stateLines(ctx).map((s) => `STATE — ${s}`),
    endLine(ctx) && `END — ${endLine(ctx).replace(/^WHERE EACH ONE ENDS — CRITICAL: /, "")}`,
    ...bible.rules.map((r) => `RULE — ${sentence(r)}`),
    ...clocks,
    ...[...chars, ...props].flatMap((a) => a.locks.map((l) => `${a.kind === "character" ? "WARDROBE" : "OBJECT"} — ${sentence(l)}`)),
    lightFor(project.bible, ctx.shot) && `LIGHT — ${sentence(lightFor(project.bible, ctx.shot))}`,
    talk.silent ? "MOUTHS — nobody speaks, whispers or mouths a word." : "MOUTHS — only the dialogue below is spoken; nobody else mouths a word.",
    chars.length >= 2 && "SCREEN SIDES — every person keeps the side of the frame they take in the first frame; nobody swaps sides.",
    chars.length >= 2 && `ENSEMBLE — ${ENSEMBLE}`,
    `OBJECTS — ${CAUSALITY}`,
  ].filter(Boolean);

  const wrong = [
    shot.cuts?.length ? "CAMERA — a cut occurs outside the scheduled boundaries." : "CAMERA — the camera moves when the shot says it is locked, or the take cuts.",
    "PEOPLE — a person not described here appears, or a described person duplicates.",
    talk.silent
      ? "WORDS AND SOUND — any word is spoken or readable anywhere in frame; any music, singing or voice is heard."
      : "WORDS AND SOUND — a word not in the dialogue is spoken, a line repeats, any word is readable in frame, or any music or singing is heard.",
    ...project.bible.forbidden.map((f) => `CONTINUITY — ${sentence(f)}`),
  ];

  return joinParas(
    shot.cuts?.length ? sequenceTiming(shot).header : `1 SHOT, ${d} seconds, no cuts. Real-time speed, no slow motion.`,
    !shot.cuts?.length && `SCENE: ${sentence(shot.action || shot.description)}`,
    NO_TEXT_SHORT,
    references && `REFERENCES:\n${references}`,
    `LOCKS:\n${locks.join("\n")}`,
    !shot.cuts?.length && `CAMERA: ${cameraLine(ctx)}${shot.lens ? ` Lens: ${sentence(shot.lens)}` : ""}`,
    spatialPromptLine(ctx.spatial, ctx.assets) && sentence(spatialPromptLine(ctx.spatial, ctx.assets)),
    refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_GUIDE_BLOCK,
    perf,
    bible.look && `LOOK: ${sentence(bible.look)}`,
    `SOUND: only the sounds of this place and of the action${talk.silent ? "" : " and the dialogue"}, no music at any moment.`,
    !talk.silent && `DIALOGUE:\n${talk.lines.join("\n")}`,
    shot.cuts?.length ? joinParas(
      hasStart(ctx) && "FIRST FRAME: open exactly on the attached start frame.",
      sequenceTiming(shot).timing,
      hasEnd(ctx) && "END FRAME: land exactly on the attached end frame.",
    ) : `SHOT 1 (0–${d} s) — ${sizeEn(shot).toUpperCase()}.\nFIRST FRAME: ${hasStart(ctx) ? "the attached start frame exactly, " : ""}already in motion.${hasEnd(ctx) ? "\nEND FRAME: the take lands exactly on the attached end frame — same pose, position and framing." : ""}\n${sentence(shot.action || shot.description)}${shot.notes ? `\n${sentence(shot.notes)}` : ""}`,
    `${IF_ANY}\n${wrong.join("\n")}`,
  );
}

/* ---------------- magicut-v1 (MAGI-2) ---------------- */

/** Lens ladder (magicut §9): field of view → focal length. */
const LENS_LADDER: [number, number][] = [[107, 16], [84, 24], [63, 35], [47, 50], [34, 70], [29, 85], [24, 100], [18, 135]];
function lensFor(ctx: PromptContext): string {
  if (ctx.shot.lens) return ctx.shot.lens.replace(/\.$/, "");
  const bySize: Record<string, number> = { GPG: 24, PG: 35, PA: 50, PM: 50, PMC: 70, PP: 85, PPP: 100, PD: 100, INSERTO: 85 };
  const mm = bySize[ctx.shot.size] ?? 50;
  const fov = LENS_LADDER.find(([, m]) => m === mm)?.[0] ?? 47;
  return `${fov}° / ${mm}mm`;
}

export function compileMagicut(ctx: PromptContext, model: VideoModel): string {
  const { shot, project } = ctx;
  const bible = scopeBibleToShot(project.bible, ctx);
  const clocks = clockRules(ctx).join(" ");
  const refs = videoRefs(ctx, model);
  const chars = byKind(ctx, "character");
  const props = byKind(ctx, "prop");
  const d = Math.round(shot.duration);
  const talk = speech(ctx, model, refs);
  const perf = performanceLines(ctx, refs);
  const placements = castStateLines(ctx);
  const sheets = refs.filter((r) => r.role === "sheet");

  const critical: string[] = [];
  if (sheets.length)
    critical.push(
      `THE REFERENCE SHEETS — CRITICAL: ${sheets.map((r) => `@image${refs.indexOf(r) + 1}`).join(", ")} ${sheets.length === 1 ? "is a three-panel character sheet" : "are three-panel character sheets"} — a headless front view, a rear view and a face close-up — the single source of truth for that person's face, hair, skin and outfit from every angle. Only the people carry over: panel layouts, grey backdrops, the headless neck and studio lighting never appear in the scene. Every person is whole, with their head, in the scene.`,
    );
  critical.push(
    hasStart(ctx) && setMotion(ctx)
      ? "THE START FRAME — CRITICAL: open exactly on the attached frame. " + setMotion(ctx)
      : hasStart(ctx)
      ? `THE START FRAME — CRITICAL: the take opens exactly on the attached start frame and stays in its world — the same people, positions, geography, scale and light. Nothing in the place is rebuilt, moved, added or removed.`
      : [placeBlock(ctx, refs), setLayout(ctx), setMotion(ctx)].filter(Boolean).join(" "),
  );
  if (chars.length)
    critical.push(`THE CAST — CRITICAL: exactly ${chars.length} ${chars.length === 1 ? "person is" : "people are"} in frame: ${chars.map((c) => tag(refs, c.id) ?? c.handle).join(", ")}. ${absentLines(ctx).join(" ")} Nobody else appears at any point.${placements.length ? ` WHERE THEY ARE — CRITICAL: ${placements.join(" ")} Their positions, body directions and eyelines stay exactly as written, anchored to the place and independent of the camera; nobody turns to face the camera.` : ""}`);
  const states = stateLines(ctx);
  if (states.length) critical.push(`THE HANDS AND THE OBJECTS — CRITICAL: ${states.join(" ")}`);

  const assets = [...chars, ...props]
    .map((a) => {
      const t = tag(refs, a.id);
      if (t && a.kind === "prop")
        return `${t} = ${cap(a.handle)}; ${t} governs this object's appearance only — copy its design unchanged${a.scale ? `. Size: ${a.scale}` : ""}.`;
      if (t) {
        const hair = hairstyleLock(a);
        return `${t} = ${cap(a.handle)} — the exact person from the attached reference; face, hair, skin and outfit match it 100% and stay unchanged.${hair ? ` ${hair}` : ""} THIS SCENE: ${sentence(shot.action || shot.description).replace(/\.$/, "")}.${governs(refs, a.id)} Never redesign or recolour the reference.`;
      }
      return `${cap(a.handle)} = ${assetLine(a, a.kind === "character" && placements.length ? undefined : shot.propStates[a.id])} THIS SCENE: ${sentence(shot.action || shot.description).replace(/\.$/, "")}.`;
    })
    .join("\n");

  const counts = [
    talk.silent ? "Spoken lines: zero." : `Spoken lines: ${shot.dialogue.length}.`,
    "Cuts: zero.",
    ...bible.rules.filter((r) => /\b(one|single|exactly|only)\b/i.test(r)).map(sentence),
  ];
  const never = project.bible.forbidden.map((f) => f.replace(/\.$/, "")).join("; ");

  return joinParas(
    `SYNOPSIS: ${sentence(shot.action || shot.description)}${project.bible.logline ? ` ${sentence(project.bible.logline)}` : ""}`,
    shot.cuts?.length ? sequenceTiming(shot).header : `1 shot. Total ${d} seconds — shot 1 0–${d}s. No cuts, no transitions. Real-time throughout, no slow motion, no speed ramping.`,
    "Style: photorealistic live-action cinema, high dynamic range, large-format spherical film look. NOT a 3D render, NOT a game engine, NOT a cartoon. Matte surfaces, worn materials, no digital gloss. Skin at pore level, natural asymmetry, no smoothing. Real-time 24fps, true 180-degree shutter, genuine motion blur on every moving body. No flicker, no warping, no morphing, no frame interpolation.",
    NO_TEXT_VIDEO,
    critical.slice(0, 4).join("\n\n"),
    assets && `ASSETS:\n${assets}`,
    clocks,
    bible.geography && `GEOMETRY MAP: ${sentence(bible.geography)}`,
    spatialPromptLine(ctx.spatial, ctx.assets) && sentence(spatialPromptLine(ctx.spatial, ctx.assets)),
    refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_GUIDE_BLOCK,
    perf,
    screenLock(ctx),
    gazeLock(ctx),
    hasStart(ctx) ? "FIRST FRAME: the attached start frame exactly, already in motion. No empty establishing hold." : "FIRST FRAME: already in motion. No empty establishing hold.",
    hasEnd(ctx) && "END FRAME: the take lands exactly on the attached end frame — same pose, position and framing.",
    shot.cuts?.length ? sequenceTiming(shot).timing : `ACTION TIMING:\nSHOT 1 (0–${d}s, ${lensFor(ctx)}, ${cameraLine(ctx).replace(/\.$/, "")}): ${sentence(shot.action || shot.description)}${shot.notes ? ` ${sentence(shot.notes)}` : ""}\nNo stabilized glide, no floaty drone; every move physical and continuous within its shot.`,
    lightFor(project.bible, ctx.shot) && `LIGHT & COLOUR: ${sentence(lightFor(project.bible, ctx.shot))} Every face stays readable, no black silhouettes. ${lightIsFixed(project.bible, ctx.shot) ? "Light direction and temperature never change." : "The light changes only as described."}`,
    "ATMOSPHERE: real density at every depth — a continuous scattering gradient from the lens to the far background, filling the whole frame including the foreground, blacks lifted at every plane. Low macro contrast, high micro contrast: razor detail on skin, fabric and every surface. Visible vapour only from a source in frame.",
    `PHYSICS: mass, contact, deformation, rebound and lag on every body and object, with grounded contact shadows. Nothing passes through anything; people route around solid objects with visible clearance. Nothing floats, nothing slides without traction. ${CAUSALITY}`,
    `ACTING: small and real — emotion in the eyes and the corners of the mouth, natural blinking, everyone on their own clock. Nobody looks into the lens.${chars.length >= 2 ? ` ${ENSEMBLE}` : ""}`,
    !talk.silent && `DIALOGUE:\n${talk.lines.join("\n")}`,
    `AUDIO: diegetic only — every sound comes from a surface or a body in frame${talk.silent ? "" : ", plus the dialogue above"}. No music, no score, ${talk.silent ? "no words, " : ""}no humming, no ambient pad, no drone, no swell.`,
    `LOCKS: the action runs in order as timed. ${counts.join(" ")} Everyone matches their reference exactly.${never ? ` Never: ${never}.` : ""} Skin true and matte, fine even pore texture, never plastic. No CGI, no AI smoothness, no frozen posing.`,
  );
}

/* ---------------- generic motion (Kling, MiniMax H3, others) ---------------- */

export function compileMotion(ctx: PromptContext, model: VideoModel): string {
  const { shot, project } = ctx;
  const bible = scopeBibleToShot(project.bible, ctx);
  const clocks = clockRules(ctx);
  const refs = videoRefs(ctx, model);
  const placements = castStateLines(ctx);
  const unreferenced = [...byKind(ctx, "character"), ...byKind(ctx, "prop")].filter((a) => !tag(refs, a.id));
  const holds = [
    ...(!hasStart(ctx) && setLayout(ctx) ? [setLayout(ctx)] : []),
    ...stateLines(ctx),
    ...(placements.length ? [`WHERE THEY ARE: ${placements.join(" ")} Every person stays where placed and keeps the body direction and eyeline written for this shot, anchored to the place; nobody turns to face the camera.`] : []),
    ...clocks,
    ...bible.rules.map(sentence),
    ...byKind(ctx, "character").flatMap((c: Asset) => [
      ...c.locks.map(sentence),
      ...(hairstyleLock(c) ? [`${cap(c.handle)}: ${hairstyleLock(c)}`] : []),
    ]),
    ...(byKind(ctx, "character").length >= 2 ? ["Every person keeps their side of the frame; nobody swaps sides.", ENSEMBLE] : []),
    ...(endLine(ctx) ? [endLine(ctx).replace(/^WHERE EACH ONE ENDS — CRITICAL: /, "")] : []),
    CAUSALITY,
  ];
  const talk = speech(ctx, model, refs);
  const perf = performanceLines(ctx, refs);
  const never = [
    "Nothing in the place is added, moved or rebuilt",
    "no new people appear",
    ...(talk.silent ? ["nobody speaks"] : []),
    ...project.bible.forbidden.map((f) => f.replace(/\.$/, "")),
  ];
  return joinParas(
    shot.cuts?.length ? sequenceTiming(shot).header : `Camera: ${cameraLine(ctx)}`,
    setMotion(ctx),
    shot.cuts?.length ? joinParas(
      hasStart(ctx) && "FIRST FRAME: open exactly on the attached start frame.",
      sequenceTiming(shot).timing,
      hasEnd(ctx) && "END FRAME: land exactly on the attached end frame.",
    ) : `Action over ${shot.duration} seconds${hasStart(ctx) ? ", starting exactly from the attached first frame" : ""}${hasEnd(ctx) ? ", ending exactly on the attached end frame" : ""}: ${sentence(shot.action || shot.description)}${shot.notes ? ` ${sentence(shot.notes)}` : ""}`,
    spatialPromptLine(ctx.spatial, ctx.assets) && sentence(spatialPromptLine(ctx.spatial, ctx.assets)),
    refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_GUIDE_BLOCK,
    perf,
    refs.length > 0 && `Identity references:\n${refs.map((r, i) => `@image${i + 1} is ${r.scope.split(" — ")[0]}; it governs only: ${r.scope.split(" — ").slice(1).join(" — ").replace(/\.$/, "")}.`).join("\n")}`,
    unreferenced.length > 0 && `Characters and objects without a reference (drawn from this text): ${unreferenced.map((a) => assetLine(a)).join(" ")}`,
    holds.length > 0 && `What holds still and stays the same: ${holds.join(" ")}`,
    `What never happens: ${never.join("; ")}.`,
    !talk.silent && `Dialogue: ${talk.lines.join(" ")}`,
    talk.silent ? "Audio: only the sounds of this place and the action, no music, no voices." : "Audio: the sounds of this place and the action and the dialogue, no music.",
    `${lightFor(bible, ctx.shot) ? `${sentence(lightFor(bible, ctx.shot))} ` : ""}${lightIsFixed(bible, ctx.shot) ? "Light never changes. " : ""}Muted colour-negative film look, real-time natural motion, ${shot.cuts?.length ? "only the scripted cuts" : "one continuous shot, no cuts"}, no text.`,
    NO_TEXT_SHORT,
  );
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
