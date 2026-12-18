import { voiceSheetScope } from "./voicesheet";
import { startFrameOf } from "@/lib/domain/types";
import type { Asset } from "@/lib/domain/types";
import { lightFor, lightIsFixed } from "./light";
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
import { absentCharacters, assetLine, byKind, joinParas, sentence, shotAssets, shotRefs, sizeEn, type PromptContext, type RefSlot } from "./context";

/**
 * Video compilers, one per skill. Every shot is animated from its approved
 * keyframe (the start frame), so the prompt describes motion and what must
 * hold; the place is already fixed in the image (PRODUCTION_BIBLE §2).
 * Identity references (character sheets, props) are attached as @image1… in
 * the order of videoRefs().
 */

export function videoRefs(ctx: PromptContext, model: VideoModel): RefSlot[] {
  if (model.maxRefImages === 0) return [];
  const start = hasStart(ctx);
  return shotRefs(ctx)
    .filter((r) => r.role !== "edit-base" && (!start || (r.role !== "plate" && r.role !== "reverse")))
    .slice(0, model.maxRefImages);
}

/** Law 6 is the recommended path, not a wall: a shot can be animated without its keyframe, from references and text. */
export const hasStart = (ctx: PromptContext) => !!startFrameOf(ctx.shot);

/** The place, when there is no start frame to hold it: the plate gives geography, never framing. */
const placeBlock = (ctx: PromptContext, refs: RefSlot[]) => {
  const plate = refs.findIndex((r) => r.role === "plate" || r.role === "reverse");
  return `THE PLACE — CRITICAL: there is no start frame, so the place is built from ${plate >= 0 ? `@image${plate + 1}, which governs geography, materials and light direction only; its camera position and framing are never reproduced` : "the geography below"}. The same layout, scale and light for the whole take; nothing is added, moved or rebuilt.`;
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
  lines.push(SCRIPT_RULE, EYELINES, "No other voice, no voice off-frame.");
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
    ? "SCREEN POSITIONS: within each shot every person keeps their side of the frame; nobody swaps sides and the frame never mirrors or flips. Across cuts, where each person stands follows the geography of the place, never the previous frame."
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
const sideRules = (ctx: PromptContext) => ctx.project.bible.rules.filter(isSideRule);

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
  return ctx.project.bible.rules
    .filter((r) => /\b(one|single|exactly|only)\b/i.test(r) && !/^\s*(audio|sound|music)\b/i.test(r) && !isSideRule(r))
    .map((r) => (r.match(/[^.!?]+[.!?]*/g) ?? [r]).filter((x) => !absent(x)).join("").trim())
    .filter(Boolean);
}

// HANAMI: the closing tail repeated what STYLE_PREFIX already says (no CGI, no render look, no frame
// interpolation, no high-shutter crispness) and the Skin line said what the tail says. Each once.
const STYLE_ONCE = STYLE_PREFIX.split("\n\n").filter((p) => !p.startsWith("Skin:")).join("\n\n");
const TAIL_ONCE = `${SKIN_TAIL.split(" No CGI")[0]} No AI smoothness, no frozen posing, no stabilized glide, no dropped frames.`;

/* ---------------- shotcaller-v2 (Seedance) ---------------- */

