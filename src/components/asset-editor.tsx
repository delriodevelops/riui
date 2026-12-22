"use client";
import { DropdownMenu } from "radix-ui";
import { CinemaPlayer } from "./cinema-player";
import { Button } from "@/components/ui/button";
import { InputControl, TextControl } from "@/components/ui/input";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Asset, AssetKind, RefRole, Resource } from "@/lib/domain/types";
import { REF_ROLES_BY_KIND } from "@/lib/domain/types";
import { DEFAULT_CLOCK_TIME, isClockAsset } from "@/lib/domain/clocks";
import { aspectLabel, referenceAspect } from "@/lib/domain/reference-aspects";
import { IMAGE_MODELS, estimateImageCost, imageModel, imageAspectOptions, recommendReferenceModel, VIDEO_MODELS, videoModel, VOICE_MODELS } from "@/lib/providers/catalog";
import type { SweepCompiled } from "@/lib/prompting/sweep";
import type { AssetCompiled } from "@/lib/prompting/assets";
import type { Generation } from "@/lib/domain/types";
import { api, mediaUrl, money, uploadFile } from "./api";
import { audioFile, imageFile, useFileDrop, videoFile } from "./drop";
import { CharacterPreparation } from "./character-preparation";
import { Icon } from "./icons";
import { useToast } from "./toast";
import { Copy, Disclosure, Field, Input, Issues, LinesField, Modal, NativeDisclosure, Picker, RefThumbs, TechFacts, TextArea, Thumb } from "./ui";

export const KIND_LABEL: Record<AssetKind, string> = { character: "Personaje", location: "Localización", prop: "Atrezo", style: "Estilo" };
export const KIND_PLURAL: Record<AssetKind, string> = { character: "Personajes", location: "Localizaciones", prop: "Atrezo", style: "Estilo" };

const ROLE: Record<RefRole, { label: string; help: string }> = {  face: { label: "Cara", help: "Face lock frontal sobre gris 18 %. Solo identidad." },
  outfit: { label: "Vestuario", help: "Cuerpo entero con la cara de la referencia. Solo ropa." },
  sheet: { label: "Hoja", help: "Tres paneles: frente sin cabeza, espalda, cara. La que usan los planos." },
  plate: { label: "Plancha", help: "El lugar vacío, vista principal." },
  reverse: { label: "Contraplano", help: "El mismo lugar visto desde el lado contrario. Genéralo desde la plancha para que la arquitectura, las vías y las columnas coincidan." },
  object: { label: "Objeto", help: "El objeto sobre gris; la escala va en texto." },
  style: { label: "Estilo", help: "Solo color y grano. Se sube, no se genera." },
  sweep: { label: "Barrido 360°", help: "Un giro completo por el lugar vacío. De él salen las planchas de cada ángulo." },
};
const ROLE_ICON: Record<RefRole, string> = {
  face: "face", outfit: "shirt", sheet: "assets", plate: "map", reverse: "rotate", object: "cube", style: "palette", sweep: "camera",
};

/**
 * Edits one asset. It lives in the library, so a change here reaches every
 * project and shot that uses it. Works inside a project (uses its bible and
 * image model) or from the library alone.
 */
