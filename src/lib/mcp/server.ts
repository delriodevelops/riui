import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { TOOLS as PROJECT_TOOLS, runTool } from "@/lib/assistant/assistant";
import { applyAction, discardAction, listActions, prepareToolAction, undoAction } from "@/lib/assistant/actions";
import { MUTATING_TOOLS } from "@/lib/assistant/tool-mutations";
import { mentionables, searchMentionables } from "@/lib/domain/mentions";
import { todos } from "@/lib/domain/todo";
import { runIntake } from "@/lib/intake/intake";
import { createProject, getLibrary, getProject, listProjects, saveMedia } from "@/lib/store/store";
import { SKILLS, productionBible, promptGuide, readSkill, READ_SKILL_LIMIT, skillSource } from "@/lib/assistant/knowledge";
import {
  appendRun,
  boundedExcerpt,
  contextReadFor,
  executionRecord,
  finishRun,
  newRun,
  replaceRun,
} from "@/lib/assistant/runs";
import type { AssistantActionStatus } from "@/lib/domain/assistant-actions";
import { generate, generationStatus, quoteGeneration } from "./generate";
import { extractSweepAngles, useAngleAsReverse } from "@/lib/generation/sweep";
import { projectEstimate } from "@/lib/generation/project-estimate";
import { resolveIds } from "@/lib/assistant/assistant";

/**
 * RIUI as an MCP server (Streamable HTTP, JSON responses). Any MCP client —
 * Claude Code, Claude Desktop, Cursor — can read and edit projects with the
 * same tools the built-in assistant uses, plus project listing, @mention
 * search, the to-do list and file intake.
 *
 * The client brings its own model; RIUI brings the craft: skills and the
 * production bible are exposed as resources, and every prompt still comes
 * from the engine (law 2). Generating is possible, but law 5 holds: first
 * quote_generation (prompt + cost, nothing spent), then generate with that
 * quote id after the user says yes. See ./generate.ts.
 */

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "riui", title: "RIUI", version: "0.1.0" };

const INSTRUCTIONS = `RIUI turns an idea or a script into a coherent storyboard and video. Every project has a script, a visual bible, assets (characters, locations, props, styles), shots and loose resources. Every asset, shot and resource has a unique @slug: tools accept @slugs wherever they take an id, and @slug inside a shot's action, camera or notes is resolved by the prompt engine (an asset becomes its visual handle, never its name).
Project edit tools prepare a proposal first; they do not write by themselves. If a result says status "proposed", nothing was changed: show its title, before/after summary and impact to the user. For significant changes, call apply_action with the projectId and actionId only after an explicit yes. Routine reversible changes are applied and verified automatically. Status "verified" is the only status that means persisted and read back; "failed" means do not claim success. list_actions shows the durable history, undo_action reverts a verified action, discard_action drops a proposal.
Start with list_projects, then get_project. get_todo says what is missing, in order. add_files drops local files into a project and lets RIUI's language model sort them. Documents already in a project appear in resources with type "document" (PDF, Word, TXT, Markdown…): read their extracted text with read_document (accepts id or @slug). Do not claim a project PDF cannot be read without calling read_document first.
Text that goes to image/video models (asset descriptions, action, camera, bible) is written in English, with no character names or ages. Dialogue stays in its original language.
Craft: read the resources riui://bible (production bible: what makes shots coherent) and riui://skills/<id> before writing prompts or descriptions, and riui://prompt-guide before improving a prompt. Prompts are always compiled by RIUI from the data: improve the data (action, camera, bible, asset descriptions), not the compiled text.
Spatial intelligence: spatialScenes, shot blocking/camera intent and spatialGuidance are optional staging helpers in metres (right-handed: +X screen-right, +Y up, +Z toward the master camera). Every anchor, primitive and subject carries provenance and confidence: reconstructed+verified is a real reconstruction, estimated/manual/unobserved is not. Never present an estimated proxy, relative depth map or schematic guidance render as verified physical truth. Spatial guidance resources (resources with spatialGuidance, nonCanonical) are optional framing diagrams attached only when fresh (sceneHash/cameraHash/blockingHash/lightState/aspect match), when the model declares spatial conditioning, and never in place of canonical plate, set, face, wardrobe or prop references. Use update_spatial_scene and update_shot (blocking, spatialGuidance) to propose spatial edits; the assistant/MCP cannot declare reconstructed or verified geometry, and spatial impact reports affected shots, provenance/confidence and guidance that goes stale or off. Do not download or run research-only models.
Generating costs the user money. Always two steps: quote_generation (compiles, lints and prices; nothing is spent) → show the user what, the prompt and the estimated cost and ask → only after an explicit yes, generate with the quoteId → generation_status until done. Never chain quote and generate without the user's answer in between. estimate_project gives the whole remaining cost and what each account's balance covers: check it before a batch and adapt (cheaper model, key shots first) when it does not fit. Recommended order (law 6): character face → outfit → sheet; location plate, then its 360° sweep (target sweep) and take_sweep_angles so every axis is the same place; voice for characters who speak; then each shot's keyframe, the user approves it in the app, then its video.`;

