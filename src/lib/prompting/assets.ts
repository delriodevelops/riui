import type { Asset, Bible, RefRole, VisualVariant } from "@/lib/domain/types";
import { baseRef, EMPTY_BIBLE } from "@/lib/domain/types";
import { referenceAspect } from "@/lib/domain/reference-aspects";
import { NO_TEXT_IMAGE } from "./blocks";
import { joinParas, sentence } from "./context";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
import { compileFaceLock, compileOutfit, compileSheet } from "./castkit";
import { compileLocationPlate, compilePropPlate } from "./scenecraft";
import { placeClockLine } from "./clocks";
import { lintPrompt, type Issue } from "./lint";

/**
 * Reference images for assets, in the order the skills build them:
 * character face → outfit (with the face) → sheet (with both);
 * location master plate → reverse (with the master); prop on grey.
 */
export interface AssetCompiled {
  prompt: string;
  /** Media ids attached, in order. */
  refs: string[];
  aspect: string;
  skill: "castkit" | "scenecraft";
  issues: Issue[];
}

export function compileVisualVariant(asset: Asset, variant: VisualVariant, anchor: string): AssetCompiled {
  const face = asset.kind === "character" ? baseRef(asset, "face")?.mediaId : undefined;
  const hasFace = !!face && face !== anchor;
  const prompt = joinParas(
    "TARGET: Edit the first attached approved reference of the same " + (asset.kind === "character" ? "character." : "object."),
    "CHANGE: " + sentence(variant.change),
    "PROTECTED: Keep identity, proportions, pose, view, background, scale and all details outside the requested change. Keep the existing panel layout if the input is a sheet.",
    hasFace && "The second image governs face and hair only. Do not copy its wardrobe, framing or light.",
    NO_TEXT_IMAGE,
  );
  return { prompt, refs: hasFace ? [anchor, face] : [anchor], aspect: referenceAspect(variant.role), skill: asset.kind === "character" ? "castkit" : "scenecraft", issues: [] };
}

const refOf = (a: Asset, role: RefRole) => baseRef(a, role)?.mediaId;

/**
 * The light text a plate edit may carry: sentences about people, faces or things "in frame" are
 * dropped, because an empty plate given them adds them (HANAMI: "the lantern eyes of the steel fox
 * when it is in frame" put a fox on the lanterns-off plate).
 */
const PEOPLE = /\b(face|faces|hair|skin|eyes?|friends?|people|person|man|woman|men|women|figures?|characters?|actors?|in frame)\b/i;
/**
 * The bible's light, for a reverse plate: sentences anchored to a landmark ("behind the torii",
 * "beyond the gate") describe the master view and made the model put that landmark in the reverse.
 */
const ANCHORED = /\b(behind|beyond|past|through|under|in front of) the\b/i;
export function reverseOnly(text: string): string {
  return (text.match(/[^.!?]+[.!?]*/g) ?? []).map((x) => x.trim()).filter((x) => x && !ANCHORED.test(x)).join(" ");
}

export function placeOnly(text: string): string {
  return (text.match(/[^.!?]+[.!?]*/g) ?? [])
    .map((x) => x.trim())
    .filter((x) => x && !PEOPLE.test(x))
    .map((x) => sentence(x))
    .join(" ");
}

/**
 * A plate in another light state: an edit of the base plate, so the place stays identical and only
 * the light changes (HANAMI: after the lanterns went out, shots built from the lit plate relit them).
 */
export function compileLightPlate(asset: Asset, role: "plate" | "reverse", bible: Bible, light: string, from?: string): AssetCompiled {
  const state = bible.lightStates?.find((l) => l.name.toLowerCase() === light.trim().toLowerCase());
  // `from`: relight another light's variant instead of the base (HANAMI: the lanterns-off reverse was
  // the one kept, so the lit reverse is remade from it and both show the same place).
  const base = from ? asset.refs.find((r) => r.role === role && r.light?.toLowerCase() === from.trim().toLowerCase())?.mediaId : refOf(asset, role);
  const prompt = joinParas(
    `Edit the attached image of ${asset.handle || "the location"}. CHANGE: only the light — ${placeOnly(state ? state.light : light)}`,
    (role === "reverse" ? reverseOnly(placeOnly(bible.light || "")) : placeOnly(bible.light || "")) || false,
    role === "reverse" && "This is the reverse view: whatever lies ahead in the master view is now behind the camera — out of frame, only its light reaches the place.",
    "PROTECTED: the place itself stays exactly as in the attached image — the architecture, every object, the trees, the lanterns and their positions, the camera position, the lens, the framing, the grade and the grain. Nothing is added, moved or removed: no people, no animal, no figure, no gate or building that is not already in it. A light source named above that the attached image does not show stays out of frame; only its light reaches the place.",
    NO_TEXT_IMAGE,
  );
  const issues: Issue[] = [];
  if (!state) issues.push({ rule: "unknown-light", severity: "warning", message: `La biblia no tiene el estado de luz «${light}».`, source: "biblia §3" });
  if (!base) issues.push({ rule: "asset-ref-order", severity: "warning", message: from ? `No hay plancha con la luz «${from}» de la que partir.` : "Genera o sube antes la plancha base: la variante de luz es una edición de ella.", source: "skill scenecraft" });
  return { prompt, refs: base ? [base] : [], aspect: "16:9", skill: "scenecraft", issues };
}

