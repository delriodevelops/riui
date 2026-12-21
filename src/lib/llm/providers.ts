import "server-only";
import { LLM_PRESETS, isChatModel, llmPreset, toGeminiSchema, type LLMPreset } from "./presets";
import type { ChatMessage, ChatRequest, ChatResponse, LLMModelInfo, LLMProvider, ToolSpec } from "./types";
import { llmConnection, readSettings, type ResolvedConnection } from "@/lib/settings/settings";

/**
 * Language model adapters, one per API shape: Anthropic Messages, OpenAI Chat
 * Completions (and everyone compatible: OpenRouter, Groq, Mistral, Ollama…)
 * and Gemini generateContent. Plain fetch, no SDKs. Keys come from Ajustes or
 * .env at call time, so a key entered in the app works without a restart.
 */

async function readJson(res: Response, label: string) {
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text);
  } catch {}
  if (!res.ok) {
    const e = body.error as { message?: string } | string | undefined;
    const message = typeof e === "string" ? e : (e?.message ?? (text.slice(0, 300) || res.statusText));
    const hint = res.status === 401 || res.status === 403 ? " (clave no válida)" : res.status === 404 ? " (modelo o URL no encontrados)" : res.status === 429 ? " (límite o saldo agotado)" : "";
    throw new Error(`${label} ${res.status}${hint}: ${message}`);
  }
  return body;
}

const safeJson = (s: string) => {
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
};

/* ---------------- Anthropic ---------------- */

function toAnthropic(messages: ChatMessage[]) {
  const out: { role: "user" | "assistant"; content: unknown[] }[] = [];
  for (const m of messages) {
    if (m.role === "user")
      out.push({
        role: "user",
        content: [...(m.images ?? []).map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data } })), { type: "text", text: m.content }],
      });
    else if (m.role === "assistant") {
      const content: unknown[] = [];
      if (m.content) content.push({ type: "text", text: m.content });
      for (const c of m.toolCalls ?? []) content.push({ type: "tool_use", id: c.id, name: c.name, input: c.arguments });
      out.push({ role: "assistant", content });
    } else {
      const block = { type: "tool_result", tool_use_id: m.toolCallId, content: m.content };
      const last = out[out.length - 1];
      if (last?.role === "user" && (last.content[0] as { type: string })?.type === "tool_result") last.content.push(block);
      else out.push({ role: "user", content: [block] });
    }
  }
  return out;
}

async function anthropicChat(p: LLMPreset, c: ResolvedConnection, req: ChatRequest, model: string): Promise<ChatResponse> {
  const payload: Record<string, unknown> = {
      model,
      max_tokens: req.maxTokens ?? 4096,
      system: req.system,
      messages: toAnthropic(req.messages),
      ...(req.tools.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}),
      ...(req.toolChoice && req.tools.length ? { tool_choice: { type: "tool", name: req.toolChoice } } : {}),
  };
  const send = () => fetch(`${c.baseUrl}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": c.apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify(payload),
  });
  let res = await send();
  if (!res.ok && req.toolChoice && res.status === 400) {
    const text = await res.clone().text();
    if (/tool_choice/i.test(text) && /not supported|unsupported/i.test(text)) {
      // Some newer Claude models accept tool schemas but reject forced selection.
      // Keep the tool available and let the model choose it from the explicit system instruction.
      payload.tool_choice = { type: "auto" };
      res = await send();
    }
  }
  const body = await readJson(res, p.label);
  const content = (body.content ?? []) as { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[];
  return {
    content: content.filter((x) => x.type === "text").map((x) => x.text).join("\n"),
    toolCalls: content.filter((x) => x.type === "tool_use").map((x) => ({ id: x.id!, name: x.name!, arguments: x.input ?? {} })),
  };
}

async function anthropicModels(p: LLMPreset, c: ResolvedConnection): Promise<LLMModelInfo[]> {
  const res = await fetch(`${c.baseUrl}/models?limit=1000`, { headers: { "x-api-key": c.apiKey, "anthropic-version": "2023-06-01" } });
  const body = await readJson(res, p.label);
  return ((body.data ?? []) as { id: string; display_name?: string }[]).map((m) => ({ id: m.id, label: m.display_name }));
}

/* ---------------- OpenAI and compatible ---------------- */

function toOpenAI(system: string, messages: ChatMessage[]) {
  const out: Record<string, unknown>[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user")
      out.push({
        role: "user",
        content: m.images?.length
          ? [...m.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.data}` } })), { type: "text", text: m.content }]
          : m.content,
      });
    else if (m.role === "assistant")
      out.push({
        role: "assistant",
        content: m.content || null,
        ...(m.toolCalls?.length
          ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.arguments) } })) }
          : {}),
      });
    else out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
  }
  return out;
}

