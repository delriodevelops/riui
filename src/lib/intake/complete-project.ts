import { prepareIntakePrompts, replaceTextWithHandles } from "@/lib/prompting/intake";
import "server-only";
import { randomUUID } from "node:crypto";
import type { Asset, AssetKind, Project, RefRole, Shot } from "@/lib/domain/types";
import type { StateEvent } from "@/lib/domain/continuity";
import { REF_ROLES_BY_KIND, syncCutsDuration } from "@/lib/domain/types";
import { IMAGE_MODELS, recommendImageModel, videoModel } from "@/lib/providers/catalog";
import { slugify, takenSlugs, uniqueSlug } from "@/lib/domain/mentions";
import { continuityAt, cutPositionGaps } from "@/lib/domain/continuity";
import { todos } from "@/lib/domain/todo";
import { blockingIssues, buildContext, compileShotImage, compileShotVideo } from "@/lib/prompting";
import { cleanBible } from "@/lib/prompting/bible";
import { fixSideContradictions, hasReverseGeography, mirroredReverseGeography } from "@/lib/domain/directions";
import { suggestRealScale } from "@/lib/domain/real-size";
import { BadRequest, getLibrary, getMedia, getProject, newAsset, newShot, now, updateWorkspace } from "@/lib/store/store";
import { readDocument } from "./documents";
import { planFromText, type IntakePlan } from "./intake";
import { getLLM } from "@/lib/llm/providers";
import type { LLMProvider } from "@/lib/llm/types";
import { z } from "zod";
import { parseStructuredDocument, type StructuredProject } from "./screenplay";

const stripArticle = (value: string) => value.replace(/^@/, "").replace(/^(el|la|los|las|un|una)\s+/i, "").trim();
const keyOf = (value: string) => slugify(stripArticle(value), "");
const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

interface ProjectSource {
  name: string;
  text: string;
  resourceId?: string;
  fromDocument: boolean;
}

async function projectSource(project: Project): Promise<ProjectSource | null> {
  const candidates: ProjectSource[] = [];
  for (const resource of project.resources.filter((entry) => entry.type === "document")) {
    const media = await getMedia(resource.mediaId);
    if (!media) continue;
    const extracted = await readDocument(media, resource.file || media.originalName || resource.name, 0);
    if (extracted.text.trim()) candidates.push({ name: resource.file || resource.name, text: extracted.text, resourceId: resource.id, fromDocument: true });
  }
  if (!candidates.length && project.script.trim()) {
    return { name: "Guion actual", text: project.script, fromDocument: false };
  }
  return candidates.sort((a, b) => b.text.length - a.text.length)[0] ?? null;
}

async function buildPlan(project: Project, options: { provider?: string; useLLM?: boolean; source?: ProjectSource | null }) {
  const source = options.source ?? await projectSource(project);
  if (!source?.text.trim()) throw new BadRequest("No hay PDF, documento ni guion en el proyecto. Sube un PDF o un guion para construirlo entero.");
  const structured: StructuredProject = parseStructuredDocument(source.text, source.name);
  const result = await planFromText({ videoModel: project.settings.videoModel, text: source.text, docName: source.name, provider: options.provider, useLLM: options.useLLM, structured });
  const plan = result.plan;
  if (!plan) throw new BadRequest("No he podido reconocer guion, personajes, lugar ni planos en el documento. Prueba con un guion estructurado o pídeselo al asistente.");
  if (!plan.shots.length) throw new BadRequest("La ingesta no devolvió ningún plano. Vuelve a analizar el guion antes de reconstruir el proyecto.");
  prepareIntakePrompts(plan, project.settings.videoModel, source.text);
  return { source, plan: plan as IntakePlan, structured, llmUsed: result.llmUsed, note: result.note };
}

const previewLifetimeMs = 15 * 60_000;
const previews = new Map<string, {
  projectId: string;
  revision: string;
  expiresAt: number;
  proposal: Awaited<ReturnType<typeof buildPlan>>;
}>();

function matchExistingAsset(project: Project, library: Asset[], asset: IntakePlan["assets"][number]) {
  const key = keyOf(asset.slug?.trim() || asset.name);
  const candidates = library.filter((entry) => project.assetIds.includes(entry.id));
  return candidates.find((entry) => keyOf(entry.slug) === key || keyOf(entry.name) === key);
}

export interface CompletePreview {
  previewId: string;
  source: { name: string; chars: number; fromDocument: boolean; resourceId?: string };
  summary: string;
  llmUsed: boolean;
  note: string;
  structured: boolean;
  script: { currentChars: number; nextChars: number; replaces: boolean };
  bible: { logline: string; look: string; light: string; geography: string; rules: number; forbidden: number };
  assets: { create: { name: string; kind: AssetKind; description: string }[]; update: { name: string; kind: AssetKind; existingSlug: string }[] };
  shots: { count: number; currentCount: number; rows: { title: string; size: string; assets: string[] }[]; replaces: boolean };
  generatedShots: number;
  warnings: string[];
}

export async function previewCompleteProject(
  projectId: string,
  options: { provider?: string; useLLM?: boolean } = {},
): Promise<CompletePreview> {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const { source, plan, structured, llmUsed, note } = await buildPlan(project, options);
  const create: CompletePreview["assets"]["create"] = [];
  const update: CompletePreview["assets"]["update"] = [];
  const assetBySlug = new Map<string, IntakePlan["assets"][number]>();
  for (const asset of plan.assets) {
    assetBySlug.set(keyOf(asset.slug?.trim() || asset.name), asset);
    const existing = matchExistingAsset(project, library.assets, asset);
    if (existing) update.push({ name: asset.name, kind: (asset.kind as AssetKind) ?? existing.kind, existingSlug: existing.slug });
    else create.push({ name: asset.name, kind: (asset.kind as AssetKind) ?? "prop", description: asset.description?.trim() ?? "" });
  }
  const warnings: string[] = [];
  warnings.push(...plan.questions.slice(0, 3));
  const replacesScript = source.fromDocument && project.script.trim() !== source.text.trim();
  if (replacesScript) warnings.push(`Se reemplazará el guion actual (${project.script.length} caracteres) por el texto de «${source.name}» (${source.text.length} caracteres).`);
  if (project.script.trim() && !source.fromDocument) warnings.push("No hay documento en el proyecto: se usará el guion actual como fuente.");
  if (project.shots.length) warnings.push(`Se reemplazarán los ${project.shots.length} planos actuales por los ${plan.shots.length} planos extraídos del documento.`);
  const generatedShots = project.shots.filter((shot) => [shot.set, shot.keyframe, shot.video].some((entry) => entry?.mediaId)).length;
  if (generatedShots) warnings.push(`${generatedShots} plano(s) tienen imágenes o vídeos generados; al reconstruir se reemplazarán sus definiciones y quedarán solo en el historial de medios si los conservas aparte.`);
  if (!llmUsed) warnings.push(note || "Se usará el extractor estructurado local; las descripciones y acciones pueden quedar en el idioma del documento.");
  if (structured.detected === false) warnings.push("El documento no tiene la estructura reconocible de guion (REPARTO/ATREZZO/planos numerados); se usará la lectura del modelo de lenguaje.");
  for (const [id, preview] of previews) if (preview.expiresAt <= Date.now()) previews.delete(id);
  if (previews.size >= 32) previews.delete(previews.keys().next().value!);
  const previewId = randomUUID();
  previews.set(previewId, { projectId, revision: project.updatedAt, expiresAt: Date.now() + previewLifetimeMs, proposal: { source, plan, structured, llmUsed, note } });
  return {
    previewId,
    source: { name: source.name, chars: source.text.length, fromDocument: source.fromDocument, resourceId: source.resourceId },
    summary: plan.summary || `Proyecto completo a partir de «${source.name}».`,
    llmUsed,
    note,
    structured: structured.detected,
    script: { currentChars: project.script.length, nextChars: source.text.length, replaces: project.script.trim() !== source.text.trim() },
    bible: {
      logline: plan.bible?.logline ?? "",
      look: plan.bible?.look ?? "",
      light: plan.bible?.light ?? "",
      geography: plan.bible?.geography ?? "",
      rules: plan.bible?.rules?.length ?? 0,
      forbidden: plan.bible?.forbidden?.length ?? 0,
    },
    assets: { create, update },
    shots: {
      count: plan.shots.length,
      currentCount: project.shots.length,
      replaces: project.shots.length > 0,
      rows: plan.shots.map((shot) => ({
        title: shot.title,
        size: shot.size,
        assets: (shot.assets ?? []).map((raw) => assetBySlug.get(keyOf(raw))?.name ?? raw),
      })),
    },
    generatedShots,
    warnings,
  };
}

