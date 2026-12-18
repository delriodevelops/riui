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

  return (
    <>
      <Topbar title="Flujo" />
      <div className="page">
        <div className="page__inner">
          <div className="page__head">
            <div>
              <h2>{project.name}</h2>
              <p>
                Del guion al montaje en siete pasos. Cada plano parte de un fotograma aprobado, así el espacio, la escala y los objetos no cambian entre planos.
              </p>
            </div>
            {next && (
              <Link className="btn btn--primary btn--lg" href={`/p/${project.id}/${next.section}`}>
                Siguiente: {next.title} <Icon name="chevron" />
              </Link>
            )}
          </div>

          <div className="steps">
            {steps.map((s, i) => (
              <div key={s.key} className={`step${s.done ? " is-done" : ""}${s === next ? " is-next" : ""}`}>
                <span className="step__n">{s.done ? <Icon name="check" size={14} /> : i + 1}</span>
                <div>
                  <b>{s.title}</b>
                  <p>{s.why}</p>
                  {s.progress && s.progress[1] > 0 && (
                    <div className="row" style={{ marginTop: 6 }}>
                      <div className="progress" style={{ flex: 1, marginTop: 0 }}>
                        <i style={{ width: `${(100 * s.progress[0]) / s.progress[1]}%` }} />
                      </div>
                      <span className="hint mono">
                        {s.progress[0]}/{s.progress[1]}
                      </span>
                    </div>
                  )}
                </div>
                <div className="row">
                  <button className="btn btn--ghost btn--sm" onClick={() => a.ask(ASK[s.key])} title="Pedir ayuda al asistente con este paso">
                    <Icon name="sparkle" size={13} /> Ayuda
                  </button>
                  <Link className="btn btn--sm" href={`/p/${project.id}/${s.section}`}>
                    Abrir
                  </Link>
                </div>
              </div>
            ))}
          </div>

          <div className="card" style={{ marginTop: 28 }}>
            <div className="card__head">
              <h3>Acciones en lote</h3>
              <span className="spacer" />
              <span className="hint">Nada se genera sin tu confirmación.</span>
            </div>
            <div className="card__body grid2">
              <div className="stack-s">
                <b>Fotogramas pendientes</b>
                <span className="muted" style={{ fontSize: "var(--fs-s)" }}>
                  {noFrame.length} plano{noFrame.length === 1 ? "" : "s"} sin fotograma · {im?.label}
                </span>
                <div>
                  <button className="btn" disabled={!noFrame.length} onClick={() => setConfirm("frames")}>
                    <Icon name="image" /> Generar {noFrame.length} {noFrame.length > 0 && <span className="cost">{money(frameCost)}</span>}
                  </button>
                </div>
              </div>
              <div className="stack-s">
                <b>Animar fotogramas aprobados</b>
                <span className="muted" style={{ fontSize: "var(--fs-s)" }}>
                  {toFilm.length} aprobado{toFilm.length === 1 ? "" : "s"} sin vídeo · {vm?.label}
                  {project.settings.draft ? " · borrador" : ""}
                </span>
                <div>
                  <button className="btn" disabled={!toFilm.length} onClick={() => setConfirm("videos")}>
                    <Icon name="video" /> Animar {toFilm.length} {toFilm.length > 0 && <span className="cost">{money(videoCost)}</span>}
                  </button>
                </div>
              </div>
            </div>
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
