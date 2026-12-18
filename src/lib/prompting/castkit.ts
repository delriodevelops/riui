import type { Asset } from "@/lib/domain/types";
import { GREY_BACKDROP, NO_TEXT_IMAGE } from "./blocks";
import { joinParas, sentence } from "./context";

/**
 * castkit-v1 compiler: character references on flat 18% grey, always frontal.
 * Station 0 face lock → station 2 outfit → station 4 three-panel sheet
 * (skills/castkit-v1/SKILL.md). Wardrobe is approved in text before generating.
 */

export function compileFaceLock(asset: Asset): string {
  return joinParas(
    `A chest-up character reference photograph of one person, head dead-on to camera, squared and level, eyes directly into the lens, neutral relaxed expression, lips closed. ${sentence(asset.description)}`,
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
    `The outfit: ${sentence(asset.description)}`,
    asset.locks.length > 0 && asset.locks.map(sentence).join(" "),
    GREY_BACKDROP,
    NO_TEXT_IMAGE,
  );
}

export function compileSheet(asset: Asset): string {
  return joinParas(
    "A three-panel character reference sheet of one person on a single wide canvas, every panel frontal and level:",
    "LEFT PANEL — full-body front view WITHOUT the head: the figure cropped cleanly at the neck so the collar reads as an empty opening, showing the complete outfit and footwear.",
    "CENTRE PANEL — full-body back view, the same outfit seen from behind, the hair visible, skin tone identical to the front.",
    "RIGHT PANEL — tight chest-up face lock, the head dead-on to camera, eyes into the lens, neutral expression, lips closed; no three-quarter turn, no tilt.",
    "The face, skin and hair come from the attached face reference; the outfit comes from the attached outfit reference. Their backdrops and lighting are not used.",
    sentence(asset.description),
    asset.locks.length > 0 && asset.locks.map(sentence).join(" "),
    GREY_BACKDROP,
    NO_TEXT_IMAGE,
  );
}