export async function applyCompleteProject(
  projectId: string,
  options: { provider?: string; useLLM?: boolean; replaceGenerated?: boolean; previewId?: string } = {},
) {
  const projectBefore = await getProject(projectId);
  if (!projectBefore) throw new BadRequest("Proyecto no encontrado.");
  const generatedShots = projectBefore.shots.filter((shot) => [shot.set, shot.keyframe, shot.video].some((entry) => entry?.mediaId)).length;
  if (generatedShots > 0 && !options.replaceGenerated) {
    throw new BadRequest("Hay planos con material generado. Confirma el reemplazo explícito antes de reconstruir el proyecto.");
  }
  const preview = options.previewId ? previews.get(options.previewId) : undefined;
  if (options.previewId && (!preview || preview.projectId !== projectId || preview.expiresAt <= Date.now() || preview.revision !== projectBefore.updatedAt)) {
    throw new BadRequest("La vista previa ha caducado o el proyecto cambió. Vuelve a revisar la propuesta antes de guardarla.");
  }
  const { source, plan, llmUsed, note } = preview?.proposal ?? await buildPlan(projectBefore, options);
  let reportSummary = plan.summary || `Proyecto completo creado a partir de «${source.name}».`;
  const created: string[] = [];

  const result = await updateWorkspace(projectId, (project, library) => {
    if (project.updatedAt !== projectBefore.updatedAt) throw new BadRequest("El proyecto cambió durante la preparación. Vuelve a revisar la propuesta antes de guardarla.");
    const taken = takenSlugs(project, library.assets);
    const assetByKey = new Map<string, string>();
    let added = 0;
    let updated = 0;
    for (const planned of plan.assets) {
      const kind = (planned.kind as AssetKind) ?? "prop";
      const plannedSlug = planned.slug?.trim() || keyOf(planned.name) || slugify(planned.name, "asset");
      const existing = matchExistingAsset(project, library.assets, planned);
      if (existing) {
        if (llmUsed || !existing.description.trim()) existing.description = planned.description?.trim() || existing.description;
        if (llmUsed || !existing.handle.trim()) existing.handle = planned.handle?.trim() || existing.handle;
        if (planned.scale && (llmUsed || !existing.scale)) existing.scale = planned.scale;
        if (planned.locks?.length && (llmUsed || !existing.locks.length)) existing.locks = planned.locks;
        if (kind === existing.kind && planned.speaks && !existing.tags.includes("habla")) existing.tags = [...existing.tags, "habla"];
        existing.updatedAt = now();
        assetByKey.set(keyOf(plannedSlug), existing.id);
        assetByKey.set(keyOf(planned.name), existing.id);
        assetByKey.set(keyOf(existing.slug), existing.id);
        if (!project.assetIds.includes(existing.id)) project.assetIds.push(existing.id);
        updated++;
      } else {
        const slug = uniqueSlug(plannedSlug, taken);
        taken.add(slug);
        const asset = newAsset({
          kind,
          name: planned.name.trim(),
          slug,
          handle: planned.handle?.trim() || (kind === "character" ? "the character" : kind === "location" ? "the location" : "the object"),
          description: planned.description?.trim() || "",
          scale: planned.scale ?? undefined,
          locks: planned.locks ?? [],
          refs: [],
          tags: planned.speaks ? ["habla"] : [],
          ...(kind === "character" && planned.voiceDesign ? { voice: { provider: "elevenlabs", design: planned.voiceDesign, sample: "" } } : {}),
        });
        library.assets.push(asset);
        project.assetIds.push(asset.id);
        assetByKey.set(keyOf(plannedSlug), asset.id);
        assetByKey.set(keyOf(planned.name), asset.id);
        assetByKey.set(keyOf(slug), asset.id);
        added++;
      }
    }

    const bible = plan.bible;
    if (bible) {
      if (bible.logline?.trim()) project.bible.logline = bible.logline.trim();
      if (bible.look?.trim()) project.bible.look = bible.look.trim();
      if (bible.light?.trim()) project.bible.light = bible.light.trim();
      if (bible.geography?.trim()) project.bible.geography = bible.geography.trim();
      if (bible.rules?.length) project.bible.rules = [...new Set(bible.rules.map((line) => line.trim()).filter(Boolean))];
      if (bible.forbidden?.length) project.bible.forbidden = [...new Set(bible.forbidden.map((line) => line.trim()).filter(Boolean))];
    }
    if (source.text.trim()) project.script = source.text;

    const resolveRef = (value: string | null | undefined) => {
      if (value === null || value === undefined) return value;
      return assetByKey.get(keyOf(value)) ?? assetByKey.get(slugify(value, "")) ?? value;
    };
    const isAssetRef = (field: StateEvent["field"]) => field === "holder" || field === "location" || field === "container";
    const shots: Shot[] = plan.shots.map((planned) => {
      const assetIds = [...new Set((planned.assets ?? []).map((raw) => assetByKey.get(keyOf(raw)) ?? assetByKey.get(slugify(raw, ""))).filter((id): id is string => !!id))];
      const events: StateEvent[] | undefined = planned.stateEvents?.map((event) => ({
        cut: event.cut,
        entityId: resolveRef(event.entityId)!,
        beat: event.beat,
        field: event.field,
        ...(event.expected !== undefined ? { expected: isAssetRef(event.field) ? resolveRef(event.expected) ?? null : event.expected } : {}),
        next: isAssetRef(event.field) ? resolveRef(event.next) ?? null : event.next,
        evidence: event.evidence,
      }));
      return newShot({
        title: planned.title.trim() || "Plano",
        size: planned.size as Shot["size"],
        description: planned.description?.trim() ?? "",
        action: planned.action?.trim() ?? "",
        camera: planned.camera?.trim() ?? "",
        lens: planned.lens?.trim() ?? "",
        duration: planned.cuts?.length ? planned.cuts.reduce((total, cut) => total + cut.duration, 0) : planned.duration || 5,
        cuts: planned.cuts ?? undefined,
        ...((planned.cuts?.length ?? 0) > 1 && { fromKeyframe: false, useEndFrame: false }),
        assetIds,
        propStates: Object.fromEntries(Object.entries(planned.propStates ?? {}).map(([slug, state]) => [resolveRef(slug) ?? slug, state])),
        endStates: Object.fromEntries(Object.entries(planned.endStates ?? {}).map(([slug, state]) => [resolveRef(slug) ?? slug, state])),
        stillBeat: planned.stillBeat ?? undefined,
        stillAction: planned.stillAction ?? undefined,
        notes: planned.notes?.trim() ?? "",
        ...(events?.length ? { stateEvents: events } : {}),
      });
    });
    project.shots = shots;
    const intakeDocuments = source.fromDocument ? [{ name: source.name }] : [];
    created.push("Guion reemplazado desde documento", `Biblia actualizada (${project.bible.rules.length} reglas, ${project.bible.forbidden.length} prohibiciones)`);
    if (added) created.push(`${added} assets nuevos`);
    if (updated) created.push(`${updated} assets actualizados`);
    created.push(`${shots.length} planos con sus assets enlazados`);
    reportSummary = [reportSummary, note].filter(Boolean).join(" ");
    project.lastIntake = {
      at: now(),
      summary: reportSummary,
      questions: plan.questions.slice(0, 3),
      created,
      ...(intakeDocuments.length ? { documents: intakeDocuments } : {}),
    };
    return { added, updated, shots: shots.length };
  });
  if (options.previewId) previews.delete(options.previewId);

  return {
    ...result.value,
    project: result.project,
    report: result.project.lastIntake,
    source: { name: source.name, chars: source.text.length },
    llmUsed,
  };
}

export type AuditSeverity = "error" | "warning" | "info";
export type AuditFix =
  | { type: "replace-script"; label: string }
  | { type: "clean-bible"; label: string }
  | { type: "fill-bible"; label: string }
  | { type: "update-bible"; label: string }
  | { type: "update-asset"; label: string; assetId?: string; assetKey?: string }
  | { type: "create-asset"; label: string; assetKey: string }
  | { type: "link-shot-assets"; label: string; shotId: string; assetId?: string }
  | { type: "add-asset-to-project"; label: string; assetId: string }
  | { type: "fill-shot-fields"; label: string; shotId: string }
  | { type: "replace-names"; label: string; shotId: string }
  | { type: "add-location-to-shot"; label: string; shotId: string }
  | { type: "translate-content"; label: string }
  | { type: "clean-prompt-fog"; label: string }
  | { type: "clean-prompt-lens-fx"; label: string }
  | { type: "anchor-directions"; label: string }
  | { type: "remove-ages"; label: string }
  | { type: "simplify-fine-motor"; label: string }
  | { type: "safe-camera"; label: string }
  | { type: "fix-image-model"; label: string }
  | { type: "fix-duration-range"; label: string; shotId: string }
  | { type: "fix-whole-seconds"; label: string }
  | { type: "add-cast-actions"; label: string }
  | { type: "fix-dialogue-notes"; label: string; shotId: string }
  | { type: "fix-dialogue-speakers"; label: string; shotId: string }
  | { type: "fix-side-labels"; label: string }
  | { type: "add-reverse-geography"; label: string }
  | { type: "fill-asset-scale"; label: string; assetId: string };

export interface AuditTarget {
  section: "guion" | "assets" | "storyboard" | "montaje";
  assetId?: string;
  shotId?: string;
}

export interface AuditItem {
  blocking?: boolean;
  id: string;
  area: "guion" | "biblia" | "assets" | "planos" | "continuidad" | "prompt";
  severity: AuditSeverity;
  title: string;
  detail: string;
  /** Normal production task (missing reference, frame, voice…), not a defect. */
  pending?: boolean;
  fix?: AuditFix;
  target?: AuditTarget;
}

// Notes and end states can describe absent people or the target of an eyeline.
function mentionsAsset(shot: Shot, asset: Asset) {
  const visual = [shot.action, shot.stillAction, shot.camera].join(" ");
  const text = asset.kind === "character" && shot.assetIds.length
    ? visual
    : [shot.title, shot.description, visual, ...Object.values(shot.propStates)].join(" ");
  const key = norm(stripArticle(asset.name));
  return (key.length >= 3 && norm(text).includes(key)) ||
    [...(visual + " " + shot.notes).matchAll(/@([\p{L}\d_-]+)/gu)].some(match => norm(match[1]) === norm(asset.slug));
}

