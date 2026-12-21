import type { Asset } from "@/lib/domain/types";
import { GREY_BACKDROP, NO_TEXT_IMAGE } from "./blocks";
import { hairstyleLock, joinParas, sentence } from "./context";

/**
 * castkit-v1 compiler: character references on flat 18% grey, always frontal.
 * Station 0 face lock → station 2 outfit → station 4 three-panel sheet
 * (skills/castkit-v1/SKILL.md). Wardrobe is approved in text before generating.
 */

/** Words that mark a sentence as wardrobe or a carried object, not the face or body. */
const WARDROBE = /\b(wear(s|ing)?|outfit|dress(ed)?|coat|raincoat|jacket|blazer|hoodie|hood|shirt|t-shirt|blouse|sweater|jumper|cardigan|vest|top|jeans|trousers|pants|shorts|skirt|yukata|kimono|obi|sash|uniform|socks|tabi|shoes|trainers|sneakers|boots|sandals|geta|heels|hat|cap|scarf|towel|gloves?|belt|bag|backpack|strap|camera|watch|necklace|earrings?|bracelet|ring|glasses|sunglasses|apron|cloak|armou?r)\b/i;

/**
 * Station 0 locks identity only: the description minus its wardrobe sentences,
 * so the face lock never fights its own "plain neutral top" (castkit: the
 * outfit comes at station 2). Keeps everything if nothing would be left.
 */
export function faceOnly(description: string): string {
  const sentences = description.match(/[^.!?]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const kept = sentences.map(x => x
    .replace(/[,;]?\s+(?:(?:and )?(?:wears?|wearing|dressed in)\b|in (?:a |an |the )?(?=[^,.;]*\b(?:coat|jacket|dress|shirt|uniform)\b)).*$/i, ".")
  ).filter(x => !WARDROBE.test(x) && !/^(?:standing|sitting|walking) (?:at|on|in|by)\b/i.test(x));
  return (kept.length ? kept : sentences).join(" ");
}

/**
 * Station 2 dresses the face from the attached reference: only the wardrobe
 * sentences, so the text never redescribes (and fights) the face. Keeps
 * everything if the description has no wardrobe sentence.
 */
export function wardrobeOnly(description: string): string {
  const sentences = description.match(/[^.!?]+[.!?]*/g)?.map((x) => x.trim()).filter(Boolean) ?? [];
  const kept = sentences.filter((x) => WARDROBE.test(x));
  return (kept.length ? kept : sentences).join(" ");
}

const referenceMouth = (asset: Asset) =>
  asset.dentalReference === "slightly-parted"
    ? "lips very slightly parted, revealing a natural sliver of upper teeth, without smiling"
    : "lips closed";

export function compileFaceLock(asset: Asset): string {
  const identity = faceOnly(asset.description);
  const traits = asset.locks.filter(lock => !WARDROBE.test(lock) && /\b(hair|eyes?|brows?|freckles|skin|beard|moustache|hairline)\b/i.test(lock)
    && !identity.toLowerCase().includes(lock.toLowerCase()));
  return joinParas(
    `A chest-up character reference photograph of one person, head dead-on to camera, squared and level, eyes directly into the lens, neutral relaxed expression, ${referenceMouth(asset)}. ${sentence(identity)}`,
    ...traits.map(sentence),
    hairstyleLock(asset),
    "A plain neutral top with no logos. No jewelry, no makeup beyond natural skin.",
    GREY_BACKDROP,
    "Flat, soft, even frontal light with no shadows on the face. Every facial plane, the eyes, brows, nose, lips and hairline read at maximum detail.",
    NO_TEXT_IMAGE,
  );
}

export function compileOutfit(asset: Asset): string {
  return joinParas(
    "A full-body character reference of the same person as the attached face reference, standing relaxed, body angled about twenty degrees, eyes to camera, framed head to toe with the footwear entirely in frame.",
    "The face, bone structure, skin tone and hair come only from the attached face reference; its top and its lighting are not used.",
    hairstyleLock(asset),
    `The outfit: ${sentence(wardrobeOnly(asset.description))}`,
    asset.locks.length > 0 && asset.locks.map(sentence).join(" "),
    GREY_BACKDROP,
    NO_TEXT_IMAGE,
  );
}

export function compileSheet(asset: Asset): string {
  const hasFaceAndOutfit = asset.refs.some((r) => r.role === "face") && asset.refs.some((r) => r.role === "outfit");
  return joinParas(
    "A three-panel character reference sheet of one person on a single wide canvas, every panel frontal and level:",
    "LEFT PANEL — full-body front view WITHOUT the head: the figure cropped cleanly at the neck so the collar reads as an empty opening, showing the complete outfit and footwear.",
    "CENTRE PANEL — full-body back view, the same outfit seen from behind, the hair visible, skin tone identical to the front.",
    `RIGHT PANEL — tight chest-up face lock, the head dead-on to camera, eyes into the lens, neutral expression, ${referenceMouth(asset)}; no three-quarter turn, no tilt.`,
    "The face, skin and hair come from the attached face reference; the outfit comes from the attached outfit reference. Their backdrops and lighting are not used.",
    hairstyleLock(asset),
    // The attached face and outfit already show every detail: repeating the description here
    // makes the model redraw and transform them.
    !hasFaceAndOutfit && sentence(asset.description),
    asset.locks.length > 0 && asset.locks.map(sentence).join(" "),
    GREY_BACKDROP,
    NO_TEXT_IMAGE,
  );
}
