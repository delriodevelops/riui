import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { REVIEW_FACTS, type CalibrationObservation, type ReviewFact, type ReviewStatus, type VisualAudit, type VisualAuditJudge } from "@/lib/domain/types";
import { calibrationReport, combineJudgements } from "@/lib/domain/visual-calibration";
import { LLM_PROVIDERS, getLLM } from "@/lib/llm/providers";
import type { ChatImage, LLMProvider } from "@/lib/llm/types";
import { buildContext, compileShotImage } from "@/lib/prompting";
import { compileVisualAudit } from "@/lib/prompting/visual-audit";
import { BadRequest, getLibrary, getMedia, getProject, mediaPath, now, updateProject } from "@/lib/store/store";

interface AuditTarget {
  projectId: string; shotId: string; generationId: string;
  provider?: string; model?: string;
  /** Optional additional models for multi-judge review (max 3 judges total). */
  judges?: { provider?: string; model?: string }[];
}
interface Pending { input: AuditTarget; fingerprint: string; expires: number }
const globalQuotes = globalThis as typeof globalThis & { riuiAuditQuotes?: Map<string, Pending> };
const quotes = (globalQuotes.riuiAuditQuotes ??= new Map());
const active = new Set<string>();

const Result = z.object({
  checks: z.array(z.object({
    fact: z.enum(REVIEW_FACTS),
    status: z.enum(["pass", "fail", "unknown", "not-visible"]),
    evidence: z.string().trim().min(1).max(900),
  })).max(14),
  repair: z.object({
    fact: z.enum(REVIEW_FACTS), target: z.string().trim().min(1).max(300),
    change: z.string().trim().min(1).max(700), protect: z.string().trim().min(1).max(700),
  }).optional(),
});

export function readAuditResult(raw: unknown) {
  const valid = Result.safeParse(raw);
  if (!valid.success) throw new BadRequest("El modelo no devolvió una revisión utilizable. Puedes seguir con la revisión manual.");
  const output = valid.data;
  const checks: VisualAudit["checks"] = {};
  for (const item of output.checks) {
    if (checks[item.fact]) throw new BadRequest("El modelo devolvió resultados duplicados para la misma comprobación.");
    checks[item.fact] = { status: item.status, evidence: item.evidence };
  }
  for (const fact of REVIEW_FACTS) checks[fact] ??= { status: "unknown", evidence: "El modelo no aportó evidencia." };
  const repair = output.repair && checks[output.repair.fact]?.status === "fail" ? output.repair : undefined;
  return { checks, repair };
}

export async function evaluateVisualAudit(provider: LLMProvider, model: string, context: unknown, images: ChatImage[]) {
  const reply = await provider.chat(compileVisualAudit(context, images), model);
  const tool = reply.toolCalls.find((entry) => entry.name === "report_visual_review");
  return readAuditResult(tool?.arguments);
}

async function prepare(input: AuditTarget) {
  const [project, library] = await Promise.all([getProject(input.projectId), getLibrary()]);
  const shot = project?.shots.find((entry) => entry.id === input.shotId);
  const generation = shot?.keyframe;
  if (!project || !shot || !generation?.mediaId || generation.id !== input.generationId || generation.status !== "done") {
    throw new BadRequest("El fotograma ha cambiado o aún no está listo.");
  }
  const provider = input.provider ? LLM_PROVIDERS.find((entry) => entry.id === input.provider && entry.available()) : getLLM();
  if (!provider) throw new BadRequest("Configura un modelo con visión en Ajustes o usa la revisión manual.");
  const model = input.model?.trim() || provider.defaultModel;
  if (!model) throw new BadRequest("Indica un modelo con visión en Ajustes o en la revisión del plano.");
  const requested = input.judges?.length ? input.judges : [{ provider: provider.id, model }];
  if (requested.length > 3) throw new BadRequest("Como máximo tres jueces por revisión.");
  const resolvedJudges: { provider: LLMProvider; model: string }[] = [];
  for (const judge of requested) {
    const judgeProvider = judge.provider ? LLM_PROVIDERS.find((entry) => entry.id === judge.provider && entry.available()) : provider;
    if (!judgeProvider) throw new BadRequest("Un juez solicitado no está disponible en Ajustes.");
    const judgeModel = judge.model?.trim() || judgeProvider.defaultModel;
    if (!judgeModel) throw new BadRequest("Un juez solicitado no tiene modelo.");
    if (resolvedJudges.some((entry) => entry.provider.id === judgeProvider.id && entry.model === judgeModel)) continue;
    resolvedJudges.push({ provider: judgeProvider, model: judgeModel });
  }
  const context = buildContext(project, library.assets, shot);
  const refs = compileShotImage(context).refs;
  const prior = generation.refs.length > 0;
  const availableRefs = prior ? generation.refs.map((mediaId) => ({
    mediaId, scope: refs.find((ref) => ref.mediaId === mediaId)?.scope ?? "Original generation reference, role unavailable",
  })) : refs;
  const seen = new Set([generation.mediaId]);
  const selected = availableRefs.filter((ref) => {
    if (seen.has(ref.mediaId)) return false;
    seen.add(ref.mediaId);
    return true;
  }).slice(0, 6);
  const brief = {
    description: shot.description, action: shot.stillAction || shot.action, camera: shot.camera,
    light: shot.lightState || project.bible.light,
    continuity: context.continuity?.[shot.stillBeat || "before"],
    placements: shot.assetIds.flatMap(id => {
      const placement = context.continuity?.[shot.stillBeat || "before"][id]?.placement;
      return placement ? [{ subject: context.assets[id]?.handle, visibleTest: placement }] : [];
    }),
    referenceSource: prior ? "generation inputs" : "current project references",
    references: selected.map((ref) => ({ mediaId: ref.mediaId, scope: ref.scope })),
  };
  return { provider, model, brief, target: generation.mediaId, generationId: generation.id, judges: resolvedJudges };
}

