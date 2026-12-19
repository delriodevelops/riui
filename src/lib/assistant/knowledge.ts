import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";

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

export async function readSkill(id: string): Promise<string> {
  if (!SKILLS.some((s) => s.id === id)) throw new Error(`Skill desconocida: ${id}. Disponibles: ${SKILLS.map((s) => s.id).join(", ")}`);
  const text = await fs.readFile(path.join(ROOT, "skills", id, "SKILL.md"), "utf8");
  // Keep the context bounded: the head of a skill carries its rules.
  return text.length > 40000 ? `${text.slice(0, 40000)}\n\n[…recortado]` : text;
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