const bearer = (c: ResolvedConnection): Record<string, string> => (c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {});

async function openaiChat(p: LLMPreset, c: ResolvedConnection, req: ChatRequest, model: string): Promise<ChatResponse> {
  const payload: Record<string, unknown> = {
    model,
    messages: toOpenAI(req.system, req.messages),
    ...(req.tools.length ? { tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
    ...(req.toolChoice ? { tool_choice: { type: "function", function: { name: req.toolChoice } } } : {}),
  };
  // OpenAI's own reasoning models only take max_completion_tokens; the rest of the world still reads max_tokens.
  payload[p.id === "openai" ? "max_completion_tokens" : "max_tokens"] = req.maxTokens ?? 4096;
  const send = () =>
    fetch(`${c.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...bearer(c), ...(p.id === "openrouter" ? { "x-title": "RIUI" } : {}) },
      body: JSON.stringify(payload),
    });
  let res = await send();
  // Some servers only support tool_choice "auto"/"required": retry with "required" before giving up.
  if (!res.ok && res.status === 400 && req.toolChoice) {
    const text = await res.clone().text();
    if (/tool_choice/i.test(text)) {
      payload.tool_choice = "required";
      res = await send();
    }
  }
  const body = await readJson(res, p.label);
  const msg = ((body.choices as { message?: Record<string, unknown> }[] | undefined)?.[0]?.message ?? {}) as {
    content?: string | null;
    tool_calls?: { id: string; function: { name: string; arguments: string } }[];
  };
  return {
    content: msg.content ?? "",
    toolCalls: (msg.tool_calls ?? []).map((tc, i) => ({ id: tc.id || `call_${i}`, name: tc.function.name, arguments: safeJson(tc.function.arguments) })),
  };
}

async function openaiModels(p: LLMPreset, c: ResolvedConnection): Promise<LLMModelInfo[]> {
  const res = await fetch(`${c.baseUrl}/models`, { headers: bearer(c) });
  const body = await readJson(res, p.label);
  const list = (body.data ?? body.models ?? []) as { id?: string; name?: string }[];
  return list
    .map((m) => ({ id: m.id ?? m.name ?? "", label: m.name && m.name !== m.id ? m.name : undefined }))
    .filter((m) => m.id && isChatModel(m.id));
}

/* ---------------- Gemini ---------------- */

function toGemini(messages: ChatMessage[]) {
  const out: { role: "user" | "model"; parts: Record<string, unknown>[] }[] = [];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", parts: [...(m.images ?? []).map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } })), { text: m.content }] });
    else if (m.role === "assistant") {
      const parts: Record<string, unknown>[] = [];
      if (m.content) parts.push({ text: m.content });
      for (const c of m.toolCalls ?? []) parts.push({ functionCall: { name: c.name, args: c.arguments }, ...(c.signature ? { thoughtSignature: c.signature } : {}) });
      if (parts.length) out.push({ role: "model", parts });
    } else {
      const part = { functionResponse: { name: m.name, response: { content: m.content } } };
      const last = out[out.length - 1];
      if (last?.role === "user" && "functionResponse" in (last.parts[0] ?? {})) last.parts.push(part);
      else out.push({ role: "user", parts: [part] });
    }
  }
  return out;
}

function geminiTools(tools: ToolSpec[], classic: boolean) {
  if (!tools.length) return [];
  return [
    {
      functionDeclarations: tools.map((t) => {
        if (!classic) return { name: t.name, description: t.description, parametersJsonSchema: t.parameters };
        const params = toGeminiSchema(t.parameters);
        return { name: t.name, description: t.description, ...(params ? { parameters: params } : {}) };
      }),
    },
  ];
}

async function geminiChat(p: LLMPreset, c: ResolvedConnection, req: ChatRequest, model: string): Promise<ChatResponse> {
  const send = (classic: boolean) =>
    fetch(`${c.baseUrl}/models/${encodeURIComponent(model.replace(/^models\//, ""))}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": c.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: toGemini(req.messages),
        ...(req.tools.length ? { tools: geminiTools(req.tools, classic) } : {}),
        ...(req.toolChoice && req.tools.length ? { toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [req.toolChoice] } } } : {}),
        generationConfig: { maxOutputTokens: req.maxTokens ?? 4096 },
      }),
    });
  // Full JSON Schema first; older endpoints only read the OpenAPI subset.
  let res = await send(false);
  if (res.status === 400 && /parametersJsonSchema|Unknown name/i.test(await res.clone().text())) res = await send(true);
  const body = await readJson(res, p.label);
  const candidate = (body.candidates as { content?: { parts?: Record<string, unknown>[] }; finishReason?: string }[] | undefined)?.[0];
  const parts = candidate?.content?.parts ?? [];
  if (!parts.length && candidate?.finishReason && candidate.finishReason !== "STOP") throw new Error(`${p.label}: respuesta vacía (${candidate.finishReason})`);
  return {
    content: parts
      .filter((x) => typeof x.text === "string" && !x.thought)
      .map((x) => x.text as string)
      .join(""),
    toolCalls: parts
      .filter((x) => x.functionCall)
      .map((x, i) => {
        const fc = x.functionCall as { name: string; args?: Record<string, unknown>; id?: string };
        return { id: fc.id ?? `call_${i}_${fc.name}`, name: fc.name, arguments: fc.args ?? {}, ...(typeof x.thoughtSignature === "string" ? { signature: x.thoughtSignature } : {}) };
      }),
  };
}

