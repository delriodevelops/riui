"use client";
import { useCallback, useEffect, useState } from "react";
import { GlobalShell } from "@/components/shell";
import { api, MCP_URL } from "@/components/api";
import { Copy } from "@/components/ui";
import { ThemeSelect } from "@/components/theme";
import { useToast } from "@/components/toast";

const MCP_CMD = `claude mcp add --transport http riui ${MCP_URL}`;

interface Llm {
  id: string;
  label: string;
  api: string;
  needsKey: boolean;
  editableBase: boolean;
  keyUrl?: string;
  hint?: string;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyHint: string;
  source: "ajustes" | "env" | null;
  available: boolean;
}
interface S {
  providers: { id: string; label: string; available: boolean }[];
  voices: { id: string; label: string; available: boolean }[];
  secrets: { name: "KREA_API_KEY" | "ELEVENLABS_API_KEY"; hasKey: boolean; hint: string; source: "ajustes" | "env" | null }[];
  llms: Llm[];
  activeLlm: string | null;
  models: { image: { id: string; label: string; provider: string; bestFor: string }[]; video: { id: string; label: string; provider: string; bestFor: string; skill: string }[] };
  balances: Balance[];
}
interface Balance {
  provider: string;
  label: string;
  unit: "usd" | "credits";
  remaining: number | null;
  limit?: number;
  resetsAt?: string;
  source: "live" | "manual" | "none";
  spent?: number;
  note?: string;
}

const PROVIDER_OF: Record<string, string> = { KREA_API_KEY: "krea", ELEVENLABS_API_KEY: "elevenlabs" };
const fmt = (b: Balance, n: number) => (b.unit === "usd" ? `$${n.toLocaleString("es", { maximumFractionDigits: 2 })}` : `${n.toLocaleString("es")} créditos`);

/** What is left in the account: live from the provider, or entered here and counted down by RIUI. */
function BalanceLine({ b, onSaved }: { b: Balance; onSaved: () => void }) {
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const manual = b.provider === "krea";
  const valid = amount.trim() !== "" && Number(amount) >= 0;
  const save = async (v: number | null) => {
    try {
      await api("/api/settings", { method: "PUT", body: { budgets: { [b.provider]: v } } });
      setAmount("");
      onSaved();
      toast(v === null ? "Saldo borrado" : "Saldo apuntado");
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  return (
    <div className="balance">
      <div className="row">
        <span className="label" style={{ margin: 0 }}>Saldo</span>
        {b.remaining !== null ? (
          <b className="mono">
            {fmt(b, b.remaining)}
            {b.limit ? <span className="hint"> de {fmt(b, b.limit)}</span> : null}
          </b>
        ) : (
          <span className="hint">desconocido</span>
        )}
        <span className="spacer" />
        {b.source === "live" && <span className="badge">en vivo</span>}
        {b.source === "manual" && <span className="badge">apuntado</span>}
      </div>
      {b.note && (
        <span className="hint">
          {b.note}
          {b.resetsAt ? ` · se renueva el ${new Date(b.resetsAt).toLocaleDateString("es")}` : ""}
        </span>
      )}
      {manual && (
        <div className="row">
          <input
            className="input mono"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(",", "."))}
            placeholder={b.source === "manual" ? "Escribe el saldo actual para corregirlo" : "Saldo de la API en dólares (krea.ai/app/api)"}
            aria-label={`Saldo de ${b.label} en dólares`}
            onKeyDown={(e) => e.key === "Enter" && valid && save(Number(amount))}
          />
          <button className="btn btn--sm" onClick={() => save(Number(amount))} disabled={!valid}>
            Apuntar
          </button>
        </div>
      )}
    </div>
  );
}

const SECRET_INFO: Record<string, { label: string; what: string; url: string }> = {
  KREA_API_KEY: { label: "Krea", what: "Imagen, vídeo y voces de la biblioteca de ElevenLabs. Todos los modelos del catálogo.", url: "https://www.krea.ai/app/api/keys" },
  ELEVENLABS_API_KEY: { label: "ElevenLabs", what: "Voces diseñadas o clonadas en tu propia cuenta (voicesheet).", url: "https://elevenlabs.io/app/settings/api-keys" },
};

const API_LABEL: Record<string, string> = { anthropic: "API de Anthropic", openai: "API de OpenAI", gemini: "API de Gemini" };

