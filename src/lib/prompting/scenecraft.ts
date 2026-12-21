import { setLayout } from "./set-layout";
import { setObjects } from "@/lib/domain/set-objects";
import { emptyPlaceLayout } from "@/lib/domain/directions";
import { resolveLocationView } from "@/lib/domain/spatial";
import { spatialPromptLine } from "@/lib/domain/spatial-scene";
import { SPATIAL_GUIDE_BLOCK, SPATIAL_GUIDE_SCOPE, SPATIAL_SET_GUIDE_BLOCK } from "@/lib/domain/spatial-guidance";
import { type Asset, type Bible, type Shot } from "@/lib/domain/types";
import { clockPromptLine } from "@/lib/domain/clocks";
import { architectureGeography, cleanEmptyPlaceText, scopeBibleToShot, stripRosterFromLook, stripSteamText } from "./bible";
import { clockRules, placeClockRules } from "./clocks";
import { lightFor, lightIsFixed } from "./light";
import { COMPOSITION, COMPOSITION_CAST, DEFAULT_FINISH, NO_TEXT_IMAGE, SET_COMPOSITION } from "./blocks";
import {
  absentCharacters,
  assetLine,
  byKind,
  castStateLines,
  hasAssetReference,
  joinParas,
  referencedAssetLine,
  sentence,
  shotRefs,
  imageScopes,
  sizeEn,
  type PromptContext,
  type RefSlot,
} from "./context";

/**
 * scenecraft-v1 compiler: shot keyframes, location plates and prop plates.
 * Five-paragraph prose: scene & framing · overlay line · what each reference
 * gives · light & geography · finish (skills/scenecraft-v1/SKILL.md).
 */

function referenceParagraph(refs: RefSlot[], ctx: PromptContext, offset = 0): string {
  if (!refs.length) return "";
  const lines = refs.map((r, i) => {
    const asset = r.assetId ? ctx.assets[r.assetId] : undefined;
    const subject = asset?.handle || (r.role === "set" ? "prepared set" : r.label?.replace(/^@/, ""));
    let body = (r.scope || "").trim().replace(/[.\s]+$/, "");
    if (subject) {
      const lower = body.toLowerCase();
      const prefix = lower.startsWith(`${subject.toLowerCase()} — `)
        ? `${subject} — `
        : lower.startsWith(`${subject.toLowerCase()}, `)
          ? `${subject}, `
          : "";
      if (prefix) body = body.slice(prefix.length).trim();
    }
    return `@image${i + 1 + offset}${subject ? ` — ${subject}` : ""}: ${body}.`;
  });
  return `Use each attached reference for the purpose specified below:\n${lines.join("\n")}`;
}

const RAIL_PLACE = /\b(?:platform|platforms|track|tracks|rails?|station|and[eé]n|v[ií]a)\b/i;

/**
 * Fixed architectural facts of a location: the cleaned description (so a canopy, columns or wall
 * mentioned in the source PDF are not lost), its real-world scale and the empty-place side layout.
 * Repeated as a critical block so an attached plate missing a described element cannot erase it,
 * and an image model does not invent a second platform or an extra track.
 */
function placeFacts(asset: Asset | undefined, bible: Bible, view: "master" | "reverse", descriptionOverride?: string, attached = false): string {
  if (!asset) return "";
  const description = attached ? "" : cleanEmptyPlaceText(descriptionOverride ?? asset.description);
  const layout = emptyPlaceLayout(bible, view);
  const scale = asset.scale ? sentence(asset.scale) : "";
  const facts = [description && sentence(description), scale, layout && sentence(layout)].filter(Boolean).join(" ");
  if (!facts && !attached) return "";
  const rail = RAIL_PLACE.test(`${asset.description} ${bible.geography}`);
  const lead = attached
    ? "The attached location reference is the exact place: keep its architecture, materials, colours and layout unchanged — do not redesign, add or remove fixed elements."
    : description
      ? "Every fixed architectural element described is present and complete — never omit a described canopy, roof, columns, wall or bench."
      : "";
  const body = [lead && sentence(lead), facts && sentence(facts)].filter(Boolean).join(" ");
  return `FIXED PLACE — CRITICAL: ${body}${rail ? " Keep the exact layout described: never add a second platform, an island or central platform, or an extra track." : ""}`;
}

function fixedPlaceBlock(ctx: PromptContext, refs: RefSlot[] = []): string | false {
  const location = byKind(ctx, "location")[0];
  if (!location) return false;
  const view = ctx.shot.view === "reverse" ? "reverse" : "master";
  const attached = hasAssetReference(refs, location.id) || refs[0]?.role === "set";
  return placeFacts(location, ctx.project.bible, view, undefined, attached) || false;
}

