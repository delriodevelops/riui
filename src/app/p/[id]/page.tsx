"use client";
import Link from "next/link";
import type { ShotQuote } from "@/lib/generation/service";
import { useState } from "react";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Modal, Thumb } from "@/components/ui";
import { api, money } from "@/components/api";
import { useToast } from "@/components/toast";
import { Dropzone, IntakeCard, stageText, useIntake } from "@/components/intake";
import { TODO_GROUPS, todos, type Todo, type TodoGroup } from "@/lib/domain/todo";
import { pipeline } from "@/components/pipeline";
import { BudgetCard, useEstimate } from "@/components/budget-card";
import { buildContext, recommendShotImage } from "@/lib/prompting";
import { estimateImageCost, estimateVideoCost, imageModel, videoModel } from "@/lib/providers/catalog";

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
  const a = useAssistant();
  const steps = pipeline(ctx);
  const next = steps.find((s) => !s.done);
  const [confirm, setConfirm] = useState<null | "frames" | "videos">(null);
  const [quotes, setQuotes] = useState<ShotQuote[]>([]);
  const [quoteErrors, setQuoteErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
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
  return (
    <>
      <Topbar title="Inicio" />
      <div className="page">
        <div className="page__inner page__inner--narrow">
          <div className="page__head">
            <div>
              <h2>{project.name}</h2>
              <p>{project.bible.logline || "Del guion a planos coherentes, un fotograma aprobado por plano."}</p>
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
                  <button className="btn btn--primary btn--lg" onClick={() => prepareBatch(batch)}>
                    {batch === "frames" ? `Generar ${noFrame.length} fotogramas` : `Animar ${toFilm.length} planos`}
                    <span className="cost">{money(batch === "frames" ? frameCost : videoCost)}</span>
                  </button>
                ) : (
                  <Link className="btn btn--primary btn--lg" href={`/p/${project.id}/${next.section}`}>
                    Continuar <Icon name="chevron" />
                  </Link>
                )}
                <button className="btn btn--ghost btn--sm" onClick={() => a.ask(ASK[next.key])}>
                  <Icon name="sparkle" size={13} /> Pedir ayuda
                </button>
              </div>
            </div>
          ) : (
            <div className="next-card">
              <div className="next-card__body">
                <span>Todo listo</span>
                <b>El montaje te espera</b>
                <p>Todos los planos tienen su vídeo.</p>
              </div>
              <Link className="btn btn--primary btn--lg" href={`/p/${project.id}/montaje`}>
                Ver montaje <Icon name="chevron" />
              </Link>
            </div>
          )}

          <BudgetCard data={estimate.data} error={estimate.error} />

          {project.lastIntake && (
            <IntakeCard
              report={project.lastIntake}
              onAsk={(q) => a.ask(`Sobre «${q}»: `)}
              onDismiss={async () => {
                await api(`/api/projects/${project.id}/intake`, { method: "DELETE" });
                await ctx.reload();
              }}
            />
          )}

          <section className="todo" aria-label="Lo que falta">
            <div className="group-head">
              <h3>Lo que falta</h3>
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
                            <button className="btn btn--ghost btn--sm" onClick={() => a.ask(t.ask!)} title="Pedírselo al asistente">
                              <Icon name="sparkle" size={13} /> Asistente
                            </button>
                          )}
                          <Link href={hrefOf(t)} className="btn btn--sm" aria-label={`Ir: ${t.title}`}>
                            Ir <Icon name="chevron" size={13} />
                          </Link>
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
        open={!!confirm}
        title={confirm === "frames" ? `Generar ${noFrame.length} fotogramas` : `Animar ${toFilm.length} planos`}
        onClose={() => !busy && setConfirm(null)}
        footer={
          <>
            <button className="btn btn--ghost" onClick={() => setConfirm(null)} disabled={busy}>
              Cancelar
            </button>
            <button className="btn btn--primary" onClick={runBatch} disabled={busy || !quotes.length}>
              {busy ? <span className="spinner" /> : null} Confirmar · {money(batchCost)}
            </button>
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