/** Trains, large vehicles and fixed pieces of the world are never worn or carried on an outfit. */
const FIXED_OR_LARGE_PROP = /\b(?:locomotives?|locomotoras?|trains?|tren(?:es)?|trams?|railcars?|carriages?|coaches|vagones?|wagons?|ships?|ferries|ferry|boats?|yachts?|planes?|aircraft|airliners?|buses|bus|trucks?|station\s+clocks?|wall\s+clocks?|clocks?|reloj(?:es)?|buildings?|towers?)\b/i;

/**
 * Whether a character carries a prop: its description or locks name the prop by @slug or by its
 * visual handle. HANAMI: the outfit was drawn from text alone and its camera came out unlike the
 * camera prop, so the clips got two different cameras. A character merely mentioning a train
 * ("leaving on the steam train") does not carry it: the prop image must not be drawn from their outfit.
 */
export function carries(character: Asset, prop: Asset): boolean {
  if (character.kind !== "character" || prop.kind !== "prop") return false;
  if (FIXED_OR_LARGE_PROP.test(`${prop.name} ${prop.handle} ${prop.slug}`)) return false;
  const text = [character.description, ...character.locks].join(" ").toLowerCase();
  const handle = prop.handle.toLowerCase().replace(/^(the|a|an) /, "").trim();
  return text.includes(`@${prop.slug.toLowerCase()}`) || (handle.length > 3 && text.includes(handle));
}

export function compileAssetRef(asset: Asset, role: RefRole, bible: Bible = EMPTY_BIBLE, light?: string, from?: string, others: Asset[] = [], aspectOverride?: string): AssetCompiled {
  if (light && (role === "plate" || role === "reverse")) return compileLightPlate(asset, role, bible, light, from);
  let prompt: string;
  let refs: (string | undefined)[] = [];
  let aspect = referenceAspect(role);
  let skill: AssetCompiled["skill"] = "castkit";
  switch (role) {
    case "face":
      prompt = compileFaceLock(asset);
      break;
    case "outfit":
    case "sheet": {
      // Whatever the character carries comes from its prop image, so every shot sees one object.
      const props = others.filter((o) => carries(asset, o) && refOf(o, "object"));
      prompt = role === "outfit" ? compileOutfit(asset) : compileSheet(asset);
      if (props.length)
        prompt = joinParas(prompt, ...props.map((o) => `${cap(o.handle)} is exactly the object in its attached image — shape, proportions, colour and every detail; only the object is taken from that image.`));
      refs = [refOf(asset, "face"), ...(role === "sheet" ? [refOf(asset, "outfit")] : []), ...props.map((o) => refOf(o, "object"))];
      break;
    }
    case "plate": {
      const clockLine = placeClockLine([asset.description, ...asset.locks, bible.look, bible.geography].join(" "), others);
      prompt = compileLocationPlate(asset, bible, "master", clockLine);
      skill = "scenecraft";
      break;
    }
    case "reverse": {
      const clockLine = placeClockLine([asset.description, ...asset.locks, bible.look, bible.geography].join(" "), others);
      prompt = compileLocationPlate(asset, bible, "reverse", clockLine);
      refs = [refOf(asset, "plate")];
      skill = "scenecraft";
      break;
    }
    case "object": {
      // A prop a character already wears on its sheet is copied from it, not redrawn from text.
      const carrier = others.find((o) => carries(o, asset) && (refOf(o, "outfit") || refOf(o, "sheet")));
      if (carrier) {
        prompt = joinParas(`Copy ${asset.handle} exactly as the person carries it in the attached image — shape, proportions, colour and every detail. Only the object is used: the person, the outfit and the background are not.`, compilePropPlate(asset, true));
        refs = [refOf(carrier, "outfit") ?? refOf(carrier, "sheet")];
      } else {
        prompt = compilePropPlate(asset);
      }
      skill = "scenecraft";
      break;
    }
    default:
      throw new Error("Las referencias de estilo se suben, no se generan");
  }
  const attached = refs.filter((r): r is string => !!r);
  const referenceDescriptions = attached.length && (role === "sheet" || role === "reverse" || role === "object")
    ? [{ name: asset.name, description: asset.description }]
    : undefined;
  const issues = lintPrompt({ prompt, kind: "image", skill, names: [asset.name], referenceDescriptions, refCount: attached.length });
  if (attached.length < refs.length)
    issues.unshift({
      rule: "asset-ref-order",
      severity: "warning",
      message: role === "reverse" ? "Genera o sube antes la plancha principal: el contraplano se construye a partir de ella." : "Genera o sube antes la cara (y el vestuario para la hoja): castkit va en ese orden.",
      source: role === "reverse" ? "skill scenecraft" : "skill castkit",
    });
  return { prompt, refs: attached, aspect: aspectOverride || aspect, skill, issues };
}