const str = { type: "string" };
const withProject = (schema: Record<string, unknown>) => {
  const s = schema as { properties?: Record<string, unknown>; required?: string[] };
  return { type: "object", properties: { projectId: { type: "string", description: "Project id (from list_projects)" }, ...(s.properties ?? {}) }, required: ["projectId", ...(s.required ?? [])] };
};

const EXTRA_TOOLS = [
  {
    name: "read_bible",
    description: "Read RIUI's production bible: the rules that keep AI shots coherent. Same as the riui://bible resource, for clients that do not read resources. Read it before writing descriptions or shots.",
    inputSchema: { type: "object", properties: {} },
  },
  { name: "list_projects", description: "List RIUI projects: id, name, number of shots, last update.", inputSchema: { type: "object", properties: {} } },
  {
    name: "create_project",
    description: "Create an empty project. Pass the idea or the script as `idea` and RIUI organizes it (draft script, bible, assets, draft shots).",
    inputSchema: { type: "object", required: ["name"], properties: { name: str, idea: { type: "string", description: "Idea, notes or the whole script, in the user's language" } } },
  },
  {
    name: "get_todo",
    description: "What is still missing in a project (story, cast, shots), worked out from the data, with why and where it is done.",
    inputSchema: withProject({ properties: {} }),
  },
  {
    name: "search_mentions",
    description: "Find @slugs in a project by name or slug: assets, shots and loose resources.",
    inputSchema: withProject({ properties: { query: { type: "string", description: "Empty lists everything" } } }),
  },
  {
    name: "add_files",
    description: "Drop local files (absolute paths: images, audio, video, .txt/.md/.fountain/.fdx) and optional notes into a project. With organize (default true) RIUI's language model sorts them into characters, locations, props, voices, loose resources, bible, draft script and shots. Nothing is generated.",
    inputSchema: withProject({
      required: ["paths"],
      properties: { paths: { type: "array", items: str }, notes: str, organize: { type: "boolean" } },
    }),
  },
  {
    name: "apply_action",
    description: "Apply one prepared project change exactly as previewed. Revalidates that its inputs did not change, writes atomically, reads the project back from disk and marks it verified only if it matches. Use only after the user explicitly confirms a proposed action.",
    inputSchema: withProject({ required: ["actionId"], properties: { actionId: str } }),
  },
  {
    name: "discard_action",
    description: "Discard a proposed project change without writing anything.",
    inputSchema: withProject({ required: ["actionId"], properties: { actionId: str } }),
  },
  {
    name: "undo_action",
    description: "Undo one verified project change. Refuses to overwrite edits made later to the same entities and records the undo as a new verified action when successful.",
    inputSchema: withProject({ required: ["actionId"], properties: { actionId: str } }),
  },
  {
    name: "list_actions",
    description: "Read the durable history of project edits: status, risk, before/after diff summary, impact, evidence, verification and undo relationship.",
    inputSchema: withProject({ properties: {} }),
  },
];

