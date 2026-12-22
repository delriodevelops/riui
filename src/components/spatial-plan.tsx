"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useEffect, useMemo, useState } from "react";
import type { Asset, Shot, SpatialAnchor, SpatialLightingState, SpatialPrimitive, SpatialProxy, SpatialScene } from "@/lib/domain/types";
import { planSvg, resolveEffectiveSpatial } from "@/lib/domain/spatial-scene";
import { DEFAULT_COORDINATE_SYSTEM, geometryBounds, lightingStatesFromBible, normalizeSpatialScene, PROVENANCE_LABEL, CONFIDENCE_LABEL, sceneBoundsSummary, suggestProxyScene } from "@/lib/domain/spatial-proxy";
import { geometryReliability } from "@/lib/domain/spatial-validation";
import { guidanceStatus } from "@/lib/domain/spatial-guidance";
import { api, mediaUrl } from "./api";
import { Icon } from "./icons";
import { Scene3DModal } from "./scene-3d";
import { useProject } from "./project-context";
import { Field, NativeDisclosure, Picker, Thumb } from "./ui";

const svgUrl = (svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

interface ProviderSummary {
  id: string; label: string; available: boolean;
  info: { license: string; licenseClass: "commercial" | "research-only"; provenance: string; requirements: { python: boolean; accelerator: string; note?: string } };
  capabilities: Record<string, boolean>;
}

function useSpatialProviders(projectId: string) {
  const [providers, setProviders] = useState<ProviderSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    api<{ providers: ProviderSummary[] }>(`/api/projects/${projectId}/spatial/providers`)
      .then((res) => { if (!cancelled) setProviders(res.providers ?? []); })
      .catch(() => { if (!cancelled) setProviders([]); });
    return () => { cancelled = true; };
  }, [projectId]);
  return providers;
}

