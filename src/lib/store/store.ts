import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import {
  DEFAULT_SETTINGS,
  EMPTY_BIBLE,
  type Asset,
  type Library,
  type Media,
  type Project,
  type Shot,
} from "@/lib/domain/types";
import { ensureLibrarySlugs, ensureProjectShape, isValidSlug } from "@/lib/domain/mentions";
import { DEFAULT_CLOCK_TIME, isClockAsset } from "@/lib/domain/clocks";

/**
 * File store. Plain JSON on disk so a project can be read, diffed and backed up
 * without a database:
 *   data/library.json          reusable assets (characters, locations, props, styles)
 *   data/projects/<id>.json    one file per project
 *   data/media/index.json      media metadata; files sit next to it
 */

export const DATA_DIR = path.resolve(process.env.RIUI_DATA_DIR ?? path.join(process.cwd(), "data"));
const PROJECTS_DIR = path.join(DATA_DIR, "projects");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
const LIBRARY_FILE = path.join(DATA_DIR, "library.json");
const MEDIA_INDEX = path.join(MEDIA_DIR, "index.json");

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
export const now = () => new Date().toISOString();

// All workspace writes share one lock. A project edit and a library edit must
// not interleave while an assistant change set is being checked and applied.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(key, next.catch(() => undefined));
  return next;
}

/** Run work that reads and writes project/library files without another store write interleaving. */
export function withStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  return serial("riui-workspace", fn);
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw e;
  }
}

async function writeJson(file: string, data: unknown) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
  await fs.rename(tmp, file);
}

/* ---------- projects ---------- */

export async function listProjects(): Promise<Project[]> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  const files = (await fs.readdir(PROJECTS_DIR)).filter((f) => f.endsWith(".json"));
  const projects = await Promise.all(files.map((f) => readJson<Project | null>(path.join(PROJECTS_DIR, f), null)));
  projects.forEach((p) => p && ensureProjectShape(p));
  return projects.filter((p): p is Project => !!p).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(id: string): Promise<Project | null> {
  if (!/^[\w-]+$/.test(id)) return null;
  const p = await readJson<Project | null>(path.join(PROJECTS_DIR, `${id}.json`), null);
  if (p) ensureProjectShape(p);
  return p;
}

export async function saveProject(project: Project): Promise<Project> {
  ensureProjectShape(project);
  project.updatedAt = now();
  await writeJson(path.join(PROJECTS_DIR, `${project.id}.json`), project);
  return project;
}

/** Read-modify-write a project atomically. */
export function updateProject(id: string, mutate: (p: Project) => void | Promise<void>): Promise<Project> {
  return withStoreLock(async () => {
    const project = await getProject(id);
    if (!project) throw new NotFound(`Project ${id} not found`);
    await mutate(project);
    return saveProject(project);
  });
}

/**
 * Apply one operation to a project and the shared library under the same
 * write lock. If the second file cannot be written, the first one is restored.
 */
export async function updateWorkspace<T>(
  projectId: string,
  mutate: (project: Project, library: Library) => T | Promise<T>,
): Promise<{ project: Project; library: Library; value: T }> {
  return withStoreLock(async () => {
    const project = await getProject(projectId);
    if (!project) throw new NotFound(`Project ${projectId} not found`);
    const library = await getLibrary();
    const projectBefore = structuredClone(project);
    const libraryBefore = structuredClone(library);
    let value!: T;
    try {
      value = await mutate(project, library);
      const savedProject = await saveProject(project);
      ensureLibrarySlugs(library);
      await writeJson(LIBRARY_FILE, library);
      return { project: savedProject, library, value };
    } catch (e) {
      try {
        await writeJson(path.join(PROJECTS_DIR, `${projectId}.json`), projectBefore);
        await writeJson(LIBRARY_FILE, libraryBefore);
      } catch {}
      throw e;
    }
  });
}

export async function createProject(input: { name: string; script?: string }): Promise<Project> {
  const project: Project = {
    id: newId("prj"),
    name: input.name.trim() || "Sin título",
    script: input.script ?? "",
    bible: { ...EMPTY_BIBLE, rules: [], forbidden: [] },
    assetIds: [],
    shots: [],
    resources: [],
    settings: { ...DEFAULT_SETTINGS },
    createdAt: now(),
    updatedAt: now(),
  };
  return saveProject(project);
}

export async function deleteProject(id: string) {
  if (!/^[\w-]+$/.test(id)) return;
  await fs.rm(path.join(PROJECTS_DIR, `${id}.json`), { force: true });
}

