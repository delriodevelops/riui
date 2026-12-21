"use client";
import { Button } from "@/components/ui/button";
import { InputControl, TextControl } from "@/components/ui/input";
import { useState } from "react";
import type { Asset, Generation, VisualVariant } from "@/lib/domain/types";
import { continuityAt } from "@/lib/domain/continuity";
import { aspectLabel } from "@/lib/domain/reference-aspects";
import type { quoteVariant } from "@/lib/generation/variants";
import { api, mediaUrl, money, uploadFile } from "./api";
import { useProject } from "./project-context";
import { Field, NativeDisclosure, Picker, RefThumbs, TechFacts, Thumb } from "./ui";

export function VisualVariants({ asset }: { asset: Asset }) {
  const { project, assetMap, reload, trackAssetGeneration } = useProject();
  const variants = (project.visualVariants ?? []).filter((entry) => entry.assetId === asset.id);
  const [name, setName] = useState("");
  const [change, setChange] = useState("");
  const [role, setRole] = useState<VisualVariant["role"]>(asset.kind === "character" ? "outfit" : "object");
  const [parent, setParent] = useState("");
  const [quote, setQuote] = useState<Awaited<ReturnType<typeof quoteVariant>>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = "/api/projects/" + project.id + "/variants";

  const perform = async (operation: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try { await operation(); } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const create = () => perform(async () => {
    await api(endpoint, { body: { action: "create", assetId: asset.id, role, name, change, parentId: parent || undefined } });
    setName(""); setChange(""); setParent("");
    await reload();
  });
  const confirm = () => perform(async () => {
    if (!quote) return;
    setQuote(undefined);
    const generation = await api<Generation>(endpoint, { body: { action: "confirm", variantId: quote.variant.id, quoteId: quote.quoteId } });
    trackAssetGeneration(generation);
  });
  const upload = (variant: VisualVariant, file: File) => perform(async () => {
    const media = await uploadFile(file);
    await api(endpoint, { body: { action: "review", variantId: variant.id, mediaId: media.id } });
    await reload();
  });
  const review = (variant: VisualVariant) => perform(async () => {
    await api(endpoint, { body: { action: "review", variantId: variant.id, approved: !variant.approved } });
    await reload();
  });
  const prepare = (variant: VisualVariant) => perform(async () => {
    const active = await api<Generation | null>(endpoint + "?variantId=" + encodeURIComponent(variant.id));
    if (active) { trackAssetGeneration(active); return; }
    setQuote(await api<Awaited<ReturnType<typeof quoteVariant>>>(endpoint, { body: { action: "quote", variantId: variant.id } }));
  });

  return (
    <NativeDisclosure title="Variantes del proyecto">
      <div className="stack-s">
        {error && <p className="hint" role="alert">{error}</p>}
        {variants.map((variant) => {
          const affected = project.shots.filter((shot) => {
            const state = continuityAt(project, shot, assetMap);
            return [state.before, state.during, state.after].some((snapshot) =>
              snapshot[asset.id]?.appearance === variant.id) && shot.assetIds.includes(asset.id);
          });
          return <div key={variant.id} className="stack-s">
            <div className="row"><span className="prep-thumb"><Thumb id={variant.mediaId} fallback="·" /></span><b>{variant.name}</b></div>
            <span className="hint">{variant.approved ? "Aprobada" : variant.mediaId ? "Por revisar" : "Sin imagen"}{affected.length > 0 && " · " + affected.map((shot) => shot.title).join(", ")}</span>
            {variant.mediaId ? <div className="row">
              <a className="btn btn--sm" href={mediaUrl(variant.mediaId)} target="_blank" rel="noreferrer">Ver imagen</a>
              <Button variant="default" size="sm" disabled={busy} onClick={() => review(variant)}>{variant.approved ? "Retirar aprobación" : "Aprobar variante"}</Button>
            </div> : <div className="stack-s">
              <Button variant="default" size="sm" disabled={busy} onClick={() => prepare(variant)}>Preparar edición</Button>
              <label className="hint">O subir una imagen <InputControl aria-label={"Subir " + variant.name} type="file" accept="image/*" disabled={busy} onChange={(e) => { if (e.target.files?.[0]) void upload(variant, e.target.files[0]); }} /></label>
            </div>}
          </div>;
        })}
        {quote && <div className="stack-s">
          <span>{quote.variant.name} · {quote.label} · {aspectLabel(quote.compiled.aspect)} · {money(quote.cost)}</span>
          <NativeDisclosure
            title="Prompt y referencias"
            peek={`${quote.compiled.skill} · ${aspectLabel(quote.compiled.aspect)} · ${quote.compiled.refs.length} ref.`}
            className="disc--inner"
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
            <pre className="prompt-pre">{quote.compiled.prompt}</pre>
          </NativeDisclosure>
          <div className="row"><Button variant="primary" disabled={busy} onClick={confirm}>Confirmar · {money(quote.cost)}</Button>
            <Button variant="default" onClick={() => setQuote(undefined)}>Volver</Button></div>
        </div>}
        <Field label="Nombre de la nueva variante"><InputControl className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Qué cambia" hint="Una frase en inglés."><TextControl className="textarea" value={change} rows={2} onChange={(e) => setChange(e.target.value)} /></Field>
        {asset.kind === "character" && <Field label="Referencia a editar">
          <Picker
            value={role}
            onChange={(value) => { setRole(value as VisualVariant["role"]); setParent(""); }}
            label="Referencia a editar"
            options={[
              { value: "outfit", label: "Vestuario" },
              { value: "sheet", label: "Hoja" },
            ]}
          />
        </Field>}
        {variants.some((entry) => entry.approved && entry.role === role) && <Field label="Punto de partida">
          <Picker
            value={parent}
            onChange={setParent}
            label="Punto de partida"
            options={[
              { value: "", label: "Referencia canónica" },
              ...variants.filter((entry) => entry.approved && entry.role === role).map((entry) => ({ value: entry.id, label: entry.name })),
            ]}
          />
        </Field>}
        <Button variant="default" size="sm" disabled={busy || !name.trim() || !change.trim()} onClick={create}>Crear variante</Button>
      </div>
    </NativeDisclosure>
  );
}