export async function auditProject(projectId: string) {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const assetsMap = Object.fromEntries(library.assets.map((asset) => [asset.id, asset]));
  const items: AuditItem[] = [];
  const add = (
    area: AuditItem["area"], severity: AuditSeverity, title: string, detail: string, id?: string,
    fix?: AuditFix, target?: AuditTarget, pending = false, blocking = false,
  ) => {
    items.push({
      ...(blocking ? { blocking } : {}),
      id: id ?? `${area}-${items.length}`, area, severity, title, detail,
      ...(pending ? { pending } : {}), ...(fix ? { fix } : {}), ...(target ? { target } : {}),
    });
  };

  /* document and story */
  const script = project.script.trim();
  const documentResources = project.resources.filter((entry) => entry.type === "document");
  let sourceDoc: ProjectSource | null = null;
  let scriptMatchesDocument = true;
  for (const resource of documentResources) {
    const media = await getMedia(resource.mediaId);
    if (!media) { add("guion", "warning", `Documento sin archivo: ${resource.name}`, "El recurso existe pero falta su archivo original.", `doc-${resource.id}`, undefined, { section: "guion" }); continue; }
    const extracted = await readDocument(media, resource.file || media.originalName || resource.name, 0);
    if (!extracted.text.trim()) {
      add("guion", "warning", `Documento sin texto legible: ${resource.name}`, extracted.warning ?? "Puede ser un PDF escaneado sin OCR.", `doc-${resource.id}`, undefined, { section: "guion" });
    } else {
      const candidate: ProjectSource = { name: resource.file || resource.name, text: extracted.text, resourceId: resource.id, fromDocument: true };
      if (!sourceDoc || candidate.text.length > sourceDoc.text.length) sourceDoc = candidate;
      if (script && !norm(script).includes(norm(extracted.text).slice(0, 80)) && !norm(extracted.text).includes(norm(script).slice(0, 80))) {
        scriptMatchesDocument = false;
        add("guion", "warning", `El guion no coincide con «${resource.name}»`, "El texto del proyecto no parece el mismo documento. Puedes copiarlo aquí o reconstruir el proyecto entero desde el documento.", `doc-mismatch-${resource.id}`, { type: "replace-script", label: "Copiar el guion desde el documento" }, { section: "guion" });
      }
    }
  }
  const sourceText = sourceDoc?.text || project.script;
  const structuredSource = sourceText.trim() ? parseStructuredDocument(sourceText, sourceDoc?.name || "Guion actual") : undefined;
  if (!script) add("guion", "error", "Falta el guion", "Sin guion, la biblia, los assets y los planos no tienen fuente de verdad.", "script", sourceDoc ? { type: "replace-script", label: "Copiar el guion desde el documento" } : undefined, { section: "guion" });
  else if (script.length < 40) add("guion", "warning", "Guion muy corto", `El guion tiene ${script.length} caracteres; puede faltar la historia.`, "script-short", sourceDoc && sourceDoc.text.length > script.length ? { type: "replace-script", label: "Copiar el guion desde el documento" } : undefined, { section: "guion" });
  if (!scriptMatchesDocument && sourceDoc) {
    add("biblia", "warning", "La biblia puede no corresponder al documento", "El guion del proyecto no coincide con el documento; revisa o actualiza la biblia desde el documento.", "bible-document", { type: "update-bible", label: "Actualizar la biblia desde el documento" }, { section: "guion" });
  }
  if (!project.bible.logline.trim()) add("biblia", "warning", "Biblia sin logline", "Añade una frase que resuma la historia.", "bible-logline", sourceText.trim() ? { type: "fill-bible", label: "Completar la biblia desde el documento" } : undefined, { section: "guion" });
  if (!project.bible.look.trim()) add("biblia", "warning", "Biblia sin look", "El acabado visual se repite en cada prompt de imagen.", "bible-look", sourceText.trim() ? { type: "fill-bible", label: "Completar la biblia desde el documento" } : undefined, { section: "guion" });
  if (!project.bible.light.trim()) add("biblia", "warning", "Biblia sin luz", "La luz común a todos los planos es obligatoria para la continuidad.", "bible-light", sourceText.trim() ? { type: "fill-bible", label: "Completar la biblia desde el documento" } : undefined, { section: "guion" });
  if (!project.bible.geography.trim()) add("biblia", "warning", "Biblia sin mapa del lugar", "Fija posiciones y distancias en metros para que el espacio no cambie.", "bible-geography", sourceText.trim() ? { type: "fill-bible", label: "Completar la biblia desde el documento" } : undefined, { section: "guion" });
  if (!project.bible.rules.length) add("biblia", "info", "Biblia sin reglas", "Añade recuentos, lados de pantalla y estados persistentes.", "bible-rules", sourceText.trim() ? { type: "fill-bible", label: "Completar la biblia desde el documento" } : undefined, { section: "guion" });
  const bibleClean = cleanBible(project.bible);
  if (bibleClean.changed) {
    const reasons: string[] = [];
    if (bibleClean.look !== project.bible.look) reasons.push("el reparto y el atrezo volcados en el look");
    const droppedRules = project.bible.rules.length - bibleClean.rules.length;
    if (droppedRules > 0) reasons.push(`${droppedRules} nota(s) de muestra o ingesta en las reglas`);
    add(
      "biblia", "warning",
      "La biblia mete reparto y atrezo en todos los prompts",
      `El acabado visual y las reglas incluyen ${reasons.join(" y ")}: los modelos pintan personajes y objetos que no están en el plano (incluso en la plancha vacía del lugar).`,
      "bible-roster",
      { type: "clean-bible", label: "Limpiar la biblia (quitar reparto volcado y notas de muestra)" },
      { section: "guion" },
    );
  }

  /* assets */
  const used = project.assetIds.map((id) => assetsMap[id]).filter((asset): asset is Asset => !!asset);
  const characters = used.filter((asset) => asset.kind === "character");
  const locations = used.filter((asset) => asset.kind === "location");
  const props = used.filter((asset) => asset.kind === "prop");
  if (!used.length) add("assets", "error", "El proyecto no tiene assets", "Faltan personajes, lugar y atrezo extraídos del guion.", "assets-empty", undefined, { section: "assets" });
  if (!characters.length) add("assets", "warning", "Sin personajes en el proyecto", "No hay ningún asset de tipo personaje.", "assets-no-char", undefined, { section: "assets" });
  if (!locations.length) add("assets", "warning", "Sin localización en el proyecto", "No hay ningún lugar con plancha o geografía.", "assets-no-loc", undefined, { section: "assets" });
  if (structuredSource?.detected) {
    for (const entity of structuredSource.entities) {
      const exists = used.some((asset) => keyOf(asset.slug) === entity.slug || keyOf(asset.name) === entity.slug);
      if (!exists) {
        add("assets", "warning", `Falta el asset «${entity.name}» que aparece en el documento`, `El documento lo describe como ${entity.kind === "character" ? "personaje" : entity.kind === "location" ? "localización" : "atrezo"}.`, `asset-missing-${entity.slug}`, { type: "create-asset", label: `Crear «${entity.name}» desde el documento`, assetKey: entity.slug }, { section: "assets" });
      }
    }
  }
  for (const asset of used) {
    const plannedEntity = structuredSource?.entities.find((entity) => entity.slug === keyOf(asset.slug) || entity.slug === keyOf(asset.name));
    const canFillFromDocument = sourceText.trim() && (plannedEntity || structuredSource?.detected === false);
    if (!asset.description.trim()) add("assets", "error", `«${asset.name}» sin descripción`, "La descripción canónica en inglés entra en cada prompt donde aparece.", `asset-desc-${asset.id}`, canFillFromDocument ? { type: "update-asset", label: "Completar la ficha desde el documento", assetId: asset.id, assetKey: plannedEntity?.slug } : undefined, { section: "assets", assetId: asset.id });
    if (!asset.handle.trim()) add("assets", "warning", `«${asset.name}» sin apodo visual`, "El handle en inglés es lo que sustituye al nombre en los prompts.", `asset-handle-${asset.id}`, canFillFromDocument ? { type: "update-asset", label: "Completar la ficha desde el documento", assetId: asset.id, assetKey: plannedEntity?.slug } : undefined, { section: "assets", assetId: asset.id });
    if (asset.kind === "prop" && !asset.scale?.trim() && plannedEntity?.scale) {
      add("assets", "warning", `«${asset.name}» sin medida`, "Sin medidas respecto al cuerpo, lo grande sale de juguete y lo pequeño, gigante.", `asset-scale-${asset.id}`, { type: "update-asset", label: "Completar la ficha desde el documento", assetId: asset.id, assetKey: plannedEntity.slug }, { section: "assets", assetId: asset.id });
    }
  }

  /* shots, links, continuity and compiled prompts */
  if (!project.shots.length) add("planos", "error", "El proyecto no tiene planos", "Extrae o propón los planos del guion antes de generar.", "shots-empty", undefined, { section: "storyboard" });
  let blockingTotal = 0;
  let promptWarnings = 0;
  const promptWarningGroups = new Map<string, { message: string; shots: string[]; fix?: AuditFix; target?: AuditTarget }>();
  const promptErrorGroups = new Map<string, { message: string; shots: string[]; fix?: AuditFix; target?: AuditTarget }>();
  const groupedFogRules = new Set(["shotcaller-no-fog", "magicut-no-fog"]);
  const groupedErrorFixes: Record<string, AuditFix> = {
    "magicut-no-lens-fx": { type: "clean-prompt-lens-fx", label: "Quitar grano/halation/bloom de los textos para MAGI-2" },
    "magicut-whole-seconds": { type: "fix-whole-seconds", label: "Redondear duraciones a segundos enteros" },
  };
  const groupedWarningFixes: Record<string, AuditFix> = {
    "world-anchored": { type: "anchor-directions", label: "Anclar las direcciones relativas al encuadre" },
    "everyone-acts": { type: "add-cast-actions", label: "Añadir acción propia a todo el reparto" },
    "safe-camera": { type: "safe-camera", label: "Cambiar a un movimiento de cámara seguro" },
    "no-fine-motor": { type: "simplify-fine-motor", label: "Simplificar los gestos finos de dedos" },
    "age-blind": { type: "remove-ages", label: "Quitar edades de los textos" },
    "english-prompt": { type: "translate-content", label: "Traducir los textos al inglés con el modelo de lenguaje" },
    "side-contradiction": { type: "fix-side-labels", label: "Corregir los lados que contradicen el mapa" },
    "reverse-geography": { type: "add-reverse-geography", label: "Añadir al mapa la vista de contraplano (espejo)" },
  };
  const pendingPromptRules = new Set(["asset-has-ref", "location-without-plate", "measured-scale", "video-needs-keyframe", "dialogue-in-still", "dialogue-voice", "dialogue-signature"]);
  for (const [index, shot] of project.shots.entries()) {
    const label = `Plano ${index + 1} · ${shot.title}`;
    const shotTarget: AuditTarget = { section: "storyboard", shotId: shot.id };
    if (index > 0) {
      const gaps = cutPositionGaps(project.shots[index - 1], shot, assetsMap, project);
      if (gaps.length) {
        const detail = gaps.map(gap => `${assetsMap[gap.id].name} (${gap.axis}) pasa de ${gap.from} a ${gap.to} m`).join(". ");
        add("continuidad", "warning", `Corte ${index} → ${index + 1} · Revisar posiciones`, `${detail}. Comprueba el desplazamiento o indica si hay una elipsis.`, `cut-position-${shot.id}`, undefined, shotTarget);
      }
    }
    if (!shot.description.trim()) add("planos", "warning", `${label}: sin descripción`, "Falta la descripción del guion para este plano.", `shot-desc-${shot.id}`, { type: "fill-shot-fields", label: "Completar campos desde el documento", shotId: shot.id }, shotTarget);
    if (!shot.action.trim()) add("planos", "error", `${label}: sin acción visible`, "La acción en inglés es la que compone el fotograma y el clip.", `shot-action-${shot.id}`, { type: "fill-shot-fields", label: "Completar campos desde el documento", shotId: shot.id }, shotTarget);
    if (!shot.camera.trim()) add("planos", "warning", `${label}: sin cámara`, "Indica altura, distancia y movimiento de cámara.", `shot-camera-${shot.id}`, { type: "fill-shot-fields", label: "Completar campos desde el documento", shotId: shot.id }, shotTarget);
    if (!shot.assetIds.length) add("planos", "warning", `${label}: sin assets enlazados`, used.length ? "Ningún personaje, objeto o lugar está enlazado a este plano." : "El plano no tiene assets y el proyecto todavía no tiene ninguno.", `shot-assets-${shot.id}`, used.length ? { type: "link-shot-assets", label: "Enlazar los assets mencionados", shotId: shot.id } : undefined, shotTarget);
    for (const id of shot.assetIds) {
      if (!project.assetIds.includes(id)) {
        const asset = assetsMap[id];
        if (asset) add("planos", "warning", `${label}: enlaza «${asset.name}» fuera del proyecto`, "El asset existe en la biblioteca pero no está añadido a este proyecto.", `shot-outside-${shot.id}-${id}`, { type: "add-asset-to-project", label: `Añadir «${asset.name}» al proyecto`, assetId: id }, shotTarget);
        else add("planos", "error", `${label}: enlaza un asset inexistente`, `El id ${id} no existe en la biblioteca.`, `shot-missing-asset-${shot.id}-${id}`, undefined, shotTarget);
      }
    }
    for (const asset of used) {
      const mentioned = mentionsAsset(shot, asset);
      if (mentioned && !shot.assetIds.includes(asset.id)) {
        add("planos", "warning", `${label}: menciona «${asset.name}» sin enlazarlo`, "Añádelo a los assets del plano para que el motor adjunte su referencia.", `shot-link-${shot.id}-${asset.id}`, { type: "link-shot-assets", label: `Enlazar «${asset.name}» al plano`, shotId: shot.id, assetId: asset.id }, shotTarget);
      }
    }
    const snapshot = continuityAt(project, shot, assetsMap);
    for (const conflict of snapshot.conflicts.filter((entry) => entry.shotId === shot.id)) {
      const cutLabel = conflict.cut === undefined ? "" : ` · toma ${conflict.cut}`;
      const detail = conflict.reason === "invalid-cut" ? "La toma indicada no existe" : conflict.reason;
      add("continuidad", "error", `${label}${cutLabel}: conflicto de continuidad`, `${conflict.field} de ${assetsMap[conflict.entityId]?.name ?? conflict.entityId} · ${detail} · «${conflict.evidence}»`, `cont-${shot.id}-${conflict.entityId}-${conflict.field}${cutLabel ? `-${conflict.cut}` : ""}`, undefined, shotTarget);
    }
    try {
      const ctx = buildContext(project, library.assets, shot);
      const issues = [
        ...compileShotImage(ctx).issues,
        ...compileShotVideo(ctx).issues,
      ];
      const blocking = blockingIssues(issues);
      blockingTotal += blocking.length;
      const issueTarget = (rule: string): AuditTarget => {
        if (rule === "reverse-geography") return { section: "guion" };
        if (rule === "reverse-provenance") {
          const locationId = shot.assetIds.find((id) => assetsMap[id]?.kind === "location");
          return { section: "assets", ...(locationId ? { assetId: locationId } : {}) };
        }
        return shotTarget;
      };
      const uniqueErrors = [...new Map(issues.filter((issue) => issue.severity === "error").map((issue) => [issue.rule === "no-names" ? issue.rule : issue.rule + issue.message, issue])).values()];
      for (const [errorIndex, issue] of uniqueErrors.entries()) {
        if (groupedFogRules.has(issue.rule)) {
          const group = promptErrorGroups.get(issue.rule) ?? {
            message: issue.message, shots: [], target: issueTarget(issue.rule),
            fix: { type: "clean-prompt-fog" as const, label: "Quitar niebla/humo decorativos de los textos del proyecto" },
          };
          if (!group.shots.includes(label)) group.shots.push(label);
          promptErrorGroups.set(issue.rule, group);
          continue;
        }
        if (groupedErrorFixes[issue.rule]) {
          const group = promptErrorGroups.get(issue.rule) ?? { message: issue.message, shots: [], fix: groupedErrorFixes[issue.rule], target: issueTarget(issue.rule) };
          if (!group.shots.includes(label)) group.shots.push(label);
          promptErrorGroups.set(issue.rule, group);
          continue;
        }
        const fix: AuditFix | undefined =
          issue.rule === "no-names" ? { type: "replace-names", label: "Sustituir nombres por apodos visuales", shotId: shot.id }
            : issue.rule === "duration-range" ? { type: "fix-duration-range", label: "Ajustar la duración al rango del modelo", shotId: shot.id }
              : issue.rule === "dialogue-speaker-in-shot" ? { type: "fix-dialogue-speakers", label: "Añadir el hablante al plano", shotId: shot.id }
                : undefined;
        const title = issue.rule === "no-names" ? "Nombres de personajes en el prompt" : issue.message;
        const blocks = blocking.includes(issue);
        const detail = blocks ? "Bloquea la generación de este plano." : issue.rule === "no-names"
          ? "El modelo identifica mejor al personaje por su aspecto." : `Regla ${issue.rule}.`;
        add("prompt", "error", `${label}: ${title}`, detail, `prompt-block-${shot.id}-${issue.rule}-${fix ? "fix" : errorIndex}`, fix, shotTarget, false, blocks);
      }
      const warnings = issues.filter((issue) => issue.severity === "warning" && !pendingPromptRules.has(issue.rule));
      const uniqueWarnings = [...new Map(warnings.map((issue) => [issue.rule + issue.message, issue])).values()];
      promptWarnings += uniqueWarnings.length;
      for (const issue of uniqueWarnings) {
        if (["multishot-timing", "multishot-density", "unknown-light-state"].includes(issue.rule)) {
          const id = `prompt-warn-${shot.id}-${issue.rule}`;
          if (!items.some(item => item.id === id)) add("prompt", "warning", `${label}: ${issue.message}`, issue.source, id, undefined, shotTarget);
          continue;
        }
        if (issue.rule.startsWith("plate-") && issue.rule.endsWith("-fallback")) {
          const locationId = shot.assetIds.find((id) => assetsMap[id]?.kind === "location");
          add("prompt", "info", `${label}: falta una vista/plancha para esta luz o encuadre`, `${issue.message} Genera la vista adecuada en Recursos.`, `plate-fallback-${shot.id}-${issue.rule}`, undefined, { section: "assets", assetId: locationId }, true);
          continue;
        }
        const fix: AuditFix | undefined =
          issue.rule === "no-names" ? { type: "replace-names", label: "Sustituir nombres por apodos visuales", shotId: shot.id }
            : issue.rule === "shot-location" && used.filter(asset => asset.kind === "location").length === 1 ? { type: "add-location-to-shot", label: "Enlazar la localización al plano", shotId: shot.id }
              : issue.rule === "dialogue-addressee" || issue.rule === "dialogue-script" ? { type: "fix-dialogue-notes", label: "Añadir la indicación de diálogo al plano", shotId: shot.id }
                : undefined;
        if (fix) {
          const id = `prompt-warn-${shot.id}-${issue.rule}`;
          if (!items.some(item => item.id === id)) add("prompt", "warning", `${label}: ${issue.message}`, `Regla ${issue.rule}.`, id, fix, shotTarget);
        } else {
          const canRepair = issue.rule !== "everyone-acts" || shot.assetIds.filter(id => assetsMap[id]?.kind === "character").length > 1;
          const group = promptWarningGroups.get(issue.rule) ?? {
            message: issue.message, shots: [], target: issueTarget(issue.rule),
            ...(groupedWarningFixes[issue.rule] ? { fix: groupedWarningFixes[issue.rule] } : {}),
          };
          if (!canRepair) delete group.fix;
          if (!group.shots.includes(label)) group.shots.push(label);
          promptWarningGroups.set(issue.rule, group);
        }
      }
    } catch (error) {
      add("prompt", "error", `${label}: no se pudo compilar el prompt`, (error as Error).message, `prompt-error-${shot.id}`, undefined, shotTarget);
    }
  }
  for (const [rule, group] of promptErrorGroups) {
    const title = group.shots.length > 1 ? `${group.message} (${group.shots.length} planos)` : `${group.shots[0]}: ${group.message}`;
    add("prompt", "error", title, `${group.shots.length > 1 ? `Afecta a ${group.shots.length} planos: ` : ""}Regla ${rule}.`, `prompt-error-${rule}`, group.fix, group.target);
  }
  for (const [rule, group] of promptWarningGroups) {
    const title = group.shots.length > 1 ? `${group.message} (${group.shots.length} planos)` : `${group.shots[0]}: ${group.message}`;
    add("prompt", "warning", title, `${group.shots.length > 1 ? `Afecta a ${group.shots.length} planos: ` : ""}Regla ${rule}.`, `prompt-warn-${rule}`, group.fix, group.target);
  }

  /* shared to-do list (references, voices, frames...) — production tasks, not defects */
  const pending = todos(project, assetsMap);
  for (const todo of pending) {
    if (["script", "bible", "shots", "action"].includes(todo.id) || todo.id.startsWith("desc-")) continue;
    if (todo.id.startsWith("scale-")) {
      const asset = todo.assetId ? assetsMap[todo.assetId] : undefined;
      if (asset && items.some((item) => item.fix && item.fix.type === "update-asset" && (item.fix.assetId === asset.id || item.fix.assetKey === keyOf(asset.slug)) && item.title.includes("sin medida"))) continue;
      const suggested = asset ? suggestRealScale(asset) : undefined;
      if (asset && suggested) {
        add(
          "assets", "info", todo.title,
          `${todo.why} Medida real normal propuesta: ${suggested}.`,
          `todo-${todo.id}`,
          { type: "fill-asset-scale", label: "Poner una medida real normal", assetId: asset.id },
          { section: "assets", assetId: asset.id },
          true,
        );
        continue;
      }
    }
    const area: AuditItem["area"] = todo.section === "storyboard" ? "planos" : todo.section === "guion" ? "guion" : "assets";
    add(area, "info", todo.title, todo.why, `todo-${todo.id}`, undefined, { section: todo.section, assetId: todo.assetId, shotId: todo.shotId }, true);
  }

  const counts = {
    errors: items.filter((item) => !item.pending && item.severity === "error").length,
    warnings: items.filter((item) => !item.pending && item.severity === "warning").length,
    info: items.filter((item) => !item.pending && item.severity === "info").length,
    pending: items.filter((item) => item.pending).length,
  };
  return {
    projectId,
    auditedAt: now(),
    status: blockingTotal > 0 ? "blocked" as const : counts.errors + counts.warnings > 0 ? "review" as const : "ok" as const,
    counts,
    checked: {
      scriptChars: project.script.length,
      documents: documentResources.length,
      assets: used.length,
      characters: characters.length,
      locations: locations.length,
      props: props.length,
      shots: project.shots.length,
      linkedShots: project.shots.filter((shot) => shot.assetIds.length > 0).length,
      blockingIssues: blockingTotal,
      promptWarnings,
      assetsWithRefs: used.filter((asset) => asset.refs.length > 0).length,
    },
    items: [...items].sort((a, b) => Number(!!b.blocking) - Number(!!a.blocking) || ["error", "warning", "info"].indexOf(a.severity) - ["error", "warning", "info"].indexOf(b.severity)),
    pendingTodos: pending.map((todo) => ({ id: todo.id, title: todo.title, why: todo.why, section: todo.section })),
  };
}



