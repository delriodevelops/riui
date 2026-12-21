import type { Asset, Bible, Shot } from "./types";

/**
 * Screen-direction reading from the bible's place map and rules.
 * Pure and deterministic: it catches text that puts a landmark on the wrong side
 * for the shot's view, so a reverse shot or a rewritten camera line cannot quietly
 * contradict the fixed geography (docs/PRODUCTION_BIBLE.md §4 and §8).
 */

export type Side = "left" | "right";
export type ViewSide = "master" | "reverse";
export type SideMap = Partial<Record<ViewSide, Partial<Record<string, Side>>>>;

export interface SideContradiction {
  keyword: string;
  expected: Side;
  actual: Side;
  field: "camera" | "action" | "notes" | "propStates" | "endStates";
  match: string;
  /** Entity id when the claim lives inside propStates/endStates. */
  stateId?: string;
  /** Index and raw token of the offending side word, so a local fix can flip it. */
  index: number;
  token: string;
}

const clean = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Singular and Spanish aliases for the landmarks that geography and rules place on a side. */
const ALIAS_GROUPS: Record<string, string[]> = {
  train: ["train", "trains", "locomotive", "locomotives", "engine", "engines", "coach", "coaches", "carriage", "carriages", "wagon", "wagons", "tren", "locomotora", "vagones"],
  track: ["track", "tracks", "rail", "rails", "railway", "railways", "via", "vias"],
  column: ["column", "columns", "columna", "columnas"],
  wall: ["wall", "walls", "pared", "paredes", "muro", "muros"],
  bench: ["bench", "benches", "banco", "bancos"],
  clock: ["clock", "clocks", "reloj", "relojes"],
  sea: ["sea", "ocean", "mar"],
  railing: ["railing", "railings", "barandilla", "barandillas"],
  canopy: ["canopy", "marquesina"],
  door: ["door", "doors", "puerta", "puertas"],
  window: ["window", "windows", "ventana", "ventanas"],
  platform: ["platform", "platforms", "anden", "andenes"],
  building: ["building", "buildings", "edificio", "edificios", "house", "houses", "casa", "casas"],
  sun: ["sun", "sol"],
  suitcase: ["suitcase", "suitcases", "maleta", "maletas"],
  envelope: ["envelope", "envelopes", "sobre", "sobres", "carta", "cartas"],
};

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(ALIAS_GROUPS)) for (const alias of aliases) ALIAS_TO_CANONICAL.set(alias, canonical);

const VIEW_MARKER = /\b(?:(?:in|from|on)\s+the\s+)?(master|reverse)\s+view\b/gi;
const SIDE_WORD = /\b(?:(frame|screen)-)?(left|right)\b/gi;
const STATIC_SIDE = (before: string) => !/\b(?:toward|towards|from|into|out of|to|moving|moves?|recedes?|receding|rolling|pans?|panning|walks?|walking|looks?|looking|turns?|turning|facing|faces?|gaze[ds]?)\s*$/i.test(before);

function segmentsWithView(text: string): { view: ViewSide; text: string }[] {
  const out: { view: ViewSide; text: string }[] = [];
  let view: ViewSide = "master";
  let last = 0;
  for (const match of text.matchAll(VIEW_MARKER)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ view, text: text.slice(last, index) });
    view = match[1].toLowerCase() === "reverse" ? "reverse" : "master";
    last = index + match[0].length;
  }
  if (last < text.length) out.push({ view, text: text.slice(last) });
  return out;
}

function keywordsIn(window: string): string[] {
  const words = clean(window).replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean);
  const hits = new Set<string>();
  for (const word of words) {
    const canonical = ALIAS_TO_CANONICAL.get(word);
    if (canonical) hits.add(canonical);
  }
  return [...hits];
}