const fingerprint = (ready: Awaited<ReturnType<typeof prepare>>) => JSON.stringify({
  provider: ready.provider.id, model: ready.model, judges: ready.judges.map((judge) => `${judge.provider.id}:${judge.model}`),
  brief: ready.brief, target: ready.target,
});

export async function quoteVisualAudit(input: AuditTarget) {
  const ready = await prepare(input);
  const nowMs = Date.now();
  for (const [id, quote] of quotes) if (quote.expires <= nowMs) quotes.delete(id);
  const quoteId = randomUUID();
  quotes.set(quoteId, {
    input: {
      ...input, provider: ready.provider.id, model: ready.model,
      judges: ready.judges.map((judge) => ({ provider: judge.provider.id, model: judge.model })),
    },
    fingerprint: fingerprint(ready), expires: nowMs + 15 * 60 * 1000,
  });
  return {
    quoteId, provider: ready.provider.label, model: ready.model,
    judges: ready.judges.map((judge) => ({ provider: judge.provider.label, model: judge.model })),
    references: ready.brief.references, cost: null,
  };
}

async function image(mediaId: string): Promise<ChatImage> {
  const media = await getMedia(mediaId);
  if (!media || media.type !== "image") throw new BadRequest("Falta una imagen de la revisión. Vuelve a preparar el análisis.");
  const buffer = await sharp(mediaPath(media)).rotate().resize(1000, 1000, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer();
  return { mime: "image/jpeg", data: buffer.toString("base64") };
}

export async function confirmVisualAudit(projectId: string, shotId: string, quoteId: string) {
  const quote = quotes.get(quoteId);
  if (!quote || quote.input.projectId !== projectId || quote.input.shotId !== shotId || quote.expires <= Date.now()) {
    throw new BadRequest("Cotización de revisión caducada.");
  }
  quotes.delete(quoteId);
  const key = projectId + ":" + shotId;
  if (active.has(key)) throw new BadRequest("Ya hay una revisión en curso.");
  active.add(key);
  try {
    const ready = await prepare(quote.input);
    if (fingerprint(ready) !== quote.fingerprint) throw new BadRequest("Cambiaron el fotograma o sus referencias. Prepara otra revisión.");
    const referenceIds = ready.brief.references.map((entry) => entry.mediaId);
    const images = await Promise.all([ready.target, ...referenceIds].map(image));
    const judges: VisualAuditJudge[] = [];
    for (const judge of ready.judges) {
      const result = await evaluateVisualAudit(judge.provider, judge.model, ready.brief, images);
      judges.push({ provider: judge.provider.label, model: judge.model, ...result });
    }
    const single = judges.length === 1;
    const result = single
      ? { checks: judges[0].checks, repair: judges[0].repair }
      : combineJudgements(judges);
    const audit: VisualAudit = {
      ...result, judges: single ? undefined : judges,
      generationId: ready.generationId,
      provider: single ? ready.provider.label : "multijuez",
      model: single ? ready.model : judges.map((judge) => judge.model).join(" + "),
      referenceIds, auditedAt: now(),
    };
    await updateProject(projectId, (project) => {
      const shot = project.shots.find((entry) => entry.id === shotId);
      if (shot) (shot.visualAudits ??= {})[ready.generationId] = audit;
    });
    return audit;
  } finally { active.delete(key); }
}

const CalibrationInput = z.object({
  generationId: z.string(),
  model: z.string().trim().min(1).max(300),
  fact: z.enum(REVIEW_FACTS),
  predicted: z.enum(["pass", "fail", "unknown", "not-visible"]),
  human: z.enum(["pass", "fail", "unknown", "not-visible"]),
  note: z.string().max(600).optional(),
});

export async function recordCalibration(projectId: string, inputs: z.infer<typeof CalibrationInput>[]) {
  if (!inputs.length) throw new BadRequest("No hay pares juez/humano para guardar.");
  if (inputs.length > 28) throw new BadRequest("Demasiados pares en una sola revisión.");
  const valid = inputs.map((entry) => CalibrationInput.parse(entry));
  return updateProject(projectId, (project) => {
    const list = project.calibration ??= [];
    for (const entry of valid) {
      const duplicate = list.some((existing) => existing.generationId === entry.generationId && existing.model === entry.model &&
        existing.fact === entry.fact && existing.human === entry.human);
      if (duplicate) continue;
      list.push({
        id: randomUUID().slice(0, 12), generationId: entry.generationId, model: entry.model,
        fact: entry.fact as ReviewFact, predicted: entry.predicted as ReviewStatus,
        human: entry.human as ReviewStatus, note: entry.note, createdAt: now(),
      });
    }
    if (list.length > 5000) project.calibration = list.slice(-5000);
  }).then((project) => calibrationReport(project.calibration ?? []));
}

export async function getCalibration(projectId: string) {
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  return calibrationReport(project.calibration ?? []);
}
