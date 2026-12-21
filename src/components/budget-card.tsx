"use client";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Balance, ProjectEstimate, ProviderPlan } from "@/lib/generation/estimate";
import { api } from "./api";
import { Icon } from "./icons";

export type EstimateResponse = ProjectEstimate & { balances: Balance[] };

/** The project's estimate and balances; refreshes when the project changes. */
export function useEstimate(projectId: string, version: string) {
  const [data, setData] = useState<EstimateResponse | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api<EstimateResponse>(`/api/projects/${projectId}/estimate`)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => setError((e as Error).message));
  }, [projectId]);
  useEffect(() => load(), [load, version]);
  return { data, error, reload: load };
}

const usd = (n: number) => `$${n.toLocaleString("es", { minimumFractionDigits: n < 10 ? 2 : 0, maximumFractionDigits: 2 })}`;
const amount = (p: { unit: "usd" | "credits" }, n: number) => (p.unit === "usd" ? usd(n) : `${n.toLocaleString("es")} créditos`);

function verdict(p: ProviderPlan) {
  if (p.remaining === null) return { tone: "", text: "saldo desconocido" };
  if (p.fits) return { tone: "ok", text: `alcanza · sobran ${amount(p, Math.max(0, p.remaining - p.need))}` };
  if (p.fits === false) return { tone: "warn", text: `no alcanza · faltan ${amount(p, Math.max(0, p.need - p.remaining))}` };
  return { tone: "", text: `quedan ${amount(p, p.remaining)} · hay partes sin precio` };
}

/**
 * Everything left to make, what it costs and what each account covers, in
 * production order. One summary line; the detail unfolds.
 */
export function BudgetCard({ data, error, onRetry }: { data: EstimateResponse | null; error: string; onRetry: () => void }) {
  const [open, setOpen] = useState(false);
  if (error) return <div className="issue" role="alert"><span className="dot dot--err" /><div>No pude calcular el presupuesto: {error}<Button variant="default" size="sm" onClick={onRetry}>Reintentar</Button></div></div>;
  if (!data) return <div className="budget row muted"><span className="spinner" /> Calculando el presupuesto…</div>;
  if (!data.units.length) return null;
  const plans = data.plans;
  const short = plans.find((p) => p.fits === false);
  return (
    <section className="budget" aria-label="Presupuesto">
      <Button className="budget__head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="budget__title">Presupuesto de lo que falta</span>
        <span className="budget__sum mono">
          {data.totals.usd ? usd(data.totals.usd) : ""}
          {data.totals.credits ? `${data.totals.usd ? " + " : ""}${data.totals.credits.toLocaleString("es")} créditos` : ""}
          {data.totals.unpriced ? ` + ${data.totals.unpriced} sin precio` : ""}
        </span>
        <span className="spacer" />
        {plans.map((p) => {
          const v = verdict(p);
          return (
            <span key={p.provider} className={`budget__pill ${v.tone ? `is-${v.tone}` : ""}`}>
              <span className={`dot ${v.tone ? `dot--${v.tone}` : ""}`} /> {p.label}
            </span>
          );
        })}
        <span className="chev">
          <Icon name="chevron" size={14} />
        </span>
      </Button>
      {!open && short && <p className="budget__alert">{short.label}: {verdict(short).text}. Alcanza para {short.covers}.</p>}
      {open && (
        <div className="budget__body">
          <table className="budget__table">
            <tbody>
              {data.lines.map((l) => (
                <tr key={l.group}>
                  <td>{l.label}</td>
                  <td className="mono faint">{l.detail}</td>
                  <td className="mono">
                    {l.credits ? `${l.credits.toLocaleString("es")} créd.` : l.usd !== null ? usd(l.usd) : ""}
                    {l.unpriced ? <span className="faint">{l.usd !== null ? " + " : ""}{l.unpriced} sin precio</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {plans.map((p) => {
            const v = verdict(p);
            return (
              <div key={p.provider} className="budget__plan">
                <div className="row">
                  <b>{p.label}</b>
                  <span className="mono faint">necesita {amount(p, p.need)}{p.unpriced ? ` + ${p.unpriced} sin precio` : ""}</span>
                  <span className="spacer" />
                  <span className={`budget__pill ${v.tone ? `is-${v.tone}` : ""}`}>{v.text}</span>
                </div>
                {p.fits === false && (
                  <p className="hint" style={{ margin: 0 }}>
                    En orden de producción alcanza para {p.covers}. Se queda fuera: {p.missing}.
                  </p>
                )}
                {p.suggestions.map((s) => (
                  <p key={s} className="hint budget__tip">→ {s}</p>
                ))}
              </div>
            );
          })}
          <p className="hint" style={{ margin: 0 }}>
            Precios del catálogo, sin repeticiones: cuenta con repetir algún plano. Saldos en{" "}
            <Link href="/ajustes">Ajustes</Link>. Nada se genera sin que lo confirmes.
          </p>
        </div>
      )}
    </section>
  );
}
