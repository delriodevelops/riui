import type { Asset, Bible } from "@/lib/domain/types";
import type { PromptContext } from "./context";
import { occupiedGeography } from "./set-layout";

/** Fixed-elements roster markers written by the structured intake ("CAST · …", "PROPS · …"). */
const ROSTER_MARKER = /\b(?:CAST|PROPS|LOCATION|REPARTO|ATREZZO|LOCALIZACI[OÓ]N)\s*·/;
const ROSTER_SPLIT = /(?=\b(?:CAST|PROPS|LOCATION|REPARTO|ATREZZO|LOCALIZACI[OÓ]N)\s*·)/;

/**
 * Intake notes about the document test itself ("sample for ingestion",
 * "the extractor should detect…") are not visual direction. They reached every
 * prompt and spent characters without describing the film.
 */
const META_RULE = /\b(?:ingesta|extractor|fichas de arriba|la app solo pinta|se describe por completo|sin dar nada por hecho|muestra para probar|material original y neutro|verdad esperada|expected truth|ingestion|neutral sample|sample to test|taking nothing for granted|is described in full)\b|the app only paints|extractor should/i;

export const isMetaBibleRule = (rule: string) => META_RULE.test(rule);

/**
 * `bible.look` is the film's finish. The structured intake used to append the
 * whole fixed-elements roster ("CAST · … PROPS · … LOCATION · …") to it, so
 * every prompt — even an empty location plate — named the cast and every prop
 * and the model painted them. Keep only the look before the first roster entry.
 */
export function stripRosterFromLook(look: string): string {
  if (!ROSTER_MARKER.test(look)) return look;
  return look.split(ROSTER_SPLIT)[0].trim();
}

/** Remove sample/ingestion notes from the bible rules (legacy projects and new imports). */
export function cleanBibleRules(rules: string[]): string[] {
  return rules.map((rule) => rule.trim()).filter((rule) => rule.length > 0 && !isMetaBibleRule(rule));
}

/** Strip the legacy roster dump from the look and meta notes from the rules. */
export function cleanBible(bible: Bible): { look: string; rules: string[]; changed: boolean } {
  const look = stripRosterFromLook(bible.look);
  const rules = cleanBibleRules(bible.rules);
  return { look, rules, changed: look !== bible.look || rules.length !== bible.rules.length || rules.some((rule, i) => rule !== bible.rules[i]) };
}

/** Decorative weather+steam pairs ("fog and steam", "niebla y vapor") have no place in an empty plate. */
const WEATHER_STEAM_PAIR = /(?:[,;]\s*)?(?:\b(?:amid|with|between|con|entre)\s+)?\b(?:fog|mist|haze|niebla|neblina|bruma|smoke|humo)\s+(?:and|y)\s+(?:steam|vapor)\b/gi;
/** Steam/smoke phrases that name a source or bake backlight into an empty place. */
const STEAM_PHRASE = /(?:[,;]\s*)?(?:\b(?:amid|with|between|con|entre)\s+)?(?:\b(?:and|y|e)\s+)?(?:\b(?:backlit|retroiluminad[oa])\s+)?\b(?:steam|vapor|smoke|humo)\b(?!-)(?:\s+(?:from|of|de)\s+(?:the|a|an|la|el|un|una)\s+(?:[A-Za-zÀ-ÿ-]+\s+){0,2}?(?:locomotive|locomotora|train|tren|engine|chimney|chimenea|source|fuente|smokestack))?/gi;

/** A story vehicle named in a sentence; "train station" and "steam-era" are part of the place. */
function mentionsStoryVehicle(text: string): boolean {
  const placeWords = text.replace(/\b(train|railway|railroad)\s+stations?\b/gi, " ").replace(/\b(estaci[oó]n|estaciones)\s+de\s+tren(es)?\b/gi, " ");
  return /\b(?:locomotives?|locomotoras?|carriage(?:s)?|coach(?:es)?|vagones?|wagons?|vehicles?|veh[ií]culos?|steam\s+trains?|tren(?:es)?\s+de\s+vapor)\b|\b(?:train|tren)\b/i.test(placeWords);
}

