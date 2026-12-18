"use client";
import Link from "next/link";
import { useState } from "react";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/ui";
import { money } from "@/components/api";
import { pipeline } from "@/components/pipeline";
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
  const [busy, setBusy] = useState(false);

  const im = imageModel(project.settings.imageModel);
  const vm = videoModel(project.settings.videoModel);
  const noFrame = project.shots.filter((s) => !s.keyframe || s.keyframe.status === "failed");
  const toFilm = project.shots.filter((s) => s.approved && s.keyframe?.mediaId && (!s.video || s.video.status === "failed"));
  const frameCost = im ? (estimateImageCost(im) === null ? null : (estimateImageCost(im) ?? 0) * noFrame.length) : null;
  const videoCost = vm ? toFilm.reduce<number | null>((sum, s) => (sum === null || estimateVideoCost(vm, s.duration) === null ? null : sum + (estimateVideoCost(vm, s.duration) ?? 0)), 0) : null;

  const runBatch = async () => {
    setBusy(true);
    const list = confirm === "frames" ? noFrame : toFilm;
    for (const s of list) await ctx.generateShot(s.id, confirm === "frames" ? "keyframe" : "video");
    setBusy(false);
    setConfirm(null);
  };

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
                  <button className="btn btn--primary btn--lg" onClick={() => setConfirm(batch)}>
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

          <div className="checklist">
            {steps.map((s) => (
              <Link key={s.key} href={`/p/${project.id}/${s.section}`} className={`check${s.done ? " is-done" : ""}`}>
                <span className="check__mark">{s.done && <Icon name="check" size={12} />}</span>
                <b>{s.title}</b>
                {s.progress && s.progress[1] > 0 && (
                  <em>
                    {s.progress[0]}/{s.progress[1]}
                  </em>
                )}
              </Link>
            ))}
          </div>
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
            <button className="btn btn--primary" onClick={runBatch} disabled={busy}>
              {busy ? <span className="spinner" /> : null} Confirmar · {money(confirm === "frames" ? frameCost : videoCost)}
            </button>
          </>
        }
      >
        <p className="muted" style={{ margin: 0 }}>
          Se lanzarán con <b>{confirm === "frames" ? im?.label : vm?.label}</b>. Los prompts se compilan con las skills y la biblia; los planos con errores del linter se saltan y te avisaré.
        </p>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: "var(--fs-s)" }}>
          {(confirm === "frames" ? noFrame : toFilm).map((s) => (
            <li key={s.id}>
              {s.title} <span className="faint mono">{s.duration}s</span>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
