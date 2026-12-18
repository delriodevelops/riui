import "server-only";
import { getProvider, getVoiceProvider, providerStatus, voiceStatus } from "@/lib/providers/registry";
import { VOICE_MODELS } from "@/lib/providers/catalog";
import { readSettings } from "@/lib/settings/settings";
import { allGenerations } from "./service";
import type { Balance } from "./estimate";

/**
 * What is left in each configured account. Providers with a balance API
 * (ElevenLabs) are read live; the rest (Krea has none) use the amount entered
 * in Ajustes minus what RIUI launched since, from the generations' estimated
 * cost. Never throws: a provider that fails to answer reads as unknown.
 */

const LIVE_TTL = 60_000;
const g = globalThis as unknown as { __riuiBalances?: Map<string, { at: number; value: Balance }> };
const liveCache = (g.__riuiBalances ??= new Map());

async function live(id: string, label: string, read: () => Promise<Omit<Balance, "provider" | "label" | "source">>): Promise<Balance> {
  const hit = liveCache.get(id);
  if (hit && Date.now() - hit.at < LIVE_TTL) return hit.value;
  try {
    const value: Balance = { provider: id, label, source: "live", ...(await read()) };
    liveCache.set(id, { at: Date.now(), value });
    return value;
  } catch (e) {
    return { provider: id, label, unit: "credits", remaining: null, source: "none", note: `No se pudo leer el saldo: ${(e as Error).message}` };
  }
}

/** Forget cached live balances (after something was spent). */
export function invalidateBalances() {
  liveCache.clear();
}

export async function getBalances(): Promise<Balance[]> {
  const out: Balance[] = [];
  const settings = readSettings();
  const gens = await allGenerations();
  for (const p of providerStatus().filter((x) => x.available && x.id !== "mock")) {
    const provider = getProvider(p.id);
    if (provider.balance) {
      out.push(await live(p.id, p.label, () => provider.balance!()));
      continue;
    }
    const b = settings.budgets?.[p.id];
    if (!b) {
      out.push({ provider: p.id, label: p.label, unit: "usd", remaining: null, source: "none", note: "Krea no da el saldo por API: apunta el que ves en krea.ai/app/api y RIUI le irá restando lo que genere." });
      continue;
    }
    const spent = gens
      .filter((x) => x.provider === p.id && x.createdAt >= b.setAt && x.status !== "failed" && x.status !== "cancelled")
      .reduce((t, x) => t + (x.cost ?? 0), 0);
    out.push({
      provider: p.id,
      label: p.label,
      unit: "usd",
      remaining: Math.max(0, +(b.amount - spent).toFixed(4)),
      limit: b.amount,
      spent: +spent.toFixed(4),
      source: "manual",
      note: `Saldo apuntado el ${new Date(b.setAt).toLocaleDateString("es")} menos lo generado desde entonces (estimado).`,
    });
  }
  for (const v of voiceStatus().filter((x) => x.available && !out.some((o) => o.provider === x.id))) {
    const provider = getVoiceProvider(v.id);
    if (provider.balance) out.push(await live(v.id, v.label, () => provider.balance!()));
  }
  return out;
}

/** The voice provider that would read lines now (same choice as voice.ts). */
export function activeVoiceProvider(): string | null {
  return VOICE_MODELS.find((m) => getVoiceProvider(m.provider).available())?.provider ?? null;
}

/** A warning when a cost would exceed what is left; null when it fits or the balance is unknown. */
export async function budgetWarning(provider: string, amount: number | null | undefined, unit: "usd" | "credits" = "usd"): Promise<string | null> {
  if (!amount) return null;
  const b = (await getBalances()).find((x) => x.provider === provider && x.unit === unit);
  if (!b || b.remaining === null || amount <= b.remaining) return null;
  return unit === "usd"
    ? `Cuesta ~$${amount} y en ${b.label} quedan ~$${b.remaining}${b.source === "manual" ? " (según el saldo apuntado en Ajustes)" : ""}.`
    : `Necesita ~${amount} créditos y en ${b.label} quedan ${b.remaining}.`;
}