async function geminiModels(p: LLMPreset, c: ResolvedConnection): Promise<LLMModelInfo[]> {
  const res = await fetch(`${c.baseUrl}/models?pageSize=1000`, { headers: { "x-goog-api-key": c.apiKey } });
  const body = await readJson(res, p.label);
  return ((body.models ?? []) as { name: string; displayName?: string; supportedGenerationMethods?: string[] }[])
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent") && isChatModel(m.name))
    .map((m) => ({ id: m.name.replace(/^models\//, ""), label: m.displayName }));
}

/* ---------------- registry ---------------- */

const CHAT = { anthropic: anthropicChat, openai: openaiChat, gemini: geminiChat };
const MODELS = { anthropic: anthropicModels, openai: openaiModels, gemini: geminiModels };

/** Whether a connection is usable: hosted APIs need a key; local servers need to have been set up. */
export function connectionReady(p: LLMPreset, c: ResolvedConnection): boolean {
  if (!c.baseUrl) return false;
  return p.needsKey ? !!c.apiKey : c.source !== null;
}

/** A provider bound to a connection. Without `override` it reads Ajustes/.env on every call. */
export function makeLLM(p: LLMPreset, override?: Partial<ResolvedConnection>): LLMProvider {
  const conn = (): ResolvedConnection => {
    const base = llmConnection(p.id);
    if (!override) return base;
    return {
      apiKey: override.apiKey?.trim() || base.apiKey,
      baseUrl: (override.baseUrl?.trim() || base.baseUrl).replace(/\/+$/, ""),
      model: override.model?.trim() || base.model,
      source: override.apiKey || override.baseUrl ? "ajustes" : base.source,
    };
  };
  return {
    id: p.id,
    label: p.label,
    get defaultModel() {
      return conn().model;
    },
    available: () => connectionReady(p, conn()),
    async chat(req, model) {
      const c = conn();
      const m = model?.trim() || c.model;
      if (!m) throw new Error(`Elige un modelo de ${p.label} en Ajustes.`);
      return CHAT[p.api](p, c, req, m);
    },
    async listModels() {
      const c = conn();
      if (!c.baseUrl) throw new Error("Falta la URL del servidor");
      if (p.needsKey && !c.apiKey) throw new Error("Falta la clave");
      const list = await MODELS[p.api](p, c);
      return list.sort((a, b) => a.id.localeCompare(b.id));
    },
  };
}

export const LLM_PROVIDERS: LLMProvider[] = LLM_PRESETS.map((p) => makeLLM(p));

/** The wanted provider if it is ready; else the one chosen in Ajustes; else the first ready one. */
export function getLLM(id?: string): LLMProvider | null {
  const ready = (pid?: string) => {
    const p = pid ? LLM_PROVIDERS.find((x) => x.id === pid) : undefined;
    return p?.available() ? p : undefined;
  };
  return ready(id) ?? ready(readSettings().activeLlm) ?? LLM_PROVIDERS.find((p) => p.available()) ?? null;
}

export { llmPreset };