/** Present characters' authored place, facing and gaze, kept critical and independent of the camera. */
function stagingBlock(ctx: PromptContext): string | false {
  const lines = castStateLines(ctx);
  if (!lines.length) return false;
  return `WHO IS WHERE — CRITICAL: ${lines.join(" ")} These positions, body directions and eyelines are anchored to the place and hold for the whole shot: they do not change with the camera, and nobody turns to face the lens.`;
}

function peopleParagraph(ctx: PromptContext, statesInStaging = false, refs: RefSlot[] = []): string {
  const chars = byKind(ctx, "character");
  const absent = absentCharacters(ctx);
  const props = byKind(ctx, "prop");
  const out: string[] = [];
  for (const c of chars) {
    const state = statesInStaging ? undefined : ctx.shot.propStates[c.id];
    out.push(hasAssetReference(refs, c.id)
      ? capitalize(referencedAssetLine(c, state))
      : assetLine(c, state));
  }
  for (const p of props) {
    const state = ctx.shot.propStates[p.id];
    const attached = hasAssetReference(refs, p.id) ||
      (refs[0]?.role === "set" && setObjects(ctx).some((object) => object.id === p.id));
    out.push(attached ? capitalize(referencedAssetLine(p, state)) : assetLine(p, state));
  }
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

/** Bible rules that make sense in a still (no sound). */
function stillRules(bible: Bible): string {
  return bible.rules.filter((r) => !SOUND_RULE.test(r)).map(sentence).join(" ");
}

function lightParagraph(bible: Bible, shot?: Shot, still = false): string {
  const light = lightFor(bible, shot);
  const rules = still ? bible.rules.filter((r) => !SOUND_RULE.test(r)) : bible.rules;
  return joinParas(
    light && sentence(light),
    bible.geography && `The place is fixed and identical in every shot: ${sentence(bible.geography)}`,
    rules.length > 0 && rules.map(sentence).join(" "),
  ).replace(/\n\n/g, " ");
}

export function compileKeyframe(ctx: PromptContext, moment: "start" | "end" = "start"): { prompt: string; refs: RefSlot[] } {
  const { shot, project } = ctx;
  const bible = scopeBibleToShot(project.bible, ctx);
  const clocks = clockRules(ctx).join(" ");
  const refs = imageScopes(ctx, shotRefs(ctx));

  if (!ctx.styleImageRefs && refs[0]?.role === "edit-base") {
    // Target / Change / Protected: the edit keeps the place identical to the pixel.
    const repair = ctx.repair;
    const prompt = joinParas(
      `Edit the first attached image. TARGET: the frame of a ${sizeEn(shot)} — ${sentence(repair?.target || shot.action || shot.description)}`,
      `CHANGE: ${sentence(repair?.change || shot.notes || shot.action || "apply the action described above")} ${!repair && shot.camera ? `Camera: ${sentence(shot.camera)}` : ""}`.trim(),
      repair?.mask && `LOCALIZED MASK — CRITICAL: apply CHANGE only inside the region x ${Math.round(repair.mask.x * 100)}%–${Math.round((repair.mask.x + repair.mask.width) * 100)}%, y ${Math.round(repair.mask.y * 100)}%–${Math.round((repair.mask.y + repair.mask.height) * 100)}% of the frame (width ${Math.round(repair.mask.width * 100)}%, height ${Math.round(repair.mask.height * 100)}%). Outside that mask every pixel and every person stays identical to the first attached image.`,
      `PROTECTED: everything else stays exactly as in the first attached image — the location, its architecture and every object's position, the light direction, temperature and time of day, the colour grade and grain, every person's identity and wardrobe. Nothing is added or removed beyond the change.`,
      repair?.protect && "KEEP UNCHANGED: " + sentence(repair.protect),
      clocks,
      refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_GUIDE_BLOCK,
      referenceParagraph(refs.slice(1), ctx, 1),
      peopleParagraph(ctx, false, refs),
      NO_TEXT_IMAGE,
    );
    return { prompt, refs };
  }

  if (!ctx.sharedSetShotId && !ctx.styleImageRefs && refs[0]?.role === "set") {
    // Cast onto the approved set: the place and the framing are already fixed in the first image.
    const timedCast = (!shot.stillBeat || shot.stillBeat === "before") && /\b\d+(?:\.\d+)?\s*s\b/.test(shot.action);
    const staging = stagingBlock(ctx);
    const prompt = joinParas(
      `Edit the first attached image. It is the set of this shot, a ${sizeEn(shot)}, already framed by the camera. Add the people and objects of the shot into it, standing on its ground, at the distances given, lit by its light.`,
      setLayout(ctx),
      `IN THE FRAME: ${sentence(shot.action || shot.description)}`,
      spatialPromptLine(ctx.spatial, ctx.assets) && sentence(spatialPromptLine(ctx.spatial, ctx.assets)),
      refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_GUIDE_BLOCK,
      fixedPlaceBlock(ctx, refs),
      staging,
      moment === "end"
        ? "THE MOMENT: this still is the last frame of the shot, after the action has played out. It shows the final position, pose and expression described above. Exactly one instant is shown."
        : timedCast &&
        "THE MOMENT: this still is the opening frame of the shot, at 0 s. Everyone is in their starting position and starting pose, already alive, caught mid-breath; none of the timed beats above has happened yet. Exactly one instant is shown.",
      byKind(ctx, "character").length >= 2 && COMPOSITION_CAST,
      "PROTECTED: the place and every object already in the first image, the camera position, height and angle, the lens, the framing, the light direction and colour, the grade and the grain stay exactly as they are. Nothing else is added, moved or removed.",
      NO_TEXT_IMAGE,
      clocks,
      joinParas(referenceParagraph(refs, ctx), peopleParagraph(ctx, !!staging, refs)),
      stillRules(bible),
      shot.notes && sentence(shot.notes),
      bible.look ? sentence(bible.look) : DEFAULT_FINISH,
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
  const timed = (!shot.stillBeat || shot.stillBeat === "before") && /\b\d+(?:\.\d+)?\s*s\b/.test(shot.action);
  const people = byKind(ctx, "character").length;
  const staging = stagingBlock(ctx);
  const prompt = joinParas(
    camera,
    ctx.sharedSetShotId && refs[0]?.role === "set" && "The first reference is the same prepared location. Preserve its occupied surfaces and reframe for this camera. Only add the cast and missing details.",
    setLayout(ctx),
    people >= 2 && COMPOSITION,
    `IN THE FRAME: ${sentence(shot.action || shot.description)}`,
    spatialPromptLine(ctx.spatial, ctx.assets) && sentence(spatialPromptLine(ctx.spatial, ctx.assets)),
    refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_GUIDE_BLOCK,
    fixedPlaceBlock(ctx, refs),
    staging,
    moment === "end"
      ? "THE MOMENT: this still is the last frame of the shot, after the action has played out. It shows the final position, pose and expression described above. Exactly one instant is shown."
      : timed &&
      "THE MOMENT: this still is the opening frame of the shot, at 0 s. Everyone is in their starting position and starting pose, already alive, caught mid-breath; none of the timed beats above has happened yet. Exactly one instant is shown.",
    NO_TEXT_IMAGE,
    clocks,
    joinParas(referenceParagraph(refs, ctx), peopleParagraph(ctx, !!staging, refs)),
    lightParagraph(bible, shot, true),
    shot.notes && sentence(shot.notes),
    bible.look ? sentence(bible.look) : DEFAULT_FINISH,
  );
  return { prompt, refs };
}

/**
 * The empty set of a shot: the location plate rephotographed from this shot's camera, with nobody
 * in it. The user approves the place and the composition before the cast is added (compileKeyframe).
 */
export function compileShotSet(ctx: PromptContext): { prompt: string; refs: RefSlot[] } {
  const { shot, project } = ctx;
  const objects = setObjects(ctx);
  const layout = setLayout(ctx);
  const camera = shot.camera.replace(/\b(?:the )?(?:woman|man|girl|boy|person|character)\b[^,;.]*|\b(?:him|her|them)\b/gi, "the vacant blocking mark");
  const bible = scopeBibleToShot(project.bible, ctx, new Set(byKind(ctx, "location").map((asset) => asset.id)));
  let refs: RefSlot[] = [];
  const loc = byKind(ctx, "location")[0];
  const place = loc ? resolveLocationView(project, shot, loc) : undefined;
  const plate = place?.ref;
  if (loc && plate)
    refs.push({ mediaId: plate.mediaId, role: plate.role, assetId: loc.id, scope: `${loc.handle || "the location"}, ${plate.role === "reverse" ? "reverse view" : "master view"} — the real place: its architecture, materials, trees, lights and colours are kept exactly; only the camera moves` });
  // Optional camera-specific spatial guide: added only when a fresh render exists and the model accepts content images.
  if (ctx.spatialGuideEnabled && ctx.spatialGuide) {
    refs.push({ ...ctx.spatialGuide, role: "spatial-guide", scope: SPATIAL_GUIDE_SCOPE });
  }
  for (const asset of objects) {
    const ref = asset.refs.find(r => r.role === "object");
    if (ref) refs.push({ assetId: asset.id, role: "object", mediaId: ref.mediaId, scope: asset.handle + " design only; ignore the studio backdrop, scale and viewpoint" });
  }
  refs = imageScopes(ctx, refs);
  const light = stripSteamText(lightFor(bible, shot) ?? "");
  const geography = architectureGeography(bible.geography);
  const look = cleanEmptyPlaceText(bible.look);
  const description = loc ? cleanEmptyPlaceText(loc.description) : "the location of the shot";
  const clocks = placeClockRules(ctx).join(" ");
  const reverse = shot.view === "reverse";
  const fixedPlace = placeFacts(loc, project.bible, reverse ? "reverse" : "master", description, !!plate);
  const hasPlateRef = refs.some((r) => r.role === "plate" || r.role === "reverse");
  const prompt = joinParas(
    layout ? "A cinematic still of the prepared set before the cast enters. Keep the architecture and install the listed objects on their actual support surfaces. The location reference shows the site before installation."
      : hasPlateRef
      ? `Rephotograph the place in the attached image from a new camera position, as the empty set of one shot of a film. Nothing in the place changes — the same architecture, materials, trees, lights and colours; only the camera moves.`
      : `A cinematic still photograph of an empty set: ${sentence(description)}`,
    [`Framing: ${sizeEn(shot)}.`, camera && `CAMERA: ${sentence(camera)}`, shot.lens && `Lens: ${sentence(shot.lens)}`].filter(Boolean).join(" "),
    layout,
    layout && refs.map((r, i) => "@image" + (i + 1) + ": " + r.scope + ".").join(" "),
    refs.some((ref) => ref.role === "spatial-guide") && SPATIAL_SET_GUIDE_BLOCK,
    reverse && plate && (plate?.role === "reverse"
      ? "REVERSE VIEW — CRITICAL: the attached image is the same place already seen from the opposite side. Keep its left/right layout exactly as it is; do not mirror it back to the master view. Only the camera position and framing of this shot change; the architecture, landmark count and distances stay identical."
      : "REVERSE VIEW — CRITICAL: this is the opposite side of the attached master view. Left and right swap: whatever the master view put on the left is on the right here, and whatever it put at the far end is now behind the camera, out of frame. The same place, the same landmarks and distances — never a different station."),
    fixedPlace || false,
    SET_COMPOSITION,
    place?.verified?.landmarks && "Verified landmarks: " + sentence(place.verified.landmarks),
    layout ? "Unoccupied set: zero people, faces, silhouettes, reflections of people, drivers, passengers or animals. Only the architecture and listed set objects. Leave the cast marks vacant."
      : "THE SET IS EMPTY: no people, no animals, no trains, no locomotives, no machines, no creatures, no vehicles anywhere in the frame. Only the place. Every train, vehicle or object of the story is added later, in the shot keyframe, never here.",
    geography && `The place, fixed in every shot: ${sentence(geography)}`,
    light && sentence(light),
    !lightIsFixed(bible, shot) && "This still shows the first instant of that light, before anything in it changes.",
    NO_TEXT_IMAGE,
    clocks,
    look ? sentence(look) : DEFAULT_FINISH,
  );
  return { prompt, refs };
}

/** Plate A: the empty location, master view (scenecraft). */
export function compileLocationPlate(asset: Asset, bible: Bible, view: "master" | "reverse" = "master", clockLine = ""): string {
  const look = cleanEmptyPlaceText(stripRosterFromLook(bible.look));
  const description = cleanEmptyPlaceText(asset.description);
  const geography = architectureGeography(bible.geography);
  const light = stripSteamText(lightFor(bible) ?? "");
  return joinParas(
    view === "master"
      ? `A cinematic still photograph of ${asset.handle || "the location"}, completely unoccupied, establishing the master view. This is an architectural location reference, never a story frame.`
      : `A cinematic still photograph of the same location as the attached plate, the reverse angle: the camera now looks back toward where the attached view was shot from, so left and right swap. Keep the same landmarks, counts and distances — do not invent a different station. The attached master is for architecture and materials only; remove any accidentally visible person, human silhouette or reflection from this reverse view.`,
    placeFacts({ ...asset, description }, bible, view, undefined, view === "reverse") || (view !== "reverse" && description && sentence(description)),
    // HANAMI: the description and locks are written from the master view; unless the mirror is spelled out, the model repaints the master.
    // The reverse view starts from the attached master plate, so the image carries the architecture and only geometry is mirrored.
    view === "reverse" &&
      "REVERSE VIEW — CRITICAL: this is the same place as the attached master plate seen from the opposite side. Everything the attached view shows on the left is now on the right of the frame, and everything on the right is now on the left. Whatever the attached view shows at the far end is now behind the camera, out of frame and never visible; the far end of this view is the end the master view was shot from. Keep the same architecture, landmarks, counts, distances, materials and light — never a different station.",
    view === "reverse" && geography && `The map, with its reverse view: ${sentence(geography)}`,
    view === "master" && geography && `Fixed place map: ${sentence(geography)}`,
    NO_TEXT_IMAGE,
    asset.locks.length > 0 && `${view === "reverse" ? "Facts written for the master view (mirror them): " : ""}${asset.locks.map(sentence).join(" ")}`,
    "THE PLATE IS EMPTY — CRITICAL: the final image contains zero people: no person, face, body, human silhouette, reflection, crowd or figure, near or distant. Also no animals, trains, locomotives, vehicles, luggage or story props. If any person appears in an input reference, remove that person completely. This is an unoccupied architecture-only location reference; story characters and objects are added later in a shot keyframe, never in a master or reverse plate.",
    clockLine,
    light && sentence(light),
    look ? sentence(look) : DEFAULT_FINISH,
  );
}

/** Placement in a place or beside a person belongs to the shot, never to the object's reference sheet. */
function objectOnlyDescription(text: string): string {
  const cleaned = text
    .replace(/(?:,\s*)?\b(?:stopped|parked|standing|resting|hanging|placed|lying|sitting|moored|docked)\s+(?:beside|next to|by|at|on|from|under|above|in|against|outside|inside)\b[^.;,(]*/gi, "")
    .replace(/(?:,\s*)?\b(?:at the feet of|at the side of|beside|next to|in front of)\b[^.;,(]*/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/[;,]\s*([.!?])/g, "$1")
    .trim();
  return cleaned || text.trim();
}

/** A multi-unit or very long prop (train, ship, aircraft…) cannot be shown twice side by side. */
const LONG_VEHICLE = /\b(?:locomotives?|locomotoras?|steam\s+train|trains?|tren(?:es)?|tram|railcar|carriages?|coaches|vagones?|ships?|ferries|ferry|boats?|yachts?|planes?|aircraft|airliners?|buses|bus|trucks?|convoy)\b/i;
function isLongVehicle(asset: Asset): boolean {
  return asset.kind === "prop" && LONG_VEHICLE.test(`${asset.name} ${asset.handle} ${asset.description}`);
}

/** A prop on flat grey: design only, size and exact counts stated in text. */
export function compilePropPlate(asset: Asset, fromReference = false): string {
  const object = objectOnlyDescription(asset.description);
  const wholeName = (asset.handle || "object").replace(/^(the|a|an)\s+/i, "");
  const body = fromReference
    ? `The object is the exact ${wholeName} shown in the attached reference — copy its design unchanged, never redesign or recolour it.`
    : `The object: ${sentence(object)}`;
  if (isLongVehicle(asset)) {
    return joinParas(
      `A product-reference photograph of ONE entire object, shown ONCE in a single complete side view (a slight three-quarter angle is allowed only if the whole object still fits): the whole ${wholeName} from its front end to its back end, every unit in one unbroken row, both ends well inside the frame with grey space around them. Never cropped, never cut by a frame edge, never split into two views, never repeated.`,
      body,
      asset.scale && `Real size: ${sentence(asset.scale)}`,
      asset.locks.length > 0 && asset.locks.map(sentence).join(" "),
      clockPromptLine(asset),
      "Every unit described is visible and counted in that single view: none hidden, none missing, none cropped, none repeated, no extra units. Show the object complete and isolated on a plain flat seamless 18% neutral grey background, evenly lit: no station, no platform, no track, no building, no place, no ground line, no people, no scenery, no other vehicles, no cast shadows and no baked-in lighting.",
      NO_TEXT_IMAGE,
    );
  }
  return joinParas(
    `A product-reference photograph of ONE object, shown twice side by side: a straight front view and a three-quarter view, both complete and uncropped. ${body}`,
    asset.scale && `Real size: ${sentence(asset.scale)}`,
    asset.locks.length > 0 && asset.locks.map(sentence).join(" "),
    clockPromptLine(asset),
    "Object only, complete and isolated on a plain flat seamless 18% neutral grey background, evenly lit: no place, no building, no platform, no ground line, no people, no surroundings, no extra objects, no cast shadows and no baked-in lighting.",
    NO_TEXT_IMAGE,
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
