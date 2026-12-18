"use client";
import { useEffect, useState } from "react";
import { GlobalShell } from "@/components/shell";
import { api } from "@/components/api";

interface S {
  providers: { id: string; label: string; available: boolean }[];
  voices: { id: string; label: string; available: boolean }[];
  llms: { id: string; label: string; defaultModel: string; available: boolean }[];
  models: { image: { id: string; label: string; provider: string; bestFor: string }[]; video: { id: string; label: string; provider: string; bestFor: string; skill: string }[] };
}
const ENV: Record<string, string> = {
  krea: "KREA_API_KEY",
  mock: "— (siempre disponible)",
  elevenlabs: "ELEVENLABS_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  "openai-compatible": "OPENAI_COMPAT_BASE_URL (+ _API_KEY, _MODEL)",
};

function Row({ label, ok, env }: { label: string; ok: boolean; env?: string }) {
  return (
    <div className="row" style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
      <span className={`dot ${ok ? "dot--ok" : ""}`} />
      <b style={{ fontSize: "var(--fs-s)", fontWeight: 500 }}>{label}</b>
      <span className="spacer" />
      <code className="mono hint">{env}</code>
      <span className={`badge ${ok ? "badge--ok" : ""}`}>{ok ? "listo" : "sin clave"}</span>
    </div>
  );
}

/** Which providers are configured. Keys live in .env and never reach the browser. */
export default function SettingsPage() {
  const [s, setS] = useState<S | null>(null);
  useEffect(() => {
    api<S>("/api/settings").then(setS);
  }, []);
  return (
    <GlobalShell title="Ajustes">
      <div className="page">
        <div className="page__inner stack" style={{ maxWidth: 760 }}>
          <div className="page__head">
            <div>
              <h2>Proveedores</h2>
              <p>Todo es intercambiable. Las claves van en el archivo <code className="mono">.env</code> de la raíz (ver <code className="mono">.env.example</code>) y nunca salen del servidor. Reinicia tras cambiarlas.</p>
            </div>
          </div>
          {!s ? (
            <div className="row muted"><span className="spinner" /> Cargando…</div>
          ) : (
            <>
              <div className="card"><div className="card__head"><h3>Imagen y vídeo</h3></div><div className="card__body" style={{ paddingTop: 0 }}>{s.providers.map((p) => <Row key={p.id} label={p.label} ok={p.available} env={ENV[p.id]} />)}</div></div>
              <div className="card"><div className="card__head"><h3>Voz</h3></div><div className="card__body" style={{ paddingTop: 0 }}>{s.voices.map((p) => <Row key={p.id} label={p.label} ok={p.available} env={ENV[p.id]} />)}</div></div>
              <div className="card"><div className="card__head"><h3>Asistente (modelo de lenguaje)</h3></div><div className="card__body" style={{ paddingTop: 0 }}>{s.llms.map((p) => <Row key={p.id} label={`${p.label} · ${p.defaultModel}`} ok={p.available} env={ENV[p.id]} />)}</div></div>
              <div className="card">
                <div className="card__head"><h3>Modelos</h3></div>
                <div className="card__body stack-s">
                  {[...s.models.image.map((m) => ({ ...m, kind: "imagen" })), ...s.models.video.map((m) => ({ ...m, kind: `vídeo · ${m.skill}` }))].map((m) => (
                    <div key={m.id} style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 12, fontSize: "var(--fs-s)", padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                      <span><b style={{ fontWeight: 500 }}>{m.label}</b><br /><span className="hint mono">{m.kind}</span></span>
                      <span className="muted">{m.bestFor}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </GlobalShell>
  );
}