/** Remove decorative fog/mist/haze/smoke wording from prompt-facing data, keeping physical steam from a visible source. */
const tidyText = (value: string) => value.replace(/\s{2,}/g, " ").replace(/\s+([.,;:])/g, "$1").trim();

function cleanFogText(value: string) {
  return tidyText(value
    .replace(/\b(?:fog|mist|haze|smoke)\s+and\s+(?:steam|vapor)\b/gi, "steam from the visible locomotive")
    .replace(/\b(?:steam|vapor)\s+and\s+(?:fog|mist|haze|smoke)\b/gi, "steam from the visible locomotive")
    .replace(/\b(god ?rays?|volumetric (?:shafts?|light))\b/gi, "distance density")
    .replace(/\b(?:fog|mist|haze)\b/gi, "clean air")
    .replace(/\bsmoke\b/gi, "steam from a visible source"));
}

const cleanLensFxText = (value: string) => tidyText(value
  .replace(/\b(film grain|grain|halation|bloom|chromatic aberration|lens flares?)\b/gi, "natural texture"));

const anchorDirectionText = (value: string) => value.replace(
  /\b(beside|next to|by|at|on|to)\s+(her|his|their)\s+(own\s+)?(left|right)(\s+(boot|foot|feet|side|shoulder|leg))?\b/gi,
  (_match, _prep, _pronoun, _own, side: string) => `at frame-${side.toLowerCase()}`,
);

