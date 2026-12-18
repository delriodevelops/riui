"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GlobalShell } from "@/components/shell";
import { Icon } from "@/components/icons";
import { Field, Modal } from "@/components/ui";
import { api, mediaUrl } from "@/components/api";
import { useToast } from "@/components/toast";

interface Row { id: string; name: string; shots: number; cover: string | null; updatedAt: string }

export default function Home() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [script, setScript] = useState("");
  const router = useRouter();
  const toast = useToast();
  useEffect(() => {
    api<Row[]>("/api/projects").then(setRows).catch((e) => toast((e as Error).message, "err"));
  }, [toast]);

  const create = async () => {
    try {
      const p = await api<{ id: string }>("/api/projects", { body: { name: name || "Sin título", script } });
      router.push(`/p/${p.id}`);
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };

  return (
    <GlobalShell
      title="Proyectos"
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
                <div className="project-card__meta"><b>Nuevo proyecto</b><span className="hint">Desde un guion</span></div>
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
        onClose={() => setOpen(false)}
        footer={
          <>
            <button className="btn btn--ghost" onClick={() => setOpen(false)}>Cancelar</button>
            <button className="btn btn--primary" onClick={create}>Crear</button>
          </>
        }
      >
        <Field label="Nombre">
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="EL ANDÉN" />
        </Field>
        <Field label="Guion" hint="Opcional: puedes pegarlo después.">
          <textarea className="textarea" rows={8} value={script} onChange={(e) => setScript(e.target.value)} />
        </Field>
      </Modal>
    </GlobalShell>
  );
}
