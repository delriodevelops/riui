"use client";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import type { Shot, TemporalFact } from "@/lib/domain/types";
import { api, mediaUrl } from "./api";
import { useProject } from "./project-context";
import { NativeDisclosure } from "./ui";

const LABEL: Record<TemporalFact, string> = {
  duration: "Duración", cuts: "Cortes", audio: "Audio", dialogue: "Diálogo", motion: "Movimiento",
};
const STATUS = { pass: "Correcto", fail: "Discrepancia", unknown: "Revisar", "not-visible": "No aplica" };

/** Local ffmpeg temporal checks: duration, cuts, audio and sampled frames. */
export function TemporalAuditPanel({ shot, generationId }: { shot: Shot; generationId: string }) {
  const { project, reload } = useProject();
  const audit = shot.temporalAudits?.[generationId];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true); setError("");
    try {
      await api(`/api/projects/${project.id}/shots/${shot.id}/temporal`, { body: { generationId } });
      await reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const transitions = async () => {
    setBusy(true); setError("");
    try { await api(`/api/projects/${project.id}/temporal`, { body: {} }); await reload(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const currentTransition = project.temporalTransitions?.find((entry) => entry.toShotId === shot.id);
  return <NativeDisclosure title="QC temporal del clip" peek={audit ? `${Object.values(audit.checks).filter((c) => c?.status === "fail").length} fallos · ${audit.samples.length} muestras` : "Duración, cortes, audio y movimiento"}>
    <div className="stack-s">
      {error && <p role="alert" className="hint">{error}</p>}
      {audit && <div className="stack-s">
        <span className="hint mono">{audit.durationS.toFixed(2)} s · esperado {audit.expectedDurationS.toFixed(2)} s{audit.detectedCutsS.length ? ` · cortes ${audit.detectedCutsS.map((v) => v.toFixed(2)).join(", ")} s` : ""}</span>
        {(["duration", "cuts", "audio", "dialogue", "motion"] as TemporalFact[]).map((fact) => {
          const check = audit.checks[fact];
          return check && <p key={fact} className="hint"><b>{LABEL[fact]} · {STATUS[check.status]}</b> · {check.evidence}</p>;
        })}
        <div className="row">
          {audit.samples.map((sample) => sample.mediaId && <a key={sample.atS} href={mediaUrl(sample.mediaId)} target="_blank" rel="noreferrer">
            <img src={mediaUrl(sample.mediaId)} alt={`Muestra a ${sample.atS} s`} style={{ width: 72, borderRadius: 6, border: "1px solid var(--border)" }} />
          </a>)}
        </div>
      </div>}
      {currentTransition && <p className="hint"><b>Transición desde el plano anterior</b> · Δluma {currentTransition.lumaDiff} · Δcolor {currentTransition.rgbDiff.toFixed(1)}. {currentTransition.issues.join(" ")}</p>}
      <div className="row">
        <Button variant="default" size="sm" disabled={busy} onClick={run}>{busy ? "Analizando…" : audit ? "Repetir análisis local" : "Analizar clip localmente"}</Button>
        <Button variant="default" size="sm" disabled={busy} onClick={transitions}>Comparar transiciones</Button>
      </div>
      <span className="hint">Gratis y local con ffmpeg. Mide duración, cortes, audio y fotogramas; no sustituye la revisión humana de actuación ni lipsync.</span>
    </div>
  </NativeDisclosure>;
}
