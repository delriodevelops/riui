"use client";
import { NativeDisclosure as FoldPanel } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import Link from "next/link";
import type { ShotQuote } from "@/lib/generation/service";
import { useState } from "react";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { intakeQuestionPrefix, pendingIntake } from "@/lib/domain/intake-questions";
import { ProjectStrip } from "@/components/project-strip";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Modal, TechFacts, Thumb } from "@/components/ui";
import { api, money, uploadFile } from "@/components/api";
import type { CompletePreview } from "@/lib/intake/complete-project";
import { useToast } from "@/components/toast";
import { Dropzone, IntakeCard, stageText, useIntake } from "@/components/intake";
import { TODO_GROUPS, todos, type Todo, type TodoGroup } from "@/lib/domain/todo";
import { pipeline } from "@/components/pipeline";
import { BudgetCard, useEstimate } from "@/components/budget-card";
import { buildContext, recommendShotImage } from "@/lib/prompting";
import { estimateImageCost, estimateVideoCost, imageModel, videoModel } from "@/lib/providers/catalog";

interface ProjectAuditView {
  status: "ok" | "review" | "blocked";
  counts: { errors: number; warnings: number; info: number; pending?: number };
  checked: Record<string, number>;
  items: {
    id: string; area: string; severity: "error" | "warning" | "info"; title: string; detail: string;
    pending?: boolean;
    fix?: { type: string; label: string }; target?: { section: string; assetId?: string; shotId?: string };
  }[];
  auditedAt: string;
}

interface AuditFixResult {
  applied: { id: string; title: string; label: string }[];
  skipped: { id: string; title: string; reason: string }[];
  audit: ProjectAuditView;
}

const AUDIT_STATUS = {
  ok: { label: "Sin fallos", cls: "badge--ok" },
  review: { label: "Revisar", cls: "badge--warn" },
  blocked: { label: "Con bloqueos", cls: "badge--err" },
};

type AuditFilter = "problems" | "fixable" | "pending" | "continuity";
const AUDIT_AREAS = [
  ["guion", "Guion"], ["biblia", "Biblia"], ["assets", "Assets"],
  ["planos", "Planos"], ["continuidad", "Continuidad"], ["prompt", "Prompt"],
] as const;


const ASK: Record<string, string> = {
  script: "Ayúdame a escribir o pulir el guion para 4–6 planos.",
  bible: "Escribe la biblia visual: luz, look, mapa del lugar con distancias fijas, reglas y lo que nunca debe pasar.",
  assets: "Analiza el guion y crea los personajes, el lugar y los objetos con sus descripciones y medidas.",
  refs: "¿Qué referencias faltan y en qué orden las genero?",
  shots: "Propón entre 4 y 6 planos con acción visible, cámara, lente y estado de cada objeto.",
  frames: "Revisa los planos antes de generar fotogramas: continuidad, posiciones y estados.",
  videos: "¿Qué modelo de vídeo conviene para cada plano y por qué?",
};

