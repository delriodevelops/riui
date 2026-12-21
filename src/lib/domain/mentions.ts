import type { Asset, AssetKind, Library, Media, Project, Resource, Shot } from "./types";
import { lightingStatesFromBible, normalizeSpatialScene } from "./spatial-proxy";

/**
 * @mentions. Every asset, shot and loose resource of a project has a unique
 * slug, so it can be called from any text field ("@elena", "@plano-3",
 * "@pistola") without picking it from a list. Pure functions: the browser uses
 * them for autocomplete, the prompt compiler to resolve mentions, the store to
 * keep slugs unique.
 */

export type MentionKind = AssetKind | "shot" | "resource";

export interface Mentionable {
  slug: string;
  kind: MentionKind;
  /** Asset, shot or resource id. */
  id: string;
  /** What the user calls it (name or title). */
  label: string;
  /** Image (or video) that represents it, for thumbnails. */
  mediaId?: string;
  mediaType?: Media["type"];
}

/** Video models use @image1, @audio2, @video1 as reference tags: they are never slugs. */
export const RESERVED_SLUG = /^(image|audio|video)\d+$/;

/** "@slug" not preceded by a word character, a dot or another @ (so e-mail addresses never match). */
const MENTION = /(?<![\w@.])@([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)/gi;

export function slugify(text: string, fallback = "recurso"): string {
  const s = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
  return !s || RESERVED_SLUG.test(s) ? fallback : s;
}

export const isValidSlug = (s: string) => /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/.test(s) && !RESERVED_SLUG.test(s);

/** base, base-2, base-3… whichever is free. */
export function uniqueSlug(base: string, taken: Set<string>): string {
  const b = slugify(base);
  if (!taken.has(b)) return b;
  for (let i = 2; ; i++) {
    const cand = `${b.slice(0, 28)}-${i}`;
    if (!taken.has(cand)) return cand;
  }
}

/** Slugs mentioned in a text, lower-cased, in order of appearance, without repeats. Reserved tags are skipped. */
export function findMentions(text: string): string[] {
  const out: string[] = [];
  for (const m of (text ?? "").matchAll(MENTION)) {
    const slug = m[1].toLowerCase();
    if (!RESERVED_SLUG.test(slug) && !out.includes(slug)) out.push(slug);
  }
  return out;
}

/** Replace each @slug in a text; the callback returns the replacement, or null to leave it as typed. */
export function replaceMentions(text: string, fn: (slug: string) => string | null): string {
  return (text ?? "").replace(MENTION, (whole, slug: string) => {
    const s = slug.toLowerCase();
    if (RESERVED_SLUG.test(s)) return whole;
    return fn(s) ?? whole;
  });
}

/** The partial mention right before the caret ("…junto a @ele|"), or null. */
export function mentionAtCaret(text: string, caret: number): { start: number; query: string } | null {
  const m = /(?<![\w@.])@([a-z0-9-]*)$/i.exec(text.slice(0, caret));
  return m ? { start: caret - m[0].length, query: m[1].toLowerCase() } : null;
}

/* ---------------- slug upkeep ---------------- */

const DEFAULT_SHOT_TITLE = "Plano nuevo";

/** Slug for a new shot: from its title, or plano-N when it has the default title. */
export function shotSlugBase(shot: Pick<Shot, "title">, index: number) {
  return !shot.title.trim() || shot.title.trim() === DEFAULT_SHOT_TITLE ? `plano-${index + 1}` : slugify(shot.title, `plano-${index + 1}`);
}

/**
 * Give every item a valid, unique slug without touching the ones that already
 * have one. Deterministic, so data read twice gets the same slugs.
 */
function fillSlugs<T extends { slug: string }>(items: T[], base: (item: T, i: number) => string, taken = new Set<string>()): boolean {
  const keep = new Set<T>();
  for (const it of items) {
    if (it.slug && isValidSlug(it.slug) && !taken.has(it.slug)) {
      taken.add(it.slug);
      keep.add(it);
    }
  }
  let changed = false;
  items.forEach((it, i) => {
    if (keep.has(it)) return;
    it.slug = uniqueSlug(base(it, i), taken);
    taken.add(it.slug);
    changed = true;
  });
  return changed;
}

/** Every asset gets a slug, unique across the library. Returns true if anything changed. */
export function ensureLibrarySlugs(lib: Library): boolean {
  return fillSlugs(lib.assets, (a) => a.name || a.kind);
}

/** Fill in what older project files lack: resources, shot and resource slugs (one namespace for both). */
export function ensureProjectShape(p: Project): boolean {
  let changed = false;
  if (!Array.isArray(p.resources)) {
    p.resources = [];
    changed = true;
  }
  const taken = new Set<string>();
  const items: { slug: string }[] = [...p.shots, ...p.resources];
  const shots = new Set<unknown>(p.shots);
  changed = fillSlugs(items, (it, i) => (shots.has(it) ? shotSlugBase(it as Shot, i) : (it as Resource).name || "recurso"), taken) || changed;
  // Spatial scenes added after the first release only had anchors and cameras.
  // Normalise them to schema 2 without promoting legacy anchors to verified geometry.
  for (const scene of p.spatialScenes ?? []) {
    if (scene.schemaVersion === 2 && scene.coordinateSystem && Array.isArray(scene.geometry)) continue;
    Object.assign(scene, normalizeSpatialScene(scene, lightingStatesFromBible(p.bible)));
    changed = true;
  }
  return changed;
}

/** Every slug in use for a project: its library assets, shots and resources. */
export function takenSlugs(project: Project, library: Asset[]): Set<string> {
  return new Set([...library.map((a) => a.slug), ...project.shots.map((s) => s.slug), ...(project.resources ?? []).map((r) => r.slug)]);
}

/* ---------------- what can be mentioned ---------------- */

/** The image that best stands for an asset: sheet, face, plate, object, then whatever there is. */
export function coverOf(a: Asset): string | undefined {
  for (const role of ["sheet", "face", "plate", "object", "outfit", "style", "reverse"] as const) {
    const r = a.refs.find((x) => x.role === role);
    if (r) return r.mediaId;
  }
  return undefined;
}

/** Everything that can be mentioned inside a project, assets first. */
export function mentionables(project: Project, assets: Asset[] | Record<string, Asset>): Mentionable[] {
  const map = Array.isArray(assets) ? Object.fromEntries(assets.map((a) => [a.id, a])) : assets;
  const out: Mentionable[] = [];
  for (const id of project.assetIds) {
    const a = map[id];
    if (a) out.push({ slug: a.slug, kind: a.kind, id: a.id, label: a.name, mediaId: coverOf(a), mediaType: "image" });
  }
  project.shots.forEach((s, i) => {
    const done = s.keyframe?.status === "done" ? s.keyframe.mediaId : undefined;
    out.push({ slug: s.slug, kind: "shot", id: s.id, label: `${String(i + 1).padStart(2, "0")} · ${s.title}`, mediaId: done, mediaType: "image" });
  });
  for (const r of project.resources ?? []) out.push({ slug: r.slug, kind: "resource", id: r.id, label: r.name, mediaId: r.mediaId, mediaType: r.type });
  return out;
}

/** Best matches for an autocomplete query: slug prefix, then label prefix, then anywhere. */
export function searchMentionables(all: Mentionable[], query: string, limit = 8): Mentionable[] {
  const q = slugify(query, "");
  const label = (m: Mentionable) => slugify(m.label, "");
  const score = (m: Mentionable) => (!q ? 0 : m.slug.startsWith(q) ? 0 : label(m).startsWith(q) ? 1 : m.slug.includes(q) || label(m).includes(q) ? 2 : 9);
  return all
    .map((m, i) => ({ m, s: score(m), i }))
    .filter((x) => x.s < 9)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.m);
}

export type ResolvedMention =
  | { type: "asset"; asset: Asset }
  | { type: "shot"; shot: Shot; index: number }
  | { type: "resource"; resource: Resource };

/** What a slug points at in this project. Assets win over shots, shots over resources. */
export function resolveSlug(slug: string, project: Project, assets: Record<string, Asset>): ResolvedMention | null {
  const asset = Object.values(assets).find((a) => a.slug === slug);
  if (asset) return { type: "asset", asset };
  const index = project.shots.findIndex((s) => s.slug === slug);
  if (index >= 0) return { type: "shot", shot: project.shots[index], index };
  const resource = (project.resources ?? []).find((r) => r.slug === slug);
  return resource ? { type: "resource", resource } : null;
}