const removeAgesText = (value: string) => tidyText(value
  .replace(/\b(?:about|around|roughly)?\s*\d{1,2}[- ]?(?:years?[- ]old|yo)\b/gi, "")
  .replace(/\bin (?:his|her|their) (?:twenties|thirties|forties|fifties|sixties)\b/gi, ""));

const simplifyFineMotorText = (value: string) => tidyText(value.replace(
  /\b(buckl(e|es|ing) (it|the strap)|threads? (the|a) strap|threading|ties? (a|the) (knot|lace)|button(s|ing)? up|zips? up|lac(es|ing) up|writes? (a|the|on)|fasten(s|ing)? the (strap|buckle))\b/gi,
  "presses it shut with the thumb in one simple motion",
));

const TranslationResult = z.object({
  assets: z.array(z.object({
    id: z.string().optional(), slug: z.string().optional(), name: z.string().optional(),
    description: z.string().optional(), handle: z.string().optional(), scale: z.string().optional(), locks: z.array(z.string()).optional(),
  })).default([]),
  bible: z.object({
    look: z.string().optional(), light: z.string().optional(), geography: z.string().optional(),
    rules: z.array(z.string()).optional(), forbidden: z.array(z.string()).optional(),
  }).optional(),
  shots: z.array(z.object({
    id: z.string().optional(), title: z.string().optional(), action: z.string().optional(), camera: z.string().optional(), notes: z.string().optional(),
    propStates: z.record(z.string(), z.string()).optional(), endStates: z.record(z.string(), z.string()).optional(),
  })).default([]),
});
type TranslationResult = z.infer<typeof TranslationResult>;

async function requestTranslation(project: Project, library: Asset[], options: { provider?: string; useLLM?: boolean; llm?: LLMProvider }) {
  if (options.useLLM === false) throw new Error("No hay modelo de lenguaje configurado para traducir.");
  const llm = options.llm ?? getLLM(options.provider);
  if (!llm) throw new Error("Configura un modelo de lenguaje en Ajustes para traducir automáticamente.");
  const assets = library.filter((asset) => project.assetIds.includes(asset.id)).map((asset) => ({
    id: asset.id, slug: asset.slug, name: asset.name, description: asset.description, handle: asset.handle, scale: asset.scale ?? "", locks: asset.locks,
  }));
  const payload = {
    assets,
    bible: { look: project.bible.look, light: project.bible.light, geography: project.bible.geography, rules: project.bible.rules, forbidden: project.bible.forbidden },
    shots: project.shots.map((shot) => ({
      id: shot.id, title: shot.title, action: shot.action, camera: shot.camera, notes: shot.notes,
      propStates: shot.propStates, endStates: shot.endStates ?? {},
    })),
  };
  // No tools here: translation only needs JSON text, so any chat model works
  // even if its endpoint rejects forced tool calls.
  const reply = await llm.chat({
    system: [
      "You translate production data for an AI film storyboard into English.",
      "Translate ALL Spanish (or other non-English) text into concise, natural, observable English: every asset description, handle, scale, lock; bible look, light, geography, rules and forbidden; and every shot action, camera, notes and prop state values.",
      "Keep already-English text unchanged. Keep character names and every quoted dialogue line in their original language.",
      "Do not add or invent facts, measurements or story beats. Preserve the exact meaning.",
      "Visual handles (handle) must be lowercase English noun phrases, never names or ages, e.g. 'the woman in the garnet coat'.",
      "Return every asset and every shot, keeping the same ids.",
      "Respond ONLY with a single valid JSON object, no markdown, no commentary, exactly this shape:",
      '{"assets":[{"id":"...","description":"...","handle":"...","scale":"...","locks":["..."]}],"bible":{"look":"...","light":"...","geography":"...","rules":["..."],"forbidden":["..."]},"shots":[{"id":"...","action":"...","camera":"...","notes":"...","propStates":{"assetId":"..."},"endStates":{"assetId":"..."}}]}',
    ].join(" "),
    messages: [{ role: "user", content: JSON.stringify(payload) }],
    tools: [],
    maxTokens: 8192,
  });
  let raw: unknown;
  try {
    const text = reply.content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) throw new Error("no JSON object");
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("El modelo no devolvió un JSON de traducción válido. Inténtalo de nuevo o elige otro modelo en el asistente/Ajustes.");
  }
  const parsed = TranslationResult.safeParse(raw);
  if (!parsed.success) throw new Error("La traducción devuelta no tiene el formato esperado.");
  const data = parsed.data;
  const missingAssets = assets.filter((asset) => !data.assets.some((entry) => entry.id === asset.id || (entry.slug && entry.slug === asset.slug) || (entry.name && entry.name === asset.name)));
  if (missingAssets.length) throw new Error(`El modelo no tradujo todos los assets (${missingAssets.map((asset) => asset.name).join(", ")}). Inténtalo de nuevo.`);
  const missingShots = project.shots.filter((shot) => !data.shots.some((entry) => entry.id === shot.id || (entry.title && entry.title === shot.title)));
  if (missingShots.length) throw new Error(`El modelo no tradujo todos los planos (${missingShots.map((shot) => shot.title).join(", ")}). Inténtalo de nuevo.`);
  return data;
}

function replaceAssetNames(shot: Shot, assets: Asset[]) {
  const replace = (text: string) => replaceTextWithHandles(text, assets);
  let changed = false;
  const next = { ...shot };
  if (next.stillAction) {
    next.stillAction = replace(next.stillAction);
    changed = next.stillAction !== shot.stillAction;
  }
  for (const field of ["action", "camera", "notes"] as const) {
    const value = replace(next[field]);
    if (value !== next[field]) { next[field] = value; changed = true; }
  }
  const propStates = Object.fromEntries(Object.entries(next.propStates).map(([key, value]) => [key, replace(value)]));
  if (Object.entries(propStates).some(([key, value]) => value !== next.propStates[key])) { next.propStates = propStates; changed = true; }
  if (next.endStates) {
    const endStates = Object.fromEntries(Object.entries(next.endStates).map(([key, value]) => [key, replace(value)]));
    if (Object.entries(endStates).some(([key, value]) => value !== next.endStates![key])) { next.endStates = endStates; changed = true; }
  }
  return { shot: next, changed };
}

/** Apply the safe local repairs of the selected audit findings. Never generates media or spends. */
export async function applyAuditFixes(
  projectId: string,
  itemIds: string[],
  options: { provider?: string; useLLM?: boolean; cascade?: boolean; llm?: LLMProvider } = {},
) {
  return applyAuditFixesInternal(projectId, itemIds, options, 0);
}