/** Workflow overview: where the project stands, what comes next, and batch actions with their cost. */
export default function FlowPage() {
  const ctx = useProject();
  const { project } = ctx;
  const report = pendingIntake(project.lastIntake, project.assistantActions);
  const a = useAssistant();
  const steps = pipeline(ctx);
  const next = steps.find((s) => !s.done);
  const [confirm, setConfirm] = useState<null | "frames" | "videos">(null);
  const [quotes, setQuotes] = useState<ShotQuote[]>([]);
  const [quoteErrors, setQuoteErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [buildOpen, setBuildOpen] = useState(false);
  const [buildPreview, setBuildPreview] = useState<CompletePreview | null>(null);
  const [buildError, setBuildError] = useState("");
  const [buildBusy, setBuildBusy] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditBusy, setAuditBusy] = useState(false);
  const [audit, setAudit] = useState<ProjectAuditView | null>(null);
  const [auditError, setAuditError] = useState("");
  const [selectedFixes, setSelectedFixes] = useState<Set<string>>(new Set());
  const [auditFilter, setAuditFilter] = useState<AuditFilter>("problems");
  const [fixBusy, setFixBusy] = useState(false);
  const [fixResult, setFixResult] = useState<Pick<AuditFixResult, "applied" | "skipped"> | null>(null);
  const toast = useToast();
  const intake = useIntake();
  const pending = todos(project, ctx.assetMap);
  const estimate = useEstimate(project.id, project.updatedAt);
  const hrefOf = (t: Todo) => `/p/${project.id}/${t.section}${t.assetId ? `?asset=${t.assetId}` : t.shotId ? `?shot=${t.shotId}` : t.id === "resources" ? "?tab=galeria" : ""}`;
  const drop = async (files: File[]) => {
    try {
      const { report, skipped } = await intake.run(project.id, files, "", { provider: a.provider || undefined });
      if (skipped.length) toast(`No pude leer: ${skipped.join(", ")}`, "err");
      if (report) await ctx.reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };

  const loadBuildPreview = async () => {
    setBuildBusy(true);
    setBuildError("");
    try {
      const preview = await api<CompletePreview>(`/api/projects/${project.id}/complete`, { body: { provider: a.provider || undefined } });
      setBuildPreview(preview);
    } catch (e) {
      setBuildPreview(null);
      setBuildError((e as Error).message);
    } finally {
      setBuildBusy(false);
    }
  };
  const openBuild = () => {
    setBuildOpen(true);
    setBuildPreview(null);
    setBuildError("");
    void loadBuildPreview();
  };
  const uploadBuildSource = async (files: File[]) => {
    setBuildBusy(true);
    setBuildError("");
    try {
      for (const file of files) {
        const media = await uploadFile(file);
        await api(`/api/projects/${project.id}/resources`, { body: { mediaId: media.id, name: file.name.replace(/\.[^.]+$/, ""), file: file.name } });
      }
      await ctx.reload();
      setBuildBusy(false);
      await loadBuildPreview();
    } catch (e) {
      setBuildError((e as Error).message);
      setBuildBusy(false);
    }
  };
  const applyBuild = async () => {
    if (!buildPreview) return;
    setBuildBusy(true);
    setBuildError("");
    try {
      await api(`/api/projects/${project.id}/complete`, {
        body: { apply: true, previewId: buildPreview.previewId, replaceGenerated: buildPreview.generatedShots > 0 },
      });
      await ctx.reload();
      setBuildOpen(false);
      setBuildPreview(null);
      toast("Storyboard guardado", "ok");
    } catch (e) {
      setBuildPreview(null);
      setBuildError((e as Error).message);
    } finally {
      setBuildBusy(false);
    }
  };
  const openAudit = async () => {
    setAuditOpen(true);
    setAuditBusy(true);
    setAuditError("");
    setFixResult(null);
    setAuditFilter("problems");
    try {
      const result = await api<ProjectAuditView>(`/api/projects/${project.id}/audit`, { body: {} });
      setAudit(result);
      setSelectedFixes(new Set());
    } catch (e) {
      setAuditError((e as Error).message);
    } finally {
      setAuditBusy(false);
    }
  };
  const toggleFix = (id: string) => {
    setSelectedFixes((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const runAuditFixes = async () => {
    if (!audit) return;
    const chosen = selectedFixes.size ? [...selectedFixes] : visibleFixes.map(item => item.id);
    if (!chosen.length) return;
    setFixBusy(true);
    setAuditError("");
    try {
      const result = await api<AuditFixResult>(`/api/projects/${project.id}/audit/fix`, {
        body: { itemIds: chosen, provider: a.provider || undefined, cascade: false },
      });
      setAudit(result.audit);
      setSelectedFixes(new Set());
      setFixResult({ applied: result.applied, skipped: result.skipped });
      if (result.skipped.length) setAuditFilter("problems");
      await ctx.reload();
      if (result.applied.length) toast(`Se arreglaron ${result.applied.length} fallo${result.applied.length === 1 ? "" : "s"}`, "ok");
      else toast(result.skipped[0]?.reason ?? "No se pudo aplicar ningún arreglo", "info");
    } catch (e) {
      setAuditError((e as Error).message);
    } finally {
      setFixBusy(false);
    }
  };
  const auditHref = (item: ProjectAuditView["items"][number]) => {
    if (!item.target) return undefined;
    const params = item.target.assetId ? `?asset=${encodeURIComponent(item.target.assetId)}` : item.target.shotId ? `?shot=${encodeURIComponent(item.target.shotId)}` : "";
    return `/p/${project.id}/${item.target.section}${params}`;
  };
  const askAboutAudit = (item: ProjectAuditView["items"][number]) => {
    setAuditOpen(false);
    a.ask(
      `Arregla este problema de la auditoría del proyecto «${project.name}»: «${item.title}». ${item.detail} ` +
        "Aplica el arreglo en los datos del proyecto (nunca en un prompt pegado a mano) y vuelve a compilar para comprobar que desaparece.",
    );
  };

  const im = imageModel(project.settings.imageModel);
  const vm = videoModel(project.settings.videoModel);
  const noFrame = project.shots.filter((s) => !s.keyframe || s.keyframe.status === "failed");
  const toFilm = project.shots.filter((s) => s.approved && s.keyframe?.mediaId && (!s.video || s.video.status === "failed"));
  const framePrices = noFrame.map((shot) => estimateImageCost(recommendShotImage(buildContext(project, ctx.assetMap, shot), "keyframe").model));
  const frameCost = framePrices.some((price) => price === null) ? null : framePrices.reduce<number>((total, price) => total + (price ?? 0), 0);
  const videoCost = vm ? toFilm.reduce<number | null>((sum, s) => (sum === null || estimateVideoCost(vm, s.duration) === null ? null : sum + (estimateVideoCost(vm, s.duration) ?? 0)), 0) : null;

  const prepareBatch = async (target: "frames" | "videos") => {
    setQuotes([]);
    setQuoteErrors([]);
    setConfirm(target);
    setBusy(true);
    try {
      const list = target === "frames" ? noFrame : toFilm;
      const results = await Promise.all(list.map(async (shot) => {
        try {
          return { quote: await ctx.quoteShot(shot.id, target === "frames" ? "keyframe" : "video") };
        } catch (e) {
          return { error: shot.title + " · " + (e as Error).message };
        }
      }));
      setQuotes(results.flatMap((result) => result.quote ? [result.quote] : []));
      setQuoteErrors(results.flatMap((result) => result.error ? [result.error] : []));
    } finally {
      setBusy(false);
    }
  };
  const runBatch = async () => {
    setBusy(true);
    try {
      for (const quote of quotes) if (!await ctx.generateShot(quote)) break;
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const batchCost = quotes.some((quote) => quote.cost === null) ? null : quotes.reduce((total, quote) => total + (quote.cost ?? 0), 0);
  const batchProvider = (confirm === "frames" ? im : vm)?.provider;
  const left = estimate.data?.balances.find((b) => b.provider === batchProvider && b.unit === "usd");
  const overBudget = batchCost && left?.remaining != null && batchCost > left.remaining ? left : null;

  const batch = next?.key === "frames" && noFrame.length ? "frames" : next?.key === "videos" && toFilm.length ? "videos" : null;

  const unresolved = new Map(fixResult?.skipped.map(entry => [entry.id, entry.reason]));
  const auditItems = (audit?.items ?? []).map(item => unresolved.has(item.id)
    ? { ...item, fix: undefined, detail: unresolved.get(item.id)! }
    : item);
  const auditProblems = auditItems.filter((item) => !item.pending);
  const auditPending = auditItems.filter((item) => item.pending);
  const auditFixable = auditItems.filter((item) => item.fix);
  const continuityIssues = auditItems.filter(item => item.area === "continuidad");
  const auditShown = { fixable: auditFixable, pending: auditPending, problems: auditProblems, continuity: continuityIssues }[auditFilter];
  const visibleFixes = auditShown.filter(item => item.fix);
  const auditGroups = AUDIT_AREAS
    .map(([area, label]) => ({ area, label, items: auditShown.filter((item) => item.area === area) }))
    .filter((group) => group.items.length > 0);
  const auditFilters: { id: AuditFilter; label: string; count: number }[] = [
    { id: "problems", label: "Por revisar", count: auditProblems.length },
    { id: "continuity", label: "Continuidad", count: continuityIssues.length },
    { id: "fixable", label: "Arreglables", count: auditFixable.length },
    { id: "pending", label: "Pendiente", count: auditPending.length },
  ];
  return (
    <>
      <Topbar title="Inicio" />
      <div className="page">
        <div className="page__inner project-home">
          <div className="page__head">
            <div>
              <h2>{project.name}</h2>
              <p>{project.bible.logline || "Del guion a la secuencia con referencias y fotogramas opcionales."}</p>
            </div>
          </div>

          {next ? (
            <div className="next-card">
              <div className="next-card__body">
                <span>Siguiente paso · {steps.indexOf(next) + 1} de {steps.length}</span>
                <b>{next.title}</b>
                <p>{next.why}</p>
              </div>
              <div className="stack-s" style={{ justifyItems: "end" }}>
                {batch ? (
                  <Button variant="primary" size="lg" onClick={() => prepareBatch(batch)}>
                    {batch === "frames" ? `Generar ${noFrame.length} fotogramas` : `Animar ${toFilm.length} planos`}
                    <span className="cost">{money(batch === "frames" ? frameCost : videoCost)}</span>
                  </Button>
                ) : (
                  <Link className="btn btn--primary btn--lg" href={`/p/${project.id}/${next.section}`}>
                    Continuar <Icon name="chevron" />
                  </Link>
                )}
                <Button variant="ghost" size="sm" onClick={() => a.ask(ASK[next.key])}>
                  <Icon name="sparkle" size={13} /> Pedir ayuda
                </Button>
              </div>
            </div>
          ) : (
            <div className="next-card">
              <div className="next-card__body">
                <span>Todo listo</span>
                <b>Revisa el montaje</b>
                <p>Todos los planos tienen su vídeo.</p>
              </div>
              <Link className="btn btn--primary btn--lg" href={`/p/${project.id}/montaje`}>
                Ver montaje <Icon name="chevron" />
              </Link>
            </div>
          )}

          <div className="project-tools" role="group" aria-label="Storyboard">
              <Button variant="ghost" size="sm" onClick={openBuild}>
                <Icon name="wand" size={13} /> Preparar storyboard
              </Button>
              <Button variant="ghost" size="sm" onClick={openAudit}>
                <Icon name="shield" size={13} /> Revisar proyecto
              </Button>
              {project.shots[0] && (
                <Link className="btn btn--ghost btn--sm" href={`/estudio?project=${project.id}&shot=${project.shots[0].id}`} target="_blank" rel="noreferrer">
                  <Icon name="cube" size={13} /> Dirigir en 3D
                </Link>
              )}
          </div>

          <ProjectStrip />
          <BudgetCard data={estimate.data} error={estimate.error} onRetry={estimate.reload} />

          {report && (
            <IntakeCard
              report={report}
              answered={(project.lastIntake?.questions.length ?? 0) - report.questions.length}
              onAsk={(q) => a.ask(`${intakeQuestionPrefix(q)} `)}
              onDismiss={async () => {
                try {
                  await api(`/api/projects/${project.id}/intake`, { method: "DELETE" });
                  await ctx.reload();
                } catch (e) {
                  toast((e as Error).message, "err");
                }
              }}
            />
          )}

          <section className="todo" aria-label="Tareas pendientes">
            <div className="group-head">
              <h3>Tareas pendientes</h3>
              <span className="faint mono">{pending.length}</span>
            </div>
            {pending.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>Nada pendiente. Revisa el montaje o añade más material.</p>
            ) : (
              (Object.keys(TODO_GROUPS) as TodoGroup[])
                .filter((g) => pending.some((t) => t.group === g))
                .map((g) => (
                  <div key={g} className="todo__group">
                    <span className="label">{TODO_GROUPS[g]}</span>
                    {pending
                      .filter((t) => t.group === g)
                      .map((t) => (
                        <div key={t.id} className="todo__item">
                          <span className="todo__thumb">
                            <Thumb id={t.mediaId} fallback={<span className="dot" />} />
                          </span>
                          <Link href={hrefOf(t)} className="todo__text">
                            <b>{t.title}</b>
                            <span>{t.why}</span>
                          </Link>
                          {t.ask && (
                            <Button variant="ghost" size="sm" onClick={() => a.ask(t.ask!)} title="Pedírselo al asistente">
                              <Icon name="sparkle" size={13} /> Asistente
                            </Button>
                          )}
                        </div>
                      ))}
                  </div>
                ))
            )}
          </section>

          <Dropzone onFiles={drop} compact disabled={!!intake.stage}>
            {intake.stage ? (
              <>
                <b className="row"><span className="spinner" /> {stageText(intake.stage)}</b>
                <span>Puede tardar unos segundos.</span>
              </>
            ) : (
              <>
                <b>Añadir material</b>
                <span>Suelta fotos, voces, vídeos o notas: la IA los coloca en su sitio.</span>
              </>
            )}
          </Dropzone>
        </div>
      </div>

      <Modal
        open={buildOpen}
        className="modal--wide modal--tall"
        title="Preparar storyboard"
        onClose={() => !buildBusy && setBuildOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setBuildOpen(false)} disabled={buildBusy}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={applyBuild} disabled={buildBusy || !buildPreview}>
              {buildBusy ? <span className="spinner" /> : <Icon name="wand" size={14} />}
              {buildPreview?.shots.replaces ? "Reemplazar storyboard" : "Guardar storyboard"}
            </Button>
          </>
        }
      >
        <div className="stack-s">
          {buildError && (
            <div className="issue" role="alert">
              <span className="dot dot--warn" />
              <div>{buildError}</div>
            </div>
          )}
          {buildBusy && !buildPreview && (
            <p className="row muted" style={{ margin: 0 }}><span className="spinner" /> Leyendo el documento y preparando el proyecto…</p>
          )}
          {!buildPreview && !buildBusy && (
            <div className="stack-s">
              {buildError && <Button variant="ghost" onClick={loadBuildPreview}>Volver a analizar</Button>}
              <Dropzone onFiles={uploadBuildSource} disabled={buildBusy}>
                <b>Sube un guion</b>
                <span>PDF, Word o texto</span>
              </Dropzone>
            </div>
          )}
          {buildPreview && (
            <>
              <div className="build-source">
                <span className="build-source__icon"><Icon name="script" size={16} /></span>
                <div className="build-source__body">
                  <b>{buildPreview.source.name}</b>
                  <span className="hint">
                    {buildPreview.source.chars.toLocaleString("es")} caracteres · {buildPreview.llmUsed ? "modelo de lenguaje + extractor" : "extractor local"}
                  </span>
                </div>
              </div>
              <p style={{ margin: 0 }}><b>{buildPreview.shots.count} planos</b> · {buildPreview.assets.create.length} recursos nuevos</p>
              {buildPreview.note && <p className="hint" style={{ margin: 0 }}>{buildPreview.note}</p>}
              <FoldPanel title="Detalles del análisis">
              <p>{buildPreview.summary}</p>
              <TechFacts rows={[
                { label: "Guion", value: `${buildPreview.script.replaces ? "Se reemplaza" : "Sin cambios"} · ${buildPreview.script.nextChars.toLocaleString("es")} car.` },
                { label: "Biblia", value: `Look, luz y mapa · ${buildPreview.bible.rules} reglas · ${buildPreview.bible.forbidden} prohibiciones` },
                { label: "Assets", value: `${buildPreview.assets.create.length} nuevos · ${buildPreview.assets.update.length} existentes` },
                { label: "Planos", value: `${buildPreview.shots.count} con assets enlazados${buildPreview.shots.replaces ? ` · reemplazan a los ${buildPreview.shots.currentCount} actuales` : ""}` },
              ]} />
              {buildPreview.assets.create.length > 0 && (
                <p className="hint" style={{ margin: 0 }}>
                  Nuevos: {buildPreview.assets.create.map((asset) => `${asset.name} (${asset.kind})`).join(", ")}.
                </p>
              )}
              </FoldPanel>
              <div className="build-shots">
                {buildPreview.shots.rows.map((row, index) => (
                  <div key={index} className="build-shot">
                    <span className="build-shot__n mono">{String(index + 1).padStart(2, "0")}</span>
                    <b>{row.title}</b>
                    <span className="hint mono">{row.size}</span>
                    <span className="build-shot__assets">
                      {row.assets.length ? row.assets.join(", ") : "Sin assets"}
                    </span>
                  </div>
                ))}
              </div>
              {buildPreview.warnings.length > 0 && (
                <div className="issues">
                  {buildPreview.warnings.map((warning, index) => (
                    <div key={index} className="issue">
                      <span className="dot dot--warn" />
                      <div>{warning}</div>
                    </div>
                  ))}
                </div>
              )}
              {buildPreview.source.chars === 0 && (
                <Dropzone onFiles={uploadBuildSource} compact>
                  <b>El documento no tiene texto legible</b>
                  <span>Sube otro PDF o un guion con texto.</span>
                </Dropzone>
              )}
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={auditOpen}
        className="modal--wide modal--tall"
        title="Auditoría del proyecto"
        onClose={() => !auditBusy && !fixBusy && setAuditOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={openAudit} disabled={auditBusy || fixBusy}>
              {auditBusy ? <span className="spinner" /> : <Icon name="refresh" size={13} />} Volver a auditar
            </Button>
            <span className="spacer" />
            <Button variant="default" onClick={() => setAuditOpen(false)} disabled={auditBusy || fixBusy}>
              Cerrar
            </Button>
            <Button variant="primary" onClick={runAuditFixes} disabled={auditBusy || fixBusy || !visibleFixes.length}>
              {fixBusy ? <span className="spinner" /> : <Icon name="check" size={13} />}
              {selectedFixes.size ? `Arreglar selección (${selectedFixes.size})` : `Arreglar visibles (${visibleFixes.length})`}
            </Button>
          </>
        }
      >
        <div className="stack-s">
          {auditError && (
            <div className="issue" role="alert">
              <span className="dot dot--warn" />
              <div>{auditError}</div>
            </div>
          )}
          {fixBusy && (
            <div className="issue" role="status" aria-live="polite">
              <span className="spinner" style={{ marginTop: 2 }} />
              <div>
                Aplicando arreglos…
                {auditFixable.some((item) => item.fix?.type === "translate-content") && " Si hay que traducir texto con el modelo de lenguaje puede tardar unos segundos."}
              </div>
            </div>
          )}
          {fixResult && !fixBusy && (
            <div className="issue" role="status" aria-live="polite">
              <span className={`dot ${fixResult.skipped.length ? "dot--warn" : "dot--ok"}`} />
              <div>
                <b style={{ fontWeight: 500, color: "var(--text)" }}>
                  {fixResult.applied.length
                    ? `${fixResult.applied.length} arreglo${fixResult.applied.length === 1 ? "" : "s"} aplicado${fixResult.applied.length === 1 ? "" : "s"}.`
                    : "No se pudo aplicar ningún arreglo."}
                </b>
                {fixResult.applied.length > 0 && (
                  <FoldPanel title="Ver arreglos verificados">
                    <ul>{fixResult.applied.map(entry => <li key={entry.id}>{entry.title} · {entry.label}</li>)}</ul>
                  </FoldPanel>
                )}
                {fixResult.skipped.length > 0 && (
                  <FoldPanel defaultOpen title={`Requieren revisión (${fixResult.skipped.length})`}>
                  <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                    {fixResult.skipped.map((entry, index) => (
                      <li key={index}>{entry.title}: {entry.reason}</li>
                    ))}
                  </ul></FoldPanel>
                )}
              </div>
            </div>
          )}
          {auditBusy && !audit && (
            <p className="row muted" style={{ margin: 0 }}><span className="spinner" /> Auditando guion, biblia, assets, planos, vínculos y prompts…</p>
          )}
          {audit && (
            <>
              <div className="audit-head">
                <span className={`badge ${AUDIT_STATUS[audit.status].cls}`}>{AUDIT_STATUS[audit.status].label}</span>
                <span className="hint">{audit.checked.blockingIssues === 1 ? "1 bloqueo de generación" : `${audit.checked.blockingIssues || 0} bloqueos de generación`} · {auditPending.length} tareas de producción</span>
                <span className="spacer" />
                <span className="hint mono">{new Date(audit.auditedAt).toLocaleTimeString("es")}</span>
              </div>
              <div className="audit-toolbar">
                <div className="seg" role="group" aria-label="Filtrar hallazgos">
                  {auditFilters.map((filter) => (
                    <Button variant="custom" key={filter.id} disabled={fixBusy} aria-pressed={auditFilter === filter.id} onClick={() => {
                      if (filter.id !== auditFilter) setSelectedFixes(new Set());
                      setAuditFilter(filter.id);
                    }}>
                      {filter.label} <span className="mono">{filter.count}</span>
                    </Button>
                  ))}
                </div>
              </div>
              {auditProblems.length === 0 && auditFilter === "problems" ? (
                <div className="empty empty--compact">
                  <Icon name="check" size={20} />
                  <b>Sin fallos detectados</b>
                  <span>{auditPending.length ? `Quedan ${auditPending.length} tareas normales de producción en la pestaña Pendiente.` : "No se encontraron problemas en guion, biblia, assets, planos ni prompts."}</span>
                </div>
              ) : auditShown.length === 0 ? (
                <div className="empty empty--compact">
                  <Icon name="inbox" size={20} />
                  <b>No hay nada en este filtro</b>
                  <span>Cambia de pestaña para ver el resto.</span>
                </div>
              ) : (
                <>
                  {auditGroups.length === 0 ? (
                    <div className="empty empty--compact">
                      <Icon name="inbox" size={20} />
                      <b>No hay hallazgos en este filtro</b>
                      <span>Cambia el filtro para ver el resto.</span>
                    </div>
                  ) : (
                    <div className="audit-list">
                      {auditGroups.map((group) => (
                        <section key={group.area} className="audit-group">
                          <header className="audit-group__head">
                            <span>{group.label}</span>
                            <span className="mono faint">{group.items.length}</span>
                          </header>
                          {group.items.map((item) => (
                            <div key={item.id} className={`audit-row${selectedFixes.has(item.id) ? " is-selected" : ""}`}>
                              {item.fix ? (
                                <InputControl
                                  type="checkbox"
                                  checked={selectedFixes.has(item.id)}
                                  onChange={() => toggleFix(item.id)}
                                  aria-label={`Seleccionar arreglo: ${item.title}`}
                                  disabled={fixBusy}
                                />
                              ) : (
                                <span className={`dot ${item.pending ? "" : item.severity === "error" ? "dot--err" : item.severity === "warning" ? "dot--warn" : "dot--ok"}`} />
                              )}
                              <div className="audit-row__body">
                                <span className="audit-row__title">{item.title}</span>
                                <p className="audit-row__detail">{item.detail}</p>
                                <div className="audit-row__foot">
                                  {item.fix ? (
                                    <span>Arreglo: {item.fix.label}</span>
                                  ) : (
                                    <>
                                      <span>{item.pending ? "Tarea pendiente de producción" : "Requiere generar o revisar"}</span>
                                      {item.target && (
                                        <Link className="help-link" href={auditHref(item) ?? "#"} onClick={() => setAuditOpen(false)}>
                                          {item.pending ? "Ir →" : "Ir a resolverlo →"}
                                        </Link>
                                      )}
                                      {!item.pending && (
                                        <Button variant="ghost" size="sm" onClick={() => askAboutAudit(item)}>
                                          <Icon name="sparkle" size={13} /> Pedir al asistente
                                        </Button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </section>
                      ))}
                    </div>
                  )}
                </>
              )}
              <p className="hint" style={{ margin: 0 }}>
                Auditoría local y gratuita. Los arreglos solo cambian datos del proyecto; no generan imágenes ni vídeo.
              </p>
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={!!confirm}
        title={confirm === "frames" ? `Generar ${noFrame.length} fotogramas` : `Animar ${toFilm.length} planos`}
        onClose={() => !busy && setConfirm(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={runBatch} disabled={busy || !quotes.length}>
              {busy ? <span className="spinner" /> : null} Confirmar · {money(batchCost)}
            </Button>
          </>
        }
      >
        <p className="muted" style={{ margin: 0 }}>
          {busy ? "Preparando cotizaciones…" : quotes.length + " planos preparados para confirmar."}
        </p>
        {overBudget && (
          <div className="issue">
            <span className="dot dot--warn" />
            <div>
              Cuesta {money(batchCost)} y en {overBudget.label} quedan ~${overBudget.remaining}
              {overBudget.source === "manual" ? " según el saldo apuntado" : ""}. Lo que no quepa fallará con «sin saldo»: lanza menos planos o recarga.
            </div>
          </div>
        )}
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: "var(--fs-s)" }}>
          {quotes.map((quote) => (
            <li key={quote.shotId}>{quote.title} · {quote.modelLabel} · {money(quote.cost)}</li>
          ))}
          {quoteErrors.map((error) => <li key={error} className="muted">{error}</li>)}
        </ul>
      </Modal>
    </>
  );
}
