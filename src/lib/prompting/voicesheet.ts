import type { Asset } from "@/lib/domain/types";
import { MUSIC_TAIL, NO_TEXT_VIDEO, SKIN_TAIL } from "./blocks";
import { sentence } from "./context";

/**
 * voicesheet-v1 stage 7: the speaking video character reference. One Seedance
 * clip on flat grey, two panels: the RIGHT panel is one unbroken close-up
 * lip-syncing the character's tagged pangram from the voice video; the LEFT
 * panel is a montage of full-body turns and outfit inserts
 * (skills/voicesheet-v1/SKILL.md, template filled from the asset's data).
 *
 * Muestreo de prompts (RE #27→#28) reuses the finished clip in every scene as the reference
 * for face, hair, voice, expression and performance — never the outfit, which
 * always comes from the sheet. See voiceSheetScope.
 */

/** Left-panel timing from the voice video's whole-second length (skill table). */
export function voiceSheetTiming(seconds: number) {
  const t = Math.max(5, Math.min(15, Math.round(seconds)));
  const n = Math.min(7, Math.floor(t / 2));
  return { t, n, first: t - 2 * (n - 1) };
}

/** The pangram without its emotion tags, as the words the mouth forms. */
export const untagged = (sample: string) => sample.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();

/** The tags in order, each with the words it covers. */
export function tagBeats(sample: string): { tag: string; words: string }[] {
  const beats: { tag: string; words: string }[] = [];
  const re = /\[([^\]]+)\]([^[]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sample))) beats.push({ tag: m[1].trim().toLowerCase(), words: m[2].trim() });
  return beats;
}

/** One visible facial beat per emotion tag (skill: "map each tag to one movement and one facial beat"). */
const BEATS: [RegExp, string][] = [
  [/laugh|chuckl|giggl/, "the cheeks lift and the eyes crease, a real laugh breaking through the words, the shoulders giving a small bounce"],
  [/cheer|bright|happy|delight|excit/, "the brows lift, the eyes open wide and bright, the mouth corners up"],
  [/playful|teas|smil/, "a lopsided half-smile, one brow raised, the head tipping a few degrees"],
  [/serious|still/, "the smile drops in one beat, the brows level, the gaze fixes"],
  [/whisper|quiet|soft/, "the voice drops, the head draws in a touch, the lips barely parting, the eyes going wide and careful"],
  [/firm|hard|stern|command/, "the jaw sets, the brows draw down, the chin lowers, the gaze steady and hard"],
  [/nervous|uneasy|unsure|hesitant/, "a thin uncertain smile, the eyes flicking aside and back, a quick swallow"],
  [/scared|afraid|fear|panic/, "the brows pull up and together, the eyes widen, the breath catches high in the chest"],
  [/sigh|tired|resign/, "the shoulders drop on an audible exhale, the eyelids heavy for a beat, a small rueful smile"],
  [/shout|yell|angry/, "the mouth opens wide on the shout, the neck tenses, the brows slam down"],
];
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const beatFor = (tag: string) => BEATS.find(([re]) => re.test(tag))?.[1] ?? `a clear visible change of expression for "${tag}"`;

