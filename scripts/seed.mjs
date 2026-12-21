// Loads the sample projects with their own ids. RIUI_DATA_DIR can point at an empty demo workspace.
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.resolve(process.env.RIUI_DATA_DIR ?? path.join(ROOT, "data"));
const pryxon = process.argv.includes("--pryxon");
const production = process.argv.includes("--production");
const plan = production && process.argv.includes("--plan");
const SEED = path.join(ROOT, "seed", pryxon ? "pryxon" : production ? "el-anden-nuevo" : "el-anden");
const id = (prefix) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const now = () => new Date().toISOString();
const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav" };
const demo = process.argv.includes("--demo");
const force = process.argv.includes("--force");

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT" || fallback === undefined) throw error;
    return fallback;
  }
}

const projects = [];
if (!plan) {
  await fs.mkdir(path.join(DATA, "media"), { recursive: true });
  await fs.mkdir(path.join(DATA, "projects"), { recursive: true });
  for (const file of await fs.readdir(path.join(DATA, "projects"))) {
    if (file.endsWith(".json")) projects.push(await readJson(path.join(DATA, "projects", file), null));
  }
}
const library = plan ? { assets: [] } : await readJson(path.join(DATA, "library.json"), { assets: [] });
const mediaIndex = plan ? {} : await readJson(path.join(DATA, "media", "index.json"), {});

async function seedMedia(file, type) {
  const source = path.join(pryxon ? path.join(ROOT, "handoff") : SEED, file);
  const exists = await fs.access(source).then(() => true, () => false);
  if (plan) {
    mediaIndex[file] = { file, exists };
    return file;
  }
  if ((production || pryxon) && !exists) return undefined;
  return addMedia(source, { type, mime: MIME[path.extname(source)] });
}

async function addMedia(source, metadata) {
  const ext = path.extname(source).toLowerCase().replace(/^\.jpeg$/, ".jpg");
  const mid = id("med");
  const file = `${mid}${ext}`;
  await fs.copyFile(source, path.join(DATA, "media", file));
  mediaIndex[mid] = { ...metadata, id: mid, file, createdAt: now() };
  return mid;
}

const slugOf = (name) => name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32).replace(/-$/, "");
const taken = new Set(library.assets.map((asset) => asset.slug || slugOf(asset.name)));
function uniqueSlug(base) {
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base.slice(0, 28)}-${n}`;
  taken.add(slug);
  return slug;
}

function alreadyLoaded(name) {
  const project = projects.find((p) => p?.name === name);
  if (!project || force) return false;
  console.log(`«${name}» ya existe: http://localhost:3210/p/${project.id}`);
  return true;
}

async function save(project) {
  if (plan) {
    console.log(JSON.stringify({ project, assets: library.assets, media: mediaIndex }));
    return;
  }
  await fs.writeFile(path.join(DATA, "media", "index.json"), JSON.stringify(mediaIndex, null, 2));
  await fs.writeFile(path.join(DATA, "library.json"), JSON.stringify(library, null, 2));
  await fs.writeFile(path.join(DATA, "projects", `${project.id}.json`), JSON.stringify(project, null, 2));
  console.log(`Cargado «${project.name}» · ${project.shots.length} ${project.shots.length === 1 ? "clip" : "clips"} · http://localhost:3210/p/${project.id}`);
}