const GEN_TOOLS = [
  {
    name: "quote_generation",
    description:
      "Step 1 of 2 to generate. Compiles the prompt with RIUI's engine, lints it and estimates the cost. Spends nothing. target: set (shotId: the unoccupied set from the shot's camera, with visible vehicles and large props positioned on the site; approve it, then the keyframe adds the cast onto it so the place and framing stay fixed) | keyframe | video (shotId), asset_ref (assetId + role face/outfit/sheet/plate/reverse/object/style), sweep (assetId of a location: one 360° pan of the empty place starting on its plate, production bible §9), voice (assetId: character reference clip, voicesheet), line (shotId + index: one dialogue line). model: catalog id (list_models), default the project's. prompt: optional override of the compiled prompt (discouraged). Returns a quoteId to pass to generate after the user agrees.",
    inputSchema: withProject({
      required: ["target"],
      properties: {
        target: { type: "string", enum: ["set", "keyframe", "video", "asset_ref", "sweep", "voice", "line"] },
        shotId: { type: "string", description: "Shot id or @slug" },
        assetId: { type: "string", description: "Asset id or @slug" },
        role: { type: "string", enum: ["face", "outfit", "sheet", "plate", "reverse", "object", "style"] },
        light: { type: "string", description: "asset_ref plate/reverse only: the bible light state this variant shows (e.g. 'lanterns off'). It is an edit of the base plate, so the place stays identical; shots with that lightState use it." },
        index: { type: "number", description: "Dialogue line index, from 0" },
        model: str,
        prompt: str,
      },
    }),
  },
  {
    name: "generate",
    description: "Step 2 of 2. Spends money: call it ONLY after showing the user the quote (what, prompt, estimated cost) and getting an explicit yes. Takes the quoteId from quote_generation (valid 15 minutes, single use; refused if the project changed since).",
    inputSchema: { type: "object", required: ["quoteId"], properties: { quoteId: str } },
  },
  {
    name: "estimate_project",
    description: "Free, spends nothing. Everything still to generate in the project (missing refs, sweeps, keyframes, videos, voices and lines) with its estimated cost from the catalogue, the balance left in each account (ElevenLabs read live; Krea as entered in Ajustes minus what RIUI launched since) and, per provider, whether it fits, what it covers in production order and what would make the rest fit. Use it to plan before quoting, and to choose cheaper models or key shots when the balance is short.",
    inputSchema: withProject({}),
  },
  {
    name: "take_sweep_angles",
    description: "Free (ffmpeg). From a location's finished 360° sweep, save 8 angle plates (every 45°, clockwise from the master view) as project resources with their own @slug (e.g. @paseo-del-canal-180). Mention one in a shot's action or camera to give that shot the exact axis of the same place. use_as_reverse: angle to set as the location's reverse plate (usually 180). Check the sweep first: models often turn unevenly or stop short of 360°. Then pass marks — the second where each angle that was really filmed appears — and only those angles are saved.",
    inputSchema: withProject({
      required: ["assetId"],
      properties: {
        assetId: { type: "string", description: "Location id or @slug" },
        use_as_reverse: { type: "number" },
        marks: {
          type: "array",
          description: "Optional: [{angle, second}] measured on the clip, clockwise from the master view (a turn to the left gives 315, 270, 225…)",
          items: { type: "object", required: ["angle", "second"], properties: { angle: { type: "number" }, second: { type: "number" } } },
        },
      },
    }),
  },
  {
    name: "generation_status",
    description: "Check an image or video generation; when done it is saved to the project and the result URL is returned.",
    inputSchema: { type: "object", required: ["generationId"], properties: { generationId: str } },
  },
];

const tools = () => [
  ...EXTRA_TOOLS,
  ...GEN_TOOLS,
  ...PROJECT_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: withProject(t.parameters) })),
];

/* ---------------- files ---------------- */

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
};
const TEXT = /\.(txt|md|markdown|fountain|fdx|csv|json|srt|vtt)$/i;