const tidySpacing = (value: string) => value
  .replace(/\s{2,}/g, " ")
  .replace(/\s+([.,;:])/g, "$1")
  .replace(/^[;,]\s*/, "")
  .trim();

/**
 * Text for an EMPTY location plate or empty set. A train, its carriages and
 * its steam are story props that enter in the shot keyframe, never in the
 * place plate; leaving "steam from the visible locomotive" in the place text
 * made the model paint a locomotive on whatever track it invented.
 */
export function stripSteamText(value: string): string {
  return tidySpacing(value.replace(WEATHER_STEAM_PAIR, "").replace(STEAM_PHRASE, ""));
}

const STORY_PERSON_OR_LOOSE_PROP = /\b(?:woman|man|people|person|passenger|porter|guard|luggage|suitcase|maleta|envelope|sobre|carta)\b/i;

/**
 * Place-map sentences for an EMPTY plate or set: keep architecture and fixed landmarks, drop
 * whole sentences about the train, people or loose props. A sentence with semicolons can keep
 * its architecture segments ("...; the platform, its columns and wall along the RIGHT.").
 * Decimals such as "1.5 m" are never split.
 */
export function architectureGeography(value: string): string {
  const withoutSteam = stripSteamText(value);
  const story = (text: string) => mentionsStoryVehicle(text) || STORY_PERSON_OR_LOOSE_PROP.test(text);
  const sentences = withoutSteam.split(/(?<=[.!?])\s+/).filter((part) => part.trim().length > 0);
  const kept: string[] = [];
  for (const sentence of sentences) {
    if (!story(sentence)) {
      kept.push(sentence.trim());
      continue;
    }
    const segments = sentence.split(/\s*;\s*/);
    if (segments.length > 1) {
      for (const segment of segments) if (segment.trim() && !story(segment)) kept.push(segment.trim());
    }
  }
  return tidySpacing(kept.join(" ")).replace(/\.\s*\./g, ".");
}

export function cleanEmptyPlaceText(value: string): string {
  const withoutSteam = stripSteamText(value);
  // A sentence ends at . ! ? followed by whitespace/end, never inside a decimal such as "1.5 m".
  const sentences = withoutSteam.split(/(?<=[.!?])\s+/).filter((part) => part.trim().length > 0);
  const kept: string[] = [];
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    if (!mentionsStoryVehicle(sentence)) {
      kept.push(sentence);
      continue;
    }
    // A long place description often mixes architecture and a story vehicle in one sentence
    // ("iron columns and a canopy, a full-size train ..."). Keep the architecture clauses so
    // the canopy and columns are not thrown away with the train.
    const clauses = sentence.split(/(?<=[:;,])\s+/).filter((part) => !mentionsStoryVehicle(part));
    const rebuilt = tidySpacing(clauses.join(" "))
      .replace(/[,;:]+\s*$/, "")
      .replace(/\b(?:and|with|or|but)\s*$/i, "")
      .trim();
    if (!rebuilt) continue;
    const sentenceOut = rebuilt.charAt(0).toUpperCase() + rebuilt.slice(1);
    kept.push(/[.!?]$/.test(sentenceOut) ? sentenceOut : `${sentenceOut}.`);
  }
  return tidySpacing(kept.join(" ").replace(/;\s*(at dawn|al amanecer|at sunrise|al alba)\b/gi, " $1"))
    .replace(/\.\s*\./g, ".");
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function assetTerms(asset: Asset): string[] {
  const terms = new Set<string>();
  const add = (value?: string) => {
    const term = value?.trim().replace(/^@/, "").replace(/\.+$/, "");
    if (term && term.length >= 3) terms.add(term);
  };
  add(asset.handle);
  add(asset.name);
  if (asset.slug) add(`@${asset.slug}`);
  if (asset.kind === "prop" && asset.handle) {
    // Rules name props by their short noun ("No legible text: envelope and clock").
    const bare = asset.handle.trim().replace(/^(the|a|an)\s+/i, "");
    add(bare);
    const noun = bare.split(/\s+/).pop();
    if (noun && noun.length >= 4) add(noun);
  }
  return [...terms];
}

