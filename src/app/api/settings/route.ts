import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { assertLocal } from "@/lib/http/origin";
import { IMAGE_MODELS, VIDEO_MODELS, VOICE_MODELS } from "@/lib/providers/catalog";
import { providerStatus, voiceStatus } from "@/lib/providers/registry";
import { LLM_PROVIDERS, connectionReady } from "@/lib/llm/providers";
import { LLM_PRESETS, llmPreset, maskKey } from "@/lib/llm/presets";
import { SECRET_NAMES, llmConnection, readSettings, secret, secretSource, writeSettings } from "@/lib/settings/settings";
import { BadRequest } from "@/lib/store/store";
import { getBalances } from "@/lib/generation/budget";

/** What is configured. Never returns keys: only whether each one is present and its last four characters. */
export async function GET() {
  return handle(async () => {
    const s = readSettings();
    return {
      providers: providerStatus(),
      voices: voiceStatus(),
      secrets: SECRET_NAMES.map((name) => ({ name, hasKey: !!secret(name), hint: maskKey(secret(name)), source: secretSource(name) })),
      activeLlm: LLM_PROVIDERS.find((p) => p.id === s.activeLlm && p.available())?.id ?? LLM_PROVIDERS.find((p) => p.available())?.id ?? null,
      llms: LLM_PRESETS.map((p) => {
        const c = llmConnection(p.id);
        return {
          id: p.id,
          label: p.label,
          api: p.api,
          needsKey: p.needsKey,
          editableBase: !!p.editableBase,
          keyUrl: p.keyUrl,
          hint: p.hint,
          baseUrl: c.baseUrl,
          model: c.model,
          defaultModel: c.model,
          hasKey: !!c.apiKey,
          keyHint: maskKey(c.apiKey),
          source: c.source,
          available: connectionReady(p, c),
        };
      }),
      models: { image: IMAGE_MODELS, video: VIDEO_MODELS, voice: VOICE_MODELS },
      balances: await getBalances(),
    };
  });
}

const Body = z.object({
  /** Connect, update or disconnect (remove: true) a language model provider. Empty apiKey keeps the saved one. */
  llm: z
    .object({
      id: z.string(),
      apiKey: z.string().max(500).optional(),
      baseUrl: z.string().max(500).optional(),
      model: z.string().max(200).optional(),
      remove: z.boolean().optional(),
    })
    .optional(),
  activeLlm: z.string().optional(),
  /** Generation keys. null removes. */
  secrets: z.partialRecord(z.enum(SECRET_NAMES), z.string().max(500).nullable()).optional(),
  /** Balance entered by hand for providers with no balance API (USD). null removes. */
  budgets: z.partialRecord(z.enum(["krea"]), z.number().min(0).max(100000).nullable()).optional(),
});

export async function PUT(req: Request) {
  return handle(async () => {
    assertLocal(req);
    const body = Body.parse(await req.json());
    if (body.llm && !llmPreset(body.llm.id)) throw new BadRequest(`Proveedor desconocido: ${body.llm.id}`);
    if (body.llm?.baseUrl && !/^https?:\/\/\S+$/.test(body.llm.baseUrl.trim())) throw new BadRequest("La URL debe empezar por http:// o https://");
    writeSettings((s) => {
      if (body.llm) {
        const { id, remove, apiKey, model } = body.llm;
        // A saved key only ever goes to its provider's own URL; only local and custom servers take another one.
        const baseUrl = llmPreset(id)!.editableBase ? body.llm.baseUrl : undefined;
        if (remove) delete s.llms[id];
        else {
          const cur = s.llms[id] ?? {};
          const preset = llmPreset(id)!;
          s.llms[id] = {
            ...cur,
            ...(apiKey?.trim() ? { apiKey: apiKey.trim() } : {}),
            // Local servers count as connected once saved, so their URL is always stored.
            ...(baseUrl !== undefined || !preset.needsKey ? { baseUrl: (baseUrl ?? cur.baseUrl ?? preset.baseUrl).trim() } : {}),
            ...(model !== undefined ? { model: model.trim() } : {}),
          };
          s.activeLlm ??= id;
        }
        if (remove && s.activeLlm === id) delete s.activeLlm;
      }
      if (body.activeLlm !== undefined) s.activeLlm = body.activeLlm || undefined;
      for (const [id, amount] of Object.entries(body.budgets ?? {})) {
        s.budgets ??= {};
        if (amount === null || amount === undefined) delete s.budgets[id];
        else s.budgets[id] = { amount, setAt: new Date().toISOString() };
      }
      for (const [name, value] of Object.entries(body.secrets ?? {})) {
        if (value?.trim()) s.secrets[name] = value.trim();
        else delete s.secrets[name];
      }
    });
    return { ok: true };
  });
}