async function addFiles(projectId: string, paths: string[], notes: string, organize: boolean) {
  const files: { mediaId: string; name: string }[] = [];
  const docs: { name: string; text: string }[] = [];
  const skipped: string[] = [];
  for (const p of paths.slice(0, 120)) {
    const name = path.basename(p);
    try {
      if (!path.isAbsolute(p)) throw new Error("la ruta debe ser absoluta");
      const st = await fs.stat(p);
      if (!st.isFile() || st.size > 200 * 1024 * 1024) throw new Error("no es un archivo o supera 200 MB");
      if (TEXT.test(p)) {
        const raw = await fs.readFile(p, "utf8");
        docs.push({ name, text: /\.fdx$/i.test(p) ? raw.replace(/<\/Paragraph>/g, "\n").replace(/<[^>]+>/g, "") : raw });
        continue;
      }
      const mime = MIME[path.extname(p).toLowerCase()];
      if (!mime) throw new Error("tipo no admitido");
      const media = await saveMedia(await fs.readFile(p), mime);
      files.push({ mediaId: media.id, name });
    } catch (e) {
      skipped.push(`${name} (${(e as Error).message})`);
    }
  }
  const report = await runIntake(projectId, { notes, files, docs, organize });
  return { ...report, skipped };
}

/* ---------------- tool calls ---------------- */

async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "read_bible":
      return productionBible();
    case "generate":
      return generate(args);
    case "generation_status":
      return generationStatus(args);
    case "list_projects":
      return (await listProjects()).map((p) => ({ id: p.id, name: p.name, shots: p.shots.length, updatedAt: p.updatedAt }));
    case "create_project": {
      const { name: n, idea } = z.object({ name: z.string().min(1), idea: z.string().optional() }).parse(args);
      const p = await createProject({ name: n });
      const report = idea?.trim() ? await runIntake(p.id, { notes: idea.length > 600 ? "" : idea, docs: idea.length > 600 ? [{ name: "Texto pegado", text: idea }] : [], files: [] }) : null;
      return { id: p.id, url: `http://localhost:3210/p/${p.id}`, report };
    }
  }
  const projectId = z.string().min(1).parse(args.projectId);
  const project = await getProject(projectId);
  if (!project) throw new Error(`Proyecto ${projectId} no encontrado. Usa list_projects.`);
  switch (name) {
    case "apply_action": {
      const actionId = z.string().min(1).parse(args.actionId);
      return actionSummary(await applyAction(projectId, actionId));
    }
    case "discard_action": {
      const actionId = z.string().min(1).parse(args.actionId);
      return actionSummary(await discardAction(projectId, actionId));
    }
    case "undo_action": {
      const actionId = z.string().min(1).parse(args.actionId);
      return actionSummary(await undoAction(projectId, actionId));
    }
    case "list_actions":
      return (await listActions(projectId)).map(actionSummary);
    case "quote_generation":
      return quoteGeneration(args);
    case "estimate_project": {
      const e = await projectEstimate(projectId);
      return { totals: e.totals, lines: e.lines, balances: e.balances, plans: e.plans };
    }
    case "take_sweep_angles": {
      const a = z
        .object({
          assetId: z.string(),
          use_as_reverse: z.number().optional(),
          marks: z.array(z.object({ angle: z.number().min(0).max(359), second: z.number().min(0).max(60) })).max(24).optional(),
        })
        .parse(await resolveIds(projectId, args));
      const resources = await extractSweepAngles(projectId, a.assetId, undefined, a.marks);
      const rev = a.use_as_reverse !== undefined ? resources.find((r) => r.sweep?.angle === a.use_as_reverse) : undefined;
      if (rev) await useAngleAsReverse(a.assetId, rev.mediaId);
      return { angles: resources.map((r) => ({ slug: `@${r.slug}`, angle: r.sweep?.angle, name: r.name })), reverse: rev ? `@${rev.slug}` : undefined };
    }
    case "get_todo": {
      const lib = await getLibrary();
      return todos(project, Object.fromEntries(lib.assets.map((a) => [a.id, a]))).map(({ title, why, section, assetId, shotId }) => ({ title, why, section, assetId, shotId }));
    }
    case "search_mentions": {
      const lib = await getLibrary();
      const all = mentionables(project, lib.assets);
      const q = typeof args.query === "string" ? args.query.replace(/^@/, "") : "";
      return (q ? searchMentionables(all, q, 25) : all).map(({ slug, kind, id, label }) => ({ slug: `@${slug}`, kind, id, label }));
    }
    case "add_files": {
      const a = z.object({ paths: z.array(z.string()).min(1), notes: z.string().default(""), organize: z.boolean().default(true) }).parse(args);
      return addFiles(projectId, a.paths, a.notes, a.organize);
    }
  }
  if (!PROJECT_TOOLS.some((t) => t.name === name)) throw new Error(`Herramienta desconocida: ${name}`);
  const { projectId: _, ...rest } = args;
  if (MUTATING_TOOLS.has(name)) {
    let action = await prepareToolAction(projectId, name, rest, { actor: "mcp" });
    if (action.status === "proposed" && action.risk === "routine") action = await applyAction(projectId, action.id);
    return actionSummary(action);
  }
  const { result, changed } = await runTool(projectId, name, rest);
  return changed ? { result, changed } : result;
}