async function applyAuditFixesInternal(
  projectId: string,
  itemIds: string[],
  options: { provider?: string; useLLM?: boolean; cascade?: boolean; llm?: LLMProvider },
  depth: number,
): Promise<{
  applied: { id: string; title: string; label: string }[];
  skipped: { id: string; title: string; reason: string }[];
  project: Project;
  audit: Awaited<ReturnType<typeof auditProject>>;
}> {
  if (!itemIds.length) throw new BadRequest("Selecciona al menos un fallo para arreglar.");
  const beforeProject = await getProject(projectId);
  if (!beforeProject) throw new BadRequest("Proyecto no encontrado.");
  const beforeLibrary = await getLibrary();
  const before = await auditProject(projectId);
  const byId = new Map(before.items.map((item) => [item.id, item]));
  const selected = itemIds.map((id) => byId.get(id)).filter((item): item is AuditItem => !!item);
  if (!selected.length) throw new BadRequest("Los fallos seleccionados ya no existen. Vuelve a auditar el proyecto.");
  const skipped: { id: string; title: string; reason: string }[] = selected
    .filter((item) => !item.fix)
    .map((item) => ({ id: item.id, title: item.title, reason: "Requiere generar una imagen/vídeo o revisión manual; no tiene arreglo automático local." }));
  const fixable = selected.filter((item): item is AuditItem & { fix: AuditFix } => !!item.fix);
  if (!fixable.length) return { applied: [], skipped, project: beforeProject, audit: before };

  const needsPlan = fixable.some((item) => ["fill-bible", "update-bible", "create-asset", "update-asset", "fill-shot-fields"].includes(item.fix.type));
  let context: Awaited<ReturnType<typeof buildPlan>> | null = null;
  let planError = "";
  if (needsPlan) {
    try {
      context = await buildPlan(beforeProject, { provider: options.provider, useLLM: options.useLLM });
    } catch (error) {
      planError = (error as Error).message;
    }
  }
  if (needsPlan && !context && !planError) planError = "No se pudo preparar el plan desde el documento.";
  const fallbackSource = context?.source ?? await projectSource(beforeProject);
  const structuredSource = fallbackSource?.text.trim() ? parseStructuredDocument(fallbackSource.text, fallbackSource.name) : undefined;
  let translation: TranslationResult | null = null;
  let translationError = "";
  if (fixable.some((item) => item.fix.type === "translate-content")) {
    try {
      translation = await requestTranslation(beforeProject, beforeLibrary.assets, options);
    } catch (error) {
      translationError = (error as Error).message;
    }
  }

  const skipReasons = new Map<string, string>();
  const apply: string[] = [];
  const skip = (item: AuditItem, reason: string) => skipReasons.set(item.id, reason);

  const result = await updateWorkspace(projectId, (project, library) => {
    const taken = takenSlugs(project, library.assets);
    const byKey = new Map<string, string>();
    const indexAsset = (asset: Asset) => {
      byKey.set(keyOf(asset.slug), asset.id);
      byKey.set(keyOf(asset.name), asset.id);
    };
    for (const asset of library.assets.filter((entry) => project.assetIds.includes(entry.id))) indexAsset(asset);
    const projectAssets = () => library.assets.filter((entry) => project.assetIds.includes(entry.id));
    const planAssetFor = (key?: string) =>
      key ? context?.plan.assets.find((entry) => keyOf(entry.slug ?? entry.name) === keyOf(key) || keyOf(entry.name) === keyOf(key)) : undefined;
    const ensurePlanAsset = (planned: IntakePlan["assets"][number]): Asset => {
      const existing = matchExistingAsset(project, library.assets, planned);
      if (existing) {
        if (context?.llmUsed || !existing.description.trim()) existing.description = planned.description?.trim() || existing.description;
        if (context?.llmUsed || !existing.handle.trim()) existing.handle = planned.handle?.trim() || existing.handle;
        if (planned.scale && (context?.llmUsed || !existing.scale)) existing.scale = planned.scale;
        if (planned.locks?.length && (context?.llmUsed || !existing.locks.length)) existing.locks = planned.locks;
        existing.updatedAt = now();
        if (!project.assetIds.includes(existing.id)) project.assetIds.push(existing.id);
        indexAsset(existing);
        return existing;
      }
      const slug = uniqueSlug(planned.slug?.trim() || keyOf(planned.name) || slugify(planned.name, "asset"), taken);
      taken.add(slug);
      const asset = newAsset({
        kind: (planned.kind as AssetKind) ?? "prop",
        name: planned.name.trim(),
        slug,
        handle: planned.handle?.trim() || "the object",
        description: planned.description?.trim() || "",
        scale: planned.scale ?? undefined,
        locks: planned.locks ?? [],
        refs: [],
        tags: planned.speaks ? ["habla"] : [],
      });
      library.assets.push(asset);
      project.assetIds.push(asset.id);
      indexAsset(asset);
      return asset;
    };

    const shotText = (shot: Shot) => norm([shot.title, shot.description, shot.action, shot.notes, ...Object.values(shot.propStates), ...Object.values(shot.endStates ?? {})].join(" "));
    const linkMentioned = (shot: Shot) => {
      const assets = projectAssets();
      const haystack = shotText(shot);
      const addIds = new Set<string>();
      for (const asset of assets) {
        if (mentionsAsset(shot, asset)) addIds.add(asset.id);
      }
      if (!addIds.size && !shot.assetIds.some((id) => assets.some((asset) => asset.id === id && asset.kind === "character"))) {
        const chars = assets.filter((asset) => asset.kind === "character");
        if (chars.length === 1 && /\b(woman|man|she|he|her|his|mujer|hombre|ella|el)\b/i.test(haystack)) addIds.add(chars[0].id);
      }
      const spots = assets.filter((asset) => asset.kind === "location");
      if (spots.length === 1 && !shot.assetIds.includes(spots[0].id)) addIds.add(spots[0].id);
      let changed = false;
      for (const id of addIds) {
        if (!shot.assetIds.includes(id)) { shot.assetIds.push(id); changed = true; }
      }
      return changed;
    };

    const transformAllText = (transform: (value: string) => string) => {
      let changed = false;
      const applyText = (value: string) => {
        const next = transform(value);
        if (next !== value) changed = true;
        return next;
      };
      for (const key of ["logline", "look", "light", "geography"] as const) project.bible[key] = applyText(project.bible[key]);
      project.bible.rules = project.bible.rules.map(applyText);
      project.bible.forbidden = project.bible.forbidden.map(applyText);
      for (const asset of library.assets) {
        if (!project.assetIds.includes(asset.id)) continue;
        if (transform === cleanFogText && asset.kind === "location") {
          const handle = applyText(asset.handle);
          if (handle !== asset.handle) { asset.handle = handle; asset.updatedAt = now(); }
        }
        const description = applyText(asset.description);
        if (description !== asset.description) { asset.description = description; asset.updatedAt = now(); }
        const locks = asset.locks.map(applyText);
        if (locks.some((line, i) => line !== asset.locks[i])) { asset.locks = locks; asset.updatedAt = now(); }
        if (asset.scale) {
          const scale = applyText(asset.scale);
          if (scale !== asset.scale) { asset.scale = scale; asset.updatedAt = now(); }
        }
      }
      for (const shot of project.shots) {
        for (const key of ["action", "camera", "notes"] as const) shot[key] = applyText(shot[key]);
        if (shot.stillAction) shot.stillAction = applyText(shot.stillAction);
        shot.propStates = Object.fromEntries(Object.entries(shot.propStates).map(([key, value]) => [key, applyText(value)]));
        if (shot.endStates) shot.endStates = Object.fromEntries(Object.entries(shot.endStates).map(([key, value]) => [key, applyText(value)]));
      }
      return changed;
    };

    const passes: AuditFix["type"][] = [
      "create-asset", "add-asset-to-project", "replace-script", "clean-bible", "fill-bible", "update-bible",
      "update-asset", "link-shot-assets", "add-location-to-shot", "fill-shot-fields", "translate-content",
      "clean-prompt-fog", "clean-prompt-lens-fx", "anchor-directions", "remove-ages", "safe-camera", "simplify-fine-motor",
      "fix-image-model", "fix-duration-range", "fix-whole-seconds", "fix-dialogue-notes", "fix-dialogue-speakers",
      "add-cast-actions", "replace-names", "fix-side-labels", "add-reverse-geography", "fill-asset-scale",
    ];
    for (const type of passes) {
      for (const item of fixable) {
        const fix = item.fix;
        if (fix.type !== type) continue;
        try {
          if (fix.type === "create-asset") {
            if (!context) { skip(item, planError || "No hay documento legible para crear el asset."); continue; }
            const planned = planAssetFor(fix.assetKey) ?? context.plan.assets.find((entry) => keyOf(entry.slug ?? entry.name) === keyOf(fix.assetKey));
            if (!planned) { skip(item, "El documento no contiene la ficha de ese asset."); continue; }
            ensurePlanAsset(planned);
            apply.push(item.id);
          } else if (fix.type === "add-asset-to-project") {
            const asset = library.assets.find((entry) => entry.id === fix.assetId);
            if (!asset) { skip(item, "El asset ya no existe en la biblioteca."); continue; }
            if (!project.assetIds.includes(asset.id)) { project.assetIds.push(asset.id); indexAsset(asset); apply.push(item.id); }
            else skip(item, "El asset ya estaba en el proyecto.");
          } else if (fix.type === "replace-script") {
            if (!fallbackSource?.text.trim()) { skip(item, "No hay documento legible del que copiar el guion."); continue; }
            if (project.script === fallbackSource.text) { skip(item, "El guion ya coincide."); continue; }
            project.script = fallbackSource.text;
            apply.push(item.id);
          } else if (fix.type === "clean-bible") {
            const cleaned = cleanBible(project.bible);
            if (cleaned.changed) {
              project.bible.look = cleaned.look;
              project.bible.rules = cleaned.rules;
              apply.push(item.id);
            } else skip(item, "La biblia ya está limpia.");
          } else if (fix.type === "fill-bible" || fix.type === "update-bible") {
            const b = context?.plan.bible;
            if (!b) { skip(item, planError || "No hay documento legible para completar la biblia."); continue; }
            let changed = false;
            const merge = (key: "logline" | "look" | "light" | "geography") => {
              const next = b[key]?.trim();
              if (!next) return;
              if (fix.type === "update-bible" ? project.bible[key] !== next : !project.bible[key].trim()) { project.bible[key] = next; changed = true; }
            };
            (["logline", "look", "light", "geography"] as const).forEach(merge);
            if (b.rules?.length) {
              const next = [...new Set(b.rules.map((line) => line.trim()).filter(Boolean))];
              const merged = fix.type === "update-bible" ? next : [...new Set([...project.bible.rules, ...next])];
              if (JSON.stringify(merged) !== JSON.stringify(project.bible.rules)) { project.bible.rules = merged; changed = true; }
            }
            if (b.forbidden?.length) {
              const next = [...new Set(b.forbidden.map((line) => line.trim()).filter(Boolean))];
              const merged = fix.type === "update-bible" ? next : [...new Set([...project.bible.forbidden, ...next])];
              if (JSON.stringify(merged) !== JSON.stringify(project.bible.forbidden)) { project.bible.forbidden = merged; changed = true; }
            }
            if (changed) apply.push(item.id); else skip(item, fix.type === "update-bible" ? "La biblia ya coincide con el documento." : "No faltaban campos por completar.");
          } else if (fix.type === "update-asset") {
            const asset = (fix.assetId ? library.assets.find((entry) => entry.id === fix.assetId) : undefined)
              ?? (fix.assetKey ? library.assets.find((entry) => byKey.get(keyOf(fix.assetKey!)) === entry.id) : undefined);
            if (!asset) { skip(item, "El asset no está en la biblioteca."); continue; }
            const planned = planAssetFor(fix.assetKey) ?? planAssetFor(asset.slug) ?? planAssetFor(asset.name);
            if (!planned) {
              if (structuredSource?.detected) { skip(item, "El documento no tiene ficha para este asset."); continue; }
              if (!context) { skip(item, planError || "No hay documento legible para completar la ficha."); continue; }
            }
            if (!planned) { skip(item, "No se encontró la ficha del asset en el documento."); continue; }
            let changed = false;
            if (!asset.description.trim() || context?.llmUsed) {
              const next = planned.description?.trim();
              if (next && next !== asset.description) { asset.description = next; changed = true; }
            }
            if (!asset.handle.trim() || context?.llmUsed) {
              const next = planned.handle?.trim();
              if (next && next !== asset.handle) { asset.handle = next; changed = true; }
            }
            if ((!asset.scale || context?.llmUsed) && planned.scale && planned.scale !== asset.scale) { asset.scale = planned.scale; changed = true; }
            if ((!asset.locks.length || context?.llmUsed) && planned.locks?.length) { asset.locks = planned.locks; changed = true; }
            if (changed) { asset.updatedAt = now(); apply.push(item.id); } else skip(item, "La ficha ya estaba completa.");
          } else if (fix.type === "link-shot-assets") {
            const shot = project.shots.find((entry) => entry.id === fix.shotId);
            if (!shot) { skip(item, "El plano ya no existe."); continue; }
            if (fix.assetId) {
              if (shot.assetIds.includes(fix.assetId)) { skip(item, "El asset ya estaba enlazado."); continue; }
              if (!library.assets.some((entry) => entry.id === fix.assetId)) { skip(item, "El asset ya no existe."); continue; }
              shot.assetIds.push(fix.assetId);
              if (!project.assetIds.includes(fix.assetId)) project.assetIds.push(fix.assetId);
              apply.push(item.id);
            } else if (linkMentioned(shot)) apply.push(item.id);
            else skip(item, "No se detectaron assets mencionados en el plano; añádelos a mano.");
          } else if (fix.type === "add-location-to-shot") {
            const shot = project.shots.find((entry) => entry.id === fix.shotId);
            if (!shot) { skip(item, "El plano ya no existe."); continue; }
            const spots = projectAssets().filter((entry) => entry.kind === "location");
            let changed = false;
            for (const spot of spots) if (!shot.assetIds.includes(spot.id)) { shot.assetIds.push(spot.id); changed = true; }
            if (changed) apply.push(item.id); else skip(item, spots.length ? "El plano ya enlaza la localización." : "El proyecto no tiene localización.");
          } else if (fix.type === "fill-shot-fields") {
            if (!context) { skip(item, planError || "No hay documento legible para completar el plano."); continue; }
            const shot = project.shots.find((entry) => entry.id === fix.shotId);
            if (!shot) { skip(item, "El plano ya no existe."); continue; }
            const shotIndex = project.shots.findIndex((entry) => entry.id === shot.id);
            const plannedShot = context.plan.shots[shotIndex];
            if (!plannedShot) { skip(item, "El documento no tiene un plano en esa posición."); continue; }
            let changed = false;
            if (!shot.title.trim() && plannedShot.title?.trim()) { shot.title = plannedShot.title.trim(); changed = true; }
            if (!shot.description.trim() && plannedShot.description?.trim()) { shot.description = plannedShot.description.trim(); changed = true; }
            if (!shot.action.trim() && plannedShot.action?.trim()) { shot.action = plannedShot.action.trim(); changed = true; }
            if (!shot.camera.trim() && plannedShot.camera?.trim()) { shot.camera = plannedShot.camera.trim(); changed = true; }
            if (!shot.lens.trim() && plannedShot.lens?.trim()) { shot.lens = plannedShot.lens.trim(); changed = true; }
            if (!shot.notes.trim() && plannedShot.notes?.trim()) { shot.notes = plannedShot.notes.trim(); changed = true; }
            for (const raw of plannedShot.assets ?? []) {
              const planned = planAssetFor(raw);
              if (!planned) continue;
              const asset = ensurePlanAsset(planned);
              if (!shot.assetIds.includes(asset.id)) { shot.assetIds.push(asset.id); changed = true; }
            }
            if (changed) apply.push(item.id); else skip(item, "El plano ya tenía esos campos completos.");
          } else if (fix.type === "translate-content") {
            if (!translation) { skip(item, translationError || "No se pudo traducir con el modelo de lenguaje."); continue; }
            let changed = false;
            for (const entry of translation.assets) {
              const asset = library.assets.find((candidate) => project.assetIds.includes(candidate.id) && (
                (entry.id && candidate.id === entry.id) ||
                (entry.slug && candidate.slug === entry.slug) ||
                (entry.name && candidate.name === entry.name)
              ));
              if (!asset) continue;
              if (entry.description?.trim() && entry.description.trim() !== asset.description) { asset.description = entry.description.trim(); changed = true; }
              if (entry.handle?.trim() && entry.handle.trim() !== asset.handle) { asset.handle = entry.handle.trim(); changed = true; }
              if (entry.scale?.trim() && entry.scale.trim() !== asset.scale) { asset.scale = entry.scale.trim(); changed = true; }
              if (entry.locks?.length && JSON.stringify(entry.locks) !== JSON.stringify(asset.locks)) { asset.locks = entry.locks.map((line) => line.trim()).filter(Boolean); changed = true; }
              if (changed) asset.updatedAt = now();
            }
            if (translation.bible) {
              for (const key of ["look", "light", "geography"] as const) {
                const next = translation.bible[key]?.trim();
                if (next && next !== project.bible[key]) { project.bible[key] = next; changed = true; }
              }
              if (translation.bible.rules?.length) {
                const next = translation.bible.rules.map((line) => line.trim()).filter(Boolean);
                if (JSON.stringify(next) !== JSON.stringify(project.bible.rules)) { project.bible.rules = next; changed = true; }
              }
              if (translation.bible.forbidden?.length) {
                const next = translation.bible.forbidden.map((line) => line.trim()).filter(Boolean);
                if (JSON.stringify(next) !== JSON.stringify(project.bible.forbidden)) { project.bible.forbidden = next; changed = true; }
              }
            }
            for (const entry of translation.shots) {
              const shot = project.shots.find((candidate) => (entry.id && candidate.id === entry.id) || (entry.title && candidate.title === entry.title));
              if (!shot) continue;
              if (entry.action?.trim() && entry.action.trim() !== shot.action) { shot.action = entry.action.trim(); changed = true; }
              if (entry.camera?.trim() && entry.camera.trim() !== shot.camera) { shot.camera = entry.camera.trim(); changed = true; }
              if (entry.notes?.trim() && entry.notes.trim() !== shot.notes) { shot.notes = entry.notes.trim(); changed = true; }
              if (entry.propStates) {
                const next = { ...shot.propStates };
                for (const [key, value] of Object.entries(entry.propStates)) if (key in shot.propStates && value.trim()) next[key] = value.trim();
                if (JSON.stringify(next) !== JSON.stringify(shot.propStates)) { shot.propStates = next; changed = true; }
              }
              if (entry.endStates && shot.endStates) {
                const next = { ...shot.endStates };
                for (const [key, value] of Object.entries(entry.endStates)) if (key in shot.endStates && value.trim()) next[key] = value.trim();
                if (JSON.stringify(next) !== JSON.stringify(shot.endStates)) { shot.endStates = next; changed = true; }
              }
            }
            if (changed) apply.push(item.id); else skip(item, "No había texto que traducir.");
          } else if (fix.type === "clean-prompt-fog") {
            if (transformAllText(cleanFogText)) apply.push(item.id); else skip(item, "No había niebla ni humo decorativos en los textos.");
          } else if (fix.type === "clean-prompt-lens-fx") {
            if (transformAllText(cleanLensFxText)) apply.push(item.id); else skip(item, "No había efectos de lente/grano en los textos.");
          } else if (fix.type === "anchor-directions") {
            if (transformAllText(anchorDirectionText)) apply.push(item.id); else skip(item, "No había direcciones relativas que anclar.");
          } else if (fix.type === "remove-ages") {
            if (transformAllText(removeAgesText)) apply.push(item.id); else skip(item, "No había edades en los textos.");
          } else if (fix.type === "simplify-fine-motor") {
            if (transformAllText(simplifyFineMotorText)) apply.push(item.id); else skip(item, "No había gestos finos que simplificar.");
          } else if (fix.type === "safe-camera") {
            const risky = /\b(pull(s|ing)? back|dolly(ing)? out|zoom(s|ing)? out|pans? (left|right|across)|panning|whip[- ]pan)\b/gi;
            let changed = false;
            for (const shot of project.shots) {
              const next = tidyText(shot.camera.replace(risky, "slow push-in"));
              if (next !== shot.camera) { shot.camera = next; changed = true; }
            }
            if (changed) apply.push(item.id); else skip(item, "No había movimientos de cámara arriesgados.");
          } else if (fix.type === "fix-image-model") {
            const current = project.settings.imageModel;
            const recommended = recommendImageModel(current, 1).model;
            const fallback = IMAGE_MODELS.find((model) => model.provider === "krea" && model.refsField === "image_urls");
            const next = recommended.refsField === "image_urls" || recommended.provider === "mock" ? recommended : fallback;
            if (!next || next.id === current) { skip(item, "No hay otro modelo de imagen con referencias de contenido."); continue; }
            project.settings.imageModel = next.id;
            apply.push(item.id);
          } else if (fix.type === "fix-duration-range") {
            const shot = project.shots.find((entry) => entry.id === fix.shotId);
            const vm = videoModel(project.settings.videoModel);
            if (!shot || !vm) { skip(item, "No se encontró el plano o el modelo de vídeo."); continue; }
            let changed = false;
            if (shot.cuts?.length) {
              const total = shot.cuts.reduce((sum, cut) => sum + cut.duration, 0);
              if (total < vm.minDuration) {
                const last = shot.cuts[shot.cuts.length - 1];
                last.duration = Math.round((last.duration + (vm.minDuration - total)) * 10) / 10;
                changed = true;
              } else if (total > vm.maxDuration) {
                const factor = vm.maxDuration / total;
                let used = 0;
                shot.cuts.forEach((cut, index) => {
                  if (index < shot.cuts!.length - 1) {
                    cut.duration = Math.max(0.5, Math.round(cut.duration * factor * 10) / 10);
                    used += cut.duration;
                  } else cut.duration = Math.max(0.5, Math.round((vm.maxDuration - used) * 10) / 10);
                });
                changed = true;
              }
              if (changed) syncCutsDuration(shot);
            } else {
              const next = Math.min(vm.maxDuration, Math.max(vm.minDuration, shot.duration));
              if (next !== shot.duration) { shot.duration = next; changed = true; }
            }
            if (changed) apply.push(item.id); else skip(item, "La duración ya está dentro del rango del modelo.");
          } else if (fix.type === "fix-whole-seconds") {
            let changed = false;
            for (const shot of project.shots) {
              if (shot.cuts?.length) {
                let any = false;
                for (const cut of shot.cuts) {
                  const next = Math.max(1, Math.round(cut.duration));
                  if (next !== cut.duration) { cut.duration = next; any = true; }
                }
                if (any) { syncCutsDuration(shot); changed = true; }
              } else {
                const next = Math.max(1, Math.round(shot.duration));
                if (next !== shot.duration) { shot.duration = next; changed = true; }
              }
            }
            if (changed) apply.push(item.id); else skip(item, "Las duraciones ya son segundos enteros.");
          } else if (fix.type === "fix-dialogue-notes") {
            const shot = project.shots.find((entry) => entry.id === fix.shotId);
            if (!shot) { skip(item, "El plano ya no existe."); continue; }
            const addition = "Speak dialogue exactly as written; nothing improvised, added, paraphrased, reordered or skipped. Every line is spoken to someone inside the scene, never to the camera; nobody looks into the lens.";
            if (/nothing improvised|exactly as written/i.test(shot.notes) && /never to the camera/i.test(shot.notes)) { skip(item, "El plano ya incluye la indicación de diálogo."); continue; }
            shot.notes = [shot.notes.trim(), addition].filter(Boolean).join(" ");
            apply.push(item.id);
          } else if (fix.type === "fix-dialogue-speakers") {
            const shot = project.shots.find((entry) => entry.id === fix.shotId);
            if (!shot) { skip(item, "El plano ya no existe."); continue; }
            let changed = false;
            for (const line of shot.dialogue) {
              if (!line.assetId || shot.assetIds.includes(line.assetId)) continue;
              const asset = library.assets.find((entry) => entry.id === line.assetId);
              if (!asset) continue;
              shot.assetIds.push(line.assetId);
              if (!project.assetIds.includes(line.assetId)) project.assetIds.push(line.assetId);
              changed = true;
            }
            if (changed) apply.push(item.id); else skip(item, "No había hablantes fuera del plano.");
          } else if (fix.type === "add-cast-actions") {
            let changed = false;
            for (const shot of project.shots) {
              const cast = shot.assetIds.map((id) => library.assets.find((entry) => entry.id === id)).filter((asset): asset is Asset => asset?.kind === "character");
              if (cast.length < 2 || !shot.action.trim()) continue;
              const text = shot.action.toLowerCase();
              let appended = "";
              for (const character of cast) {
                const handle = character.handle.toLowerCase();
                if ((handle && text.includes(handle)) || text.includes(`@${character.slug.toLowerCase()}`)) continue;
                appended += ` ${character.handle || `@${character.slug}`} stays alive in frame with a small visible reaction and micro-expression.`;
              }
              if (appended) { shot.action = `${shot.action.trim()}${appended}`; changed = true; }
            }
            if (changed) apply.push(item.id); else skip(item, "Todo el reparto ya tiene acción propia.");
          } else if (fix.type === "fix-side-labels") {
            const map = Object.fromEntries(library.assets.map((entry) => [entry.id, entry]));
            let changed = 0;
            for (const shot of project.shots) {
              const fixed = fixSideContradictions(shot, project.bible, map);
              if (!fixed.changed) continue;
              Object.assign(shot, fixed.shot);
              changed += fixed.changed;
            }
            if (changed) apply.push(item.id); else skip(item, "Los lados del texto ya coinciden con el mapa.");
          } else if (fix.type === "add-reverse-geography") {
            if (hasReverseGeography(project.bible)) { skip(item, "El mapa ya describe la vista de contraplano."); continue; }
            const line = mirroredReverseGeography(project.bible);
            if (!line) { skip(item, "El mapa aún no sitúa hitos a cada lado en la vista principal; añádelos a mano o pídeselo al asistente."); continue; }
            const base = project.bible.geography.trim();
            project.bible.geography = base ? (/[.!?]$/.test(base) ? `${base} ${line}` : `${base}. ${line}`) : line;
            apply.push(item.id);
          } else if (fix.type === "fill-asset-scale") {
            const asset = library.assets.find((entry) => entry.id === fix.assetId && project.assetIds.includes(entry.id));
            if (!asset) { skip(item, "El asset ya no está en el proyecto."); continue; }
            if (asset.scale?.trim()) { skip(item, "El asset ya tiene medida."); continue; }
            const scale = suggestRealScale(asset);
            if (!scale) { skip(item, "No se pudo proponer una medida para ese objeto."); continue; }
            asset.scale = scale;
            asset.updatedAt = now();
            apply.push(item.id);
          } else if (fix.type === "replace-names") {
            const shotIndex = project.shots.findIndex((entry) => entry.id === fix.shotId);
            if (shotIndex < 0) { skip(item, "El plano ya no existe."); continue; }
            const assets = projectAssets();
            const replaced = replaceAssetNames(project.shots[shotIndex], assets);
            let changed = replaced.changed;
            if (replaced.changed) project.shots[shotIndex] = replaced.shot;
            for (const asset of assets) {
              const description = replaceTextWithHandles(asset.description, assets);
              if (description !== asset.description) { asset.description = description; changed = true; }
              const locks = asset.locks.map((line) => replaceTextWithHandles(line, assets));
              if (locks.some((line, index) => line !== asset.locks[index])) { asset.locks = locks; changed = true; }
              if (asset.scale) {
                const scale = replaceTextWithHandles(asset.scale, assets);
                if (scale !== asset.scale) { asset.scale = scale; changed = true; }
              }
              if (changed && asset.updatedAt) asset.updatedAt = now();
            }
            for (const key of ["logline", "look", "light", "geography"] as const) {
              const next = replaceTextWithHandles(project.bible[key], assets);
              if (next !== project.bible[key]) { project.bible[key] = next; changed = true; }
            }
            const rules = project.bible.rules.map((line) => replaceTextWithHandles(line, assets));
            if (rules.some((line, index) => line !== project.bible.rules[index])) { project.bible.rules = rules; changed = true; }
            const forbidden = project.bible.forbidden.map((line) => replaceTextWithHandles(line, assets));
            if (forbidden.some((line, index) => line !== project.bible.forbidden[index])) { project.bible.forbidden = forbidden; changed = true; }
            if (changed) apply.push(item.id);
            else skip(item, "No se encontraron nombres que sustituir.");
          }
        } catch (error) {
          skip(item, (error as Error).message);
        }
      }
    }
    return { changed: new Set(apply).size };
  });

  const audit = await auditProject(projectId);
  const remaining = new Set(audit.items.map(item => item.id));
  for (const item of fixable) {
    if (remaining.has(item.id)) skipped.push({
      id: item.id, title: item.title,
      reason: skipReasons.get(item.id) ?? "El aviso sigue presente tras revisar el proyecto. Revisa el campo indicado.",
    });
  }
  const response = {
    applied: fixable.filter(item => !remaining.has(item.id)).map((item) => ({ id: item.id, title: item.title, label: item.fix.label })),
    skipped,
    project: result.project,
    audit,
  };
  // Selecting every fixable finding means "leave the project as clean as local data repairs allow":
  // creating missing assets can reveal new link/name findings, so resolve those in later passes too.
  if (options.cascade && depth < 2) {
    const next = audit.items.filter((item) => item.fix && !byId.has(item.id));
    if (next.length) {
      const more = await applyAuditFixesInternal(projectId, next.map((item) => item.id), options, depth + 1);
      return {
        applied: [...response.applied, ...more.applied],
        skipped: [...response.skipped, ...more.skipped],
        project: more.project,
        audit: more.audit,
      };
    }
  }
  return response;
}