export function compileShotcaller(ctx: PromptContext, model: VideoModel): string {
  const { shot, project } = ctx;
  const refs = videoRefs(ctx, model);
  const chars = byKind(ctx, "character");
  const props = byKind(ctx, "prop");
  const d = shot.duration;

  const critical: string[] = [
    hasStart(ctx)
      ? `THE START FRAME — CRITICAL: the take opens exactly on the attached start frame and stays in its world — the same people, the same positions, the same geography and scale, the same light. Nothing in the place is rebuilt, moved, added or removed; only the action below happens.`
      : placeBlock(ctx, refs),
  ];
  const talk = speech(ctx, model, refs);
  const nobody = chars.length
    ? `NOBODY ELSE IS IN THE FRAME — CRITICAL: ${chars.some((c) => shot.propStates[c.id]?.trim()) ? `no one appears beyond the ${chars.length === 1 ? "one person" : `${chars.length} people`} of this shot, each only where the ASSETS lines place them (in person, or only inside an image in the frame), for the whole take.` : `only ${chars.length === 1 ? "this one person is" : `these ${chars.length} people are`} in the frame for the whole take.`} ${absentLines(ctx).join(" ")} ${talk.silent ? "Nobody speaks: every mouth stays closed, never forming a word." : ""}`
    : "NOBODY IS IN THE FRAME — CRITICAL: no people appear at any point.";
  critical.push(nobody.replace(/\s+/g, " "));
  const states = stateLines(ctx);
  if (states.length) critical.push(`THE OBJECTS — CRITICAL: ${states.join(" ")} ${objectRules(ctx).map(sentence).join(" ")}`.trim());
  if (project.bible.geography) critical.push(`THE GEOGRAPHY — CRITICAL: ${sentence(project.bible.geography)}`);

  // HANAMI: the same "governs" scope on every character and the size written twice on every prop
  // pushed the clips past 12,000 characters. Each scope is written once, after the assets it covers;
  // a prop's state already sits in THE OBJECTS.
  const listed = [...chars, ...props];
  const scopes = new Map<string, string[]>();
  for (const a of listed) {
    const g = governs(refs, a.id);
    const t = tag(refs, a.id);
    if (g && t) scopes.set(g, [...(scopes.get(g) ?? []), t]);
  }
  const assets = [
    ...listed.map((a) => `${tag(refs, a.id) ?? cap(a.handle)} = ${assetLine(a, states.length && a.kind === "prop" ? undefined : shot.propStates[a.id])}`),
    ...[...scopes].map(([g, tags]) => `${tags.length > 1 ? `${tags.slice(0, -1).join(", ")} and ${tags[tags.length - 1]} each govern:` : `${tags[0]} governs:`}${g.replace(" This reference governs:", "")}`),
    listed.length ? "Each is a 100% match to its reference." : "",
  ]
    .filter(Boolean)
    .join("\n");

  const forbidden = project.bible.forbidden.map((f) => f.replace(/\.$/, "")).join("; ");

  const cuts = shot.cuts?.length ? shot.cuts : null;
  const times = cuts ? cutTimes(cuts) : [];
  const total = cuts ? times[times.length - 1][1] : d;
  const header = cuts
    ? `${cuts.length} shots. Total ${total} seconds — ${times.map(([a, b], i) => `shot ${i + 1} runs ${fmt(a)}–${fmt(b)}s`).join(", ")}. Hard cuts between them, no transitions, no dissolves. All shots real-time, no slow motion, no speed ramping anywhere.${talk.silent ? "" : " Cuts fall between lines and never inside a word."}`
    : `1 continuous shot. Total ${d} seconds, no cuts. Real-time throughout, no slow motion, no speed ramping.`;
  const lens = cuts
    ? cuts.map((c, i) => `LENS LOCK SHOT ${i + 1} = ${(c.lens || shot.lens || "natural").replace(/\.$/, "")}, ${SIZE_EN(c.size)}.`).join(" ") + " No focal drift mid-shot."
    : shot.lens && `LENS LOCK = ${sentence(shot.lens)} No focal drift.`;
  const camera = cuts ? cuts.map((c, i) => `CAMERA SHOT ${i + 1}: ${cameraText(c.camera)}`).join("\n") : `CAMERA: ${cameraLine(ctx)}`;
  const timing = cuts
    ? `ACTION TIMING:\n${cuts.map((c, i) => `${fmt(times[i][0])}–${fmt(times[i][1])}s (SHOT ${i + 1}, ${SIZE_EN(c.size)}): ${sentence(c.action)}${i < cuts.length - 1 ? `\n${fmt(times[i][1])}s HARD CUT` : ""}`).join("\n")}${shot.notes ? `\n${sentence(shot.notes)}` : ""}`
    : `ACTION TIMING (${sizeEn(shot)}, 0.0–${d.toFixed(1)}s): ${sentence(shot.action || shot.description)}${shot.notes ? ` ${sentence(shot.notes)}` : ""}`;

  const full = (drop: Set<string>) => joinParas(
    header,
    STYLE_ONCE,
    // HANAMI: without this the bible's look (handheld, the film rendition) never reached the clip.
    project.bible.look && `LOOK: ${sentence(project.bible.look)}`,
    NO_TEXT_VIDEO,
    critical.slice(0, 4).join("\n\n"),
    assets && `ASSETS:\n${assets}`,
    // The map goes once: among the critical blocks when it fits in the first four, here otherwise.
    project.bible.geography && !critical.slice(0, 4).some((c) => c.startsWith("THE GEOGRAPHY")) && `GEOGRAPHY MAP: ${sentence(project.bible.geography)}`,
    screenLock(ctx),
    hasStart(ctx) ? "FIRST FRAME: open on the attached start frame exactly, already in motion. No empty establishing hold." : "FIRST FRAME: already in motion. No empty establishing hold.",
    lens,
    camera,
    lightFor(project.bible, ctx.shot) && `LIGHT: ${sentence(lightFor(project.bible, ctx.shot))} ${lightIsFixed(project.bible, ctx.shot) ? "Light direction and temperature never change during the take." : "The light changes only as described, nothing else about it."}`,
    !drop.has("atmosphere") && ATMOSPHERE,
    timing,
    endLine(ctx),
    !drop.has("physics") && `${PHYSICS} ${CAUSALITY}`,
    `ACTING: natural, uneven blinking, small real micro-expressions, no frozen mask-face, no dead eyes, nobody looks into the lens.${chars.length >= 2 && !drop.has("ensemble") ? ` ${ENSEMBLE}` : ""}`,
    !talk.silent && `DIALOGUE:\n${talk.lines.filter((l) => !(drop.has("eyelines") && l === EYELINES)).join("\n")}`,
    `AUDIO: fully diegetic — only the sounds of this place and of the action${talk.silent ? ". No words are spoken by anyone." : ", and the dialogue above."} ${MUSIC_TAIL}`,
    `LOCKS: the action runs in order as timed. Same identities, wardrobe, positions and light ${hasStart(ctx) ? "as the start frame " : ""}${cuts ? "across all cuts" : "for the whole take"}; every lock in ASSETS holds.${forbidden ? ` Never: ${forbidden}.` : ""} ${TAIL_ONCE}`,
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
  const refs = videoRefs(ctx, model);
  const chars = byKind(ctx, "character");
  const props = byKind(ctx, "prop");
  const d = shot.duration;

  const talk = speech(ctx, model, refs);
  const references = refs
    .map((r, i) => {
      const a = r.assetId ? ctx.assets[r.assetId] : undefined;
      return `@image${i + 1} = ${a ? `${cap(a.handle)} — ${assetLine(a, shot.propStates[a.id])}` : r.scope} ${r.scope.includes(" — ") ? ` This reference governs: ${r.scope.split(" — ").slice(1).join(" — ").replace(/\.$/, "")}.` : ""} Exactly one.`;
    })
    .join("\n");

  const locks = [
    chars.length ? `PEOPLE — exactly ${chars.length} ${chars.length === 1 ? "person" : "people"} in frame. ${absentLines(ctx).join(" ")} Nobody else anywhere.` : "PEOPLE — nobody in frame.",
    project.bible.geography && `THE MAP — ${sentence(project.bible.geography)}`,
    ...stateLines(ctx).map((s) => `STATE — ${s}`),
    endLine(ctx) && `END — ${endLine(ctx).replace(/^WHERE EACH ONE ENDS — CRITICAL: /, "")}`,
    ...project.bible.rules.map((r) => `RULE — ${sentence(r)}`),
    ...[...chars, ...props].flatMap((a) => a.locks.map((l) => `${a.kind === "character" ? "WARDROBE" : "OBJECT"} — ${sentence(l)}`)),
    lightFor(project.bible, ctx.shot) && `LIGHT — ${sentence(lightFor(project.bible, ctx.shot))}`,
    talk.silent ? "MOUTHS — nobody speaks, whispers or mouths a word." : "MOUTHS — only the dialogue below is spoken; nobody else mouths a word.",
    chars.length >= 2 && "SCREEN SIDES — every person keeps the side of the frame they take in the first frame; nobody swaps sides.",
    chars.length >= 2 && `ENSEMBLE — ${ENSEMBLE}`,
    `OBJECTS — ${CAUSALITY}`,
  ].filter(Boolean);

  const wrong = [
    "CAMERA — the camera moves when the shot says it is locked, or the take cuts.",
    "PEOPLE — a person not described here appears, or a described person duplicates.",
    talk.silent
      ? "WORDS AND SOUND — any word is spoken or readable anywhere in frame; any music, singing or voice is heard."
      : "WORDS AND SOUND — a word not in the dialogue is spoken, a line repeats, any word is readable in frame, or any music or singing is heard.",
    ...project.bible.forbidden.map((f) => `CONTINUITY — ${sentence(f)}`),
  ];

  return joinParas(
    `1 SHOT, ${d} seconds, no cuts. Real-time speed, no slow motion.`,
    `SCENE: ${sentence(shot.action || shot.description)}`,
    NO_TEXT_SHORT,
    references && `REFERENCES:\n${references}`,
    `LOCKS:\n${locks.join("\n")}`,
    `CAMERA: ${cameraLine(ctx)}${shot.lens ? ` Lens: ${sentence(shot.lens)}` : ""}`,
    project.bible.look && `LOOK: ${sentence(project.bible.look)}`,
    `SOUND: only the sounds of this place and of the action${talk.silent ? "" : " and the dialogue"}, no music at any moment.`,
    !talk.silent && `DIALOGUE:\n${talk.lines.join("\n")}`,
    `SHOT 1 (0–${d} s) — ${sizeEn(shot).toUpperCase()}.\nFIRST FRAME: ${hasStart(ctx) ? "the attached start frame exactly, " : ""}already in motion.\n${sentence(shot.action || shot.description)}${shot.notes ? `\n${sentence(shot.notes)}` : ""}`,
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
  const refs = videoRefs(ctx, model);
  const chars = byKind(ctx, "character");
  const props = byKind(ctx, "prop");
  const d = Math.round(shot.duration);
  const talk = speech(ctx, model, refs);
  const sheets = refs.filter((r) => r.role === "sheet");

  const critical: string[] = [];
  if (sheets.length)
    critical.push(
      `THE REFERENCE SHEETS — CRITICAL: ${sheets.map((r) => `@image${refs.indexOf(r) + 1}`).join(", ")} ${sheets.length === 1 ? "is a three-panel character sheet" : "are three-panel character sheets"} — a headless front view, a rear view and a face close-up — the single source of truth for that person's face, hair, skin and outfit from every angle. Only the people carry over: panel layouts, grey backdrops, the headless neck and studio lighting never appear in the scene. Every person is whole, with their head, in the scene.`,
    );
  critical.push(
    hasStart(ctx)
      ? `THE START FRAME — CRITICAL: the take opens exactly on the attached start frame and stays in its world — the same people, positions, geography, scale and light. Nothing in the place is rebuilt, moved, added or removed.`
      : placeBlock(ctx, refs),
  );
  if (chars.length)
    critical.push(`THE CAST — CRITICAL: exactly ${chars.length} ${chars.length === 1 ? "person is" : "people are"} in frame: ${chars.map((c) => tag(refs, c.id) ?? c.handle).join(", ")}. ${absentLines(ctx).join(" ")} Nobody else appears at any point.`);
  const states = stateLines(ctx);
  if (states.length) critical.push(`THE HANDS AND THE OBJECTS — CRITICAL: ${states.join(" ")}`);

  const assets = [...chars, ...props]
    .map((a) => `${tag(refs, a.id) ?? cap(a.handle)} = ${assetLine(a, shot.propStates[a.id])} THIS SCENE: ${sentence(shot.action || shot.description).replace(/\.$/, "")}.${governs(refs, a.id)} 100% match to the reference.`)
    .join("\n");

  const counts = [
    talk.silent ? "Spoken lines: zero." : `Spoken lines: ${shot.dialogue.length}.`,
    "Cuts: zero.",
    ...project.bible.rules.filter((r) => /\b(one|single|exactly|only)\b/i.test(r)).map(sentence),
  ];
  const never = project.bible.forbidden.map((f) => f.replace(/\.$/, "")).join("; ");

  return joinParas(
    `SYNOPSIS: ${sentence(shot.action || shot.description)}${project.bible.logline ? ` ${sentence(project.bible.logline)}` : ""}`,
    `1 shot. Total ${d} seconds — shot 1 0–${d}s. No cuts, no transitions. Real-time throughout, no slow motion, no speed ramping.`,
    "Style: photorealistic live-action cinema, high dynamic range, large-format spherical film look. NOT a 3D render, NOT a game engine, NOT a cartoon. Matte surfaces, worn materials, no digital gloss. Skin at pore level, natural asymmetry, no smoothing. Real-time 24fps, true 180-degree shutter, genuine motion blur on every moving body. No flicker, no warping, no morphing, no frame interpolation.",
    NO_TEXT_VIDEO,
    critical.slice(0, 4).join("\n\n"),
    assets && `ASSETS:\n${assets}`,
    project.bible.geography && `GEOMETRY MAP: ${sentence(project.bible.geography)}`,
    screenLock(ctx),
    hasStart(ctx) ? "FIRST FRAME: the attached start frame exactly, already in motion. No empty establishing hold." : "FIRST FRAME: already in motion. No empty establishing hold.",
    `ACTION TIMING:\nSHOT 1 (0–${d}s, ${lensFor(ctx)}, ${cameraLine(ctx).replace(/\.$/, "")}): ${sentence(shot.action || shot.description)}${shot.notes ? ` ${sentence(shot.notes)}` : ""}\nNo stabilized glide, no floaty drone; every move physical and continuous within its shot.`,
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
  const refs = videoRefs(ctx, model);
  const holds = [
    ...stateLines(ctx),
    ...project.bible.rules.map(sentence),
    ...byKind(ctx, "character").flatMap((c: Asset) => c.locks.map(sentence)),
    ...(byKind(ctx, "character").length >= 2 ? ["Every person keeps their side of the frame; nobody swaps sides.", ENSEMBLE] : []),
    ...(endLine(ctx) ? [endLine(ctx).replace(/^WHERE EACH ONE ENDS — CRITICAL: /, "")] : []),
    CAUSALITY,
  ];
  const talk = speech(ctx, model, refs);
  const never = [
    "Nothing in the place is added, moved or rebuilt",
    "no new people appear",
    ...(talk.silent ? ["nobody speaks"] : []),
    ...project.bible.forbidden.map((f) => f.replace(/\.$/, "")),
  ];
  return joinParas(
    `Camera: ${cameraLine(ctx)}`,
    `Action over ${shot.duration} seconds${hasStart(ctx) ? ", starting exactly from the attached first frame" : ""}: ${sentence(shot.action || shot.description)}${shot.notes ? ` ${sentence(shot.notes)}` : ""}`,
    refs.length > 0 && `Identity references:\n${refs.map((r, i) => `@image${i + 1} is ${r.scope.split(" — ")[0]}; it governs only: ${r.scope.split(" — ").slice(1).join(" — ").replace(/\.$/, "")}.`).join("\n")}`,
    holds.length > 0 && `What holds still and stays the same: ${holds.join(" ")}`,
    `What never happens: ${never.join("; ")}.`,
    !talk.silent && `Dialogue: ${talk.lines.join(" ")}`,
    talk.silent ? "Audio: only the sounds of this place and the action, no music, no voices." : "Audio: the sounds of this place and the action and the dialogue, no music.",
    `${lightFor(project.bible, ctx.shot) ? `${sentence(lightFor(project.bible, ctx.shot))} ` : ""}${lightIsFixed(project.bible, ctx.shot) ? "Light never changes. " : ""}Muted colour-negative film look, real-time natural motion, one continuous shot, no cuts, no text.`,
    NO_TEXT_SHORT,
  );
}

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
