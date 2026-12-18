import "server-only";
import { secret } from "@/lib/settings/settings";
import type { SpeechRequest, SpeechResult, VoiceProvider } from "./types";

/**
 * ElevenLabs direct (https://api.elevenlabs.io). Use it for voices designed or
 * cloned in your own account; through Krea only library voices are available.
 *   POST /v1/text-to-speech/{voice_id}  (xi-api-key) → audio/mpeg
 */

const key = () => secret("ELEVENLABS_API_KEY");

export const elevenlabsVoice: VoiceProvider = {
  id: "elevenlabs",
  label: "ElevenLabs",
  available: () => key().length > 0,
  async speak(req: SpeechRequest): Promise<SpeechResult> {
    if (!req.voiceId) throw new Error("Falta el id de voz de ElevenLabs del personaje");
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(req.voiceId)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": key(), "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({ text: req.text, model_id: secret("ELEVENLABS_MODEL") || "eleven_v4" }),
    });
    if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return { bytes: Buffer.from(await res.arrayBuffer()), mime: "audio/mpeg" };
  },
};
