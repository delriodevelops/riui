/**
 * Every language model provider RIUI can talk to. There are only three API
 * shapes in the wild (Anthropic Messages, OpenAI Chat Completions, Gemini
 * generateContent); almost everyone else speaks the OpenAI one, so a new
 * provider is usually one entry here with its base URL. Pure data: no keys.
 */

export type LLMApi = "anthropic" | "openai" | "gemini";

export interface LLMPreset {
  id: string;
  label: string;
  api: LLMApi;
  /** Default base URL; editable when `editableBase`. */
  baseUrl: string;
  editableBase?: boolean;
  /** Local servers (Ollama, LM Studio) need no key. */
  needsKey: boolean;
  /** Environment variables read when nothing is saved in Ajustes. */
  env: { key?: string[]; base?: string; model?: string };
  /** Used when the user has not picked one. Empty: pick from the list. */
  defaultModel: string;
  /** Where to get a key. */
  keyUrl?: string;
  hint?: string;
}

export const LLM_PRESETS: LLMPreset[] = [
  {
    id: "anthropic",
    label: "Claude (Anthropic)",
    api: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    needsKey: true,
    env: { key: ["ANTHROPIC_API_KEY"], model: "ANTHROPIC_MODEL" },
    defaultModel: "claude-sonnet-5-5",
    keyUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "openai",
    label: "OpenAI",
    api: "openai",
    baseUrl: "https://api.openai.com/v1",
    needsKey: true,
    env: { key: ["OPENAI_API_KEY"], model: "OPENAI_MODEL" },
    defaultModel: "gpt-5.5",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "gemini",
    label: "Gemini (Google)",
    api: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    needsKey: true,
    env: { key: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], model: "GEMINI_MODEL" },
    defaultModel: "",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    api: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    needsKey: true,
    env: { key: ["OPENROUTER_API_KEY"] },
    defaultModel: "",
    keyUrl: "https://openrouter.ai/keys",
    hint: "Una clave para cientos de modelos de todos los proveedores.",
  },
  {
    id: "opencode",
    label: "OpenCode Console",
    api: "openai",
    baseUrl: "https://opencode.ai/inference/openai/v1",
    needsKey: true,
    env: { key: ["OPENCODE_API_KEY"], model: "OPENCODE_MODEL" },
    defaultModel: "",
    keyUrl: "https://opencode.ai/workspace",
    hint: "Usa un modelo de Chat Completions, como DeepSeek. Los modelos gratuitos de Console solo funcionan en OpenCode.",
  },
  {
    id: "opencode-go",
    label: "OpenCode Go",
    api: "openai",
    baseUrl: "https://opencode.ai/inference/go/openai/v1",
    needsKey: true,
    env: { key: ["OPENCODE_API_KEY"], model: "OPENCODE_GO_MODEL" },
    defaultModel: "",
    keyUrl: "https://opencode.ai/workspace",
    hint: "Usa los modelos incluidos en tu suscripción de OpenCode Go.",
  },
  {
    id: "groq",
    label: "Groq",
    api: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    needsKey: true,
    env: { key: ["GROQ_API_KEY"] },
    defaultModel: "",
    keyUrl: "https://console.groq.com/keys",
  },
  {
    id: "mistral",
    label: "Mistral",
    api: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    needsKey: true,
    env: { key: ["MISTRAL_API_KEY"] },
    defaultModel: "",
    keyUrl: "https://console.mistral.ai/api-keys",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    api: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    needsKey: true,
    env: { key: ["DEEPSEEK_API_KEY"] },
    defaultModel: "",
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    api: "openai",
    baseUrl: "https://api.x.ai/v1",
    needsKey: true,
    env: { key: ["XAI_API_KEY"] },
    defaultModel: "",
    keyUrl: "https://console.x.ai",
  },
  {
    id: "together",
    label: "Together AI",
    api: "openai",
    baseUrl: "https://api.together.xyz/v1",
    needsKey: true,
    env: { key: ["TOGETHER_API_KEY"] },
    defaultModel: "",
    keyUrl: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "ollama",
    label: "Ollama (local)",
    api: "openai",
    baseUrl: "http://localhost:11434/v1",
    editableBase: true,
    needsKey: false,
    env: { base: "OLLAMA_BASE_URL" },
    defaultModel: "",
    hint: "Gratis y en tu máquina. Usa un modelo con herramientas (tool calling).",
  },
  {
    id: "lmstudio",
    label: "LM Studio (local)",
    api: "openai",
    baseUrl: "http://localhost:1234/v1",
    editableBase: true,
    needsKey: false,
    env: { base: "LMSTUDIO_BASE_URL" },
    defaultModel: "",
  },
  {
    id: "openai-compatible",
    label: "Otro compatible con OpenAI",
    api: "openai",
    baseUrl: "",
    editableBase: true,
    needsKey: false,
    env: { key: ["OPENAI_COMPAT_API_KEY"], base: "OPENAI_COMPAT_BASE_URL", model: "OPENAI_COMPAT_MODEL" },
    defaultModel: "",
    hint: "Cualquier servidor con /chat/completions: Azure, Fireworks, Cerebras, vLLM, tu propio proxy…",
  },
];

export const llmPreset = (id: string) => LLM_PRESETS.find((p) => p.id === id);

/** Model ids that are not chat models (embeddings, speech, images…), filtered out of OpenAI-style lists. */
const NOT_CHAT = /(embed|tts|whisper|dall-e|gpt-image|moderation|transcri|realtime|-audio|audio-|image|davinci|babbage|sora|rerank|guard)/i;
export const isChatModel = (id: string) => !NOT_CHAT.test(id);

/**
 * JSON Schema → the OpenAPI subset Gemini's classic `parameters` accepts.
 * Drops what it rejects (additionalProperties, $schema, defaults), turns
 * ["string","null"] into nullable and leaves out free-form objects with no
 * properties, which Gemini cannot describe.
 */
export function toGeminiSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== "object") return undefined;
  const s = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let type = s.type;
  if (Array.isArray(type)) {
    const real = type.filter((t) => t !== "null");
    if (real.length < type.length) out.nullable = true;
    type = real[0];
  }
  if (typeof type === "string") out.type = type;
  if (typeof s.description === "string") out.description = s.description;
  if (Array.isArray(s.enum)) out.enum = s.enum.map(String);
  if (type === "array") out.items = toGeminiSchema(s.items) ?? { type: "string" };
  if (type === "object") {
    const props = (s.properties ?? {}) as Record<string, unknown>;
    const kept: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) {
      const g = toGeminiSchema(v);
      if (g) kept[k] = g;
    }
    if (!Object.keys(kept).length) return undefined;
    out.properties = kept;
    const required = Array.isArray(s.required) ? (s.required as string[]).filter((r) => r in kept) : [];
    if (required.length) out.required = required;
  }
  return out;
}

/** Never show a key: only that there is one and its last four characters. */
export const maskKey = (key: string) => (key ? `••••${key.slice(-4)}` : "");