/** Head-turn style from the voice design (skill table "The head turn"). */
function headStyle(design: string): { name: string; path: string; shoulders: string; breath: string } {
  const d = design.toLowerCase();
  if (/\b(quick|decisive|sharp|alert)\b/.test(d))
    return { name: "quick, decisive", path: "brisk, clean turns that land and hold, a fast snap toward camera-left on the sharp line and a hard still hold at the end", shoulders: "the shoulders stay square, small and controlled", breath: "a quick decisive breath" };
  if (/\b(timid|shy|sweet|gentle)\b/.test(d))
    return { name: "timid, sweet", path: "small, soft, hesitant drifts with downward glances, a small jump on any startle", shoulders: "the shoulders barely move", breath: "a small shy breath" };
  if (/\b(cool|controlled|calm|minimal|cold)\b/.test(d))
    return { name: "cool, controlled", path: "slow, minimal, precise turns with long holds and one sharp clipped turn at the peak", shoulders: "the shoulders stay almost still", breath: "a slow even breath" };
  if (/\b(aggressive|tough|hard|menacing)\b/.test(d))
    return { name: "aggressive, tough", path: "chin down, heavy deliberate turns and a small forward push on the loudest line", shoulders: "the shoulders square and lead each push", breath: "a short hard breath through the nose" };
  if (/\b(bratty|chaotic|bouncy|hyper)\b/.test(d))
    return { name: "bratty, chaotic", path: "quick bouncy turns swaying on the rhythm, snapping on the loud line", shoulders: "the shoulders bounce with the rhythm", breath: "a quick playful breath" };
  return { name: "warm, open", path: "easy, generous turns, leaning in a little on the warm lines, eyes moving past the lens and back", shoulders: "the shoulders move a little with each turn", breath: "an easy open breath" };
}