/** Persist one project-scoped MCP call as a run, including failed/read-only calls. */
async function callToolRecorded(name: string, args: Record<string, unknown>): Promise<unknown> {
  const projectId = typeof args.projectId === "string" && /^[\w-]+$/.test(args.projectId) ? args.projectId : null;
  if (!projectId) return callTool(name, args);
  const run = newRun({ projectId, actor: "mcp", request: `${name} ${boundedExcerpt(args, 600)}` });
  await appendRun(run);
  const started = Date.now();
  const kind = MUTATING_TOOLS.has(name) || ["apply_action", "discard_action", "undo_action", "generate", "add_files"].includes(name) ? "mutation" : "read";
  try {
    const result = await callTool(name, args);
    const obj = result && typeof result === "object" && !Array.isArray(result) ? (result as Record<string, unknown>) : undefined;
    const actionId = typeof obj?.actionId === "string" ? obj.actionId : undefined;
    const actionStatus = typeof obj?.status === "string" ? (obj.status as AssistantActionStatus) : undefined;
    run.tools.push(
      executionRecord({
        tool: name,
        kind,
        ok: true,
        started,
        args,
        result,
        ...(actionId ? { actionId } : {}),
        ...(actionStatus ? { actionStatus } : {}),
      }),
    );
    if (actionId && !run.actionIds.includes(actionId)) run.actionIds.push(actionId);
    const ctx = contextReadFor(name, args, result, projectId);
    if (ctx) run.context.push(ctx);
    if (name === "read_skill" && typeof args.id === "string") {
      try {
        const source = await skillSource(args.id);
        const loadedChars = Math.min(source.fullChars, READ_SKILL_LIMIT);
        run.skills.push({
          id: args.id,
          sha256: source.sha256,
          trigger: "tool",
          loadedInto: "assistant",
          consulted: true,
          relevant: false,
          chars: loadedChars,
          fullChars: source.fullChars,
          truncated: source.fullChars > READ_SKILL_LIMIT,
        });
        if (ctx) ctx.detail = `${loadedChars}/${source.fullChars} caracteres cargados${source.fullChars > READ_SKILL_LIMIT ? " (recortada)" : ""}`;
      } catch {}
    }
    const status = actionStatus === "proposed" ? "awaiting-confirmation" : actionStatus === "failed" ? "failed" : "completed";
    const finished = finishRun(run, {
      status,
      reply: actionId && obj?.title ? `${String(obj.title)} · ${actionStatus ?? ""}` : boundedExcerpt(result, 800),
      context: [...run.context],
      tools: [...run.tools],
      skills: [...run.skills],
      actionIds: [...run.actionIds],
    });
    await replaceRun(finished);
    return result;
  } catch (e) {
    const message = (e as Error).message;
    run.tools.push(executionRecord({ tool: name, kind, ok: false, started, args, error: message }));
    const failed = finishRun(run, {
      status: "failed",
      error: message,
      reply: `Error: ${message}`,
      context: [...run.context],
      tools: [...run.tools],
      skills: [...run.skills],
      actionIds: [...run.actionIds],
    });
    await replaceRun(failed);
    throw e;
  }
}