async function loadAnden() {
  const seed = await readJson(path.join(SEED, "project.json"));
  const name = production ? "EL ANDÉN · Nueva producción" : demo ? `${seed.name} · Demo` : seed.name;
  if (alreadyLoaded(name)) return;
  const keyToId = {};
  for (const { key, refs: entries, voice, ...asset } of seed.assets) {
    const assetId = keyToId[key] = id("ast");
    const refs = [];
    for (const { file, ...ref } of entries) {
      const mediaId = await seedMedia(`refs/${file}`, "image");
      if (mediaId) refs.push({ ...ref, mediaId });
    }
    let assetVoice = voice;
    if (voice?.file) {
      const { file, videoFile, ...rest } = voice;
      assetVoice = {
        ...rest, provider: rest.provider ?? "upload",
        clipMediaId: await seedMedia(file, "audio"),
        ...(videoFile ? { videoMediaId: await seedMedia(videoFile, "video") } : {}),
      };
    }
    library.assets.push({ ...asset, ...(assetVoice ? { voice: assetVoice } : {}), id: assetId, slug: uniqueSlug(slugOf(asset.name)), refs, tags: ["el-anden"], createdAt: now(), updatedAt: now() });
  }
  const states = (entries) => Object.fromEntries(Object.entries(entries ?? {}).map(([key, value]) => [keyToId[key], value]));
  const shots = [];
  for (const { assets, states: starts, endStates, dialogue, stateEvents, editFrom, ...shot } of seed.shots) {
    const lines = [];
    for (const { asset, audio, ...line } of dialogue ?? []) {
      const audioMediaId = audio ? await seedMedia(audio, "audio") : undefined;
      lines.push({
        ...line,
        assetId: keyToId[asset],
        ...(audioMediaId ? { audioMediaId } : {}),
      });
    }
    const historicFrame = pryxon ? await seedMedia("storyboard_v2/SHOT_" + (shots.length + 1) + ".png", "image") : undefined;
    const generation = historicFrame ? { id: id("gen"), kind: "image", provider: "upload", model: "Handoff histórico", prompt: "", refs: [], params: { provenance: "handoff/storyboard_v2" }, status: "done", mediaId: historicFrame, createdAt: now() } : undefined;
    shots.push({
      ...shot,
      id: id("shot"),
      assetIds: assets.map((key) => keyToId[key]),
      propStates: states(starts),
      ...(editFrom !== undefined ? { editOf: shots[editFrom]?.id } : {}),
      ...(stateEvents ? { stateEvents: stateEvents.map((event) => {
        const ids = event.field === "holder" || event.field === "location";
        const resolve = (value) => ids && typeof value === "string" ? keyToId[value] ?? value : value;
        return { ...event, entityId: keyToId[event.entityId], next: resolve(event.next), expected: resolve(event.expected) };
      }) } : {}),
      ...(generation ? { keyframe: generation } : {}),
      endStates: states(endStates),
      dialogue: lines,
      notes: shot.notes ?? "",
      keyframeVersions: generation ? [generation] : [],
      videoVersions: [],
      approved: false,
    });
  }
  const resources = [];
  if (demo) {
    const file = "montaje-v3.mp4";
    resources.push({
      id: id("res"), slug: "montaje-anterior", name: "EL ANDÉN · Montaje anterior", file,
      note: "The earlier cut, made before the revised screenplay. Production sample.",
      mediaId: await addMedia(path.join(ROOT, "demo", "el-anden", file), { type: "video", mime: MIME[".mp4"] }),
      type: "video", createdAt: now(),
    });
  }
  await save({
    id: id("prj"), name, script: seed.script, bible: seed.bible, assetIds: Object.values(keyToId),
    shots, resources, settings: seed.settings, createdAt: now(), updatedAt: now(),
  });
}

async function loadDemo(folder) {
  const dir = path.join(ROOT, "demo", folder);
  const { project, assets, media } = await readJson(path.join(dir, "project.demo.json"));
  if (alreadyLoaded(project.name)) return;
  const ids = new Map([[project.id, id("prj")]]);
  const slugs = new Map();
  for (const asset of assets) {
    ids.set(asset.id, id("ast"));
    const slug = uniqueSlug(asset.slug);
    slugs.set(asset.slug, slug);
    asset.slug = slug;
  }
  for (const shot of project.shots) {
    ids.set(shot.id, id("shot"));
    for (const generation of [shot.set, shot.keyframe, shot.video, ...(shot.endKeyframeVersions ?? []), ...shot.keyframeVersions, ...shot.videoVersions]) {
      if (generation && !ids.has(generation.id)) ids.set(generation.id, id("gen"));
    }
  }
  for (const resource of project.resources) ids.set(resource.id, id("res"));
  for (const [mediaId, { file, ...metadata }] of Object.entries(media)) {
    ids.set(mediaId, await addMedia(path.join(dir, file), metadata));
  }
  const remap = (value) => {
    if (typeof value === "string") return ids.get(value) ?? value.replace(/@([a-z0-9-]+)/gi, (match, slug) => slugs.has(slug) ? `@${slugs.get(slug)}` : match);
    if (Array.isArray(value)) return value.map(remap);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [ids.get(key) ?? key, remap(item)]));
    return value;
  };
  library.assets.push(...remap(assets));
  await save(remap(project));
}

if (demo && !production && !pryxon) {
  await loadDemo("hanami");
  await loadDemo("el-anden");
} else await loadAnden();
