"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useState } from "react";
import { REVIEW_FACTS, type Shot, type ShotRepair } from "@/lib/domain/types";
import type { quoteVisualAudit } from "@/lib/generation/visual-audit";
import { useProject } from "./project-context";
import { api, mediaUrl } from "./api";
import { Field, NativeDisclosure } from "./ui";

const FACT = {
  identity: "Identidad", wardrobe: "Vestuario", place: "Lugar", light: "Luz",
  props: "Objetos", position: "Posiciones", composition: "Encuadre",
};
const STATUS = { pass: "Correcto", fail: "Discrepancia", unknown: "Indeterminado", "not-visible": "Fuera de cuadro" };

export function VisualAuditPanel({ shot, generationId, onRepair }: { shot: Shot; generationId: string; onRepair: (repair: ShotRepair) => void }) {
  const { project, reload } = useProject();
  const result = shot.visualAudits?.[generationId];
  const manual = shot.reviews?.[generationId];
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof quoteVisualAudit>>>();
  const [model, setModel] = useState("");
  const [moreModels, setMoreModels] = useState("");
  const [calibration, setCalibration] = useState<{ n: number; accuracy: number | null; kappa: number | null; lowSupport: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const route = "/api/projects/" + project.id + "/shots/" + shot.id + "/audit";
  const request = async (execute: boolean) => {
    setBusy(true);
    setError("");
    try {
      if (execute && quote) {
        setQuote(undefined);
        await api(route, { body: { quoteId: quote.quoteId } });
        await reload();
      } else {
        const extra = moreModels.split(",").map((entry) => entry.trim()).filter(Boolean);
        const judges = extra.length ? [{ model: model.trim() || undefined }, ...extra.map((entry) => ({ model: entry }))] : undefined;
        setQuote(await api(route, { body: { generationId, model: model.trim() || undefined, judges } }));
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const saveCalibration = async () => {
    if (!result || !manual) return;
    const observations = REVIEW_FACTS.flatMap((fact) => {
      const predicted = result.checks[fact]?.status;
      const human = manual.checks[fact];
      return predicted && human ? [{ generationId, model: result.model, fact, predicted, human }] : [];
    });
    if (!observations.length) { setError("Marca primero la revisión manual para comparar con la IA."); return; }
    setBusy(true); setError("");
    try {
      const report = await api("/api/projects/" + project.id + "/calibration", { body: { observations } }) as { overall: { n: number; accuracy: number | null; kappa: number | null; lowSupport: boolean } };
      setCalibration(report.overall);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return <section className="stack-s" aria-label="Revisión visual asistida">
    {result && <div className="stack-s">
      <b>Revisión de {result.model}</b>
      {result.judges && result.judges.length > 1 && <span className="hint">
        {result.judges.length} jueces{result.disagreementFacts?.length ? " · desacuerdo en " + result.disagreementFacts.join(", ") : " · sin desacuerdos"}. Los desacuerdos quedan como indeterminados.
      </span>}
      {REVIEW_FACTS.map((id) => {
        const check = result.checks[id];
        const human = manual?.checks[id];
        return check && <div key={id} className="hint">
          <b>{FACT[id]} · {STATUS[check.status]}</b> · {check.evidence}
          {human && human !== check.status && <div>Revisión manual · {STATUS[human]}</div>}
        </div>;
      })}
      {result.repair && <div className="stack-s">
        <b>Retoque propuesto · {FACT[result.repair.fact]}</b>
        <span className="hint">{result.repair.change}</span>
        <Button variant="default" size="sm" onClick={() => onRepair({ generationId, ...result.repair! })}>Revisar propuesta de retoque</Button>
      </div>}
      {manual && <div className="stack-s">
        <Button variant="default" size="sm" disabled={busy} onClick={saveCalibration}>Guardar revisión humana para calibración</Button>
        {calibration && <span className="hint">Acuerdo con humanos: {calibration.accuracy === null ? "sin datos" : Math.round(calibration.accuracy * 100) + "%"} · kappa {calibration.kappa ?? "—"} · n={calibration.n}{calibration.lowSupport ? " (muestra pequeña, solo exploratorio)" : ""}</span>}
      </div>}
    </div>}
    {error && <p className="hint" role="alert">{error}</p>}
    {busy && <span role="status">Revisión en curso…</span>}
    {!quote ? <>
      <Button variant="default" size="sm" disabled={busy} onClick={() => request(false)}>Preparar revisión con IA</Button>
      <NativeDisclosure title="Modelo de visión" className="disc--inner">
        <Field label="Modelo en el proveedor activo" hint="Introduce un modelo compatible con imágenes y herramientas. Vacío usa el de Ajustes.">
          <InputControl className="input" value={model} onChange={(e) => setModel(e.target.value)} />
        </Field>
        <Field label="Más jueces (opcional)" hint="Modelos separados por coma en el mismo proveedor; máximo 3 en total. Los desacuerdos no se ocultan.">
          <InputControl className="input" value={moreModels} onChange={(e) => setMoreModels(e.target.value)} />
        </Field>
      </NativeDisclosure>
    </> : <div className="stack-s">
      <span>{quote.provider} · {quote.model}{quote.judges && quote.judges.length > 1 ? ` · ${quote.judges.length} jueces` : ""}</span>
      <span className="hint">Coste sin estimar. El proveedor puede cobrar por la imagen y las referencias.</span>
      <NativeDisclosure title={`${quote.references.length} referencias de comparación`} className="disc--inner">
        {quote.references.map((ref, i) => <p key={ref.mediaId} className="hint"><a href={mediaUrl(ref.mediaId)} target="_blank" rel="noreferrer">Imagen {i + 1}</a> · {ref.scope}</p>)}
      </NativeDisclosure>
      <div className="row">
        <Button variant="primary" disabled={busy} onClick={() => request(true)}>Confirmar revisión · coste sin estimar</Button>
        <Button variant="default" onClick={() => setQuote(undefined)}>Volver</Button>
      </div>
    </div>}
  </section>;
}
