"use client";
import { Button } from "@/components/ui/button";
import { InputControl, TextControl } from "@/components/ui/input";
import { useState } from "react";
import type { Asset } from "@/lib/domain/types";
import { api, mediaUrl } from "./api";
import { Field, NativeDisclosure, Picker, Thumb } from "./ui";
import { useProject } from "./project-context";

export function SpatialViews({ asset }: { asset: Asset }) {
  const { project, reload } = useProject();
  const views = project.spatialViews?.filter((view) => view.assetId === asset.id) ?? [];
  const sources = [...asset.refs.filter((ref) => ref.role === "plate" || ref.role === "reverse").map((ref) => ({
    id: ref.mediaId, label: (ref.role === "reverse" ? "Contraplano" : "Plancha principal") + (ref.light ? " · " + ref.light : ""),
  })), ...project.resources.filter((resource) => resource.type === "image" && (!resource.sweep || resource.sweep.assetId === asset.id))
    .map((resource) => ({ id: resource.mediaId, label: resource.name }))];
  const [mediaId, setMedia] = useState("");
  const [name, setName] = useState("");
  const [landmarks, setLandmarks] = useState("");
  const [light, setLight] = useState("");
  const [orientation, setOrientation] = useState<"master" | "reverse">("master");
  const [azimuth, setAzimuth] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const apply = async (body: object) => {
    setBusy(true); setError("");
    try { await api("/api/projects/" + project.id + "/spatial", { body }); await reload(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  return <NativeDisclosure title="Vistas verificadas">
    <div className="stack-s">
      {error && <p role="alert" className="hint">{error}</p>}
      {views.map((view) => <div key={view.id} className="stack-s">
        <div className="row"><span className="prep-thumb"><Thumb id={view.mediaId} fallback="·" /></span><b>{view.name}</b></div>
        <span className="hint">{view.verified ? "Verificada" : "Por verificar"} · {view.light || "Luz base"}{view.azimuth !== undefined && " · " + view.azimuth + "° revisados"}</span>
        <span className="hint">{view.landmarks}</span>
        <div className="row"><a className="btn btn--sm" href={mediaUrl(view.mediaId)} target="_blank" rel="noreferrer">Ver vista</a>
          <Button variant="default" size="sm" disabled={busy} onClick={() => apply({ id: view.id, verified: !view.verified })}>{view.verified ? "Retirar verificación" : "Verificar vista"}</Button></div>
      </div>)}
      <Field label="Imagen del lugar">
        <Picker
          value={mediaId}
          onChange={setMedia}
          label="Imagen del lugar"
          placeholder="Elige una imagen"
          options={sources.map((source) => ({ value: source.id, label: source.label }))}
        />
      </Field>
      {mediaId && <a className="btn btn--sm" href={mediaUrl(mediaId)} target="_blank" rel="noreferrer">Inspeccionar imagen</a>}
      <Field label="Nombre de la vista"><InputControl className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Hitos visibles" hint="En inglés. Describe qué anclas se ven y dónde."><TextControl className="textarea" rows={2} value={landmarks} onChange={(e) => setLandmarks(e.target.value)} /></Field>
      <Field label="Orientación">
        <Picker
          value={orientation}
          onChange={(value) => setOrientation(value === "reverse" ? "reverse" : "master")}
          label="Orientación"
          options={[
            { value: "master", label: "Lado de la vista principal" },
            { value: "reverse", label: "Lado del contraplano" },
          ]}
        />
      </Field>
      {!!project.bible.lightStates?.length && <Field label="Luz">
        <Picker
          value={light}
          onChange={setLight}
          label="Luz"
          options={[
            { value: "", label: "Luz base" },
            ...project.bible.lightStates.map((state) => ({ value: state.name, label: state.name })),
          ]}
        />
      </Field>}
      <NativeDisclosure title="Orientación medida" className="disc--inner">
        <Field label="Ángulo (opcional)" hint="Déjalo vacío si solo conoces el lado del eje.">
          <InputControl className="input" type="number" min={0} max={359} step="any" value={azimuth} onChange={(e) => setAzimuth(e.target.value)} />
        </Field>
      </NativeDisclosure>
      <Button variant="default" size="sm" disabled={busy || !mediaId || !name.trim() || !landmarks.trim()} onClick={() => apply({
        assetId: asset.id, mediaId, name, landmarks, view: orientation, light: light || undefined,
        azimuth: azimuth === "" ? undefined : Number(azimuth), verified: false,
      })}>Guardar para revisar</Button>
    </div>
  </NativeDisclosure>;
}
