"use client";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import type { Asset, Generation } from "@/lib/domain/types";
import { characterPlan } from "@/lib/domain/character-plan";
import { aspectLabel, referenceAspect } from "@/lib/domain/reference-aspects";
import type { characterPreparation, CharacterQuote } from "@/lib/generation/character";
import { IMAGE_MODELS, estimateImageCost, imageModel, imageAspectOptions, recommendReferenceModel } from "@/lib/providers/catalog";
import { api, money } from "./api";
import { Copy, Disclosure, Issues, Picker, RefThumbs, TechFacts, Thumb } from "./ui";

const LABEL = { face: "Cara", outfit: "Vestuario", sheet: "Hoja de personaje" };
const REQUIRED = { face: 0, outfit: 1, sheet: 2 } as const;

export function CharacterPreparation({ asset, projectId, preferred, onReload, onVoice }: {
  asset: Asset;
  projectId?: string;
  preferred: string;
  onReload: () => Promise<void>;
  onVoice: () => void;
}) {
  const [active, setActive] = useState(false);
  const [model, setModel] = useState("");
  const [aspect, setAspect] = useState("");
  const [quote, setQuote] = useState<CharacterQuote>();
  const [state, setState] = useState<Awaited<ReturnType<typeof characterPreparation>>>();
  const [job, setJob] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [techOpen, setTechOpen] = useState(false);
  const url = "/api/library/" + asset.id + "/prepare";
  const live = characterPlan(asset);
  const next = live.next;
  const recommended = next ? recommendReferenceModel(next, preferred, REQUIRED[next]) : undefined;
  const currentModel = imageModel(model || recommended?.model.id || "");
  const aspectOptions = imageAspectOptions(currentModel);
  const defaultAspect = next ? referenceAspect(next) : "16:9";
  const fallbackAspect = aspectOptions.includes(defaultAspect) ? defaultAspect : aspectOptions[0] ?? defaultAspect;
  const currentAspect = aspect && aspectOptions.includes(aspect) ? aspect : fallbackAspect;
  const request = { projectId, preferred, aspect: currentAspect, ...(model ? { model } : {}) };
  const fetchState = async () => {
    const query = new URLSearchParams(Object.entries(request).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    const nextState = await api<Awaited<ReturnType<typeof characterPreparation>>>(url + "?" + query);
    setState(nextState);
    if (nextState.pendingId) setJob(nextState.pendingId);
    return nextState;
  };

  useEffect(() => {
    if (!job) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const generation = await api<Generation>("/api/generations/" + job);
        if (cancelled) return;
        if (generation.status === "queued" || generation.status === "running") {
          timer = setTimeout(poll, 1200);
          return;
        }
        setJob(undefined);
        setError(generation.error ?? "");
        setModel("");
        setAspect("");
        await onReload();
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
        setJob(undefined);
      }
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [job, onReload]);

  const refresh = async () => {
    setActive(true);
    setBusy(true);
    setError("");
    try { await fetchState(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const prepare = async () => {
    setBusy(true);
    setError("");
    try { setQuote(await api<CharacterQuote>(url, { body: request })); setTechOpen(false); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const submit = async () => {
    if (!quote) return;
    setBusy(true);
    setError("");
    try {
      const generation = await api<Generation>(url, { body: { quoteId: quote.quoteId } });
      setJob(generation.id);
    } catch (e) { setError((e as Error).message); }
    finally { setQuote(undefined); setBusy(false); }
  };
  const pickModel = (value: string) => {
    setModel(value);
    const candidate = imageModel(value || recommended?.model.id || "");
    const options = imageAspectOptions(candidate);
    if (aspect && options.length && !options.includes(aspect)) setAspect("");
  };
  if (!active) return <Button variant={next ? "primary" : "default"} onClick={refresh}>
    {next ? "Preparar personaje" : "Revisar referencias"}
  </Button>;
  const needsVoice = state?.needsVoice ?? live.needsVoice;
  const selectableModels = next
    ? IMAGE_MODELS.filter((entry) => entry.provider === "mock" || entry.refsField === "image_urls" || (next === "outfit" && entry.refsField === "style_images"))
    : [];
  const currentCost = currentModel ? estimateImageCost(currentModel) : null;
  return (
    <section className="stack-s" aria-label="Preparación del personaje">
      {live.steps.map((step) => <div className="row" key={step.role}>
        <span className="prep-thumb"><Thumb id={step.mediaId} fallback="·" /></span>
        <span>{LABEL[step.role]}</span><span className="spacer" />
        <span className="hint">{step.ready ? step.mediaId ? "Lista" : "En la hoja" : next === step.role ? job ? "Generando…" : "Siguiente paso" : "Pendiente"}</span>
      </div>)}
      {needsVoice && <Button variant="default" size="sm" onClick={onVoice}>Preparar voz y revisar su coste</Button>}
      {busy && <span role="status">Preparando…</span>}
      {(error || state?.error) && <p className="hint" role="alert">{error || state?.error}</p>}
      {next && !job && !quote && (
        <>
          <span className="hint">Revisa la última referencia antes de continuar con {LABEL[next].toLowerCase()}.</span>
          <div className="prep-pickers">
            <div className="field">
              <span className="label">Modelo</span>
              <Picker
                value={model}
                onChange={pickModel}
                label="Modelo para este paso"
                size="sm"
                options={[
                  ...(recommended ? [{ value: "", label: `Recomendado · ${recommended.model.label}`, hint: recommended.reason }] : []),
                  ...selectableModels.map((entry) => ({
                    value: entry.id,
                    label: entry.label,
                    hint: entry.bestFor,
                  })),
                ]}
              />
            </div>
            <div className="field">
              <span className="label">Proporción</span>
              <Picker
                value={currentAspect}
                onChange={setAspect}
                label="Proporción para este paso"
                size="sm"
                options={aspectOptions.map((value) => ({
                  value,
                  label: aspectLabel(value),
                  hint: value === defaultAspect ? `Recomendado para ${LABEL[next].toLowerCase()}` : undefined,
                }))}
              />
            </div>
          </div>
          <span className="hint">
            {selectedModelHint(model, recommended?.reason)} La proporción se aplica en el modelo, nunca en el prompt.
          </span>
          <span className="hint">{currentModel?.label ?? "Modelo"} · {aspectLabel(currentAspect)} · {money(currentCost)}</span>
          <Button variant="primary" disabled={busy} onClick={prepare}>Cotizar {LABEL[next].toLowerCase()}</Button>
        </>
      )}
      {quote && <div className="stack-s">
        <p>{LABEL[quote.role]} · {quote.label} · {aspectLabel(quote.compiled.aspect)} · {money(quote.cost)}</p>
        <Issues issues={quote.compiled.issues} />
        <Disclosure
          title="Prompt y referencias"
          peek={`${quote.compiled.skill} · ${quote.compiled.refs.length} ref. · ${aspectLabel(quote.compiled.aspect)}`}
          open={techOpen}
          onToggle={() => setTechOpen((value) => !value)}
          className="disc--box"
        >
          <TechFacts rows={[
            { label: "Modelo", value: quote.label },
            { label: "Proporción", value: aspectLabel(quote.compiled.aspect) },
            { label: "Skill", value: quote.compiled.skill },
            { label: "Referencias", value: `${quote.compiled.refs.length}` },
            { label: "Coste estimado", value: money(quote.cost) },
          ]} />
          <div className="field">
            <span className="label">Referencias adjuntas, en orden</span>
            <RefThumbs ids={quote.compiled.refs} />
          </div>
          <div className="field">
            <span className="label">
              <span>Prompt</span>
              <Copy text={quote.compiled.prompt} />
            </span>
            <pre className="prompt-pre">{quote.compiled.prompt}</pre>
          </div>
        </Disclosure>
        <div className="row">
          <Button variant="primary" disabled={busy} onClick={submit}>Confirmar · {money(quote.cost)}</Button>
          <Button variant="default" disabled={busy} onClick={() => setQuote(undefined)}>Volver</Button>
        </div>
      </div>}
      {!next && <span className="hint">Identidad y vestuario listos.</span>}
    </section>
  );
}

function selectedModelHint(model: string, recommendedReason?: string) {
  if (!model) return recommendedReason ?? "Modelo recomendado para este paso.";
  const entry = imageModel(model);
  return entry?.bestFor ?? "Modelo elegido para este paso.";
}
