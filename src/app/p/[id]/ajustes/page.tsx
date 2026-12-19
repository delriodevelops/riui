"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useProject } from "@/components/project-context";
import { Topbar } from "@/components/topbar";
import { Field, Input } from "@/components/ui";
import { ThemeSelect } from "@/components/theme";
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
  useEffect(() => {
    api<{ providers: typeof providers }>("/api/settings").then((r) => setProviders(r.providers));
  }, []);
  const ok = (id: string) => providers.find((p) => p.id === id)?.available ?? true;
  const im = IMAGE_MODELS.find((m) => m.id === s.imageModel);
  const vm = VIDEO_MODELS.find((m) => m.id === s.videoModel);

  return (
    <>
      <Topbar title="Ajustes del proyecto" />
      <div className="page">
        <div className="page__inner stack" style={{ maxWidth: 760 }}>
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
              <Field label="Imagen (fotogramas y referencias)" hint={im?.bestFor}>
                <select className="select" value={s.imageModel} onChange={(e) => set({ imageModel: e.target.value })}>
                  {IMAGE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                      {ok(m.provider) ? "" : " — falta la clave"}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Vídeo" hint={vm ? `${vm.bestFor} Skill: ${vm.skill}. ${vm.minDuration}–${vm.maxDuration} s.` : undefined}>
                <select className="select" value={s.videoModel} onChange={(e) => set({ videoModel: e.target.value })}>
                  {VIDEO_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                      {ok(m.provider) ? "" : " — falta la clave"}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </div>
          <div className="card">
            <div className="card__head">
              <h3>Formato y calidad</h3>
            </div>
            <div className="card__body grid2">
              <Field label="Relación de aspecto">
                <select className="select" value={s.aspect} onChange={(e) => set({ aspect: e.target.value as ProjectSettings["aspect"] })}>
                  {["16:9", "2.35:1", "4:3", "1:1", "9:16"].map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </Field>
              <Field label="Resolución de vídeo">
                <select className="select" value={s.videoResolution} onChange={(e) => set({ videoResolution: e.target.value as ProjectSettings["videoResolution"] })}>
                  {["480p", "720p", "1080p"].map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </Field>
              <label className="row" style={{ gridColumn: "1 / -1", cursor: "pointer" }}>
                <input type="checkbox" checked={s.draft} onChange={(e) => set({ draft: e.target.checked })} />
                <span>
                  <b style={{ fontSize: "var(--fs-s)" }}>Modo borrador</b>
                  <span className="hint" style={{ display: "block" }}>Vídeos a 480p o en el modo borrador del modelo: para iterar barato. Desactívalo para los finales.</span>
                </span>
              </label>
              <label className="row" style={{ gridColumn: "1 / -1", cursor: "pointer" }}>
                <input type="checkbox" checked={s.voiceSheets !== false} onChange={(e) => set({ voiceSheets: e.target.checked })} />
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
              <h3>Zona de peligro</h3>
            </div>
            <div className="card__body row">
              <span className="muted" style={{ fontSize: "var(--fs-s)" }}>Borra el proyecto. Los assets siguen en la biblioteca y los archivos generados en disco.</span>
              <span className="spacer" />
              <button
                className="btn btn--danger"
                onClick={async () => {
                  if (!confirm(`¿Borrar el proyecto «${project.name}»?`)) return;
                  await api(`/api/projects/${project.id}`, { method: "DELETE" });
                  router.push("/");
                }}
              >
                Borrar proyecto
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
