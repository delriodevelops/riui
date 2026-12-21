import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "@/lib/store/store";
import { makeLLM } from "./providers";
import { llmPreset } from "./presets";

/**
 * Tool-calling capability cache per provider + model. RIUI's assistant, intake
 * and structured reviewers depend on tool calls, so models that cannot call
 * tools are filtered out in the UI and rejected before saving.
 */
interface CapabilityEntry {
  tools: boolean;
  error?: string;
  checkedAt: string;
}

const FILE = () => path.join(DATA_DIR, "model-capabilities.json");
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

async function readAll(): Promise<Record<string, CapabilityEntry>> {
  try { return JSON.parse(await fs.readFile(FILE(), "utf8")) as Record<string, CapabilityEntry>; }
  catch { return {}; }
}

async function writeAll(all: Record<string, CapabilityEntry>) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE()}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(all, null, 2));
  await fs.rename(tmp, FILE());
}

const keyOf = (providerId: string, model: string) => `${providerId}::${model.trim()}`;

export async function getToolCapability(providerId: string, model: string): Promise<boolean | null> {
  if (!model.trim()) return null;
  const entry = (await serial(readAll))[keyOf(providerId, model)];
  return entry ? entry.tools : null;
}

async function remember(providerId: string, model: string, tools: boolean, error?: string) {
  await serial(async () => {
    const all = await readAll();
    all[keyOf(providerId, model)] = { tools, ...(error ? { error: error.slice(0, 400) } : {}), checkedAt: new Date().toISOString() };
    await writeAll(all);
  });
}

const TOOL_ERROR = /(tool|function)/i;
const UNSUPPORTED = /(not supported|unsupported|does not support|doesn't support|not available|invalid|not allowed|not permitted|bad request|400|422)/i;
const FORCED_ERROR = /(tool_choice|tool choice|forced|function_call|function call)/i;

export async function verifyToolCalling(
  providerId: string,
  model: string,
  overrides: { apiKey?: string; baseUrl?: string } = {},
): Promise<{ tools: boolean; error?: string; ms: number; model: string; cached?: boolean }> {
  const preset = llmPreset(providerId);
  if (!preset) throw new Error(`Proveedor desconocido: ${providerId}`);
  const target = model.trim();
  if (!target) throw new Error("Indica un modelo para comprobar.");
  const cached = (await serial(readAll))[keyOf(providerId, target)];
  if (cached && !overrides.apiKey && !overrides.baseUrl) {
    return { tools: cached.tools, ...(cached.error ? { error: cached.error } : {}), ms: 0, model: target, cached: true };
  }
  const llm = makeLLM(preset, { ...overrides, model: target });
  if (!llm.available()) {
    return { tools: false, error: "Falta la clave o la URL del proveedor.", ms: 0, model: target };
  }
  const started = Date.now();
  const tools = [{
    name: "riui_ping",
    description: "Connection and tool-calling check.",
    parameters: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] },
  }];
  const request = (force: boolean) => llm.chat({
    system: "You are a connection test for a film production assistant. You must call the tool when asked.",
    messages: [{ role: "user", content: "Call the riui_ping tool with ok=true. Do not answer in text." }],
    tools,
    ...(force ? { toolChoice: "riui_ping" } : {}),
    maxTokens: 120,
  }, target);
  const callsPing = (reply: { toolCalls: { name: string }[] }) => reply.toolCalls.some((call) => call.name === "riui_ping");
  try {
    let ok = false;
    try {
      ok = callsPing(await request(true));
    } catch (error) {
      const message = (error as Error).message;
      // Some compatible servers support tools but reject a forced tool_choice: retry in auto mode.
      if (FORCED_ERROR.test(message) || (TOOL_ERROR.test(message) && UNSUPPORTED.test(message))) {
        ok = callsPing(await request(false));
      } else {
        throw error;
      }
    }
    if (!ok) {
      const reply = await request(false);
      ok = callsPing(reply);
    }
    const ms = Date.now() - started;
    if (ok) {
      await remember(providerId, target, true);
      return { tools: true, ms, model: target };
    }
    const error = "El modelo respondió pero no llamó a la herramienta. No sirve para el asistente.";
    await remember(providerId, target, false, error);
    return { tools: false, error, ms, model: target };
  } catch (error) {
    const message = (error as Error).message;
    const ms = Date.now() - started;
    if (TOOL_ERROR.test(message) && UNSUPPORTED.test(message)) {
      await remember(providerId, target, false, message);
      return { tools: false, error: message, ms, model: target };
    }
    return { tools: false, error: message, ms, model: target };
  }
}