/** Words with a closed-lip consonant (b, p, m, and v in Spanish), for the lip-seal line. */
function lipSealWords(text: string): string {
  const words = text.match(/[\p{L}']+/gu) ?? [];
  const seal = [...new Set(words.filter((w) => /[bpmv]/i.test(w)).map((w) => w.toLowerCase()))];
  return seal.length ? seal.map((w) => `"${w}"`).join(", ") : "every word with a closed-lip consonant";
}

const language = (design: string) => {
  const m = design.match(/native ([A-Z][a-z]+(?: [A-Z][a-z]+)?) accent/);
  return m ? `${m[1]}, with natural native pronunciation` : "the language of the recording, with natural native pronunciation";
};

/** The scope a finished voice sheet carries when it is attached to a scene (muestreo de prompts RE #27→#28). */
export const voiceSheetScope = (sheetTag: string) =>
  `a video character reference of ${sheetTag}: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit, which comes only from ${sheetTag}. Its grey field, panel layout and framing are never reproduced`;

/** Compile the two-panel speaking reference prompt for a character with a voice clip. */
export function compileVoiceSheet(asset: Asset, voiceSeconds: number): string {
  const v = asset.voice;
  if (asset.kind !== "character" || !v?.sample.trim()) throw new Error("La hoja de voz necesita un personaje con frase de muestra");
  const { t, n, first } = voiceSheetTiming(voiceSeconds);
  const words = untagged(v.sample);
  const beats = tagBeats(v.sample);
  const style = headStyle(v.design);
  const hasFace = asset.refs.some((r) => r.role === "face");
  const person = /\b(woman|girl|female)\b/i.test(asset.description + v.design) ? "woman" : /\b(man|boy|male)\b/i.test(asset.description + v.design) ? "man" : "person";
  const [they, their, them] = person === "woman" ? ["she", "her", "her"] : person === "man" ? ["he", "his", "him"] : ["they", "their", "them"];
  const They = they[0].toUpperCase() + they.slice(1);
  const Their = their[0].toUpperCase() + their.slice(1);
  const inserts = ["the top of the outfit and its construction, collar to hem", "the hands and anything carried or worn at the chest or wrists", "the hips, the waistband and the trouser or skirt line", "the footwear, one heel lifting as the weight shifts"];
  const left: string[] = [
    `LEFT panel, shot 1, full body: a turn on the spot, ${style.name}, to ${their} OWN left, from front through three-quarter toward profile.`,
    `LEFT panel, shot 2, full body: ${their} back to the lens, weight shifting from one hip to the other — the hair from behind, the back of every garment, the heels of the footwear.`,
    `LEFT panel, shot 3, full body: ${their} right side in profile, completing the turn back to front and settling, a glance toward camera-right.`,
  ];
  for (let i = 4; i <= n; i++) left.push(`LEFT panel, shot ${i}, insert: ${inserts[(i - 4) % inserts.length]}.`);
  const acting = beats.length
    ? beats.map((b, i) => `${i === 0 ? "first" : i === beats.length - 1 ? "last" : "then"}, on "${b.words.replace(/[.!?¡¿,…]+$/u, "")}" (${b.tag}), ${beatFor(b.tag)}`).join("; ")
    : "the face follows the meaning of each phrase in order";

  return [
    `Two side-by-side panels, total ${t} seconds. The LEFT panel is a montage of ${n} shots with hard cuts inside the left panel only — shot 1 runs ${first} seconds, shots 2 through ${n} run 2 seconds each. The RIGHT panel is 1 continuous shot for the full ${t} seconds, never cutting. No transitions, no dissolves. All footage real-time, no slow motion, no speed ramping anywhere.`,
    "Style: 8K photorealism, high dynamic range, large-format film look. NOT a 3D render, NOT a game engine, NOT a game-cutscene aesthetic, NOT a cartoon.",
    "Operating style: clean studio character-reference capture, in-camera feel, tactile textures, photochemical look.",
    `Texture: matte non-reflective surfaces, the outfit's real materials, no digital gloss, no plastic sheen.`,
    "Skin: pore-level realism, fine vellus hair, natural asymmetry, no smoothing, no retouching.",
    "Technical: real-time 24fps, true 180-degree shutter with a real 1/48 second exposure on every frame, genuine photographic motion blur, each frame blending smoothly into the next. No flicker, no warping, no morphing, no frame interpolation, no frame blending, no ghosting, no high-shutter video crispness.",
    NO_TEXT_VIDEO,
    `THE SPEECH IS THE PRIMARY SUBJECT — CRITICAL: in the RIGHT panel the ${person} speaks out loud to the attached voice recording in @video1, in ${language(v.design)}, every syllable formed on ${their} lips in time with it, for its full length. ${They} is the speaker of this recording, never mouthing along. The words, in order: "${words}" Every closed consonant lands as a complete visible lip seal held a beat before releasing — both lips press fully together on ${lipSealWords(words)}. Open vowels are held open, the jaw working with the phrasing, never lazily half-open or mumbling. ${Their} mouth is the focus of the right panel.`,
    `THE HEAD TURN AND THE MOUTH — CRITICAL: in the right panel ${they} turns ${their} head naturally while speaking, so the camera reads ${their} facial expressions and bone structure from several angles: ${style.path}. Every turn stays about fifteen to twenty degrees either side of front. ${Their} mouth stays unobstructed and clearly readable in every frame and at every angle. Nothing ever covers it — no hand, no hair, no collar, strap or accessory.`,
    `THE TWO PANELS — CRITICAL: the frame is two equal side-by-side vertical panels on one continuous flat neutral 18% gray field, separated by a thin straight seam of the same gray. Every cut happens inside the LEFT panel only; the RIGHT panel runs unbroken through every left-panel cut, its performance never jumping, resetting, or pausing. Only the right panel speaks — in the left panel ${their} face is fully visible and sharp, ${their} mouth closed, never forming words, never mouthing along with the recording. The two panels never mirror each other or move in sync. The layout never shifts, resizes, or merges.`,
    [
      "ASSETS:",
      `@image1 = identity and wardrobe reference only — face, hair, skin and outfit copy unchanged from the attached sheet; never redesign or recolour them. Its layout, panel arrangement, and framing are never reproduced.${asset.locks.length ? " " + asset.locks.map(sentence).join(" ") : ""} THIS SCENE: standing alone on the gray field. ${Their} face identical in both panels. 100% match to the reference.`,
      hasFace && `@image2 = face and bone structure only; its hair, wardrobe, and framing are not used.`,
    ]
      .filter(Boolean)
      .join("\n"),
    `GEOMETRY MAP: LEFT panel — each montage shot centred on ${their} body against the bare gray field. RIGHT panel — tight close-up from just above the crown of ${their} head to just below the top of the neckline, ${their} body angled slightly toward camera-left while the head turns on the neck. ${They} is sharp in every shot, the gray field behind softly falling off. Nobody else is in either panel.`,
    `FIRST FRAME: already in motion in both panels — the left panel already mid-turn, the right panel already drawing ${style.breath} before the first word. No empty establishing hold, no static frame.`,
    `LENS LOCK LEFT, shots 1–3 = 84° (24mm) full body head to shoe soles with clear gray margin above and below, kept at distance so proportions stay true, no edge distortion.${n > 3 ? ` LENS LOCK LEFT, shots 4–${n} = 12° (180mm) tight detail inserts.` : ""} LENS LOCK RIGHT = 18° (120mm) — a LONG lens, strong compression, the gray thrown soft, only ${their} face sharp. NOT wide-angle, no deep focus. No focal drift within any shot.`,
    "CAMERA: locked-off for every shot in both panels, real tripod weight, no movement. The stillness of the frame is the subject.",
    `LIGHT: relight from scratch overriding reference lighting. One broad, very soft diffused key from the front and slightly above, warm-neutral, wrapping evenly, faithful skin, a gentle soft triangle of light on the shadow cheek in the right panel that travels naturally across the face as the head turns, showing the brow, cheekbone, and jaw from each angle. The background is completely shadowless — no cast shadow from ${their} body on the field or floor at any point, the gray evenly lit edge to edge. Soft highlights travel along any shiny material or hardware. Blacks lifted, highlights rolled off softly.`,
    `ATMOSPHERE: the air carries real density at every depth — a continuous soft scattering gradient from the lens to the gray field, blacks lifted on the darkest garments, the field falling off gently behind ${them}. Low macro contrast; high micro contrast — the outfit's textures, individual hair strands, skin pores, and hardware. ${They} moves through the air without disturbing it. No plumes, no wisps, no beams, no rays. Nothing in the air is emitted by anything.`,
    ["ACTION:", ...left, `RIGHT panel, throughout: ${they} speaks with the recording while the head turns as described, ${their} eyes moving past the lens toward camera-left and back, never into the lens. ${cap(sentence(style.shoulders))} Most of the movement lives in the neck, the jaw, and the face.`, `Micro-motion: breathing in a ${style.name.split(", ")[0]} rhythm, hair shifting and settling on every head movement, fabric creasing and settling. Nothing in the environment moves.`].join("\n"),
    `PHYSICS: real gravity and bodyweight — the footwear planting and pivoting with weight transfer through the hips, garments and anything carried swinging and settling, hair moving with real weight. ${They} stands firmly grounded on the shadowless floor. Nothing floats, nothing slides.`,
    `ACTING: RIGHT panel — the presence is ${style.name}, with active brows and eyes matched to each line in order: ${acting}. Every expression lives in real facial muscle, never a frozen mask, never dead eyes. LEFT panel — the carriage is ${style.name}, with a neutral face with natural blinking and small idle shifts of the eyes, never mannequin-stiff.`,
    `AUDIO: the attached clip @video1 is the sole and complete audio source for this sequence. Generate no additional audio of any kind — no room tone, no foley, no ambience, no breath, no added dialogue. ${MUSIC_TAIL}`,
    `LOCKS: two panels held for the full take — the left panel a ${n}-shot outfit montage from three full-body angles${n > 3 ? ` into ${n - 3} detail insert${n - 3 === 1 ? "" : "s"}` : ""}, the right panel one unbroken close-up speaking with the recording while the head turns through about fifteen to twenty degrees either side of front. Cuts stay inside the left panel. One ${person}, identical to @image1 throughout — face, hair, skin and outfit stay exactly as the attached sheet shows them. Only the right panel speaks; the left panel mouth stays closed. Speech applies per THE SPEECH. The background stays completely shadowless and the light stays soft and identical across both panels. The air holds uniform density. ${SKIN_TAIL}`,
  ].join("\n\n");
}