function mentionsAny(text: string, terms: string[]): boolean {
  return terms.some((term) => new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRegExp(term)}(?![\\p{L}\\p{N}_-])`, "iu").test(text));
}

const sentencesOf = (text: string) => text.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((part) => part.trim()).filter(Boolean) ?? [];

const tidyScoped = (value: string) => value
  .replace(/^[\s,;:]+/, "")
  .replace(/\s+([,;:.!?])/g, "$1")
  .replace(/,\s*([.;])/g, "$1")
  .replace(/;\s*;+/g, ";")
  .replace(/[;\s]+$/, "")
  .replace(/\s{2,}/g, " ")
  .trim();

/**
 * Remove what belongs to an absent entity without throwing away direction that belongs to the
 * present ones. A gaze rule like "the woman looks east toward the locomotive, where the man is;
 * she never faces west. The man turns back toward her." used to be dropped entirely from a shot
 * where the man is out of frame, so the model never received where the woman looks. Keep the
 * clauses about present entities, drop the clauses whose subject is absent.
 */
const DIRECTION_RULE = /\b(look|looks|looking|gaze[ds]?|eyes?|facing|faces?|toward|towards|left|right|screen-left|screen-right|frame-left|frame-right|east|west|north|south|behind|ahead|foreground|background)\b/i;

function pruneAbsent(text: string, absentChars: string[], allAbsent: string[]): string {
  return sentencesOf(text)
    .map((sentence) => {
      if (!mentionsAny(sentence, allAbsent)) return sentence;
      // Only direction rules are pruned clause by clause. Any other rule naming an absent entity
      // is dropped whole: the model would paint the absent entity otherwise. In a direction rule
      // only absent characters are hard boundaries; a landmark named for orientation ("toward the
      // locomotive end", "under the clock") is kept so the present character's gaze survives.
      if (!DIRECTION_RULE.test(sentence) || !absentChars.length) return "";
      const end = /[.!?]+$/.exec(sentence)?.[0] ?? ".";
      const body = sentence.replace(/[.!?]+$/, "");
      const kept: string[] = [];
      for (const clause of body.split(/\s*;\s*/)) {
        if (!mentionsAny(clause, absentChars)) {
          kept.push(clause);
          continue;
        }
        const parts = clause.split(/\s*,\s*/);
        // The subject of this clause is an absent character: nothing of it belongs in this shot.
        if (mentionsAny(parts[0], absentChars)) continue;
        const rest = parts.slice(1).filter((part) => !mentionsAny(part, absentChars));
        kept.push([parts[0], ...rest].join(", "));
      }
      const result = tidyScoped(kept.join("; "));
      return result ? result + end : "";
    })
    .filter(Boolean)
    .join(" ");
}

/**
 * Bible scoped to one shot: no legacy roster dump, no ingestion notes, and no
 * sentence naming an absent character or prop. A global rule like "Fixed
 * colours: the woman…, the man…" makes an image model paint the man in a shot
 * where only the woman appears ("she is alone").
 */
export function scopeBibleToShot(
  bible: Bible,
  ctx: PromptContext,
  presentIds: Set<string> = new Set(ctx.shot.assetIds),
): Bible {
  const cleaned = cleanBible(bible);
  const base: Bible = { ...bible, geography: occupiedGeography(ctx, bible.geography), look: cleaned.look, rules: cleaned.rules };
  const absent = ctx.project.assetIds
    .map((id) => ctx.assets[id])
    .filter((asset): asset is Asset => !!asset && asset.kind !== "location" && !presentIds.has(asset.id));
  const terms = absent.flatMap(assetTerms);
  if (!terms.length) return base;
  const characterTerms = absent.filter((asset) => asset.kind === "character").flatMap(assetTerms);
  const scoped = (text: string) => pruneAbsent(text, characterTerms, terms);
  return { ...base, look: scoped(base.look), rules: base.rules.map(scoped).filter(Boolean) };
}