export function AssetEditor({
  asset,
  onPatch,
  onReload,
  projectId,
  defaultModel,
  onGenerated,
  pending = [],
  onRemove,
  removeLabel = "Quitar del proyecto",
  sweep,
  lightStates = [],
}: {
  /** The project's light states; a location can have a plate variant for each one after the first. */
  lightStates?: string[];
  asset: Asset;
  onPatch: (patch: Omit<Partial<Asset>, "voice"> & { voice?: Asset["voice"] | null }) => Promise<void> | void;
  onReload: () => Promise<void>;
  projectId?: string;
  defaultModel: string;
  onGenerated: (g: Generation) => void;
  pending?: Generation[];
  onRemove?: () => void;
  removeLabel?: string;
  /** Locations inside a project: the 360° sweep and the angle plates taken from it. */
  sweep?: { videoModel: string; angles: Resource[]; reload: () => Promise<void> };
}) {
  const toast = useToast();
  const [genRole, setGenRole] = useState<RefRole | null>(null);
  const [genLight, setGenLight] = useState<string | undefined>(undefined);
  const roles: RefRole[] = asset.kind === "character" ? ["sheet", "face", "outfit"] : REF_ROLES_BY_KIND[asset.kind];

  const attach = async (role: RefRole, file: File) => {
    try {
      const m = await uploadFile(file);
      await onPatch({ refs: [{ role, mediaId: m.id, view: role === "reverse" ? "reverse" : role === "plate" ? "master" : undefined }, ...asset.refs.filter((r) => r.role !== role || !!r.light)] });
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };

  const [open, setOpen] = useState<"details" | "locks" | "voice" | "identity" | null>(null);
  const t = (k: "details" | "locks" | "voice" | "identity") => setOpen((o) => (o === k ? null : k));
  const slot = (role: RefRole) => {
    const ref = asset.refs.find((r) => r.role === role && !r.light);
    const busy = pending.some((g) => g.params.role === role && !g.params.variantId);
    return (
      <Slot
        key={role}
        role={role}
        mediaId={ref?.mediaId}
        busy={busy}
        canGenerate={role !== "style"}
        onUpload={(f) => attach(role, f)}
        onGenerate={() => {
          setGenLight(undefined);
          setGenRole(role);
        }}
        onClear={() => onPatch({ refs: asset.refs.filter((r) => r.role !== role || !!r.light) })}
      />
    );
  };
  return (
    <div>
      <div className="inspector__main" style={{ paddingTop: 20 }}>
        <div className="row">
          <span className="badge">{KIND_LABEL[asset.kind]}</span>
          <span className="spacer" />
          {onRemove && (
            <Button variant="ghost" size="sm" className="btn--danger" onClick={onRemove}>
              {removeLabel}
            </Button>
          )}
        </div>
        <InputControl className="title-input" defaultValue={asset.name} key={asset.name} aria-label="Nombre" onBlur={(e) => e.target.value.trim() && e.target.value !== asset.name && onPatch({ name: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
        {asset.kind === "character" && <CharacterPreparation key={asset.id} asset={asset} projectId={projectId} preferred={defaultModel} onReload={onReload} onVoice={() => setOpen("voice")} />}
        {asset.kind === "character" ? (
          <>
            <div className="field">
              <span className="label">Hoja de personaje</span>
              <div className="slots slots--hero">{slot("sheet")}</div>
              <span className="hint">Es la referencia que usan los planos: rostro, vestuario y proporciones en una sola imagen. Si cambia la ropa, actualiza la hoja.</span>
            </div>
            <div className="field">
              <span className="label">Referencias de apoyo</span>
              <div className="slots">
                {(["face", "outfit"] as RefRole[]).map(slot)}
              </div>
              <span className="hint">La cara fija la identidad; el vestuario, solo la ropa.</span>
            </div>
          </>
        ) : (
          <div className="field">
            <span className="label">Referencias</span>
            <div className="slots">
              {roles.map(slot)}
            </div>
            <span className="hint">{asset.kind === "location" ? "La plancha fija el lugar; el contraplano sale de editarla (mismo sitio). Si lo subes hecho aparte, verifica sus hitos." : "Sobre gris neutro; la escala va en texto."}</span>
          </div>
        )}
        {asset.kind === "location" && lightStates.length > 1 && (
          <div className="field">
            <span className="label">Plancha con otra luz</span>
            <div className="slots">
              {lightStates.slice(1).map((light) => {
                const ref = asset.refs.find((r) => r.role === "plate" && r.light?.toLowerCase() === light.toLowerCase());
                return (
                  <div key={light} className="stack-s">
                    <Slot
                      role="plate"
                      label={`Luz: ${light}`}
                      mediaId={ref?.mediaId}
                      busy={pending.some((g) => (g.params as { role?: string; light?: string }).role === "plate" && (g.params as { light?: string }).light === light)}
                      canGenerate={!!asset.refs.find((r) => r.role === "plate" && !r.light)}
                      onUpload={async (file) => {
                        const m = await uploadFile(file);
                        await onPatch({ refs: [{ role: "plate", mediaId: m.id, view: "master", light }, ...asset.refs.filter((r) => !(r.role === "plate" && r.light === light))] });
                      }}
                      onGenerate={() => {
                        setGenLight(light);
                        setGenRole("plate");
                      }}
                      onClear={() => onPatch({ refs: asset.refs.filter((r) => !(r.role === "plate" && r.light === light)) })}
                    />
                  </div>
                );
              })}
            </div>
            <span className="hint">La misma plancha con la luz de ese estado (una edición: el lugar no cambia). Los planos con esa luz la usan.</span>
          </div>
        )}
        {asset.kind === "location" && projectId && sweep && (
          <SweepCard asset={asset} projectId={projectId} {...sweep} busy={pending.some((g) => (g.params as { role?: string }).role === "sweep")} onStarted={onGenerated} onPatch={onPatch} />
        )}
      </div>
      <NativeDisclosure title="Descripción visual" peek={asset.description || "Sin definir"} defaultOpen={!asset.description}>
        <Field label="Cómo es" hint="En inglés. Lo visible, igual en todos los planos. Sin nombres ni edades.">
          <TextArea value={asset.description} onCommit={(description) => onPatch({ description })} rows={4} />
        </Field>
      </NativeDisclosure>
      <Disclosure icon="at" title="Mención, apodo y escala" peek={[asset.handle, asset.scale].filter(Boolean).join(" · ") || "Sin definir"} open={open === "details"} onToggle={() => t("details")}>
        <SlugInput value={asset.slug} onCommit={(slug) => onPatch({ slug })} />
        <Field label="Apodo visual" hint="Cómo se le llama en los prompts. El nombre nunca entra.">
          <Input value={asset.handle} onCommit={(handle) => onPatch({ handle })} placeholder="the woman in the garnet coat" />
        </Field>
        {asset.kind !== "style" && (
          <Field label="Escala real" hint={asset.kind === "character" ? "Altura y complexión." : "Medidas respecto al cuerpo. Sin ellas, lo grande sale de juguete."}>
            <Input value={asset.scale ?? ""} onCommit={(scale) => onPatch({ scale })} placeholder={asset.kind === "location" ? "the locomotive is 4.3 m tall" : "knee-high, 60 cm wide"} />
          </Field>
        )}
        {isClockAsset(asset) && (
          <Field label="Hora fija del reloj" hint={`En inglés, igual en todos los planos y clips donde salga (por defecto: ${DEFAULT_CLOCK_TIME}).`}>
            <Input value={asset.clockTime ?? ""} onCommit={(clockTime) => onPatch({ clockTime })} placeholder={DEFAULT_CLOCK_TIME} />
          </Field>
        )}
      </Disclosure>
      <Disclosure icon="shield" title="Lo que nunca cambia" peek={asset.locks.length ? `${asset.locks.length} · ${asset.locks[0]}` : "Nada fijado"} open={open === "locks"} onToggle={() => t("locks")}>
        <LinesField label="Una por línea" hint="El abrigo abotonado, una sola correa…" value={asset.locks} onCommit={(locks) => onPatch({ locks })} />
      </Disclosure>
      {asset.kind === "character" && (
        <Disclosure icon="assets" title="Detalles de identidad" peek={asset.dentalReference === "slightly-parted" ? "Dentadura visible" : "Labios cerrados"} open={open === "identity"} onToggle={() => t("identity")}>
              <label className="row">
                <InputControl type="checkbox" checked={asset.dentalReference === "slightly-parted"} onChange={(e) => onPatch({ dentalReference: e.target.checked ? "slightly-parted" : "closed" })} />
                Mostrar dentadura en la referencia
              </label>
              <p className="hint">Afecta a las próximas imágenes de cara y hoja. {asset.tags.includes("habla") ? "Puede ayudar si los dientes se ven al hablar. " : ""}Las referencias guardadas se conservan.</p>
        </Disclosure>
      )}
      {asset.kind === "character" && (
        <Disclosure icon="mic" title="Voz" peek={asset.voice?.sheetVideoMediaId ? "Lista · con hoja de voz" : asset.voice?.clipMediaId ? "Lista · sin hoja de voz" : "Solo si habla"} open={open === "voice"} onToggle={() => t("voice")}>
          <VoiceCard asset={asset} onPatch={onPatch} onReload={onReload} />
        </Disclosure>
      )}

      {genRole && (
        <GenerateRef
          asset={asset}
          role={genRole}
          light={genLight}
          projectId={projectId}
          defaultModel={defaultModel}
          onClose={() => setGenRole(null)}
          onStarted={(g) => {
            onGenerated(g);
            setGenRole(null);
          }}
        />
      )}
    </div>
  );
}

function Slot({ role, label, mediaId, busy, canGenerate, onUpload, onGenerate, onClear }: { role: RefRole; label?: string; mediaId?: string; busy: boolean; canGenerate: boolean; onUpload: (f: File) => void; onGenerate: () => void; onClear: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const drop = useFileDrop({
    disabled: busy,
    accept: imageFile,
    onFiles: (files) => {
      const image = files.find(imageFile);
      if (image) onUpload(image);
    },
  });
  return (
    <div className="slot" data-role={role}>
      <Button className={`slot__img${mediaId ? " has" : ""}${drop.over ? " is-over" : ""}`} {...drop.handlers} disabled={busy} aria-label={mediaId ? `Abrir referencia: ${label ?? ROLE[role].label}` : `Subir referencia: ${label ?? ROLE[role].label}`} onClick={() => (mediaId ? window.open(mediaUrl(mediaId), "_blank") : file.current?.click())} title={ROLE[role].help + " · también puedes soltar una imagen aquí"}>
        {mediaId ? <img src={mediaUrl(mediaId)} alt={ROLE[role].label} /> : <Icon name="upload" size={16} />}
        {drop.over && <span className="slot__drop">Suelta la imagen</span>}
        {busy && (
          <span className="frame__overlay">
            <span className="row">
              <span className="spinner" /> Generando
            </span>
          </span>
        )}
      </Button>
      <div className="slot__row">
        <span className="label"><Icon name={ROLE_ICON[role]} size={12} /> {label ?? ROLE[role].label}</span>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button variant="ghost" size="sm" disabled={busy} aria-label={`Opciones de ${label ?? ROLE[role].label}`}>
              {mediaId ? "Editar" : "Añadir"}
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="studio-tools" align="end" sideOffset={4}>
              <DropdownMenu.Item onSelect={() => file.current?.click()}>{mediaId ? "Cambiar imagen" : "Subir imagen"}</DropdownMenu.Item>
              {canGenerate && <DropdownMenu.Item onSelect={onGenerate}>Preparar generación</DropdownMenu.Item>}
              {mediaId && <DropdownMenu.Item onSelect={onClear}>Quitar referencia</DropdownMenu.Item>}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      <InputControl ref={file} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onUpload(e.target.files[0])} />
    </div>
  );
}

/**
 * The 360° sweep (production bible §9): one pan around the empty place,
 * starting on its plate. Its frames become angle plates with their own @slug,
 * and the 180° one can be the reverse plate.
 */
function SweepCard({
  asset,
  projectId,
  videoModel: defaultModel,
  angles,
  reload,
  busy,
  onStarted,
  onPatch,
}: {
  asset: Asset;
  projectId: string;
  videoModel: string;
  angles: Resource[];
  reload: () => Promise<void>;
  busy: boolean;
  onStarted: (g: Generation) => void;
  onPatch: (patch: Partial<Asset>) => Promise<void> | void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const sweepRef = asset.refs.find((r) => r.role === "sweep");
  const plate = asset.refs.find((r) => r.role === "plate");
  const reverse = asset.refs.find((r) => r.role === "reverse");

  const takeAngles = async () => {
    setWorking(true);
    try {
      const r = await api<{ resources: Resource[] }>(`/api/library/${asset.id}/sweep/angles`, { body: { projectId } });
      await reload();
      toast(`${r.resources.length} ángulos guardados con su @`, "ok");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setWorking(false);
    }
  };
  const asReverse = async (mediaId: string) => {
    await onPatch({ refs: [{ role: "reverse", mediaId, view: "reverse" }, ...asset.refs.filter((r) => r.role !== "reverse")] });
    toast("Contraplano actualizado", "ok");
  };

  const fileRef = useRef<HTMLInputElement>(null);
  const upload = async (file: File) => {
    setWorking(true);
    try {
      const m = await uploadFile(file);
      if (!m.mime.startsWith("video/")) throw new Error("Sube un vídeo (mp4, mov, webm)");
      await onPatch({ refs: [{ role: "sweep", mediaId: m.id, view: "360" }, ...asset.refs.filter((r) => r.role !== "sweep")] });
      toast("Barrido subido. Saca los ángulos.", "ok");
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setWorking(false);
    }
  };
  const uploadButton = (
    <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()} disabled={working} title="Vídeo hecho fuera, por ejemplo en ElevenLabs con el prompt del barrido y la plancha como primer fotograma">
      <Icon name="upload" size={13} /> Subir vídeo
    </Button>
  );

  const videoDrop = useFileDrop({
    disabled: working,
    accept: videoFile,
    onFiles: (files) => {
      const video = files.find(videoFile);
      if (video) void upload(video);
    },
  });
  const sorted = [...angles].sort((a, b) => (a.sweep?.angle ?? 0) - (b.sweep?.angle ?? 0));
  return (
    <div className={`field sweep${videoDrop.over ? " is-over" : ""}`} {...videoDrop.handlers}>
      <InputControl
        ref={fileRef}
        type="file"
        accept="video/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) upload(f);
        }}
      />
      <span className="label">
        Barrido 360°{videoDrop.over && <span className="hint"> · suelta el vídeo para subirlo</span>}
        {sweepRef && !busy && (
          <span className="row" style={{ gap: 2 }}>
            {uploadButton}
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
              Repetir
            </Button>
          </span>
        )}
      </span>
      {busy ? (
        <div className="sweep__empty row muted">
          <span className="spinner" /> Generando el barrido…
        </div>
      ) : sweepRef ? (
        <>
          <CinemaPlayer key={sweepRef.mediaId} title={"Barrido del lugar"} src={mediaUrl(sweepRef.mediaId)!} muted loop />
          {sorted.length ? (
            <div className="sweep__angles">
              {sorted.map((r) => (
                <figure key={r.id} className={reverse?.mediaId === r.mediaId ? "is-reverse" : ""}>
                  <img src={mediaUrl(r.mediaId)} alt={r.name} />
                  <figcaption>
                    <code className="mono">@{r.slug}</code>
                    {reverse?.mediaId === r.mediaId ? (
                      <span className="hint">contraplano</span>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => asReverse(r.mediaId)} title="Usar como contraplano del lugar">
                        Contraplano
                      </Button>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : null}
          <div className="row">
            <Button variant="default" size="sm" onClick={takeAngles} disabled={working}>
              {working ? <span className="spinner" /> : null} {sorted.length ? "Volver a sacar los ángulos" : "Sacar 8 ángulos"}
            </Button>
            <span className="hint">Gratis. Cada ángulo queda con su @ para usarlo en cualquier plano.</span>
          </div>
        </>
      ) : (
        <div className="sweep__empty">
          <p className="hint" style={{ margin: 0 }}>
            Un giro completo por el lugar vacío, en un solo vídeo. De él salen las planchas de cada ángulo: así el contraplano y los planos laterales son el mismo sitio, no uno parecido.
          </p>
          <div className="row">
            <Button variant="default" size="sm" onClick={() => setOpen(true)} disabled={!plate} title={plate ? "" : "Primero la plancha"}>
              <Icon name="sparkle" size={13} /> Generar barrido
            </Button>
            {uploadButton}
          </div>
          {!plate && <span className="hint">Primero la plancha: el giro empieza en ella.</span>}
        </div>
      )}
      {open && <GenerateSweep asset={asset} projectId={projectId} defaultModel={defaultModel} onClose={() => setOpen(false)} onStarted={(g) => { onStarted(g); setOpen(false); }} />}
    </div>
  );
}

function GenerateSweep({ asset, projectId, defaultModel, onClose, onStarted }: { asset: Asset; projectId: string; defaultModel: string; onClose: () => void; onStarted: (g: Generation) => void }) {
  const toast = useToast();
  const [model, setModel] = useState(defaultModel);
  const [compiled, setCompiled] = useState<(SweepCompiled & { cost: number | null }) | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setCompiled(null);
    api<SweepCompiled & { cost: number | null }>(`/api/library/${asset.id}/sweep`, { body: { projectId, model, preview: true } })
      .then(setCompiled)
      .catch((e) => toast((e as Error).message, "err"));
  }, [asset.id, projectId, model]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = videoModel(model);
  const go = async () => {
    setBusy(true);
    try {
      const g = await api<Generation>(`/api/library/${asset.id}/sweep`, { body: { projectId, model } });
      toast("Barrido en cola");
      onStarted(g);
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={`Barrido 360° · ${asset.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={go} disabled={busy || !compiled}>
            {busy ? <span className="spinner" /> : <Icon name="sparkle" size={14} />} Generar <span className="cost">{money(compiled?.cost ?? null)}</span>
          </Button>
        </>
      }
    >
      <div className="field">
        <span className="label">Modelo de vídeo</span>
        <Picker
          value={model}
          onChange={setModel}
          label="Modelo de vídeo"
          options={VIDEO_MODELS.map((x) => ({ value: x.id, label: x.label, hint: x.bestFor }))}
        />
        {m?.bestFor && <span className="hint">{m.bestFor}</span>}
      </div>
      {!compiled ? (
        <div className="row muted">
          <span className="spinner" /> Compilando…
        </div>
      ) : (
        <>
          <div className="row">
            <span className="badge badge--accent">{compiled.duration} s · empieza en la plancha</span>
            <span className="spacer" />
            <Copy text={compiled.prompt} />
          </div>
          <Issues issues={compiled.issues} />
          <TextControl className="textarea textarea--mono" rows={10} value={compiled.prompt} readOnly />
          <ElsewhereHint items={compiled.startFrame ? [{ id: compiled.startFrame, label: "primer fotograma" }] : []} what="la plancha como primer fotograma" upload="«Subir vídeo» en Barrido 360°" />
        </>
      )}
    </Modal>
  );
}

function GenerateRef({ asset, role, light, projectId, defaultModel, onClose, onStarted }: { asset: Asset; role: RefRole; light?: string; projectId?: string; defaultModel: string; onClose: () => void; onStarted: (g: Generation) => void }) {
  const toast = useToast();
  const [selectedModel, setModel] = useState<string>();
  const [selectedAspect, setAspect] = useState<string>();
  const [compiled, setCompiled] = useState<AssetCompiled | null>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [techOpen, setTechOpen] = useState(false);
  const recommended = recommendReferenceModel(role, defaultModel, compiled?.refs.length ?? 0);
  const model = selectedModel ?? recommended.model.id;
  const m = imageModel(model);
  const aspectOptions = imageAspectOptions(m);
  const defaultAspect = referenceAspect(role);
  const fallbackAspect = aspectOptions.includes(defaultAspect) ? defaultAspect : aspectOptions[0] ?? defaultAspect;
  const aspect = selectedAspect && aspectOptions.includes(selectedAspect) ? selectedAspect : fallbackAspect;

  useEffect(() => {
    api<AssetCompiled>(`/api/library/${asset.id}/generate`, { body: { role, light, model, projectId, preview: true } })
      .then((c) => {
        setCompiled(c);
        setPrompt(c.prompt);
      })
      .catch((e) => toast((e as Error).message, "err"));
  }, [asset.id, role, light, projectId, model]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickModel = (value: string) => {
    setModel(value);
    const nextOptions = imageAspectOptions(imageModel(value));
    if (selectedAspect && nextOptions.length && !nextOptions.includes(selectedAspect)) {
      setAspect(nextOptions.includes(defaultAspect) ? undefined : nextOptions[0]);
    }
  };
  const cost = m ? estimateImageCost(m) : null;
  const go = async () => {
    setBusy(true);
    try {
      const g = await api<Generation>(`/api/library/${asset.id}/generate`, { body: { role, light, model, aspect, projectId, prompt: prompt === compiled?.prompt ? undefined : prompt } });
      toast(`${ROLE[role].label} en cola`);
      onStarted(g);
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={`Generar ${ROLE[role].label.toLowerCase()} · ${asset.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={go} disabled={busy || !compiled}>
            {busy ? <span className="spinner" /> : <Icon name="sparkle" size={14} />} Generar <span className="cost">{money(cost)}</span>
          </Button>
        </>
      }
    >
      <div className="grid2">
        <div className="field">
          <span className="label">Modelo</span>
          <Picker
            value={model}
            onChange={pickModel}
            label="Modelo"
            options={IMAGE_MODELS.map((x) => ({ value: x.id, label: x.label, hint: x.bestFor }))}
          />
          <span className="hint">{selectedModel ? m?.bestFor : recommended.reason}</span>
        </div>
        <div className="field">
          <span className="label">Proporción</span>
          <Picker
            value={aspect}
            onChange={setAspect}
            label="Proporción"
            options={aspectOptions.map((value) => ({
              value,
              label: aspectLabel(value),
              hint: value === defaultAspect ? `Recomendado para ${ROLE[role].label.toLowerCase()}` : undefined,
            }))}
          />
          <span className="hint">{aspectLabel(aspect)} · va en el modelo, no en el prompt.</span>
        </div>
      </div>
      {!compiled ? (
        <div className="row muted">
          <span className="spinner" /> Compilando con la skill…
        </div>
      ) : (
        <>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <span className="badge badge--accent">skill · {compiled.skill}</span>
            <span className="badge">{aspectLabel(aspect)}</span>
            <span className="hint">{compiled.refs.length} referencia{compiled.refs.length === 1 ? "" : "s"} adjunta{compiled.refs.length === 1 ? "" : "s"}</span>
            <span className="spacer" />
            <Copy text={prompt} />
          </div>
          <Issues issues={compiled.issues} />
          <Disclosure
            title="Prompt técnico"
            peek={`${m?.label ?? model} · ${aspectLabel(aspect)} · ${compiled.skill} · ${compiled.refs.length} ref.`}
            open={techOpen}
            onToggle={() => setTechOpen((value) => !value)}
            className="disc--box"
          >
            <TechFacts rows={[
              { label: "Modelo", value: m?.label ?? model },
              { label: "Proporción", value: aspectLabel(aspect) },
              { label: "Skill", value: compiled.skill },
              { label: "Referencias", value: `${compiled.refs.length}` },
              { label: "Coste estimado", value: money(cost) },
            ]} />
            <div className="field">
              <span className="label">Referencias adjuntas, en orden</span>
              <RefThumbs ids={compiled.refs} />
            </div>
            <div className="field">
              <span className="label">
                <span>Prompt editable</span>
                <span className="hint mono">{prompt.length} caracteres</span>
              </span>
              <TextControl className="textarea textarea--mono" rows={10} value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Prompt técnico" />
              <span className="hint">Puedes ajustarlo antes de generar. Si lo generas fuera, copia el prompt y adjunta las referencias en este orden.</span>
            </div>
          </Disclosure>
          <ElsewhereHint items={compiled.refs.map((id, i) => ({ id, label: `imagen ${i + 1}` }))} what={compiled.refs.length ? "estas imágenes en este orden" : "nada más (va solo con texto)"} upload="el botón de subir de esta referencia" />
        </>
      )}
    </Modal>
  );
}

function VoiceCard({ asset, onPatch, onReload }: {
  asset: Asset;
  onPatch: (patch: { voice?: Asset["voice"] | null }) => Promise<void> | void;
  onReload: () => Promise<void>;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const v = asset.voice ?? { provider: "elevenlabs", design: "", sample: "" };
  const sheet = asset.refs.find((r) => r.role === "sheet");
  const face = asset.refs.find((r) => r.role === "face");
  const set = (patch: Partial<NonNullable<Asset["voice"]>>) => onPatch({ voice: { ...v, ...patch } });
  const fileRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLInputElement>(null);
  const copySheetPrompt = async () => {
    try {
      const r = await api<{ prompt: string; seconds: number }>(`/api/library/${asset.id}/voice`);
      await navigator.clipboard.writeText(r.prompt);
      toast(`Prompt de la hoja copiado (${r.seconds} s, 16:9, 720p)`, "ok");
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  const attachSheetFile = async (file: File) => {
    setBusy(true);
    try {
      const m = await uploadFile(file);
      await api(`/api/library/${asset.id}/voice`, { body: { sheetMediaId: m.id } });
      toast("Hoja de voz adjunta", "ok");
      await onReload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };
  const generate = async (file?: File) => {
    setBusy(true);
    try {
      const body = file ? { mediaId: (await uploadFile(file)).id } : {};
      await api(`/api/library/${asset.id}/voice`, { body });
      toast(file ? "Clip subido y vídeo de voz listo" : "Voz y vídeo de voz listos", "ok");
      await onReload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  };
  const attachSheet = async (file: File) => {
    if (!videoFile(file)) { toast("Sube un vídeo (mp4, mov, webm)", "err"); return; }
    await attachSheetFile(file);
  };
  const voiceDrop = useFileDrop({
    disabled: busy,
    onFiles: (files) => {
      const video = files.find(videoFile);
      if (video && v.videoMediaId) { void attachSheetFile(video); return; }
      const audio = files.find(audioFile);
      if (audio) { void generate(audio); return; }
      if (video) toast("Genera o sube primero el clip de voz; después podrás soltar la hoja de voz.", "info");
      else toast("Suelta un audio (mp3, wav, m4a…) o la hoja de voz en vídeo.", "err");
    },
  });
  return (
    <>
      <div className={`stack voice-drop${voiceDrop.over ? " is-over" : ""}`} {...voiceDrop.handlers}>
        <Field label="Diseño de la voz" aside={<span className="badge">inglés</span>} hint="Sexo, rango de edad visible, acento, timbre y actitud.">
          <TextArea value={v.design} onCommit={(design) => set({ design })} placeholder="Female, late twenties, soft Castilian Spanish accent, low warm timbre, restrained" />
        </Field>
        <Field label="Frase de muestra" hint="Pangrama fonético con etiquetas de emoción ([whispers], [sighs]…). De 5 a 15 s leído.">
          <TextArea value={v.sample} onCommit={(sample) => set({ sample })} />
        </Field>
        <Field label="Id de voz de ElevenLabs" hint={`Opcional. Con cuenta propia: voz diseñada o clonada. Sin ella: ${VOICE_MODELS[1].label}.`}>
          <Input value={v.voiceId ?? ""} onCommit={(voiceId) => set({ voiceId: voiceId || undefined })} />
        </Field>
        {v.clipMediaId && (
          <div className="stack-s">
            <span className="label">Clip de referencia</span>
            <CinemaPlayer key={v.clipMediaId} title={"Voz de referencia"} src={mediaUrl(v.clipMediaId)!} audio />
            {v.videoMediaId && (
              <a className="btn btn--ghost btn--sm" href={mediaUrl(v.videoMediaId)} download={`${asset.slug}-voz.mp4`}>
                <Icon name="download" size={14} /> Descargar vídeo de voz
              </a>
            )}
          </div>
        )}
        {v.videoMediaId && (
          <div className="stack-s">
            <span className="label">Hoja de voz</span>
            {v.sheetVideoMediaId ? (
              <>
                <CinemaPlayer key={v.sheetVideoMediaId} title={"Hoja de voz"} src={mediaUrl(v.sheetVideoMediaId)!} />
                <span className="hint">Cuando el proyecto usa hojas de voz, este vídeo aporta cara, voz e interpretación. El vestuario sigue en la hoja de personaje.</span>
              </>
            ) : (
              <span className="hint">Genera la hoja fuera con el prompt compilado y las referencias en este orden. Adjunta el resultado con «Subir hoja».</span>
            )}
            {sheet ? (
              <div className="row" style={{ flexWrap: "wrap" }} aria-label="Descargar referencias de la hoja de voz">
                <a className="btn btn--sm" href={mediaUrl(sheet.mediaId)} download><Icon name="download" size={13} /> @image1 Hoja</a>
                {face && <a className="btn btn--sm" href={mediaUrl(face.mediaId)} download><Icon name="download" size={13} /> @image2 Cara</a>}
                <a className="btn btn--sm" href={mediaUrl(v.videoMediaId)} download={`${asset.slug}-voz.mp4`}><Icon name="download" size={13} /> @video1 Voz</a>
              </div>
            ) : <span className="hint">Añade la hoja de personaje para compilar la hoja de voz.</span>}
            <div className="row">
              <Button variant="ghost" onClick={copySheetPrompt} disabled={busy || !sheet}>
                <Icon name="copy" size={14} /> Copiar prompt
              </Button>
              <Button variant="ghost" onClick={() => sheetRef.current?.click()} disabled={busy}>
                <Icon name="upload" size={14} /> {v.sheetVideoMediaId ? "Cambiar hoja" : "Subir hoja"}
              </Button>
              <InputControl ref={sheetRef} type="file" accept="video/*" hidden onChange={(e) => e.target.files?.[0] && attachSheet(e.target.files[0])} />
            </div>
          </div>
        )}
        <div className="row">
          <Button variant="default" onClick={() => generate()} disabled={busy || !v.sample.trim()}>
            {busy ? <span className="spinner" /> : <Icon name="mic" size={14} />} {v.clipMediaId ? "Regenerar voz" : "Generar voz"}
          </Button>
          <Button variant="ghost" onClick={() => fileRef.current?.click()} disabled={busy} title="Clip hecho fuera, por ejemplo en la web de ElevenLabs con la voz diseñada y la frase de muestra">
            <Icon name="upload" size={14} /> Subir clip
          </Button>
          <InputControl ref={fileRef} type="file" accept="audio/*" hidden onChange={(e) => e.target.files?.[0] && generate(e.target.files[0])} />
        </div>
        <span className="hint">Puedes soltar un audio o la hoja de voz aquí. RIUI convierte la muestra subida a un MP4 negro de 720p. <Link className="help-link" href="/guia#hoja-voz" target="_blank">Cómo preparar una hoja de voz</Link></span>
      </div>
    </>
  );
}

/**
 * The @slug of an asset, shot or resource: how it is called from any text
 * field. Lower-case, digits and hyphens; the server checks it is unique.
 */
export function SlugInput({ value, onCommit }: { value: string; onCommit: (slug: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const clean = (s: string) => s.toLowerCase().replace(/^@/, "").replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-");
  const commit = () => {
    const next = clean(v).replace(/^-+|-+$/g, "");
    if (next && next !== value) onCommit(next);
    else setV(value);
  };
  return (
    <label className="slug-input" title="Escribe @ en cualquier campo para llamarlo">
      <Icon name="at" size={13} />
      <InputControl value={v} onChange={(e) => setV(clean(e.target.value))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} aria-label="Identificador para mencionar con @" spellCheck={false} maxLength={32} />
      <Copy text={`@${value}`} />
    </label>
  );
}

/** Card used in asset grids (project and library). */
export function AssetCard({ asset, selected, onClick }: { asset: Asset; selected?: boolean; onClick: () => void }) {
  const cover = asset.refs.find((r) => r.role === "sheet") ?? asset.refs.find((r) => r.role === "face" || r.role === "plate" || r.role === "object") ?? asset.refs[0];
  return (
    <Button className="asset-card" aria-pressed={selected} onClick={onClick}>
      <div className="asset-card__img" data-face={cover?.role === "face"}>
        <Thumb id={cover?.mediaId} fallback={<Icon name="image" size={20} />} />
      </div>
      <div className="asset-card__meta">
        <b>{asset.name}</b>
        <span>
          <span className="mono">@{asset.slug}</span> · {asset.refs.length ? `${asset.refs.length} ref.` : "sin referencias"}
        </span>
      </div>
    </Button>
  );
}


/**
 * For people who generate in another app (e.g. ElevenLabs on the web, no API):
 * the compiled prompt is copied above; this lists the reference files to attach
 * there, downloadable, and where to bring the result back.
 */
export function ElsewhereHint({ items, what, upload }: { items: { id: string; label: string }[]; what: string; upload: string }) {
  return (
    <div className="elsewhere">
      <span className="hint">
        <b>¿Lo generas fuera (por ejemplo, en ElevenLabs)?</b> Copia el prompt, adjunta {what} y trae el resultado con {upload}.
      </span>
      {items.length > 0 && (
        <div className="elsewhere__refs">
          {items.map(({ id, label }) => (
            <a key={id} href={mediaUrl(id)} download className="elsewhere__ref" title="Descargar">
              <img src={mediaUrl(id)} alt="" />
              <span className="mono">{label}</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
