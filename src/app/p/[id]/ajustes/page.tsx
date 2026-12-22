"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useProject } from "@/components/project-context";
import { Topbar } from "@/components/topbar";
import { Field, Input, Picker } from "@/components/ui";
import { ThemeSelect } from "@/components/theme";
import { ProviderIcon } from "@/components/provider-icon";
import { api } from "@/components/api";
import { IMAGE_MODELS, VIDEO_MODELS } from "@/lib/providers/catalog";
import type { ProjectSettings } from "@/lib/domain/types";

/** Project defaults: which models, format and quality. Every shot can still pick another model in its Prompt tab. */
export default function ProjectSettingsPage() {
  const { project, patchProject } = useProject();
  const router = useRouter();
  const s = project.settings;
  const set = (patch: Partial<ProjectSettings>) => patchProject({ settings: patch });
  const [providers, setProviders] = useState<{ id: string; label: string; available: boolean }[]>([]);
  const [providersLoaded, setProvidersLoaded] = useState(false);
  const [providerError, setProviderError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const loadProviders = async () => {
    try {
      const result = await api<{ providers: typeof providers }>("/api/settings");
      setProviders(result.providers);
      setProvidersLoaded(true);
      setProviderError("");
    } catch (e) {
      setProviderError((e as Error).message);
    }
  };
  useEffect(() => {
    void loadProviders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ok = (id: string) => providers.find((p) => p.id === id)?.available ?? true;
  const im = IMAGE_MODELS.find((m) => m.id === s.imageModel);
  const vm = VIDEO_MODELS.find((m) => m.id === s.videoModel);

  return (
    <>
      <Topbar title="Ajustes del proyecto" />
      <div className="page">
        <div className="page__inner stack settings-page" style={{ maxWidth: 760 }}>
          <div className="card">
            <div className="card__head">
              <h3>Proyecto</h3>
            </div>
            <div className="card__body stack">
              <Field label="Nombre">
                <Input value={project.name} onCommit={(name) => name.trim() && patchProject({ name })} />
              </Field>
            </div>
          </div>
          <div className="card">
            <div className="card__head">
              <h3>Modelos por defecto</h3>
              <span className="spacer" />
              <Link href="/ajustes" className="hint">Claves y proveedores →</Link>
            </div>
            <div className="card__body stack">
              {providerError && <div className="issue" role="alert"><span className="dot dot--err" /><div>No pude comprobar las claves de los proveedores: {providerError}<Button variant="default" size="sm" onClick={() => void loadProviders()}>Reintentar</Button></div></div>}
              <Field label="Fotogramas de plano" hint={`${im?.bestFor ?? ""} Es el modelo base para fotogramas. Los assets siguen recomendaciones por tarea: Nano Banana para cara y hoja; Seedream para vestuario, lugares y atrezo.`}>
                <Picker
                  value={s.imageModel}
                  onChange={(value) => set({ imageModel: value })}
                  label="Fotogramas de plano"
                  options={IMAGE_MODELS.map((m) => ({
                    value: m.id,
                    label: `${m.label}${providersLoaded && !ok(m.provider) ? " — falta la clave" : ""}`,
                    hint: m.bestFor,
                    icon: <ProviderIcon id={m.provider} size={15} />,
                  }))}
                />
              </Field>
              <Field label="Vídeo" hint={vm ? `${vm.bestFor} Skill: ${vm.skill}. ${vm.minDuration}–${vm.maxDuration} s.` : undefined}>
                <Picker
                  value={s.videoModel}
                  onChange={(value) => set({ videoModel: value })}
                  label="Vídeo"
                  options={VIDEO_MODELS.map((m) => ({
                    value: m.id,
                    label: `${m.label}${providersLoaded && !ok(m.provider) ? " — falta la clave" : ""}`,
                    hint: m.bestFor,
                    icon: <ProviderIcon id={m.provider} size={15} />,
                  }))}
                />
              </Field>
            </div>
          </div>
          <div className="card">
            <div className="card__head">
              <h3>Formato y calidad</h3>
            </div>
            <div className="card__body grid2">
              <Field label="Relación de aspecto">
                <Picker
                  value={s.aspect}
                  onChange={(value) => set({ aspect: value as ProjectSettings["aspect"] })}
                  label="Relación de aspecto"
                  options={["16:9", "2.35:1", "4:3", "1:1", "9:16"].map((a) => ({ value: a, label: a }))}
                />
              </Field>
              <Field label="Resolución de vídeo">
                <Picker
                  value={s.videoResolution}
                  onChange={(value) => set({ videoResolution: value as ProjectSettings["videoResolution"] })}
                  label="Resolución de vídeo"
                  options={["480p", "720p", "1080p"].map((a) => ({ value: a, label: a }))}
                />
              </Field>
              <label className="row" style={{ gridColumn: "1 / -1", cursor: "pointer" }}>
                <InputControl type="checkbox" checked={s.draft} onChange={(e) => set({ draft: e.target.checked })} />
                <span>
                  <b style={{ fontSize: "var(--fs-s)" }}>Modo borrador</b>
                  <span className="hint" style={{ display: "block" }}>Vídeos a 480p o en el modo borrador del modelo: para iterar barato. Desactívalo para los finales.</span>
                </span>
              </label>
              <label className="row" style={{ gridColumn: "1 / -1", cursor: "pointer" }}>
                <InputControl type="checkbox" checked={s.voiceSheets !== false} onChange={(e) => set({ voiceSheets: e.target.checked })} />
                <span>
                  <b style={{ fontSize: "var(--fs-s)" }}>Usar hojas de voz en los clips</b>
                  <span className="hint" style={{ display: "block" }}>Adjunta una referencia de vídeo por hablante en los modelos compatibles. Al desactivarlo, el diálogo sigue usando los audios de cada frase.</span>
                </span>
              </label>
            </div>
          </div>
          <div className="card">
            <div className="card__head">
              <h3>Apariencia</h3>
            </div>
            <div className="card__body stack-s">
              <div>
                <ThemeSelect />
              </div>
              <p className="hint" style={{ margin: 0 }}>Por defecto sigue el tema del sistema. La elección se guarda en este navegador.</p>
            </div>
          </div>
          <div className="card">
            <div className="card__head">
              <h3>Eliminar proyecto</h3>
            </div>
            <div className="card__body row">
              <span className="muted" style={{ fontSize: "var(--fs-s)" }}>Borra el proyecto. Los assets siguen en la biblioteca y los archivos generados en disco.</span>
              <span className="spacer" />
              <Button
                variant="default" className="btn--danger"
                  disabled={deleting}
                  onClick={async () => {
                  if (!confirm(`¿Borrar el proyecto «${project.name}»?`)) return;
                    setDeleting(true);
                    setDeleteError("");
                    try {
                      await api(`/api/projects/${project.id}`, { method: "DELETE" });
                      router.push("/");
                    } catch (e) {
                      setDeleteError((e as Error).message);
                    } finally {
                      setDeleting(false);
                    }
                }}
              >
                {deleting ? "Borrando…" : "Borrar proyecto"}
              </Button>
            </div>
            {deleteError && <p className="hint" role="alert">No se pudo borrar el proyecto: {deleteError}</p>}
          </div>
        </div>
      </div>
    </>
  );
}
