import "server-only";
import { randomUUID } from "node:crypto";
import type { VisualVariant } from "@/lib/domain/types";
import { variantAnchor } from "@/lib/domain/variants";
import { compileVisualVariant } from "@/lib/prompting/assets";
import { estimateImageCost, imageModel, recommendImageModel } from "@/lib/providers/catalog";
import { getProvider } from "@/lib/providers/registry";
import { BadRequest, getLibrary, getMedia, getProject, newId, updateProject } from "@/lib/store/store";
import { allGenerations, startAssetGeneration } from "./service";

interface Target { projectId: string; variantId: string; model?: string }
interface Pending { input: Target; fingerprint: string; expires: number }
const globalQuotes = globalThis as typeof globalThis & { riuiVariantQuotes?: Map<string, Pending> };
const quotes = (globalQuotes.riuiVariantQuotes ??= new Map());
const launching = new Set<string>();

export async function createVisualVariant(projectId: string, input: Pick<VisualVariant, "assetId" | "name" | "change" | "role" | "parentId">) {
  const asset = (await getLibrary()).assets.find((entry) => entry.id === input.assetId);
  if (!asset || (asset.kind === "prop" ? input.role !== "object" : asset.kind !== "character" || input.role === "object")) {
    throw new BadRequest("La variante no coincide con el tipo de recurso.");
  }
  return updateProject(projectId, (project) => {
    if (!project.assetIds.includes(input.assetId)) throw new BadRequest("El recurso no pertenece al proyecto.");
    if (input.parentId && !project.visualVariants?.some((entry) =>
      entry.id === input.parentId && entry.assetId === input.assetId && entry.role === input.role && entry.approved)) {
      throw new BadRequest("La variante de partida debe estar aprobada y pertenecer al mismo recurso y rol.");
    }
    (project.visualVariants ??= []).push({ ...input, id: newId("look"), approved: false });
  });
}

export async function reviewVariant(projectId: string, id: string, input: { mediaId?: string; approved?: boolean }) {
  if (input.mediaId && (await getMedia(input.mediaId))?.type !== "image") throw new BadRequest("La variante requiere una imagen.");
  return updateProject(projectId, (project) => {
    const variant = project.visualVariants?.find((entry) => entry.id === id);
    if (!variant) throw new BadRequest("Variante no encontrada.");
    if (input.mediaId && variant.mediaId) throw new BadRequest("Para conservar el historial, crea una variante derivada.");
    if (input.mediaId) variant.mediaId = input.mediaId;
    if (input.approved !== undefined) {
      if (input.approved && !variant.mediaId) throw new BadRequest("Añade primero una imagen.");
      variant.approved = input.approved;
    }
  });
}

async function prepare(input: Target) {
  const [project, library] = await Promise.all([getProject(input.projectId), getLibrary()]);
  const variant = project?.visualVariants?.find((entry) => entry.id === input.variantId);
  const asset = library.assets.find((entry) => entry.id === variant?.assetId);
  if (!project || !variant || !asset || !project.assetIds.includes(asset.id)) throw new BadRequest("Variante no encontrada.");
  if (variant.mediaId) throw new BadRequest("Crea una variante derivada para conservar esta toma.");
  const anchor = variantAnchor(project, asset, variant);
  if (!anchor) throw new BadRequest("Falta una referencia de partida aprobada. También puedes subir la imagen de la variante.");
  const compiled = compileVisualVariant(asset, variant, anchor);
  const model = input.model ? imageModel(input.model) : recommendImageModel(project.settings.imageModel, compiled.refs.length).model;
  if (!model || model.maxRefs < compiled.refs.length || (model.provider !== "mock" && model.refsField !== "image_urls")) {
    throw new BadRequest("El modelo debe admitir edición desde referencias de contenido.");
  }
  if (!getProvider(model.provider).available()) throw new BadRequest("Configura el proveedor en Ajustes.");
  const cost = estimateImageCost(model);
  return { variant, compiled, model: model.id, label: model.label, cost };
}

export async function quoteVariant(input: Target) {
  const ready = await prepare(input);
  const now = Date.now();
  for (const [id, quote] of quotes) if (quote.expires <= now) quotes.delete(id);
  const quoteId = randomUUID();
  quotes.set(quoteId, { input: { ...input }, fingerprint: JSON.stringify(ready), expires: now + 15 * 60 * 1000 });
  return { ...ready, quoteId };
}

export async function confirmVariant(projectId: string, id: string, quoteId: string) {
  const quote = quotes.get(quoteId);
  if (!quote || quote.input.projectId !== projectId || quote.input.variantId !== id || quote.expires <= Date.now()) {
    throw new BadRequest("La cotización ha caducado.");
  }
  quotes.delete(quoteId);
  if (launching.has(id)) throw new BadRequest("Ya se está generando esta variante.");
  launching.add(id);
  try {
    const ready = await prepare(quote.input);
    if (JSON.stringify(ready) !== quote.fingerprint || (await variantJob(projectId, id))) {
      throw new BadRequest("Cambió la variante o ya hay una generación en curso.");
    }
    return await startAssetGeneration({
      assetId: ready.variant.assetId, role: ready.variant.role, model: ready.model, prompt: ready.compiled.prompt,
      refMediaIds: ready.compiled.refs, aspect: ready.compiled.aspect, variant: { projectId, id },
    });
  } finally { launching.delete(id); }
}

export async function variantJob(projectId: string, id: string) {
  const project = await getProject(projectId);
  if (!project?.visualVariants?.some((entry) => entry.id === id)) return null;
  return (await allGenerations()).find((job) => job.params.variantId === id && (job.status === "queued" || job.status === "running")) ?? null;
}
