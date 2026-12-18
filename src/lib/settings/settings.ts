import "server-only";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { llmPreset } from "@/lib/llm/presets";
import { DATA_DIR } from "@/lib/store/store";

/**
 * Keys and model choices entered in Ajustes. They live in data/settings.json
 * (never versioned) and win over .env, so anyone can bring their own keys
 * without touching files or restarting. Nothing here is ever sent to the
 * browser or written to a log: the API only says whether a key is present.
 */

export interface LLMConnection {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface Settings {
  /** Generation keys: KREA_API_KEY, ELEVENLABS_API_KEY, ELEVENLABS_MODEL. */
  secrets: Record<string, string>;
  llms: Record<string, LLMConnection>;
  /** Language model provider the assistant and the intake use by default. */
  activeLlm?: string;
  /**
   * Balances entered by hand for providers with no balance API (Krea): the
   * amount and when it was entered. RIUI subtracts what it spent since.
   */
  budgets?: Record<string, { amount: number; setAt: string }>;
}

/** Secrets that can be set from Ajustes, besides the language models. */
export const SECRET_NAMES = ["KREA_API_KEY", "ELEVENLABS_API_KEY"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

const FILE = path.join(DATA_DIR, "settings.json");
let cache: { mtime: number; value: Settings } | null = null;

const empty = (): Settings => ({ secrets: {}, llms: {} });

/** Synchronous on purpose: providers ask `available()` without awaiting. Cached by mtime. */
export function readSettings(): Settings {
  let mtime = -1;
  try {
    mtime = statSync(FILE).mtimeMs;
  } catch {
    return empty();
  }
  if (cache?.mtime === mtime) return cache.value;
  try {
    const raw = JSON.parse(readFileSync(FILE, "utf8")) as Partial<Settings>;
    const value: Settings = { secrets: raw.secrets ?? {}, llms: raw.llms ?? {}, activeLlm: raw.activeLlm, budgets: raw.budgets };
    cache = { mtime, value };
    return value;
  } catch {
    return empty();
  }
}

export function writeSettings(change: (s: Settings) => void): Settings {
  const s = structuredClone(readSettings());
  change(s);
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(s, null, 2), { mode: 0o600 });
  cache = null;
  return s;
}

const env = (name?: string) => (name ? process.env[name]?.trim() ?? "" : "");

/** A generation key: Ajustes first, then .env. */
export function secret(name: SecretName | "ELEVENLABS_MODEL"): string {
  return readSettings().secrets[name]?.trim() || env(name);
}

export function secretSource(name: SecretName): "ajustes" | "env" | null {
  if (readSettings().secrets[name]?.trim()) return "ajustes";
  return env(name) ? "env" : null;
}

export interface ResolvedConnection {
  apiKey: string;
  baseUrl: string;
  model: string;
  source: "ajustes" | "env" | null;
}

/** Where a language model provider points: saved values, then .env, then the preset. */
export function llmConnection(id: string): ResolvedConnection {
  const preset = llmPreset(id);
  if (!preset) return { apiKey: "", baseUrl: "", model: "", source: null };
  const saved = readSettings().llms[id] ?? {};
  const envKey = (preset.env.key ?? []).map(env).find(Boolean) ?? "";
  const apiKey = saved.apiKey?.trim() || envKey;
  const baseUrl = (saved.baseUrl?.trim() || env(preset.env.base) || preset.baseUrl).replace(/\/+$/, "");
  const model = saved.model?.trim() || env(preset.env.model) || preset.defaultModel;
  const source = saved.apiKey?.trim() || saved.baseUrl?.trim() ? "ajustes" : envKey || env(preset.env.base) ? "env" : null;
  return { apiKey, baseUrl, model, source };
}
