import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { ActionSkillEvidence, ActionEntityDiff } from "@/lib/domain/assistant-actions";

/**
 * What the assistant knows. The production bible goes into every system
 * prompt; the skills are long, so the assistant reads the one it needs with the
 * read_skill tool.
 */

const ROOT = process.cwd();

export const SKILLS: { id: string; use: string }[] = [
  { id: "castkit-v1", use: "personajes: face lock, vestuario y hoja de 3 paneles" },
  { id: "scenecraft-v1", use: "localizaciones, planos con referencias, ediciones Target/Change/Protected" },
  { id: "banana-pro-director-30", use: "dirección para Nano Banana Pro" },
  { id: "shotcaller-v2", use: "prompts de vídeo para Seedance 2.x" },
  { id: "happydirector-v1", use: "prompts de vídeo para HappyWan" },
  { id: "voicesheet-v1", use: "referencias de voz cuando hay diálogo" },
  { id: "magicut-v1", use: "prompts para MAGI-2" },
  { id: "motiondojo-v1", use: "coreografía de movimiento" },
  { id: "story-bible-builder", use: "biblia de historia y entrevista de personajes" },
  { id: "riui-asset-memory", use: "Recuperar referencias canónicas y variantes." },
  { id: "riui-continuity-planning", use: "Planificar estados y cambios con evidencia del guion." },
  { id: "riui-reference-routing", use: "Elegir un modelo y referencias con capacidades compatibles." },
  { id: "riui-spatial-continuity", use: "Preparar vistas, geografías y bloqueo de cámara." },
  { id: "riui-visual-qc", use: "Revisar el resultado y proponer reparaciones." },
];

let bibleCache: string | null = null;
export async function productionBible(): Promise<string> {
  bibleCache ??= await fs.readFile(path.join(ROOT, "docs", "PRODUCTION_BIBLE.md"), "utf8");
  return bibleCache;
}

/** Bound used when a skill is returned by read_skill. */
export const READ_SKILL_LIMIT = 40000;
/** Bound used when routed skills are injected automatically into the system prompt. */
export const AUTO_SKILL_LIMIT = 7000;

async function skillBundle(id: string): Promise<string> {
  if (!SKILLS.some((s) => s.id === id)) throw new Error(`Skill desconocida: ${id}. Disponibles: ${SKILLS.map((s) => s.id).join(", ")}`);
  const text = await fs.readFile(path.join(ROOT, "skills", id, "SKILL.md"), "utf8");
  // A few skills carry supporting notes next to SKILL.md. They were previously
  // unreachable even though the skill explicitly told the assistant to read
  // them, so include them in the same bounded bundle.
  let extras = "";
  try {
    const files = (await fs.readdir(path.join(ROOT, "skills", id))).filter((f) => f !== "SKILL.md" && /\.(md|txt)$/i.test(f)).sort();
    for (const file of files) {
      const body = await fs.readFile(path.join(ROOT, "skills", id, file), "utf8");
      extras += `\n\n--- ${file} ---\n${body}`;
    }
  } catch {}
  return text + extras;
}

export async function readSkill(id: string): Promise<string> {
  const bundle = await skillBundle(id);
  return bundle.length > READ_SKILL_LIMIT ? `${bundle.slice(0, READ_SKILL_LIMIT)}\n\n[…recortado]` : bundle;
}

export interface SkillSource {
  text: string;
  sha256: string;
  fullChars: number;
}

const skillCache = new Map<string, SkillSource>();

export async function skillSource(id: string): Promise<SkillSource> {
  const cached = skillCache.get(id);
  if (cached) return cached;
  if (!SKILLS.some((s) => s.id === id)) throw new Error(`Skill desconocida: ${id}`);
  const text = await skillBundle(id);
  const value = { text, sha256: createHash("sha256").update(text).digest("hex"), fullChars: text.length };
  skillCache.set(id, value);
  return value;
}

/**
 * Evidence for skills selected by routing or a tool. `consulted` is true only
 * when the model actually saw the text; `relevant` records why it was chosen.
 */
export async function skillEvidence(
  ids: string[],
  trigger: ActionSkillEvidence["trigger"],
  loadedInto: ActionSkillEvidence["loadedInto"],
  loaded?: Map<string, { chars: number; truncated: boolean }>,
): Promise<ActionSkillEvidence[]> {
  const out: ActionSkillEvidence[] = [];
  for (const id of [...new Set(ids)]) {
    try {
      const source = await skillSource(id);
      const seen = loaded?.get(id);
      const chars = seen ? seen.chars : Math.min(source.fullChars, READ_SKILL_LIMIT);
      const truncated = seen ? seen.truncated : source.fullChars > READ_SKILL_LIMIT;
      const consulted = loadedInto === "assistant" || loadedInto === "both";
      out.push({
        id,
        sha256: source.sha256,
        trigger,
        loadedInto,
        consulted,
        relevant: trigger === "auto",
        chars,
        fullChars: source.fullChars,
        truncated,
      });
    } catch {}
  }
  return out;
}

/** Relevant skills that the server checked against; not loaded into the model by this call. */
export async function relevantSkillEvidence(ids: string[]): Promise<ActionSkillEvidence[]> {
  const out: ActionSkillEvidence[] = [];
  for (const id of [...new Set(ids)]) {
    try {
      const source = await skillSource(id);
      out.push({
        id,
        sha256: source.sha256,
        trigger: "validation",
        loadedInto: "validation",
        consulted: false,
        relevant: true,
        chars: 0,
        fullChars: source.fullChars,
        truncated: false,
      });
    } catch {}
  }
  return out;
}

