import "server-only";
import { randomUUID } from "node:crypto";
import { characterPlan } from "@/lib/domain/character-plan";
import { estimateImageCost, imageModel, isImageAspectSupported, recommendReferenceModel } from "@/lib/providers/catalog";
import { getProvider } from "@/lib/providers/registry";
import { compileAssetRef, type AssetCompiled } from "@/lib/prompting/assets";
import { BadRequest, getLibrary, getProject } from "@/lib/store/store";
import { allGenerations, startAssetGeneration } from "./service";

interface Request { assetId: string; projectId?: string; model?: string; preferred?: string; aspect?: string }
interface Pending { input: Request; plan: string; expires: number }
const globalQuotes = globalThis as typeof globalThis & { riuiCharacterQuotes?: Map<string, Pending> };
const quotes = (globalQuotes.riuiCharacterQuotes ??= new Map());
const launching = new Set<string>();

export async function characterPreparation(input: Request) {
  const [library, project, jobs] = await Promise.all([
    getLibrary(), input.projectId ? getProject(input.projectId) : null, allGenerations(),
  ]);
  const asset = library.assets.find((entry) => entry.id === input.assetId);
  if (!asset || asset.kind !== "character" || (input.projectId && !project?.assetIds.includes(asset.id))) {
    throw new BadRequest("Personaje no encontrado en este proyecto.");
  }
  const plan = characterPlan(asset, project);
  const related = jobs.filter((job) => job.params.assetId === input.assetId && job.params.role === plan.next && !job.params.variantId);
  const pending = related.find((job) => job.status === "queued" || job.status === "running");
  const last = related.at(-1);
  const preferred = project?.settings.imageModel ?? input.preferred ?? "";
  const others = library.assets.filter((entry) => entry.id !== asset.id && (!project || project.assetIds.includes(entry.id)));
  const steps = plan.steps.map((step) => {
    const required = step.role === "face" ? 0 : step.role === "outfit" ? 1 : 2;
    const recommendation = recommendReferenceModel(step.role, preferred, required);
    return { ...step, model: recommendation.model.label, cost: estimateImageCost(recommendation.model) };
  });
  const result = { ...plan, steps, pendingId: pending?.id, error: last?.status === "failed" ? last.error : undefined };
  if (!plan.next || pending) return { ...result, selection: undefined };
  const baseCompiled = compileAssetRef(asset, plan.next, project?.bible, undefined, undefined, others);
  const recommended = recommendReferenceModel(plan.next, preferred, baseCompiled.refs.length);
  const model = input.model ? imageModel(input.model) : recommended.model;
  // Outfit uses Seedream 5.5 with the face as a style reference; face and sheet
  // need content references (Nano Banana 3), so only those reject style_images.
  const acceptsRefs = !baseCompiled.refs.length || model?.provider === "mock" || model?.refsField === "image_urls" ||
    (plan.next === "outfit" && model?.refsField === "style_images");
  if (!model || baseCompiled.refs.length > model.maxRefs || !acceptsRefs) {
    throw new BadRequest("Elige un modelo que admita las referencias de identidad de este paso.");
  }
  const aspect = input.aspect || baseCompiled.aspect;
  if (!isImageAspectSupported(model, aspect)) {
    throw new BadRequest(`«${model.label}» no admite la proporción ${aspect}.`);
  }
  const compiled = { ...baseCompiled, aspect };
  const provider = getProvider(model.provider);
  const cost = estimateImageCost(model);
  const packet = { role: plan.next, model: model.id, compiled, cost };
  return {
    ...result,
    selection: { ...packet, label: model.label, reason: recommended.reason, available: provider.available() },
  };
}

export interface CharacterQuote {
  quoteId: string;
  role: NonNullable<ReturnType<typeof characterPlan>["next"]>;
  model: string;
  label: string;
  cost: number | null;
  compiled: AssetCompiled;
}

export async function quoteCharacterStep(input: Request): Promise<CharacterQuote> {
  const state = await characterPreparation(input);
  const next = state.selection;
  if (!next || state.pendingId) throw new BadRequest("El siguiente paso aún no se puede preparar.");
  if (!next.available) throw new BadRequest("Configura el proveedor del modelo en Ajustes.");
  const now = Date.now();
  for (const [id, quote] of quotes) if (quote.expires <= now) quotes.delete(id);
  const quoteId = randomUUID();
  quotes.set(quoteId, { input: { ...input }, plan: JSON.stringify(next), expires: now + 15 * 60 * 1000 });
  return { quoteId, ...next };
}

export async function confirmCharacterStep(assetId: string, quoteId: string) {
  const quote = quotes.get(quoteId);
  if (!quote || quote.input.assetId !== assetId || quote.expires <= Date.now()) {
    throw new BadRequest("Cotización caducada. Prepara el paso otra vez.");
  }
  quotes.delete(quoteId);
  if (launching.has(assetId)) throw new BadRequest("Ya se está preparando este personaje.");
  launching.add(assetId);
  try {
    const state = await characterPreparation(quote.input);
    const next = state.selection;
    if (!next || !next.available || JSON.stringify(next) !== quote.plan) {
      throw new BadRequest("Cambiaron las referencias o el presupuesto. Prepara el paso otra vez.");
    }
    return await startAssetGeneration({
      assetId, role: next.role, model: next.model, prompt: next.compiled.prompt,
      refMediaIds: next.compiled.refs, aspect: next.compiled.aspect, onlyMissing: true,
    });
  } finally {
    launching.delete(assetId);
  }
}