export function sideMap(bible: Pick<Bible, "geography" | "rules">): SideMap {
  const map: SideMap = {};
  const sources = [bible.geography, ...bible.rules];
  for (const source of sources) {
    for (const segment of segmentsWithView(source)) {
      if (!map[segment.view]) map[segment.view] = {};
      const clauses = segment.text.split(/[.;\n]+/);
      for (const clause of clauses) {
        const matches = [...clause.matchAll(SIDE_WORD)];
        let previousEnd = 0;
        for (const match of matches) {
          const index = match.index ?? 0;
          const rawBefore = clause.slice(Math.max(previousEnd, index - 90), index);
          // A camera qualifier ("looking back from the locomotive side:") names where the camera is,
          // not a landmark on this side. Start after the last colon/dash/closing parenthesis.
          const cut = Math.max(...[":", "—", "–", ")"].map((token) => rawBefore.lastIndexOf(token)));
          const window = cut >= 0 ? rawBefore.slice(cut + 1) : rawBefore;
          previousEnd = index + match[0].length;
          const side = match[2].toLowerCase() as Side;
          for (const keyword of keywordsIn(window)) {
            const bucket = map[segment.view]!;
            if (!bucket[keyword]) bucket[keyword] = side;
          }
        }
      }
    }
  }
  return map;
}

const PLACE_CLAIM_FIELDS: { field: SideContradiction["field"]; text: (shot: Shot, relevant: (id: string) => boolean) => { text: string; stateId?: string }[] }[] = [
  { field: "camera", text: (shot) => [{ text: shot.camera }] },
  { field: "action", text: (shot) => [{ text: shot.action }] },
  { field: "notes", text: (shot) => [{ text: shot.notes }] },
  { field: "propStates", text: (shot, relevant) => Object.entries(shot.propStates ?? {}).filter(([id]) => relevant(id)).map(([stateId, text]) => ({ text, stateId })) },
  { field: "endStates", text: (shot, relevant) => Object.entries(shot.endStates ?? {}).filter(([id]) => relevant(id)).map(([stateId, text]) => ({ text, stateId })) },
];

function aliasPattern(canonical: string): RegExp {
  const aliases = (ALIAS_GROUPS[canonical] ?? [canonical]).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`(?<![\\w-])(?:${aliases.sort((a, b) => b.length - a.length).join("|")})(?![\\w-])`, "gi");
}

/**
 * Landmarks the bible puts on one side of a view, but the shot text places on the
 * other. Only static placement claims count ("on/at/along frame-right", "is frame-right");
 * movement words ("recedes toward frame-right", "from frame-left toward frame-right")
 * describe a path and are left alone.
 */
export function sideContradictions(bible: Pick<Bible, "geography" | "rules">, shot: Shot, assets: Record<string, Asset> = {}): SideContradiction[] {
  const view: ViewSide = shot.view === "reverse" ? "reverse" : "master";
  const expected = sideMap(bible)[view];
  if (!expected || !Object.keys(expected).length) return [];
  const relevant = (id: string) => shot.assetIds.includes(id) || assets[id]?.kind === "character";
  const issues: SideContradiction[] = [];
  const seen = new Set<string>();
  for (const entry of PLACE_CLAIM_FIELDS) {
    for (const item of entry.text(shot, relevant)) {
      const raw = item.text;
      if (!raw?.trim()) continue;
      const text = clean(raw);
      for (const [keyword, side] of Object.entries(expected)) {
        if (!side) continue;
        const matcher = aliasPattern(keyword);
        let settled = false;
        for (const alias of text.matchAll(matcher)) {
          if (settled) break;
          const start = (alias.index ?? 0) + alias[0].length;
          const rest = text.slice(start);
          // "wall side", "track side": where the camera or a person stands, not a landmark placed in frame.
          if (/^\s*-?side\b/i.test(rest)) continue;
          const stop = rest.search(/[.;,\n]/);
          const clause = stop >= 0 ? rest.slice(0, stop) : rest;
          const words = [...clause.matchAll(SIDE_WORD)];
          for (const word of words) {
            const at = word.index ?? 0;
            const prefix = clause.slice(Math.max(0, at - 16), at);
            if (!STATIC_SIDE(prefix)) continue;
            const actual = word[2].toLowerCase() as Side;
            if (actual === side) {
              settled = true;
              break;
            }
            const index = start + at;
            const key = `${entry.field}|${item.stateId ?? ""}|${index}`;
            if (!seen.has(key)) {
              seen.add(key);
              issues.push({
                keyword, expected: side, actual, field: entry.field,
                ...(item.stateId ? { stateId: item.stateId } : {}),
                index, token: raw.slice(index, index + word[0].length),
                match: `${alias[0]} … ${word[0]}`,
              });
            }
            settled = true;
            break;
          }
        }
      }
    }
  }
  return issues;
}

