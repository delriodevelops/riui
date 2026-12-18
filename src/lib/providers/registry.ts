import "server-only";
import { elevenlabsVoice } from "./elevenlabs";
import { kreaProvider, kreaVoice } from "./krea";
import { mockProvider } from "./mock";
import type { GenerationProvider, VoiceProvider } from "./types";

/** Register new generation providers here. Models point to them by `provider` id. */
const PROVIDERS: Record<string, GenerationProvider> = {
  [kreaProvider.id]: kreaProvider,
  [mockProvider.id]: mockProvider,
};

export function getProvider(id: string): GenerationProvider {
  const p = PROVIDERS[id];
  if (!p) throw new Error(`Proveedor desconocido: ${id}`);
  return p;
}

export function providerStatus() {
  return Object.values(PROVIDERS).map((p) => ({ id: p.id, label: p.label, available: p.available() }));
}

/** Voice providers. Voice models point to them by `provider` id. */
const VOICES: Record<string, VoiceProvider> = {
  [elevenlabsVoice.id]: elevenlabsVoice,
  [kreaVoice.id]: kreaVoice,
};

export function getVoiceProvider(id: string): VoiceProvider {
  const p = VOICES[id];
  if (!p) throw new Error(`Proveedor de voz desconocido: ${id}`);
  return p;
}

export function voiceStatus() {
  return Object.values(VOICES).map((p) => ({ id: p.id, label: p.label, available: p.available() }));
}
