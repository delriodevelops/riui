import "server-only";
import type { ChatMessage, ChatRequest, ChatResponse, LLMProvider } from "./types";

/**
 * Language model adapters: Anthropic Messages API, OpenAI Chat Completions and
 * any OpenAI-compatible endpoint (OpenRouter, Ollama, LM Studio...). Plain
 * fetch, no SDKs, so swapping one for another changes nothing upstream.
 */

/* ---------------- Anthropic ---------------- */

function toAnthropic(messages: ChatMessage[]) {
  const out: { role: "user" | "assistant"; content: unknown[] }[] = [];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", content: [{ type: "text", text: m.content }] });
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

export const anthropic: LLMProvider = {
  id: "anthropic",
  label: "Claude (Anthropic)",
  defaultModel: "claude-sonnet-5-5",
  available: () => !!process.env.ANTHROPIC_API_KEY?.trim(),
  async chat(req: ChatRequest, model = "claude-sonnet-5-5"): Promise<ChatResponse> {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!.trim(),
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: req.maxTokens ?? 4096,
        system: req.system,
        messages: toAnthropic(req.messages),
        tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
      }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${body?.error?.message ?? JSON.stringify(body).slice(0, 300)}`);
    const content = (body.content ?? []) as { type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }[];
    return {
      content: content.filter((c) => c.type === "text").map((c) => c.text).join("\n"),
      toolCalls: content.filter((c) => c.type === "tool_use").map((c) => ({ id: c.id!, name: c.name!, arguments: c.input ?? {} })),
    };
  },
};

/* ---------------- OpenAI and compatible ---------------- */

function toOpenAI(system: string, messages: ChatMessage[]) {
  const out: Record<string, unknown>[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") out.push({ role: "user", content: m.content });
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

function openAILike(opts: { id: string; label: string; defaultModel: string; base: () => string; key: () => string }): LLMProvider {
  return {
    id: opts.id,
    label: opts.label,
    defaultModel: opts.defaultModel,
    available: () => !!opts.base() && (opts.id === "openai-compatible" || !!opts.key()),
    async chat(req: ChatRequest, model = opts.defaultModel): Promise<ChatResponse> {
      const res = await fetch(`${opts.base().replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(opts.key() ? { authorization: `Bearer ${opts.key()}` } : {}) },
        body: JSON.stringify({
          model,
          messages: toOpenAI(req.system, req.messages),
          tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })),
          max_tokens: req.maxTokens ?? 4096,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(`${opts.label} ${res.status}: ${body?.error?.message ?? JSON.stringify(body).slice(0, 300)}`);
      const msg = body.choices?.[0]?.message ?? {};
      return {
        content: msg.content ?? "",
        toolCalls: (msg.tool_calls ?? []).map((c: { id: string; function: { name: string; arguments: string } }) => ({
          id: c.id,
          name: c.function.name,
          arguments: safeJson(c.function.arguments),
        })),
      };
    },
  };
}

const safeJson = (s: string) => {
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
};

export const openai = openAILike({
  id: "openai",
  label: "OpenAI",
  defaultModel: "gpt-5.5",
  base: () => "https://api.openai.com/v1",
  key: () => process.env.OPENAI_API_KEY?.trim() ?? "",
});

export const openaiCompatible = openAILike({
  id: "openai-compatible",
  label: "Compatible con OpenAI",
  defaultModel: process.env.OPENAI_COMPAT_MODEL ?? "default",
  base: () => process.env.OPENAI_COMPAT_BASE_URL?.trim() ?? "",
  key: () => process.env.OPENAI_COMPAT_API_KEY?.trim() ?? "",
});

export const LLM_PROVIDERS: LLMProvider[] = [anthropic, openai, openaiCompatible];

export function getLLM(id?: string): LLMProvider | null {
  const wanted = id ? LLM_PROVIDERS.find((p) => p.id === id) : undefined;
  if (wanted?.available()) return wanted;
  return LLM_PROVIDERS.find((p) => p.available()) ?? null;
}