function DepthAnalysis({ assetId, projectId, resourceId }: { assetId: string; projectId: string; resourceId?: string | null }) {
  const { project, reload } = useProject();
  const providers = useSpatialProviders(projectId);
  const depthProvider = providers.find((entry) => entry.id === "depth-anything-v2-small");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const analyses = (project.resources ?? []).filter((resource) => resource.spatialAnalysis?.assetId === assetId && resource.spatialAnalysis.kind === "depth");
  const run = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await api<{ mediaId: string; cached: boolean; latencyMs: number; provider: string; model?: string; limitations: string[] }>(`/api/projects/${projectId}/spatial/analyze`, { body: { assetId } });
      await reload();
      setMessage(`${res.cached ? "Análisis recuperado de caché" : `Profundidad estimada en ${Math.round(res.latencyMs)} ms`} · ${res.provider}${res.model ? ` (${res.model})` : ""}. Estimada, sin escala métrica.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <NativeDisclosure title="Profundidad relativa (opcional)" peek={analyses.length ? `${analyses.length} análisis local${analyses.length === 1 ? "" : "es"} · estimado` : depthProvider && !depthProvider.available ? "Proveedor local no instalado" : "Depth Anything V2 Small · local y gratis"}>
      <div className="stack-s">
        <span className="hint">Estima profundidad relativa (más claro = más cerca) de la plancha con Depth Anything V2 Small (Apache-2.0, ONNX local en CPU). Es una ayuda estimada, no escala métrica, pose ni reconstrucción verificada; se guarda en caché y no se envía a modelos que no la admitan.</span>
        <div className="row">
          <Button variant="default" size="sm" disabled={busy || (depthProvider ? !depthProvider.available : false)} onClick={run}>
            {busy ? "Estimando…" : "Estimar profundidad (local, gratis)"}
          </Button>
          {depthProvider && <span className={`badge ${depthProvider.available ? "badge--ok" : ""}`}>{depthProvider.available ? `Disponible · ${depthProvider.info.license}` : "No instalado"}</span>}
        </div>
        {depthProvider && !depthProvider.available && <span className="hint">Opcional: ejecuta <code>npm run spatial:fetch-depth</code> para descargar el modelo fijado (~95 MB). RIUI funciona sin él.</span>}
        {error && <p className="hint" role="alert">{error}</p>}
        {message && <p className="hint" role="status">{message}</p>}
        {analyses.map((resource) => (
          <div key={resource.id} className="stack-s">
            <div className="row">
              <span className="prep-thumb"><Thumb id={resource.mediaId} fallback="·" /></span>
              <span className="hint">Estimada · {resource.spatialAnalysis?.model ?? resource.spatialAnalysis?.providerId}</span>
            </div>
            <span className="hint">{resource.spatialAnalysis?.limitations?.[0]}</span>
          </div>
        ))}
      </div>
    </NativeDisclosure>
  );
}

function AhaReconstruction({ assetId, projectId }: { assetId: string; projectId: string }) {
  const { project, reload } = useProject();
  const providers = useSpatialProviders(projectId);
  const candidates = providers.filter((entry) => entry.capabilities.reconstruction);
  const real = candidates.find((entry) => entry.id === "aha-3d");
  const mock = candidates.find((entry) => entry.id === "aha-3d-mock");
  const [providerId, setProviderId] = useState("");
  const [mode, setMode] = useState<"minimum" | "full">("minimum");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (providerId || !candidates.length) return;
    setProviderId(real?.available ? "aha-3d" : mock?.id ?? candidates[0].id);
  }, [providers.length, real?.available, mock?.id]);
  const provider = candidates.find((entry) => entry.id === providerId);
  const history = (project.resources ?? []).filter((resource) => resource.spatialReconstruction?.assetId === assetId);
  const latest = history[history.length - 1]?.spatialReconstruction;
  const run = async () => {
    if (!providerId) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await api<{ cached: boolean; latencyMs: number; provider: string; model?: string; provenance: string; confidence: string; scene?: { anchors: number; geometry: number; cameras: number } }>(
        `/api/projects/${projectId}/spatial/reconstruct`,
        { body: { assetId, providerId, mode } },
      );
      await reload();
      const summary = res.scene ? `${res.scene.anchors} anclas, ${res.scene.geometry} primitivas y ${res.scene.cameras} cámaras importadas` : "escena actualizada";
      setMessage(`${res.cached ? "Reconstrucción recuperada de caché" : `Reconstrucción terminada en ${Math.round(res.latencyMs)} ms`} · ${res.provider}${res.model ? ` (${res.model})` : ""} · ${summary}. ${res.provenance === "reconstructed" ? "Reconstruida" : "Estimada"}.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <NativeDisclosure
      title="Reconstrucción 3D del lugar (AHA-3D)"
      peek={latest ? `${latest.providerId === "aha-3d-mock" ? "Simulación" : "Reconstrucción"} · ${latest.mode} · ${latest.model ?? latest.providerId}` : real?.available ? "AHA-3D conectado · listo" : "Proveedor externo no configurado · simulación disponible"}
    >
      <div className="stack-s">
        <span className="hint">AHA-3D convierte un vídeo o fotos de la habitación en una escena de Blender editable; RIUI importa su geometría, cámaras y luz para la escena 3D del lugar y de cada plano. No es una referencia canónica ni sustituye a la plancha, el decorado o el atrezo. Usa las imágenes y vídeos de la localización; sin entorno AHA-3D puedes probar el contrato con la simulación.</span>
        {candidates.length > 0 && (
          <div className="row" style={{ flexWrap: "wrap" }}>
            <Picker
              value={providerId}
              onChange={setProviderId}
              label="Proveedor de reconstrucción"
              size="sm"
              options={candidates.map((entry) => ({ value: entry.id, label: `${entry.label}${entry.available ? "" : " · no disponible"}` }))}
            />
            {providerId === "aha-3d" && (
              <Picker
                value={mode}
                onChange={(value) => setMode(value as "minimum" | "full")}
                label="Modo de AHA-3D"
                size="sm"
                options={[
                  { value: "minimum", label: "Minimum (~30 min)" },
                  { value: "full", label: "Completo (~1–1,5 h)" },
                ]}
              />
            )}
          </div>
        )}
        {provider && (
          <div className="row" style={{ flexWrap: "wrap" }}>
            <span className={`badge ${provider.available ? "badge--ok" : ""}`}>{provider.available ? `Disponible · ${provider.info.license}` : "No configurado"}</span>
            <span className="hint">{provider.info.requirements.note}</span>
          </div>
        )}
        {real && !real.available && (
          <span className="hint">Opcional: define <code>RIUI_AHA3D_URL</code> (y <code>RIUI_AHA3D_TOKEN</code> si tu puente lo pide) apuntando al puente HTTP de AHA-3D en tu máquina Linux/WSL2. Ver <code>docs/AHA3D_INTEGRATION.md</code>.</span>
        )}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Button variant="default" size="sm" disabled={busy || !provider?.available} onClick={() => void run()}>
            {busy ? "Reconstruyendo…" : providerId === "aha-3d-mock" ? "Simular reconstrucción (mock, gratis)" : "Reconstruir con AHA-3D"}
          </Button>
          {providerId === "aha-3d-mock" && <span className="hint">Mock determinista: habitación de contrato, cámaras y artefactos de ejemplo. Nada se declara reconstruido.</span>}
        </div>
        {error && <p className="hint" role="alert">{error}</p>}
        {message && <p className="hint" role="status">{message}</p>}
        {latest && (
          <div className="stack-s">
            <div className="row" style={{ flexWrap: "wrap" }}>
              <span className={`badge ${latest.providerId === "aha-3d-mock" ? "" : "badge--ok"}`}>
                {latest.providerId === "aha-3d-mock" ? "Simulación · estimada · no canónica" : "Reconstrucción · no canónica"}
              </span>
              <span className="hint mono">{latest.providerId}{latest.model ? ` · ${latest.model}` : ""} · {latest.mode}</span>
            </div>
            <span className="hint">Anclas, geometría y cámaras importadas; ábrelas en «Abrir escena 3D» o asígnalas a los planos. {latest.limitations?.[0]}</span>
            <div className="row" style={{ flexWrap: "wrap" }}>
              {(latest.artifacts ?? []).map((artifact) => (
                <a key={artifact.mediaId} className="btn btn--ghost btn--sm" href={mediaUrl(artifact.mediaId)} download={artifact.filename} target="_blank" rel="noreferrer">
                  {artifact.kind === "blend" ? "Escena .blend" : artifact.kind === "viewer-html" ? "Visor HTML" : artifact.filename}
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </NativeDisclosure>
  );
}

/** Persistent plan editor for a location: anchors, geometry provenance and reusable cameras. */
export function SpatialSceneEditor({ asset }: { asset: Asset }) {
  const { project, reload } = useProject();
  const savedRaw = project.spatialScenes?.find((scene) => scene.assetId === asset.id);
  const initial = useMemo<SpatialScene>(() => {
    if (savedRaw) return normalizeSpatialScene(savedRaw, lightingStatesFromBible(project.bible));
    return suggestProxyScene(project, asset);
  }, [savedRaw?.assetId, savedRaw?.updatedAt, asset.id]);
  const [anchors, setAnchors] = useState<SpatialAnchor[]>(initial.anchors);
  const [cameras, setCameras] = useState<SpatialScene["cameras"]>(initial.cameras ?? []);
  const [geometry, setGeometry] = useState<SpatialPrimitive[]>(initial.geometry ?? []);
  const [subjects, setSubjects] = useState<SpatialProxy[]>(initial.subjects ?? []);
  const [lightingStates, setLightingStates] = useState<SpatialLightingState[]>(initial.lightingStates ?? []);
  const [unobserved, setUnobserved] = useState<SpatialScene["unobserved"]>(initial.unobserved);
  const [coordinateSystem, setCoordinateSystem] = useState(initial.coordinateSystem ?? DEFAULT_COORDINATE_SYSTEM);
  const [provider, setProvider] = useState(initial.provider);
  const [label, setLabel] = useState("");
  const [x, setX] = useState("0");
  const [z, setZ] = useState("0");
  const [camName, setCamName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scene3DOpen, setScene3DOpen] = useState(false);
  const scene: SpatialScene = { schemaVersion: 2, assetId: asset.id, coordinateSystem, anchors, cameras, geometry, subjects, lightingStates, unobserved, provider, updatedAt: savedRaw?.updatedAt };
  const preview = useMemo(() => svgUrl(planSvg(scene, undefined, { width: 380, height: 240 })), [anchors, cameras, geometry]);
  const bounds = sceneBoundsSummary(scene);
  const reliability = geometryReliability(scene);

  // Pick up external edits (assistant, another tab) without discarding the current draft otherwise.
  useEffect(() => {
    const saved = project.spatialScenes?.find((entry) => entry.assetId === asset.id);
    if (!saved) return;
    const next = normalizeSpatialScene(saved, lightingStatesFromBible(project.bible));
    setAnchors(next.anchors);
    setCameras(next.cameras ?? []);
    setGeometry(next.geometry ?? []);
    setSubjects(next.subjects ?? []);
    setLightingStates(next.lightingStates ?? []);
    setUnobserved(next.unobserved);
    setCoordinateSystem(next.coordinateSystem ?? DEFAULT_COORDINATE_SYSTEM);
    setProvider(next.provider);
  }, [savedRaw?.updatedAt, asset.id]);

  const save = async (next: Partial<Pick<SpatialScene, "anchors" | "cameras" | "geometry" | "lightingStates" | "subjects" | "unobserved" | "coordinateSystem" | "provider">> = {}) => {
    setBusy(true); setError("");
    try {
      await api("/api/projects/" + project.id + "/spatial", {
        body: {
          action: "scene", assetId: asset.id,
          anchors: next.anchors ?? anchors, cameras: next.cameras ?? cameras, geometry: next.geometry ?? geometry,
          lightingStates: next.lightingStates ?? lightingStates,
          subjects: next.subjects ?? subjects,
          unobserved: next.unobserved ?? unobserved,
          coordinateSystem: next.coordinateSystem ?? coordinateSystem,
          ...(next.provider ?? provider ? { provider: next.provider ?? provider } : {}),
        },
      });
      await reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const addAnchor = async () => {
    const px = Number(x), pz = Number(z);
    if (!label.trim() || !Number.isFinite(px) || !Number.isFinite(pz)) { setError("Indica nombre y coordenadas en metros."); return; }
    const id = label.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "anchor";
    const unique = anchors.some((anchor) => anchor.id === id) ? id + "-" + (anchors.length + 1) : id;
    const next = [...anchors, { id: unique, label: label.trim(), positionM: [px, 0, pz] as [number, number, number], provenance: "manual" as const, confidence: "unverified" as const, source: "editor" }];
    setAnchors(next); setLabel("");
    await save({ anchors: next });
  };
  const addCamera = async () => {
    if (!camName.trim()) { setError("La cámara necesita un nombre."); return; }
    const id = "cam-" + (cameras?.length ?? 0) + 1;
    const next = [...(cameras ?? []), { id, name: camName.trim(), positionM: [0, 1.6, 8] as [number, number, number], targetM: [0, 1.5, 0] as [number, number, number], focalLengthMm: 50 }];
    setCameras(next); setCamName("");
    await save({ cameras: next });
  };
  const addSuggested = () => {
    const proxy = suggestProxyScene(project, asset);
    const nextAnchors = proxy.anchors;
    const nextGeometry = proxy.geometry ?? [];
    const nextLighting = proxy.lightingStates ?? lightingStates;
    const nextSubjects = proxy.subjects ?? [];
    setAnchors(nextAnchors); setGeometry(nextGeometry); setLightingStates(nextLighting); setSubjects(nextSubjects); setUnobserved(proxy.unobserved); setProvider(proxy.provider);
    void save({
      anchors: nextAnchors, geometry: nextGeometry, lightingStates: nextLighting,
      subjects: nextSubjects, unobserved: proxy.unobserved,
      coordinateSystem: proxy.coordinateSystem ?? coordinateSystem, provider: proxy.provider,
    });
  };
  return <>
  <NativeDisclosure title="Planta y geometría espacial (opcional)" peek={anchors.length ? `${anchors.length} anclas · ${geometry.length} primitivas · ${reliability === "declared" ? "definida" : reliability === "estimated" ? "estimada" : "sin geometría"}` : "Sin plano espacial guardado"}>
    <div className="stack-s">
      {error && <p role="alert" className="hint">{error}</p>}
      <div className="row">
        <Button variant="primary" size="sm" onClick={() => setScene3DOpen(true)}>
          <Icon name="cube" size={14} /> Abrir escena 3D
        </Button>
        <span className="hint">Gratis: previsualización local desde la geometría del lugar o un proxy estimado.</span>
      </div>
      <img src={preview} alt={"Planta esquemática de " + asset.name} style={{ width: "100%", borderRadius: 8, border: "1px solid var(--border)" }} />
      <span className="hint">Convención: metros, +X derecha, +Y arriba, +Z hacia la cámara principal; acimut 0 mira a −Z. {bounds ? `${bounds.widthM} × ${bounds.lengthM} × ${bounds.heightM} m.` : ""}</span>
      <span className="hint">Proveedor: {provider?.mode === "proxy" ? "proxy determinista (estimado)" : provider?.id ?? "sin proveedor"}{provider?.license ? ` · ${provider.license}` : ""}. Las primitivas discontinuas o marcadas como estimadas no son verdad física verificada.</span>
      {anchors.length === 0 && (
        <div className="row">
          <Button variant="default" size="sm" disabled={busy} onClick={addSuggested}>
            <Icon name="sparkle" size={13} /> Crear anclas y geometría sugeridas
          </Button>
          <span className="hint">Se derivan de la descripción y el mapa; todas quedan marcadas como estimadas.</span>
        </div>
      )}
      <NativeDisclosure title="Anclas y geometría" peek={`${anchors.length} anclas · ${geometry.length} primitivas`} className="disc--inner">
        <div className="stack-s">
          {anchors.map((anchor) => <div key={anchor.id} className="row">
            <span>{anchor.label}</span>
            <span className="hint mono">({anchor.positionM[0]}, {anchor.positionM[2]}) m</span>
            <span className="badge">{PROVENANCE_LABEL[anchor.provenance ?? "estimated"]} · {CONFIDENCE_LABEL[anchor.confidence ?? "unverified"]}</span>
            <span className="spacer" />
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => { const next = anchors.filter((entry) => entry.id !== anchor.id); setAnchors(next); save({ anchors: next }); }}>Quitar</Button>
          </div>)}
          <Field label="Nueva ancla" hint="Se guarda como definida a mano y sin verificar hasta que la revises.">
            <div className="row">
              <InputControl className="input" placeholder="the station clock" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Nombre del ancla" />
              <InputControl className="input" style={{ width: 70 }} type="number" step="0.1" value={x} onChange={(e) => setX(e.target.value)} aria-label="X en metros" />
              <InputControl className="input" style={{ width: 70 }} type="number" step="0.1" value={z} onChange={(e) => setZ(e.target.value)} aria-label="Z en metros" />
            </div>
          </Field>
          <div className="row">
            <Button variant="default" size="sm" disabled={busy || !label.trim()} onClick={() => { void addAnchor(); }}>Añadir ancla</Button>
            {geometry.length > 0 && <Button variant="default" size="sm" disabled={busy} onClick={addSuggested}>Regenerar sugeridas</Button>}
          </div>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {geometry.slice(0, 40).map((primitive) => <span key={primitive.id} className="badge" title={primitive.description ?? primitive.label}>{primitive.label} · {PROVENANCE_LABEL[primitive.provenance]}</span>)}
            {geometry.length > 40 && <span className="hint">y {geometry.length - 40} más</span>}
          </div>
        </div>
      </NativeDisclosure>
      <AhaReconstruction assetId={asset.id} projectId={project.id} />
      <DepthAnalysis assetId={asset.id} projectId={project.id} />
      {(cameras ?? []).map((camera) => <div key={camera.id} className="hint">{camera.name} · ({camera.positionM[0]}, {camera.positionM[1]}, {camera.positionM[2]}) → ({camera.targetM[0]}, {camera.targetM[2]}) · {camera.focalLengthMm ?? 50} mm</div>)}
      <Field label="Nueva cámara" hint="Se guarda en (0, 1,6, 8) mirando al origen; ajusta la posición desde el encuadre 3D del plano o la puesta en escena.">
        <div className="row">
          <InputControl className="input" placeholder="Contraplano desde la puerta" value={camName} onChange={(e) => setCamName(e.target.value)} aria-label="Nombre de la cámara" />
          <Button variant="default" size="sm" disabled={!camName.trim() || busy} onClick={() => { void addCamera(); }}>Añadir</Button>
        </div>
      </Field>
      <Button variant="primary" size="sm" disabled={busy} onClick={() => save()}>{busy ? "Guardando…" : "Guardar plano espacial"}</Button>
    </div>
  </NativeDisclosure>
  <Scene3DModal asset={asset} open={scene3DOpen} onClose={() => setScene3DOpen(false)} />
  </>;
}

/** Inspector panel: estimated/saved spatial staging, guidance status, reliability and physical warnings for one shot. */
export function SpatialPlanPanel({ shot, assets }: { shot: Shot; assets: Record<string, Asset> }) {
  const { project, patchShot, reload } = useProject();
  const resolved = useMemo(() => resolveEffectiveSpatial(project, shot, assets, { aspect: project.settings.aspect }), [project, shot, assets]);
  const [busy, setBusy] = useState(false);
  const [motionBusy, setMotionBusy] = useState(false);
  const [motionMessage, setMotionMessage] = useState("");
  const [error, setError] = useState("");
  if (!resolved) return null;
  const scene = resolved.scene;
  const motionRefs = (project.resources ?? []).filter((resource) => resource.spatialMotionReference?.shotId === shot.id);
  const depthMotion = [...motionRefs].reverse().find((resource) => resource.spatialMotionReference?.kind === "depth");
  const rgbMotion = [...motionRefs].reverse().find((resource) => resource.spatialMotionReference?.kind === "rgb");
  const renderMotion = async () => {
    setMotionBusy(true); setError(""); setMotionMessage("");
    try {
      const res = await api<{ references: { kind: string; durationS: number; fps: number; width: number; height: number }[] }>(`/api/projects/${project.id}/spatial/motion`, { body: { shotId: shot.id, kind: "both", fps: 24, width: 1280 } });
      await reload();
      setMotionMessage(`Vídeo de referencia 3D listo (${res.references.map((ref) => ref.kind === "depth" ? "mapa de profundidad" : "bloqueo RGB").join(" + ")} · ${res.references[0]?.durationS ?? shot.duration} s · ${res.references[0]?.fps ?? 24} fps · ${res.references[0]?.width ?? 1280}×${res.references[0]?.height ?? 720}). Local y gratis.`);
    } catch (e) { setError((e as Error).message); } finally { setMotionBusy(false); }
  };
  const saved = project.spatialScenes?.some((entry) => entry.assetId === scene.assetId);
  const location = assets[scene.assetId];
  const reliability = geometryReliability(scene);
  const guidance = guidanceStatus(project, shot, assets, { aspect: project.settings.aspect });
  const warnings = resolved.issues.filter((issue) => issue.severity === "warning");
  const infos = resolved.issues.filter((issue) => issue.severity === "info");
  const dependentShots = project.shots.filter((entry) => entry.id !== shot.id && entry.assetIds.includes(scene.assetId) && (entry.blocking || entry.spatialGuidance || entry.cameraViewId || entry.cameraAzimuth !== undefined));

  const saveBlocking = async (patch: Partial<NonNullable<Shot["blocking"]>>) => {
    setBusy(true); setError("");
    try { await patchShot(shot.id, { blocking: { ...(shot.blocking ?? {}), ...patch } }); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const saveEstimatedScene = async () => {
    if (!location) return;
    setBusy(true); setError("");
    try {
      const proxy = suggestProxyScene(project, location);
      await api("/api/projects/" + project.id + "/spatial", {
        body: {
          action: "scene", assetId: location.id, anchors: proxy.anchors,
          cameras: project.spatialScenes?.find((entry) => entry.assetId === location.id)?.cameras ?? [],
          geometry: proxy.geometry, lightingStates: proxy.lightingStates, subjects: proxy.subjects ?? [], unobserved: proxy.unobserved,
          coordinateSystem: proxy.coordinateSystem ?? DEFAULT_COORDINATE_SYSTEM,
          provider: { ...(proxy.provider ?? { id: "proxy-auto", mode: "proxy", generatedAt: "" }), generatedAt: new Date().toISOString() },
        },
      });
      await reload();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const before = [...(shot.blocking?.before ?? [])];
  const setAnchor = (assetId: string, anchorId: string, mode: "before" | "after") => {
    const list = mode === "before" ? before : [...(shot.blocking?.after ?? [])];
    const others = list.filter((pose) => pose.assetId !== assetId);
    const next = anchorId ? [...others, { assetId, anchorId }] : others;
    void saveBlocking(mode === "before" ? { before: next } : { after: next });
  };
  const entities = shot.assetIds.filter((id) => assets[id] && assets[id].kind !== "location" && assets[id].kind !== "style");
  const cameraOptions = [
    { value: "", label: "Sin cámara virtual" },
    ...(scene.cameras ?? []).map((camera) => ({ value: camera.id, label: camera.name })),
  ];
  const renderProxy = async () => {
    setBusy(true); setError("");
    try { await api("/api/projects/" + project.id + "/spatial", { body: { action: "render", shotId: shot.id } }); await reload(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const setGuidanceMode = async (mode: "auto" | "off") => {
    setBusy(true); setError("");
    try { await patchShot(shot.id, { spatialGuidance: { ...(shot.spatialGuidance ?? {}), mode } }); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return <NativeDisclosure
    title="Puesta en escena espacial"
    peek={warnings.length ? `${warnings.length} aviso${warnings.length === 1 ? "" : "s"} · ${saved ? (reliability === "declared" ? "geometría definida" : "geometría estimada") : "proxy estimado"}` : resolved.camera ? `Cámara y capas · ${guidance.fresh ? "guía al día" : "sin guía"}` : "Anclas del lugar"}
  >
    <div className="stack-s">
      {error && <p role="alert" className="hint">{error}</p>}
      <div className="row" style={{ flexWrap: "wrap" }}>
        <span className={`badge ${saved ? "badge--ok" : ""}`}>{saved ? "Plano guardado" : "Proxy estimado automático"}</span>
        <span className="badge">{reliability === "declared" ? "Geometría definida" : reliability === "estimated" ? "Geometría estimada" : "Sin geometría"}</span>
        <span className="hint">Proveedor: {scene.provider?.mode === "proxy" ? "proxy determinista" : scene.provider?.id ?? "plano guardado"}</span>
      </div>
      {!saved && (
        <div className="row">
          <Button variant="default" size="sm" disabled={busy || !location} onClick={saveEstimatedScene}>Guardar plano estimado</Button>
          <span className="hint">Se derivan anclas y geometría de la descripción y el mapa; todo queda marcado como estimado.</span>
        </div>
      )}
      <img src={svgUrl(planSvg(scene, resolved, { width: 380, height: 240 }))} alt="Planta con cámara y bloqueo" style={{ width: "100%", borderRadius: 8, border: "1px solid var(--border)" }} />
      <span className="hint">Vista cenital declarada o estimada. No prueba perspectiva ni oclusión; úsala para revisar posiciones, eje y capas.</span>
      {resolved.camera && <span className="hint mono">Cámara ({resolved.camera.positionM.join(", ")}) → ({resolved.camera.targetM.join(", ")}) · {resolved.camera.focalLengthMm} mm · {resolved.camera.azimuth !== undefined ? `${Math.round(resolved.camera.azimuth)}°` : ""}</span>}
      {resolved.camera === undefined && <span className="hint">Sin cámara espacial: define una posición de cámara en el encuadre 3D para ver el frustum y generar guías.</span>}
      {warnings.map((issue, index) => <p key={index} className="hint" role="status" style={{ margin: 0 }}><span className="badge badge--warn">{issue.reliability === "declared" ? "Definido" : issue.reliability === "unknown" ? "Desconocido" : "Estimado"}</span> {issue.message}{issue.fix ? ` ${issue.fix}` : ""}</p>)}
      {infos.length > 0 && (
        <NativeDisclosure title={`Información y comprobaciones no verificables (${infos.length})`} className="disc--inner">
          <div className="stack-s">
            {infos.map((issue, index) => <p key={index} className="hint" role="status" style={{ margin: 0 }}>{issue.message}</p>)}
          </div>
        </NativeDisclosure>
      )}
      <NativeDisclosure title="Guía de encuadre" peek={guidance.fresh ? "Al día · se adjunta a modelos compatibles" : guidance.reason === "stale" ? "Desactualizada" : guidance.reason === "off" ? "Desactivada" : guidance.reason === "no-camera" ? "Falta cámara" : "Sin generar"} className="disc--inner">
        <div className="stack-s">
          {guidance.fresh ? (
            <div className="row">
              <span className="prep-thumb"><Thumb id={guidance.fresh.mediaId} fallback="·" /></span>
              <div className="stack-s">
                <span className="hint">Guía esquemática al día. Se envía solo a modelos que admiten referencias de contenido y nunca sustituye a la plancha, el decorado, la cara, el vestuario o el atrezo. <a href={mediaUrl(guidance.fresh.mediaId)} target="_blank" rel="noreferrer">Ver guía</a></span>
              </div>
            </div>
          ) : (
            <span className="hint">{guidance.reason === "stale" ? "La guía guardada ya no coincide con la cámara, el bloqueo, la luz o el lugar. Vuelve a generarla en «Encuadre espacial (3D)»; mientras tanto no se adjunta." : guidance.reason === "no-camera" ? "El plano necesita una cámara espacial para renderizar la guía." : "Aún no hay guía de encuadre para este plano. Ábrela desde «Encuadre espacial (3D)» si quieres una ayuda visual de composición."}</span>
          )}
          <div className="row">
            <Button variant="default" size="sm" disabled={busy} onClick={() => void setGuidanceMode(shot.spatialGuidance?.mode === "off" ? "auto" : "off")}>
              {busy ? "Guardando…" : shot.spatialGuidance?.mode === "off" ? "Activar guía espacial" : "Desactivar guía espacial en este plano"}
            </Button>
          </div>
        </div>
      </NativeDisclosure>
      <NativeDisclosure title="Vídeo de referencia 3D (profundidad y bloqueo)" peek={depthMotion ? `Mapa de profundidad ${depthMotion.spatialMotionReference?.durationS}s al día` : "Sin renderizar"} className="disc--inner">
        <div className="stack-s">
          <span className="hint">Renderiza en local el recorrido de cámara/bloqueo del plano a MP4: mapa de profundidad (más claro = más cerca, figura en cian) y guía de bloqueo en color. Sirve para revisar el movimiento y como referencia visual del 3D; no gasta créditos y no sustituye planchas, caras, vestuario ni atrezo.</span>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <Button variant="default" size="sm" disabled={motionBusy || !resolved.camera} onClick={() => void renderMotion()}>
              {motionBusy ? "Renderizando vídeo…" : "Generar vídeo de referencia 3D (gratis, local)"}
            </Button>
            <a className="btn btn--sm" href={`/estudio?project=${project.id}&shot=${shot.id}`} target="_blank" rel="noreferrer">Abrir estudio en directo ↗</a>
            {depthMotion && <span className="badge badge--ok">Al día · {depthMotion.spatialMotionReference?.width}×{depthMotion.spatialMotionReference?.height} · {depthMotion.spatialMotionReference?.fps} fps</span>}
          </div>
          {motionMessage && <p className="hint" role="status">{motionMessage}</p>}
          {depthMotion && (
            <div className="stack-s">
              <span className="label">Mapa de profundidad con figura de referencia</span>
              <video src={mediaUrl(depthMotion.mediaId)} controls muted loop playsInline style={{ width: "100%", borderRadius: 8, border: "1px solid var(--border)" }} />
              <span className="hint"><a href={mediaUrl(depthMotion.mediaId)} target="_blank" rel="noreferrer">Abrir MP4 de profundidad</a> · {depthMotion.name}</span>
            </div>
          )}
          {rgbMotion && (
            <div className="stack-s">
              <span className="label">Guía de bloqueo en color</span>
              <video src={mediaUrl(rgbMotion.mediaId)} controls muted loop playsInline style={{ width: "100%", borderRadius: 8, border: "1px solid var(--border)" }} />
              <span className="hint"><a href={mediaUrl(rgbMotion.mediaId)} target="_blank" rel="noreferrer">Abrir MP4 de bloqueo</a> · {rgbMotion.name}</span>
            </div>
          )}
        </div>
      </NativeDisclosure>
      {dependentShots.length > 0 && (
        <span className="hint">Otros planos que usan este lugar y su puesta en escena: {dependentShots.map((entry) => `«${entry.title}»`).join(", ")}.</span>
      )}
      <Field label="Cámara guardada">
        <Picker value={shot.blocking?.camera?.cameraId ?? ""} onChange={(value) => saveBlocking({
          camera: value ? { cameraId: value } : undefined,
        })} label="Cámara guardada" size="sm" options={cameraOptions} />
      </Field>
      {entities.map((id) => {
        const start = shot.blocking?.before?.find((pose) => pose.assetId === id)?.anchorId ?? "";
        const end = shot.blocking?.after?.find((pose) => pose.assetId === id)?.anchorId ?? "";
        const options = [{ value: "", label: "Sin ancla" }, ...scene.anchors.map((anchor) => ({ value: anchor.id, label: anchor.label }))];
        return <div key={id} className="stack-s">
          <span className="label">{assets[id].name}</span>
          <div className="row">
            <Picker value={start} onChange={(value) => setAnchor(id, value, "before")} label={"Inicio de " + assets[id].name} size="sm" options={options} />
            <Picker value={end} onChange={(value) => setAnchor(id, value, "after")} label={"Final de " + assets[id].name} size="sm" options={options} />
          </div>
        </div>;
      })}
      <div className="row">
        <Button variant="default" size="sm" disabled={busy} onClick={renderProxy}>Exportar planta esquemática</Button>
        {scene.anchors.length === 0 && <span className="hint">Guarda el plano estimado para obtener anclas.</span>}
      </div>
    </div>
  </NativeDisclosure>;
}