/** Small task-routing table: deterministic, visible to tests, and never a claim that the model obeyed. */
export function suggestSkills(text: string): string[] {
  const t = text.toLowerCase();
  const out: string[] = [];
  const add = (...ids: string[]) => {
    for (const id of ids) if (!out.includes(id)) out.push(id);
  };
  if (/\b(personaje|reparto|vestuario|outfit|cara|rostro|asset|handle|apodo)\b/i.test(t)) add("castkit-v1", "riui-asset-memory");
  if (/\b(lugar|localizaci[oó]n|plancha|contraplano|escenario|geograf[ií]a|eje|espacio|vista)\b/i.test(t)) add("scenecraft-v1", "riui-spatial-continuity");
  if (/\b(voz|di[aá]logo|dialogo|locuci[oó]n|pangrama|elevenlabs)\b/i.test(t)) add("voicesheet-v1");
  if (/\b(seedance|shotcaller)\b/i.test(t)) add("shotcaller-v2");
  if (/\b(happywan|happydirector)\b/i.test(t)) add("happydirector-v1");
  if (/\b(magi|magicut)\b/i.test(t)) add("magicut-v1");
  if (/\b(nano banana|banana pro)\b/i.test(t)) add("banana-pro-director-30");
  if (/\b(continuidad|estado|planos|secuencia|raccord|transici[oó]n|fotograma|storyboard)\b/i.test(t)) add("riui-continuity-planning");
  if (/\b(biblia|guion|gui[oó]n|story bible)\b/i.test(t)) add("story-bible-builder");
  if (/\b(revisi[oó]n|qc|control de calidad|fall[oó]|defecto|error)\b/i.test(t)) add("riui-visual-qc");
  if (/\b(referencia|referencias|modelo|capacidad|refs)\b/i.test(t)) add("riui-reference-routing");
  if (/\b(movimiento|coreograf[ií]a|acci[oó]n f[ií]sica)\b/i.test(t)) add("motiondojo-v1");
  return out.slice(0, 4);
}

/** Knowledge the server should bring to a concrete edit, independent of the model's choice. */
export function skillsForAction(tool: string, changes: ActionEntityDiff[], assetKind?: string): string[] {
  const scopes = new Set(changes.map((change) => change.scope));
  const fields = new Set(changes.flatMap((change) => change.fields.map((field) => field.path.split(".").pop() ?? "")));
  const ids: string[] = [];
  const add = (...values: string[]) => {
    for (const value of values) if (!ids.includes(value)) ids.push(value);
  };
  if (tool === "update_script") add("story-bible-builder");
  if (tool === "update_bible") add("riui-continuity-planning");
  if (tool === "set_voice" || fields.has("voice") || fields.has("dialogue")) add("voicesheet-v1");
  if (scopes.has("asset") || ["create_asset", "update_asset", "promote_resource"].includes(tool)) {
    add("riui-asset-memory");
    if (assetKind === "character" || fields.has("description") || fields.has("handle") || fields.has("locks") || fields.has("scale")) add("castkit-v1");
    if (assetKind === "location" || fields.has("refs")) add("scenecraft-v1", "riui-reference-routing");
    if (fields.has("refs") || tool === "promote_resource") add("riui-reference-routing");
  }
  if (scopes.has("shot") || scopes.has("order") || ["add_shot", "update_shot", "move_shot"].includes(tool)) {
    add("scenecraft-v1", "riui-continuity-planning");
    if (fields.has("camera") || fields.has("action") || fields.has("cuts") || fields.has("lens")) add("shotcaller-v2");
  }
  if (fields.has("geography") || fields.has("lightState") || fields.has("light") || fields.has("view")) add("riui-spatial-continuity");
  return ids;
}

export interface SkillContextResult {
  text: string;
  loaded: { id: string; sha256: string; chars: number; fullChars: number; truncated: boolean }[];
}

/** Automatic context plus exact loaded/truncated metadata for evidence. */
export async function skillContextWithEvidence(ids: string[]): Promise<SkillContextResult> {
  const chunks: string[] = [];
  const loaded: SkillContextResult["loaded"] = [];
  for (const id of ids) {
    try {
      const source = await skillSource(id);
      // Keep automatic context bounded. read_skill remains available for depth.
      const used = source.text.slice(0, AUTO_SKILL_LIMIT);
      chunks.push(`--- ${id} ---\n${used}${source.text.length > AUTO_SKILL_LIMIT ? "\n[…continúa con read_skill]" : ""}`);
      loaded.push({ id, sha256: source.sha256, chars: used.length, fullChars: source.fullChars, truncated: source.fullChars > AUTO_SKILL_LIMIT });
    } catch {}
  }
  return { text: chunks.join("\n\n"), loaded };
}

export async function skillContext(ids: string[]): Promise<string> {
  return (await skillContextWithEvidence(ids)).text;
}

let guideCache: string | null = null;
/** The prompt-improvement guide distilled from Joey's 1,507 generations: procedure, checklist and symptom → fix table. */
export async function promptGuide(): Promise<string> {
  if (guideCache) return guideCache;
  const dir = path.join(ROOT, "docs", "research", "joey-higgsfield");
  const [checklist, patterns] = await Promise.all([fs.readFile(path.join(dir, "improver-checklist.md"), "utf8"), fs.readFile(path.join(dir, "patterns.md"), "utf8")]);
  const table = patterns.slice(patterns.indexOf("## 10."), patterns.indexOf("## 11."));
  guideCache = `${checklist}\n\n${table}`;
  return guideCache;
}
