import "server-only";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type {
  ActionContextRead,
  AssistantActionActor,
} from "@/lib/domain/assistant-actions";
import type {
  AssistantRun,
  AssistantRunStatus,
  RunToolExecution,
  RunToolKind,
} from "@/lib/domain/assistant-runs";
import { MAX_RUNS_PER_PROJECT } from "@/lib/domain/assistant-runs";
import { stableStringify } from "@/lib/domain/action-patch";
import { DATA_DIR, newId, now, withStoreLock } from "@/lib/store/store";

const RUNS_DIR = path.join(DATA_DIR, "runs");

const validProjectId = (id: string) => /^[\w-]+$/.test(id);
const runsFile = (projectId: string) => path.join(RUNS_DIR, `${projectId}.json`);

export function digestValue(value: unknown): string {
  const text = typeof value === "string" ? value : stableStringify(value ?? null);
  return createHash("sha256").update(text).digest("hex");
}

export function boundedExcerpt(value: unknown, max = 300): string {
  const raw = typeof value === "string" ? value : (() => {
    try {
      return JSON.stringify(value ?? null);
    } catch {
      return String(value);
    }
  })();
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

export function argsMeta(args: unknown): { argsDigest: string; argsExcerpt: string } {
  return { argsDigest: digestValue(args), argsExcerpt: boundedExcerpt(args, 320) };
}

const clip = (value: unknown, max = 260) => boundedExcerpt(value, max);

export function summarizeToolResult(name: string, result: unknown): string {
  if (typeof result === "string") return `${result.length} caracteres · ${clip(result, 120)}`;
  if (!result || typeof result !== "object") return clip(result, 200);
  const value = result as Record<string, unknown>;
  switch (name) {
    case "get_project":
      return `Proyecto con ${Array.isArray(value.shots) ? value.shots.length : 0} planos · ${Array.isArray(value.resources) ? value.resources.length : 0} recursos · ${Array.isArray(value.assets) ? value.assets.length : 0} assets`;
    case "compile_prompt":
      return `Prompt ${String(value.kind ?? "")} compilado · ${String(value.chars ?? "?")} caracteres · ${Array.isArray(value.refs) ? value.refs.length : 0} referencias · ${Array.isArray(value.issues) ? value.issues.length : 0} avisos`;
    case "read_document":
      return `Documento «${String(value.name ?? "")}» · ${String(value.chars ?? 0)} caracteres extraídos · ${String(value.returnedChars ?? 0)} devueltos${value.truncated ? " (recortado)" : ""}${value.warning ? " · " + String(value.warning) : ""}`;
    case "list_models":
      return `${Array.isArray(value.image) ? value.image.length : 0} modelos de imagen · ${Array.isArray(value.video) ? value.video.length : 0} de vídeo`;
    case "get_todo":
      return `${Array.isArray(value) ? value.length : 0} tareas pendientes`;
    case "search_mentions":
      return `${Array.isArray(value) ? value.length : 0} menciones`;
    default:
      return clip(value, 200);
  }
}

/** Context entry derived from a successful read tool result, or null. */
export function contextReadFor(name: string, args: Record<string, unknown>, result: unknown, projectId?: string): ActionContextRead | null {
  switch (name) {
    case "get_project": {
      const value = (result ?? {}) as { shots?: unknown[]; resources?: unknown[]; assets?: unknown[] };
      return {
        label: `get_project leyó el proyecto${projectId ? ` ${projectId}` : ""}`,
        entityType: "project",
        entityId: projectId,
        fields: ["script", "bible", "assets", "shots", "resources", "todo"],
        detail: `${value.shots?.length ?? 0} planos · ${value.resources?.length ?? 0} recursos · ${value.assets?.length ?? 0} assets`,
      };
    }
    case "read_skill": {
      const id = typeof args.id === "string" ? args.id : "?";
      const chars = typeof result === "string" ? result.length : undefined;
      return {
        label: `Skill consultada: ${id}`,
        entityType: "context",
        entityId: id,
        fields: ["skill"],
        detail: chars !== undefined ? `${chars} caracteres cargados` : undefined,
      };
    }
    case "read_document": {
      const value = (result ?? {}) as { name?: string; chars?: number; returnedChars?: number; truncated?: boolean };
      return {
        label: `Documento leído: ${value.name ?? String(args.id ?? "?")}`,
        entityType: "resource",
        entityId: typeof args.id === "string" ? args.id : undefined,
        fields: ["document", "text"],
        detail: `${value.returnedChars ?? value.chars ?? 0} caracteres${value.chars && value.returnedChars !== value.chars ? ` de ${value.chars}` : ""}${value.truncated ? " (recortado)" : ""}`,
      };
    }
    case "read_prompt_guide": {
      const chars = typeof result === "string" ? result.length : undefined;
      return {
        label: "Guía de mejora de prompts consultada",
        entityType: "context",
        fields: ["prompt-guide"],
        detail: chars !== undefined ? `${chars} caracteres` : undefined,
      };
    }
    case "compile_prompt": {
      const value = (result ?? {}) as { chars?: number; refs?: unknown[]; issues?: unknown[] };
      return {
        label: `Prompt compilado de ${typeof args.kind === "string" ? args.kind : "plano"}`,
        entityType: "shot",
        entityId: typeof args.shotId === "string" ? args.shotId : undefined,
        fields: ["prompt", "refs", "issues"],
        detail: `${value.chars ?? "?"} caracteres · ${value.refs?.length ?? 0} referencias · ${value.issues?.length ?? 0} avisos`,
      };
    }
    case "list_models":
      return {
        label: "Modelos disponibles consultados",
        entityType: "context",
        fields: ["catalog"],
        detail: summarizeToolResult(name, result),
      };
    case "get_todo":
      return { label: "Lo que falta consultado", entityType: "context", fields: ["todo"], detail: summarizeToolResult(name, result) };
    case "search_mentions":
      return { label: "Menciones buscadas", entityType: "context", fields: ["mentions"], detail: summarizeToolResult(name, result) };
    default:
      return null;
  }
}

export function executionRecord(input: {
  tool: string;
  kind: RunToolKind;
  ok: boolean;
  started: number;
  args?: unknown;
  result?: unknown;
  error?: string;
  actionId?: string;
  actionStatus?: RunToolExecution["actionStatus"];
  simulated?: boolean;
}): RunToolExecution {
  const meta = input.args !== undefined ? argsMeta(input.args) : {};
  const at = now();
  return {
    id: newId("tool"),
    tool: input.tool,
    kind: input.kind,
    ok: input.ok,
    at,
    durationMs: Math.max(0, Date.now() - input.started),
    ...meta,
    ...(input.result !== undefined
      ? {
          resultDigest: digestValue(input.result),
          resultSummary: input.actionStatus
            ? `${input.actionStatus}${input.error ? ` · ${input.error}` : ""}`
            : summarizeToolResult(input.tool, input.result),
        }
      : {}),
    ...(input.error ? { error: input.error } : {}),
    ...(input.actionId ? { actionId: input.actionId } : {}),
    ...(input.actionStatus ? { actionStatus: input.actionStatus } : {}),
    ...(input.simulated !== undefined ? { simulated: input.simulated } : {}),
  };
}

export function newRun(input: {
  projectId: string;
  actor: AssistantActionActor;
  request: string;
  provider?: string;
  model?: string;
}): AssistantRun {
  return {
    id: newId("run"),
    projectId: input.projectId,
    createdAt: now(),
    actor: input.actor,
    request: boundedExcerpt(input.request, 2000),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.model ? { model: input.model } : {}),
    status: "running",
    steps: 0,
    tools: [],
    context: [],
    skills: [],
    actionIds: [],
  };
}

