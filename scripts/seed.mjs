// Loads the example project EL ANDÉN (seed/el-anden) into data/.
// Plain Node, no app imports: it writes the same JSON layout the store reads.
// Usage: npm run seed  (RIUI_DATA_DIR overrides the data folder)
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA = path.resolve(process.env.RIUI_DATA_DIR ?? path.join(ROOT, "data"));
const SEED = path.join(ROOT, "seed", "el-anden");
const id = (p) => `${p}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
const now = new Date().toISOString();
const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

const seed = JSON.parse(await fs.readFile(path.join(SEED, "project.json"), "utf8"));
await fs.mkdir(path.join(DATA, "media"), { recursive: true });
await fs.mkdir(path.join(DATA, "projects"), { recursive: true });

const existing = await fs.readdir(path.join(DATA, "projects")).catch(() => []);
for (const f of existing) {
  const p = await readJson(path.join(DATA, "projects", f), null);
  if (p?.name === seed.name && !process.argv.includes("--force")) {
    console.log(`«${seed.name}» ya existe (${p.id}). Usa --force para cargar otra copia.`);
    process.exit(0);
  }
}

const mediaIndex = await readJson(path.join(DATA, "media", "index.json"), {});
async function addMedia(file) {
  const ext = path.extname(file).toLowerCase();
  const mid = id("med");
  await fs.copyFile(path.join(SEED, "refs", file), path.join(DATA, "media", `${mid}${ext === ".jpeg" ? ".jpg" : ext}`));
  mediaIndex[mid] = { id: mid, type: "image", file: `${mid}${ext === ".jpeg" ? ".jpg" : ext}`, mime: MIME[ext], createdAt: now };
  return mid;
}

const library = await readJson(path.join(DATA, "library.json"), { assets: [] });
const keyToId = {};
for (const a of seed.assets) {
  const assetId = id("ast");
  keyToId[a.key] = assetId;
  const refs = [];
  for (const r of a.refs) refs.push({ role: r.role, mediaId: await addMedia(r.file), ...(r.view ? { view: r.view } : {}) });
  library.assets.push({
    id: assetId,
    kind: a.kind,
    name: a.name,
    handle: a.handle,
    description: a.description,
    locks: a.locks,
    scale: a.scale,
    refs,
    tags: ["el-anden"],
    createdAt: now,
    updatedAt: now,
  });
}

const shots = seed.shots.map((s) => ({
  id: id("shot"),
  title: s.title,
  size: s.size,
  description: s.description,
  action: s.action,
  camera: s.camera,
  lens: s.lens,
  duration: s.duration,
  assetIds: s.assets.map((k) => keyToId[k]),
  view: s.view,
  propStates: Object.fromEntries(Object.entries(s.states ?? {}).map(([k, v]) => [keyToId[k], v])),
  dialogue: [],
  notes: s.notes ?? "",
  keyframeVersions: [],
  videoVersions: [],
  approved: false,
}));

const project = {
  id: id("prj"),
  name: seed.name,
  script: seed.script,
  bible: seed.bible,
  assetIds: seed.assets.map((a) => keyToId[a.key]),
  shots,
  settings: seed.settings,
  createdAt: now,
  updatedAt: now,
};

await fs.writeFile(path.join(DATA, "projects", `${project.id}.json`), JSON.stringify(project, null, 2));
await fs.writeFile(path.join(DATA, "library.json"), JSON.stringify(library, null, 2));
await fs.writeFile(path.join(DATA, "media", "index.json"), JSON.stringify(mediaIndex, null, 2));
console.log(`Cargado «${project.name}»: ${seed.assets.length} assets, ${shots.length} planos → ${DATA}`);
console.log(`Ábrelo en http://localhost:3210/p/${project.id}`);