export function newShot(partial: Partial<Shot> = {}): Shot {
  return {
    id: newId("shot"),
    slug: "", // filled in on save (ensureProjectShape)
    title: "Plano nuevo",
    size: "PM",
    description: "",
    action: "",
    camera: "",
    lens: "",
    duration: 5,
    assetIds: [],
    view: "master",
    propStates: {},
    dialogue: [],
    notes: "",
    keyframeVersions: [],
    endKeyframeVersions: [],
    videoVersions: [],
    approved: false,
    ...partial,
  };
}

/* ---------- library ---------- */

export async function getLibrary(): Promise<Library> {
  const lib = await readJson<Library>(LIBRARY_FILE, { assets: [] });
  ensureLibrarySlugs(lib);
  return lib;
}

export function updateLibrary(mutate: (l: Library) => void | Promise<void>): Promise<Library> {
  return withStoreLock(async () => {
    const lib = await getLibrary();
    await mutate(lib);
    ensureLibrarySlugs(lib);
    await writeJson(LIBRARY_FILE, lib);
    return lib;
  });
}

export function newAsset(partial: Partial<Asset> & Pick<Asset, "kind" | "name">): Asset {
  const asset: Asset = {
    id: newId("ast"),
    slug: "", // filled in on save (ensureLibrarySlugs)
    handle: "",
    description: "",
    locks: [],
    refs: [],
    tags: [],
    createdAt: now(),
    updatedAt: now(),
    ...partial,
  };
  if (asset.kind === "prop" && asset.clockTime === undefined && isClockAsset(asset)) asset.clockTime = DEFAULT_CLOCK_TIME;
  return asset;
}

/* ---------- slugs ---------- */

/**
 * Check that a slug typed by the user is valid and free. Asset slugs are
 * library-wide; shot and resource slugs share one namespace per project, which
 * also must not collide with any library asset.
 */
export async function assertSlugFree(slug: string, scope: { assetId?: string; projectId?: string; itemId?: string }) {
  if (!isValidSlug(slug)) throw new BadRequest("El @ solo admite minúsculas, números y guiones (2–32 caracteres), sin espacios.");
  const lib = await getLibrary();
  const clash = (what: string) => new BadRequest(`@${slug} ya existe (${what}). Elige otro.`);
  const asset = lib.assets.find((a) => a.slug === slug && a.id !== scope.assetId);
  if (asset) throw clash(`asset «${asset.name}»`);
  const projects = scope.projectId ? [await getProject(scope.projectId)].filter((p): p is Project => !!p) : scope.assetId ? await listProjects() : [];
  for (const p of projects) {
    const shot = p.shots.find((s) => s.slug === slug && s.id !== scope.itemId);
    if (shot) throw clash(`plano «${shot.title}»`);
    const res = p.resources.find((r) => r.slug === slug && r.id !== scope.itemId);
    if (res) throw clash(`recurso «${res.name}»`);
  }
}

/* ---------- media ---------- */

export async function getMediaIndex(): Promise<Record<string, Media>> {
  return readJson<Record<string, Media>>(MEDIA_INDEX, {});
}

export async function getMedia(id: string): Promise<Media | null> {
  return (await getMediaIndex())[id] ?? null;
}

const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/webm": "weba",
};

export function saveUpload(bytes: Buffer, name: string, mime = ""): Promise<Media> {
  const originalName = path.basename(name.replaceAll("\\", "/"));
  return Object.hasOwn(EXT_BY_MIME, mime)
    ? saveMedia(bytes, mime, { originalName })
    : saveMedia(bytes, "application/octet-stream", { type: "document", originalName });
}

export async function saveMedia(bytes: Buffer, mime: string, extra: Partial<Media> = {}): Promise<Media> {
  const ext = extra.type === "document" ? "bin" : EXT_BY_MIME[mime];
  if (!ext) throw new BadRequest(`Unsupported media type ${mime}`);
  const id = newId("med");
  const file = `${id}.${ext}`;
  await fs.mkdir(MEDIA_DIR, { recursive: true });
  await fs.writeFile(path.join(MEDIA_DIR, file), bytes);
  const media: Media = {
    id,
    type: mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "image",
    file,
    mime,
    createdAt: now(),
    ...extra,
  };
  await serial("media", async () => {
    const index = await getMediaIndex();
    index[id] = media;
    await writeJson(MEDIA_INDEX, index);
  });
  return media;
}

export function updateMedia(id: string, mutate: (m: Media) => void) {
  return serial("media", async () => {
    const index = await getMediaIndex();
    if (!index[id]) throw new NotFound(`Media ${id} not found`);
    mutate(index[id]);
    await writeJson(MEDIA_INDEX, index);
    return index[id];
  });
}

export const mediaPath = (m: Media) => path.join(MEDIA_DIR, m.file);

/* ---------- errors ---------- */

export class NotFound extends Error {
  status = 404;
}
export class BadRequest extends Error {
  status = 400;
}