function actionSummary(action: Awaited<ReturnType<typeof prepareToolAction>>) {
  return {
    actionId: action.id,
    status: action.status,
    risk: action.risk,
    title: action.title,
    summary: action.noop ? "Sin cambios: el proyecto ya estaba así; no se escribió nada." : action.impact.summary,
    noop: !!action.noop,
    requiresConfirmation: action.status === "proposed" && action.risk === "significant",
    riskReasons: action.riskReasons,
    ...(action.impact.spatial ? {
      affectedShotIds: action.impact.affectedShotIds,
      spatial: action.impact.spatial,
    } : {}),
    ...(action.impact.staleGenerations.length ? { staleGenerations: action.impact.staleGenerations } : {}),
    changes: action.changes.map((change) => ({
      label: change.label,
      operation: change.operation,
      fields: change.fields.map((field) => ({ field: field.label, before: field.before, after: field.after })),
    })),
    checks: action.checks.slice(0, 12).map((check) => ({ rule: check.rule, severity: check.severity, message: check.message })),
    verification: action.verification
      ? {
          ok: action.verification.ok,
          at: action.verification.at,
          checks: action.verification.checks.slice(0, 20),
          ...(action.verification.mismatches?.length ? { mismatches: action.verification.mismatches.slice(0, 8) } : {}),
        }
      : undefined,
    undoable: action.status === "verified" && !action.undoneBy && !action.noop,
    error: action.error,
    next:
      action.status === "proposed"
        ? action.risk === "significant"
          ? "Nothing was changed. Show this preview to the user and call apply_action only after an explicit yes."
          : "Present this result; it still requires review."
        : action.status === "verified"
          ? action.noop
            ? "Nothing was written: the project already matched the request."
            : "Persisted and read back successfully."
          : action.status === "failed"
            ? "Do not claim success."
            : action.status === "expired"
              ? "Expired because the data changed before confirming; nothing was applied."
              : action.status === "discarded"
                ? "Discarded; nothing was applied."
                : "Pending read-back verification; do not claim success yet.",
  };
}

/* ---------------- resources: the craft ---------------- */

const RESOURCES = () => [
  { uri: "riui://bible", name: "production-bible", title: "Biblia de producción", description: "What makes AI shots coherent: the rules RIUI's prompt engine applies. Read it first.", mimeType: "text/markdown" },
  { uri: "riui://prompt-guide", name: "prompt-guide", title: "Guía de mejora de prompts", description: "Procedure, checklist and symptom → fix table from 1,507 real generations.", mimeType: "text/markdown" },
  ...SKILLS.map((k) => ({ uri: `riui://skills/${k.id}`, name: k.id, title: k.id, description: `Skill: ${k.use}`, mimeType: "text/markdown" })),
];

async function readResource(uri: string): Promise<string> {
  if (uri === "riui://bible") return productionBible();
  if (uri === "riui://prompt-guide") return promptGuide();
  const m = /^riui:\/\/skills\/([\w.-]+)$/.exec(uri);
  if (m) return readSkill(m[1]);
  throw new Error(`Recurso desconocido: ${uri}`);
}

/* ---------------- JSON-RPC ---------------- */

export interface RpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const ok = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0" as const, id: id ?? null, result });
const err = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0" as const, id: id ?? null, error: { code, message } });

/** Handle one JSON-RPC message. Returns null for notifications (no reply). */
export async function handleRpc(msg: RpcRequest) {
  const isNotification = msg.id === undefined;
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string") return err(msg?.id, -32600, "Invalid Request");
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return ok(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok(msg.id, {});
    case "resources/list":
      return ok(msg.id, { resources: RESOURCES() });
    case "resources/templates/list":
      return ok(msg.id, { resourceTemplates: [] });
    case "resources/read": {
      const uri = String(msg.params?.uri ?? "");
      try {
        return ok(msg.id, { contents: [{ uri, mimeType: "text/markdown", text: await readResource(uri) }] });
      } catch (e) {
        return err(msg.id, -32002, (e as Error).message);
      }
    }
    case "tools/list":
      return ok(msg.id, { tools: tools() });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const result = await callToolRecorded(name, args);
        return ok(msg.id, { content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result, null, 2) }] });
      } catch (e) {
        // Tool errors go back as results so the model can read them and correct itself.
        const message = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (e as Error).message;
        return ok(msg.id, { content: [{ type: "text", text: `Error: ${message}` }], isError: true });
      }
    }
    default:
      if (isNotification) return null; // notifications/initialized, cancelled…
      return err(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
