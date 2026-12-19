"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GlobalShell } from "@/components/shell";
import { Icon } from "@/components/icons";
import { Field, Modal } from "@/components/ui";
import { api, mediaUrl } from "@/components/api";
import { useToast } from "@/components/toast";
import { Dropzone, FileList, stageText, useIntake } from "@/components/intake";

interface Row { id: string; name: string; shots: number; cover: string | null; updatedAt: string }

export default function Home() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [creating, setCreating] = useState(false);
  const [hasLlm, setHasLlm] = useState(true);
  const intake = useIntake();
  const router = useRouter();
  const toast = useToast();
  useEffect(() => {
    api<{ llms: { available: boolean }[] }>("/api/settings").then((s) => setHasLlm(s.llms.some((l) => l.available))).catch(() => {});
  }, []);
  useEffect(() => {
    api<Row[]>("/api/projects").then(setRows).catch((e) => toast((e as Error).message, "err"));
  }, [toast]);

  const material = files.length > 0 || notes.trim().length > 0;
  const create = async () => {
    setCreating(true);
    try {
      const p = await api<{ id: string }>("/api/projects", { body: { name: name.trim() || "Sin título" } });
      if (material) {
        const { skipped } = await intake.run(p.id, files, notes);
        if (skipped.length) toast(`No pude leer: ${skipped.join(", ")}`, "err");
      }
      router.push(`/p/${p.id}`);
    } catch (e) {
      toast((e as Error).message, "err");
      setCreating(false);
    }
  };

  return (
    <GlobalShell
      title="Proyectos"
      actions={
        <Link href="/guia" className="btn btn--sm"><Icon name="script" size={14} /> Guía de producción</Link>
      }
    >
      <div className="page">
        <div className="page__inner">
          <div className="page__head">
            <div>
              <h2>Proyectos</h2>
              <p>Del guion a planos coherentes, y de ahí al montaje.</p>
            </div>
          </div>
          {rows === null ? (
            <div className="row muted"><span className="spinner" /> Cargando…</div>
          ) : rows.length === 0 ? (
            <div className="empty">
              <b>Todavía no hay proyectos</b>
              Crea uno, o carga el ejemplo «EL ANDÉN» con <code className="mono">npm run seed</code>.
              <button className="btn btn--primary" onClick={() => setOpen(true)}>Nuevo proyecto</button>
            </div>
          ) : (
            <div className="project-grid">
              <button className="project-card project-card--new" onClick={() => setOpen(true)} style={{ border: 0, background: "none", padding: 0, textAlign: "left", cursor: "pointer" }}>
                <div className="project-card__cover"><Icon name="plus" size={22} /></div>
                <div className="project-card__meta"><b>Nuevo proyecto</b><span className="hint">Desde una idea, un guion o tus archivos</span></div>
              </button>
              {rows.map((r) => (
                <Link key={r.id} href={`/p/${r.id}`} className="project-card">
                  <div className="project-card__cover">{r.cover ? <img src={mediaUrl(r.cover)} alt="" /> : <Icon name="board" size={28} />}</div>
                  <div className="project-card__meta">
                    <b>{r.name}</b>
                    <span className="hint mono">{r.shots} planos · {new Date(r.updatedAt).toLocaleDateString("es")}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
      <Modal
        open={open}
        title="Nuevo proyecto"
        onClose={() => !creating && setOpen(false)}
        footer={
          <>
            {creating && <span className="row muted" style={{ marginRight: "auto", fontSize: "var(--fs-s)" }}><span className="spinner" /> {stageText(intake.stage, hasLlm) || "Creando…"}</span>}
            <button className="btn btn--ghost" onClick={() => setOpen(false)} disabled={creating}>Cancelar</button>
            <button className="btn btn--primary" onClick={create} disabled={creating}>
              {material && hasLlm ? <><Icon name="sparkle" size={14} /> Crear y organizar</> : "Crear"}
            </button>
          </>
        }
      >
        <Field label="Nombre">
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="EL ANDÉN" disabled={creating} />
        </Field>
        <Field label="La idea, notas o el guion" hint="Lo que tengas, aunque esté desordenado. Si solo hay una idea, te propongo la historia.">
          <textarea className="textarea" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Una despedida en un andén de los años 40. Ella se queda, él sube al tren con una maleta…" disabled={creating} />
        </Field>
        <Dropzone onFiles={(f) => setFiles((x) => [...x, ...f])} disabled={creating} />
        <FileList files={files} onRemove={(i) => setFiles((x) => x.filter((_, k) => k !== i))} />
        {material && (
          <p className="hint" style={{ margin: 0 }}>
            {hasLlm
              ? "La IA lo reparte en personajes, lugares, objetos y material con @, y te dice qué falta. No genera nada ni gasta en imágenes."
              : "Sin clave de modelo de lenguaje: se guarda todo como material y lo ordenas tú."}
          </p>
        )}
      </Modal>
    </GlobalShell>
  );
}