function Source({ source }: { source: "ajustes" | "env" | null }) {
  return source === "env" ? <span className="hint">desde .env</span> : null;
}

/** One language model provider: key, URL, model and test, inline. */
function LlmEditor({ llm, active, onSaved }: { llm: Llm; active: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [key, setKey] = useState("");
  const [base, setBase] = useState(llm.baseUrl);
  const [model, setModel] = useState(llm.model);
  const [models, setModels] = useState<{ id: string; label?: string }[] | null>(null);
  const [busy, setBusy] = useState<"" | "models" | "save" | "test">("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const loadModels = useCallback(async () => {
    setBusy("models");
    setResult(null);
    try {
      const r = await api<{ models: { id: string; label?: string }[] }>("/api/settings/models", { body: { id: llm.id, apiKey: key || undefined, baseUrl: llm.editableBase ? base : undefined } });
      setModels(r.models);
      if (!model && r.models[0]) setModel(r.models[0].id);
      if (!r.models.length) setResult({ ok: false, text: "El proveedor no ha devuelto modelos de chat. Escribe el id a mano." });
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }, [base, key, llm.editableBase, llm.id, model]);

  // Connected providers list their models straight away.
  useEffect(() => {
    if (llm.available) loadModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (test: boolean) => {
    setBusy("save");
    setResult(null);
    try {
      await api("/api/settings", { method: "PUT", body: { llm: { id: llm.id, apiKey: key || undefined, baseUrl: llm.editableBase ? base : undefined, model } } });
      setKey("");
      onSaved();
      if (test) {
        setBusy("test");
        const r = await api<{ tools: boolean; model: string; ms: number }>("/api/settings/test", { body: { id: llm.id } });
        setResult(
          r.tools
            ? { ok: true, text: `Funciona: ${r.model} responde y usa herramientas (${(r.ms / 1000).toFixed(1)} s).` }
            : { ok: false, text: `${r.model} responde pero no ha llamado a la herramienta: el asistente y la ingesta lo necesitan. Prueba otro modelo.` },
        );
      } else toast("Guardado");
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    await api("/api/settings", { method: "PUT", body: { llm: { id: llm.id, remove: true } } });
    setModels(null);
    setModel("");
    setResult(null);
    onSaved();
  };

  const canSave = (llm.needsKey ? key.trim() || llm.hasKey : true) && (!llm.editableBase || /^https?:\/\//.test(base.trim()));
  const listId = `models-${llm.id}`;

  return (
    <div className="llm-editor stack-s">
      {llm.hint && <p className="hint" style={{ margin: 0 }}>{llm.hint}</p>}
      {(llm.needsKey || llm.id === "openai-compatible") && (
        <label className="field">
          <span className="label">
            Clave {llm.needsKey ? "" : "(si el servidor la pide)"}
            {llm.keyUrl && (
              <a className="hint" href={llm.keyUrl} target="_blank" rel="noreferrer">
                Conseguir una clave ↗
              </a>
            )}
          </span>
          <input className="input mono" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={llm.hasKey ? `Guardada ${llm.keyHint} · escribe otra para cambiarla` : "Pega tu clave"} />
        </label>
      )}
      {llm.editableBase && (
        <label className="field">
          <span className="label">URL del servidor</span>
          <input className="input mono" value={base} onChange={(e) => setBase(e.target.value)} placeholder="https://…/v1" spellCheck={false} />
        </label>
      )}
      <label className="field">
        <span className="label">
          Modelo
          <button type="button" className="btn btn--ghost btn--sm" onClick={loadModels} disabled={busy !== "" || (llm.needsKey && !key.trim() && !llm.hasKey)}>
            {busy === "models" ? <span className="spinner" /> : null} {models ? "Recargar lista" : "Cargar modelos del proveedor"}
          </button>
        </span>
        <input className="input mono" list={listId} value={model} onChange={(e) => setModel(e.target.value)} placeholder={models ? "Elige o escribe un id" : "Carga la lista o escribe el id del modelo"} spellCheck={false} />
        <datalist id={listId}>
          {(models ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.label ?? ""}
            </option>
          ))}
        </datalist>
        {models && <span className="hint">{models.length} modelos disponibles con esta clave.</span>}
      </label>
      {result && (
        <div className="issue" role="status">
          <span className={`dot ${result.ok ? "dot--ok" : "dot--warn"}`} />
          <div>{result.text}</div>
        </div>
      )}
      <div className="row">
        <button className="btn btn--primary btn--sm" onClick={() => save(true)} disabled={!canSave || !model.trim() || busy !== ""}>
          {busy === "save" || busy === "test" ? <span className="spinner" /> : null} Guardar y probar
        </button>
        <button className="btn btn--sm" onClick={() => save(false)} disabled={!canSave || busy !== ""}>
          Solo guardar
        </button>
        <span className="spacer" />
        {llm.source === "ajustes" && (
          <button className="btn btn--ghost btn--sm btn--danger" onClick={disconnect}>
            Desconectar
          </button>
        )}
      </div>
      <span className="hint">
        {API_LABEL[llm.api]} · la clave se guarda solo en este ordenador (<code className="mono">data/settings.json</code>) y nunca vuelve al navegador.{active ? " Es el modelo que usan el asistente y la ingesta." : ""}
      </span>
    </div>
  );
}

function SecretRow({ s, balance, onSaved }: { s: S["secrets"][number]; balance?: Balance; onSaved: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const info = SECRET_INFO[s.name];
  const save = async (v: string | null) => {
    setBusy(true);
    try {
      await api("/api/settings", { method: "PUT", body: { secrets: { [s.name]: v } } });
      setValue("");
      onSaved();
      toast(v ? "Clave guardada" : "Clave quitada");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="key-row">
      <div className="row">
        <span className={`dot ${s.hasKey ? "dot--ok" : ""}`} />
        <b style={{ fontWeight: 500 }}>{info.label}</b>
        <Source source={s.source} />
        <span className="spacer" />
        <a className="hint" href={info.url} target="_blank" rel="noreferrer">
          Conseguir una clave ↗
        </a>
      </div>
      <p className="hint" style={{ margin: 0 }}>{info.what}</p>
      <div className="row">
        <input
          className="input mono"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={s.hasKey ? `Guardada ${s.hint} · escribe otra para cambiarla` : "Pega tu clave"}
          aria-label={`Clave de ${info.label}`}
          onKeyDown={(e) => e.key === "Enter" && value.trim() && save(value)}
        />
        <button className="btn btn--sm" onClick={() => save(value)} disabled={!value.trim() || busy}>
          Guardar
        </button>
        {s.source === "ajustes" && (
          <button className="btn btn--ghost btn--sm btn--danger" onClick={() => save(null)} disabled={busy}>
            Quitar
          </button>
        )}
      </div>
      {s.hasKey && balance && <BalanceLine b={balance} onSaved={onSaved} />}
    </div>
  );
}

/** Bring your own keys: any language model provider, plus Krea and ElevenLabs. Keys never reach the browser. */
export default function SettingsPage() {
  const toast = useToast();
  const [s, setS] = useState<S | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(() => api<S>("/api/settings").then(setS), []);
  useEffect(() => {
    load();
  }, [load]);

  const activate = async (id: string) => {
    await api("/api/settings", { method: "PUT", body: { activeLlm: id } });
    load();
    toast("Modelo activo cambiado");
  };

  const connected = s?.llms.filter((l) => l.available) ?? [];
  const others = s?.llms.filter((l) => !l.available) ?? [];
  const FIRST = ["anthropic", "openai", "gemini", "opencode", "ollama"];
  const shown = all ? others : others.filter((l) => FIRST.includes(l.id) || l.id === open);
  const hidden = others.length - shown.length;

  const llmRow = (l: Llm) => {
    const isOpen = open === l.id;
    const active = s?.activeLlm === l.id;
    return (
      <div key={l.id} className={`llm-row ${isOpen ? "is-open" : ""}`}>
        <div className="row">
          <button className="llm-row__head" onClick={() => setOpen(isOpen ? null : l.id)} aria-expanded={isOpen}>
            <span className={`dot ${l.available ? "dot--ok" : ""}`} />
            <b>{l.label}</b>
            {l.available && l.model && <code className="mono hint">{l.model}</code>}
            <Source source={l.source} />
          </button>
          {l.available && (active ? <span className="badge badge--accent">activo</span> : <button className="btn btn--ghost btn--sm" onClick={() => activate(l.id)}>Usar este</button>)}
          {!l.available && !isOpen && <button className="btn btn--sm" onClick={() => setOpen(l.id)}>Conectar</button>}
        </div>
        {isOpen && <LlmEditor llm={l} active={active} onSaved={load} />}
      </div>
    );
  };

  return (
    <GlobalShell title="Ajustes">
      <div className="page">
        <div className="page__inner stack" style={{ maxWidth: 760 }}>
          <div className="page__head">
            <div>
              <h2>Claves y modelos</h2>
              <p>Trae tus propias claves, del proveedor que quieras, y elige el modelo. Se guardan solo en este ordenador y nunca salen del servidor. También valen las de <code className="mono">.env</code>.</p>
            </div>
          </div>
          <div className="card">
            <div className="card__head"><h3>Apariencia</h3></div>
            <div className="card__body stack-s">
              <div>
                <ThemeSelect />
              </div>
              <p className="hint" style={{ margin: 0 }}>Por defecto sigue el tema del sistema. La elección se guarda en este navegador.</p>
            </div>
          </div>
          {!s ? (
            <div className="row muted"><span className="spinner" /> Cargando.</div>
          ) : (
            <>
              <div className="card">
                <div className="card__head"><h3>Modelo de lenguaje</h3></div>
                <div className="card__body stack-s" style={{ paddingTop: 0 }}>
                  <p className="hint" style={{ margin: 0 }}>Lo usan el asistente y la ingesta (repartir lo que sueltas). Cualquiera que sepa usar herramientas sirve; para leer fotos, que además vea imágenes.</p>
                  {connected.length === 0 && <div className="issue"><span className="dot dot--warn" /><div>Ninguno conectado. El más fácil: Claude, OpenAI o Gemini con su clave; gratis y local: Ollama.</div></div>}
                  <div className="llm-list">
                    {connected.map(llmRow)}
                    {shown.map(llmRow)}
                  </div>
                  {hidden > 0 && (
                    <button className="btn btn--ghost btn--sm" style={{ justifySelf: "start" }} onClick={() => setAll(true)}>
                      Más proveedores ({hidden})
                    </button>
                  )}
                </div>
              </div>
              <div className="card">
                <div className="card__head"><h3>Imagen, vídeo y voz</h3></div>
                <div className="card__body stack" style={{ paddingTop: 0 }}>
                  {s.secrets.map((x) => <SecretRow key={x.name} s={x} balance={s.balances.find((b) => b.provider === PROVIDER_OF[x.name])} onSaved={load} />)}
                  <span className="hint">Sin claves funciona el proveedor de prueba (imágenes de muestra, gratis) para enseñar el flujo.</span>
                </div>
              </div>
              <div className="card">
                <div className="card__head"><h3>Conectar por MCP</h3></div>
                <div className="card__body stack-s">
                  <p className="muted" style={{ margin: 0, fontSize: "var(--fs-s)" }}>
                    Claude Code, Claude Desktop, ChatGPT, Cursor o cualquier cliente MCP trabaja con tus proyectos usando su propio modelo: guion, biblia, assets, planos, menciones con @, lo que falta, soltar archivos y leer las skills y la biblia de producción. También puede generar, siempre en dos pasos: primero enseña el prompt y el coste (<code className="mono">quote_generation</code>) y solo genera cuando tú lo confirmas.
                  </p>
                  <div className="row"><code className="mono" style={{ flex: 1, overflow: "auto", whiteSpace: "nowrap" }}>{MCP_CMD}</code><Copy text={MCP_CMD} /></div>
                  <span className="hint">En este repositorio ya está en <code className="mono">.mcp.json</code>: Claude Code lo detecta al abrirlo. Otros clientes: añade un servidor HTTP con la URL <code className="mono">{MCP_URL}</code>. La app tiene que estar arrancada.</span>
                </div>
              </div>
              <div className="card">
                <div className="card__head"><h3>Catálogo de imagen y vídeo</h3></div>
                <div className="card__body stack-s">
                  <span className="hint">El modelo de cada proyecto se elige en sus ajustes.</span>
                  {[...s.models.image.map((m) => ({ ...m, kind: "imagen" })), ...s.models.video.map((m) => ({ ...m, kind: `vídeo · ${m.skill}` }))].map((m) => (
                    <div key={m.id} style={{ display: "grid", gridTemplateColumns: "180px 1fr", gap: 12, fontSize: "var(--fs-s)", padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                      <span>
                        <b style={{ fontWeight: 500 }}>{m.label}</b>
                        <br />
                        <span className="hint mono">{m.kind}</span>
                        {!s.providers.find((p) => p.id === m.provider)?.available && <span className="hint"> · falta la clave</span>}
                      </span>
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
