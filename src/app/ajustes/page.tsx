"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GlobalShell } from "@/components/shell";
import { api, MCP_URL } from "@/components/api";
import { Copy, Picker } from "@/components/ui";
import { ThemeSelect } from "@/components/theme";
import { ProviderIcon } from "@/components/provider-icon";
import { Icon } from "@/components/icons";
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
  const [busy, setBusy] = useState(false);
  const manual = b.provider === "krea";
  const valid = amount.trim() !== "" && Number(amount) >= 0;
  const save = async (v: number | null) => {
    if (busy) return;
    setBusy(true);
    try {
      await api("/api/settings", { method: "PUT", body: { budgets: { [b.provider]: v } } });
      setAmount("");
      onSaved();
      toast(v === null ? "Saldo borrado" : "Saldo apuntado");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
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
          <InputControl
            className="input mono"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(",", "."))}
            placeholder={b.source === "manual" ? "Escribe el saldo actual para corregirlo" : "Saldo de la API en dólares (krea.ai/app/api)"}
            aria-label={`Saldo de ${b.label} en dólares`}
            onKeyDown={(e) => e.key === "Enter" && valid && save(Number(amount))}
          />
          <Button variant="default" size="sm" onClick={() => save(Number(amount))} disabled={!valid || busy} aria-busy={busy}>
            {busy ? "Guardando…" : "Apuntar"}
          </Button>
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
  const [models, setModels] = useState<{ id: string; label?: string; tools?: boolean | null }[] | null>(null);
  const [hiddenModels, setHiddenModels] = useState(0);
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState<"" | "models" | "save" | "test">("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const loadModels = useCallback(async () => {
    setBusy("models");
    setResult(null);
    try {
      const r = await api<{ models: { id: string; label?: string; tools?: boolean | null }[] }>("/api/settings/models", { body: { id: llm.id, apiKey: key || undefined, baseUrl: llm.editableBase ? base : undefined } });
      const compatible = r.models.filter((entry) => entry.tools !== false);
      setHiddenModels(r.models.length - compatible.length);
      setModels(compatible);
      setModel((current) => compatible.some((entry) => entry.id === current) ? current : compatible.find((entry) => entry.id === llm.model)?.id || compatible[0]?.id || current);
      if (!compatible.length) {
        setResult({ ok: false, text: r.models.length ? "Ningún modelo de este proveedor admite tool calling." : "El proveedor no ha devuelto modelos de chat. Puedes escribir el id a mano y se comprobará." });
      } else setManual(false);
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }, [base, key, llm.editableBase, llm.id, llm.model]);

  // Connected providers fetch their list as soon as they become ready (including after saving a new key).
  useEffect(() => {
    if (llm.available) void loadModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [llm.available, llm.id]);

  const save = async (test: boolean) => {
    setBusy("save");
    setResult(null);
    try {
      const check = await api<{ tools: boolean; error?: string; model: string; ms: number }>("/api/settings/models/verify", {
        body: { id: llm.id, model, apiKey: key || undefined, baseUrl: llm.editableBase ? base : undefined },
      });
      if (!check.tools) {
        setResult({ ok: false, text: `Este modelo no admite tool calling y no se ha guardado. ${check.error ?? "Elige otro modelo."}`.trim() });
        return;
      }
      await api("/api/settings", { method: "PUT", body: { llm: { id: llm.id, apiKey: key || undefined, baseUrl: llm.editableBase ? base : undefined, model } } });
      setKey("");
      onSaved();
      setResult({ ok: true, text: `Funciona: ${check.model} responde y usa herramientas (${(check.ms / 1000).toFixed(1)} s).` });
      if (!test) toast("Guardado: el modelo admite herramientas");
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  };

  const disconnect = async () => {
    setBusy("save");
    setResult(null);
    try {
      await api("/api/settings", { method: "PUT", body: { llm: { id: llm.id, remove: true } } });
      setModels(null);
      setModel("");
      setResult({ ok: true, text: "Proveedor desconectado." });
      await onSaved();
    } catch (e) {
      setResult({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  };

  const canSave = (llm.needsKey ? key.trim() || llm.hasKey : true) && (!llm.editableBase || /^https?:\/\//.test(base.trim()));
  const modelOptions = useMemo(() => {
    const list = (models ?? []).map((entry) => ({
      value: entry.id,
      label: entry.id,
      ...(entry.tools === true
        ? { badge: <span className="tool-badge" title="Tool calling verificado" aria-label="Tool calling verificado"><Icon name="tool" size={11} /></span>, ...(entry.label && entry.label !== entry.id ? { hint: entry.label } : {}) }
        : entry.label && entry.label !== entry.id ? { hint: entry.label } : {}),
    }));
    if (model && !list.some((entry) => entry.value === model)) {
      list.unshift({ value: model, label: model, hint: "modelo guardado / actual" });
    }
    return list;
  }, [models, model]);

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
          <InputControl className="input mono" type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder={llm.hasKey ? `Guardada ${llm.keyHint} · escribe otra para cambiarla` : "Pega tu clave"} />
        </label>
      )}
      {llm.editableBase && (
        <label className="field">
          <span className="label">URL del servidor</span>
          <InputControl className="input mono" value={base} onChange={(e) => setBase(e.target.value)} placeholder="https://…/v1" spellCheck={false} />
        </label>
      )}
      <div className="field">
        <span className="label">
          <span>Modelo</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => { if (models?.length) setManual((value) => !value); else void loadModels(); }} disabled={busy !== "" || (llm.needsKey && !key.trim() && !llm.hasKey)}>
            {busy === "models" ? <span className="spinner" /> : null} {models?.length ? (manual ? "Elegir de la lista" : "Escribir otro id") : models ? "Reintentar lista" : "Cargar modelos del proveedor"}
          </Button>
        </span>
        {models && models.length > 0 && !manual ? (
          <Picker
            value={model}
            onChange={setModel}
            label="Modelo"
            placeholder="Elige un modelo"
            leading={<ProviderIcon id={llm.id} size={15} />}
            searchable
            searchPlaceholder="Buscar modelo…"
            options={modelOptions}
          />
        ) : (
          <InputControl
            className="input mono"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={models ? "El proveedor no devolvió lista; escribe el id" : "Carga la lista o escribe el id del modelo"}
            spellCheck={false}
            aria-label="Id del modelo"
          />
        )}
        {(models?.length ?? 0) > 0 && <span className="hint">{models!.length} modelos de {llm.label} compatibles con herramientas{hiddenModels > 0 ? ` · ${hiddenModels} sin tool calling ocultos` : ""}.</span>}
        {models && models.length === 0 && <span className="hint">Ningún modelo de la lista admite tool calling.</span>}
        {!models && busy !== "models" && <span className="hint">Pulsa «Cargar modelos del proveedor» para ver la lista; al guardar se comprueba que el modelo admite tool calling.</span>}
      </div>
      {result && (
        <div className="issue" role={result.ok ? "status" : "alert"}>
          <span className={`dot ${result.ok ? "dot--ok" : "dot--warn"}`} />
          <div>{result.text}</div>
        </div>
      )}
      <div className="row">
        <Button variant="primary" size="sm" onClick={() => save(true)} disabled={!canSave || !model.trim() || busy !== ""}>
          {busy === "save" || busy === "test" ? <span className="spinner" /> : null} Guardar y probar
        </Button>
        <Button variant="default" size="sm" onClick={() => save(false)} disabled={!canSave || !model.trim() || busy !== ""}>
          Guardar
        </Button>
        <span className="spacer" />
        {llm.source === "ajustes" && (
          <Button variant="ghost" size="sm" className="btn--danger" onClick={disconnect} disabled={busy !== ""}>
            Desconectar
          </Button>
        )}
      </div>
      <span className="hint">
        {API_LABEL[llm.api]} · solo se guardan modelos que superan la prueba de tool calling. La clave se guarda solo en este ordenador (<code className="mono">data/settings.json</code>) y nunca vuelve al navegador.{active ? " Es el modelo que usan el asistente y la ingesta." : ""}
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
        <InputControl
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
        <Button variant="default" size="sm" onClick={() => save(value)} disabled={!value.trim() || busy}>
          Guardar
        </Button>
        {s.source === "ajustes" && (
          <Button variant="ghost" size="sm" className="btn--danger" onClick={() => save(null)} disabled={busy}>
            Quitar
          </Button>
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
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [activating, setActivating] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setS(await api<S>("/api/settings"));
      setLoadError("");
      return true;
    } catch (e) {
      setLoadError((e as Error).message);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const activate = async (id: string) => {
    if (activating) return;
    setActivating(true);
    try {
      await api("/api/settings", { method: "PUT", body: { activeLlm: id } });
      if (await load()) toast("Modelo activo cambiado");
      else toast("El modelo se activó, pero no pude actualizar la pantalla. Reintenta la carga.", "err");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setActivating(false);
    }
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
          <Button className="llm-row__head" onClick={() => setOpen(isOpen ? null : l.id)} aria-expanded={isOpen}>
            <span className={`dot ${l.available ? "dot--ok" : ""}`} />
            <ProviderIcon id={l.id} size={17} />
            <b>{l.label}</b>
            {l.available && l.model && <code className="mono hint">{l.model}</code>}
            <Source source={l.source} />
          </Button>
          {l.available && (active ? <span className="badge badge--accent">activo</span> : <Button variant="ghost" size="sm" onClick={() => activate(l.id)} disabled={activating} aria-busy={activating}>Usar este</Button>)}
          {!l.available && !isOpen && <Button variant="default" size="sm" onClick={() => setOpen(l.id)}>Conectar</Button>}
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
          {!s ? loadError ? (
            <div className="empty" role="alert"><b>No se pudieron cargar los ajustes</b>{loadError}<Button variant="default" size="sm" onClick={() => void load()} disabled={loading}>{loading ? "Reintentando…" : "Reintentar"}</Button></div>
          ) : (
            <div className="row muted"><span className="spinner" /> Cargando…</div>
          ) : (
            <>
              {loadError && <div className="empty" role="alert"><b>No se pudo actualizar la pantalla</b>{loadError}<Button variant="default" size="sm" onClick={() => void load()} disabled={loading}>{loading ? "Reintentando…" : "Reintentar"}</Button></div>}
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
                    <Button variant="ghost" size="sm" style={{ justifySelf: "start" }} onClick={() => setAll(true)}>
                      Más proveedores ({hidden})
                    </Button>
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
                        <span className="row" style={{ gap: 7 }}>
                          <ProviderIcon id={m.provider} size={15} />
                          <b style={{ fontWeight: 500 }}>{m.label}</b>
                        </span>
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