export function finishRun(run: AssistantRun, patch: Partial<AssistantRun> & { status: AssistantRunStatus }): AssistantRun {
  const finished: AssistantRun = {
    ...run,
    ...patch,
    ...(patch.modelReply !== undefined ? { modelReply: boundedExcerpt(patch.modelReply, 4000) } : {}),
    ...(patch.reply !== undefined ? { reply: boundedExcerpt(patch.reply, 4000) } : {}),
    finishedAt: now(),
  };
  return finished;
}

async function readRuns(projectId: string): Promise<AssistantRun[]> {
  if (!validProjectId(projectId)) return [];
  try {
    const data = JSON.parse(await fs.readFile(runsFile(projectId), "utf8")) as unknown;
    return Array.isArray(data) ? (data as AssistantRun[]) : [];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
}

async function writeRuns(projectId: string, runs: AssistantRun[]): Promise<void> {
  await fs.mkdir(RUNS_DIR, { recursive: true });
  const file = runsFile(projectId);
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(runs, null, 2), "utf8");
  await fs.rename(tmp, file);
}

/** Append one run under the workspace lock and keep the newest bounded history. */
export async function appendRun(run: AssistantRun): Promise<AssistantRun> {
  if (!validProjectId(run.projectId)) return run;
  await withStoreLock(async () => {
    const existing = await readRuns(run.projectId);
    existing.push(run);
    const bounded = existing.slice(-MAX_RUNS_PER_PROJECT);
    await writeRuns(run.projectId, bounded);
  });
  return run;
}

export async function replaceRun(run: AssistantRun): Promise<AssistantRun> {
  if (!validProjectId(run.projectId)) return run;
  await withStoreLock(async () => {
    const existing = await readRuns(run.projectId);
    const index = existing.findIndex((item) => item.id === run.id);
    if (index >= 0) existing[index] = run;
    else existing.push(run);
    await writeRuns(run.projectId, existing.slice(-MAX_RUNS_PER_PROJECT));
  });
  return run;
}

/** Newest first. */
export async function listRuns(projectId: string): Promise<AssistantRun[]> {
  if (!validProjectId(projectId)) return [];
  const runs = await readRuns(projectId);
  return [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getRun(projectId: string, runId: string): Promise<AssistantRun | null> {
  if (!validProjectId(projectId)) return null;
  return (await readRuns(projectId)).find((run) => run.id === runId) ?? null;
}