const flipSideToken = (token: string) => token.replace(/left|right/gi, (matched) => {
  const opposite = matched.toLowerCase() === "left" ? "right" : "left";
  if (matched === matched.toUpperCase()) return opposite.toUpperCase();
  if (matched[0] === matched[0].toUpperCase()) return opposite[0].toUpperCase() + opposite.slice(1);
  return opposite;
});

/**
 * Deterministic local repair for side-contradiction: flip only the explicit side words that
 * contradict the place map. It never rewrites the rest of the prose; the assistant or the user
 * still owns camera moves, paths and gaze when those need a new sentence.
 */
export function fixSideContradictions(shot: Shot, bible: Pick<Bible, "geography" | "rules">, assets: Record<string, Asset> = {}): { shot: Shot; changed: number } {
  const conflicts = sideContradictions(bible, shot, assets);
  if (!conflicts.length) return { shot, changed: 0 };
  const next: Shot = {
    ...shot,
    propStates: { ...shot.propStates },
    ...(shot.endStates ? { endStates: { ...shot.endStates } } : {}),
  };
  const groups = new Map<string, SideContradiction[]>();
  for (const conflict of conflicts) {
    const key = `${conflict.field}|${conflict.stateId ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), conflict]);
  }
  let changed = 0;
  for (const [key, list] of groups) {
    const [field, stateId] = key.split("|") as [SideContradiction["field"], string];
    const raw = field === "propStates" || field === "endStates" ? next[field]?.[stateId] : next[field];
    if (!raw) continue;
    const ordered = [...list].sort((a, b) => a.index - b.index);
    let output = "";
    let cursor = 0;
    let fieldChanged = false;
    for (const conflict of ordered) {
      if (conflict.index < cursor) continue;
      const token = raw.slice(conflict.index, conflict.index + conflict.token.length);
      const flipped = flipSideToken(token);
      output += raw.slice(cursor, conflict.index) + flipped;
      cursor = conflict.index + token.length;
      if (flipped !== token) fieldChanged = true;
    }
    output += raw.slice(cursor);
    if (!fieldChanged) continue;
    if (field === "propStates") next.propStates[stateId] = output;
    else if (field === "endStates") next.endStates![stateId] = output;
    else next[field] = output;
    changed++;
  }
  return { shot: changed ? next : shot, changed };
}

/** Build the reverse-view side sentence by mirroring the master map, or empty when there is no master map. */
export function mirroredReverseGeography(bible: Pick<Bible, "geography" | "rules">): string {
  const master = sideMap(bible).master ?? {};
  const inReverseLeft: string[] = [];
  const inReverseRight: string[] = [];
  for (const [keyword, side] of Object.entries(master)) {
    if (!side) continue;
    (side === "left" ? inReverseRight : inReverseLeft).push(keyword);
  }
  const parts: string[] = [];
  if (inReverseRight.length) parts.push(`${inReverseRight.join(", ")} frame-right`);
  if (inReverseLeft.length) parts.push(`${inReverseLeft.join(", ")} frame-left`);
  return parts.length ? `Reverse view: ${parts.join("; ")}.` : "";
}

/** True when the bible map (or its rules) tells where landmarks fall on both sides of the reverse view. */
export function hasReverseGeography(bible: Pick<Bible, "geography" | "rules">): boolean {
  return Object.keys(sideMap(bible).reverse ?? {}).length > 0;
}

const STORY_ONLY_LANDMARKS = new Set(["train", "suitcase", "envelope"]);

/**
 * Empty-place layout for one view: only fixed architecture and landmarks (track, columns,
 * wall, canopy, bench, sea...), never the train, luggage or envelope that belong to a shot.
 */
export function emptyPlaceLayout(bible: Pick<Bible, "geography" | "rules">, view: ViewSide = "master"): string {
  const map = sideMap(bible)[view] ?? {};
  const left: string[] = [];
  const right: string[] = [];
  for (const [keyword, side] of Object.entries(map)) {
    if (!side || STORY_ONLY_LANDMARKS.has(keyword)) continue;
    (side === "left" ? left : right).push(keyword);
  }
  const parts: string[] = [];
  if (left.length) parts.push(`${left.join(", ")} frame-left`);
  if (right.length) parts.push(`${right.join(", ")} frame-right`);
  return parts.length ? `Empty-place layout in the ${view} view: ${parts.join("; ")}.` : "";
}
