"use client";
import { Button } from "@/components/ui/button";
import { InputControl, TextControl } from "@/components/ui/input";
import { DropdownMenu } from "radix-ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GlobalShell } from "@/components/shell";
import { Icon } from "@/components/icons";
import { Field, Modal } from "@/components/ui";
import { api, mediaUrl, posterUrl } from "@/components/api";
import { useToast } from "@/components/toast";
import { Dropzone, FileList, stageText, useIntake } from "@/components/intake";
import { DropVeil, useFileDrop } from "@/components/drop";
import { normalizeSearchText } from "@/lib/search";

interface Row { id: string; name: string; shots: number; cover: string | null; previewVideo?: string; updatedAt: string }

export default function Home() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [creating, setCreating] = useState(false);
  const [hasLlm, setHasLlm] = useState(true);
  const [dropProjectId, setDropProjectId] = useState<string | null>(null);
  const intake = useIntake();
  const router = useRouter();
  const toast = useToast();
  const loadRows = async () => {
    try {
      setRows(await api<Row[]>("/api/projects"));
      setLoadError("");
    } catch (e) {
      setLoadError((e as Error).message);
    }
  };
  useEffect(() => {
    api<{ llms: { available: boolean }[] }>("/api/settings").then((s) => setHasLlm(s.llms.some((l) => l.available))).catch(() => {});
  }, []);
  useEffect(() => {
    void loadRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);
  const addFiles = (incoming: File[]) => {
    setFiles((current) => [...current, ...incoming]);
    setOpen(true);
    if (!name.trim() && incoming[0]) setName(incoming[0].name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim());
  };
  const homeDrop = useFileDrop({
    disabled: open,
    onFiles: (dropped) => {
      addFiles(dropped);
      toast(`${dropped.length} archivo${dropped.length === 1 ? "" : "s"} listo${dropped.length === 1 ? "" : "s"} para el nuevo proyecto`, "info");
    },
  });
  const addToProject = async (projectId: string, dropped: File[]) => {
    if (dropProjectId) return;
    setDropProjectId(projectId);
    try {
      const { report, skipped } = await intake.run(projectId, dropped, "", { organize: hasLlm });
      if (skipped.length) toast(`No pude leer: ${skipped.join(", ")}`, "err");
      if (report) toast(report.created.length ? `Añadido: ${report.created.slice(0, 2).join(" · ")}` : "Material añadido al proyecto", "ok");
      await loadRows();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setDropProjectId(null);
    }
  };

  const material = files.length > 0 || notes.trim().length > 0;
  const searchTerm = normalizeSearchText(query);
  const visibleRows = (rows ?? []).filter((row) => normalizeSearchText(row.name).includes(searchTerm));
  const create = async () => {
    setCreating(true);
    try {
      const p = await api<{ id: string }>("/api/projects", { body: { name: name.trim() || "Sin título" } });
      if (material) {
        try {
          const { skipped } = await intake.run(p.id, files, notes, { complete: true });
          if (skipped.length) toast(`No pude leer: ${skipped.join(", ")}`, "err");
        } catch (e) {
          toast(`El proyecto se creó, pero no pude procesar el material: ${(e as Error).message}. Puedes añadirlo desde Recursos.`, "err");
        }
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
        <>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <Button variant="ghost"><Icon name="cube" size={16}/> Herramientas 3D</Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content className="studio-tools" align="end" sideOffset={6}>
                {[
                  ["/estudio", "Estudio 3D · Dirigir personajes"],
                  ["/explorar-aha", "Recorrer el andén"],
                  ["/explorar-3dgs", "3DGS"],
                  ["/explorar", "Maqueta 3D"],
                ].map(([href, label]) => (
                  <DropdownMenu.Item asChild key={href}><Link href={href}>{label}</Link></DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <Link href="/guia" className="btn btn--sm"><Icon name="script" size={14} /> Guía interactiva</Link>
        </>
      }
    >
      <div className="page projects" {...homeDrop.handlers}>
        {homeDrop.over && <DropVeil title="Suelta para crear un proyecto con estos archivos" hint="También puedes soltarlos sobre un proyecto de la lista para añadirlos directamente." />}
        <div className="page__inner">
          <div className="page__head">
            <div>
              <h2>Mis proyectos</h2>
              <p>Arrastra un guion, fotos o voces para empezar, o añádelos a un proyecto.</p>
            </div>
            {!!rows?.length && <Button variant="primary" onClick={() => setOpen(true)}><Icon name="plus" size={17}/> Nuevo proyecto</Button>}
          </div>
          {rows && rows.length > 0 && (
            <div className="collection-tools">
              <label className="collection-search">
                <Icon name="search" size={15} />
                <InputControl type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar proyectos…" aria-label="Buscar proyectos" />
                {query && <Button type="button" className="collection-search__clear" onClick={() => setQuery("")} aria-label="Borrar búsqueda"><Icon name="close" size={15}/></Button>}
              </label>
              <span className="hint" aria-live="polite">{query ? `${visibleRows.length} de ${rows.length} proyectos` : `${rows.length} proyectos`}</span>
            </div>
          )}
          {rows === null ? loadError ? (
            <div className="empty" role="alert"><b>No se pudieron cargar los proyectos</b>{loadError}<Button variant="default" size="sm" onClick={() => void loadRows()}>Reintentar</Button></div>
          ) : (
            <div className="row muted"><span className="spinner" /> Cargando…</div>
          ) : rows.length === 0 ? (
            <div className="empty">
              <b>Todavía no hay proyectos</b>
              Crea uno para empezar; los proyectos de ejemplo se cargan solos al abrir la app.
              <Button variant="primary" onClick={() => setOpen(true)}>Nuevo proyecto</Button>
            </div>
          ) : (
            <div className="project-grid">
              {visibleRows.map((r) => (
                <ProjectDropCard key={r.id} row={r} busy={dropProjectId === r.id} disabled={!!dropProjectId} onFiles={(dropped) => addToProject(r.id, dropped)} />
              ))}
              {visibleRows.length === 0 && (
                <div className="empty collection-empty">
                  <b>No hay proyectos con ese nombre</b>
                  Prueba con otra búsqueda o crea un proyecto nuevo.
                  <Button variant="default" size="sm" onClick={() => setQuery("")}>Mostrar todos</Button>
                </div>
              )}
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
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={creating}>Cancelar</Button>
            <Button variant="primary" onClick={create} disabled={creating}>
              {material && (hasLlm || files.length > 0) ? <><Icon name="sparkle" size={14} /> Crear proyecto completo</> : "Crear"}
            </Button>
          </>
        }
      >
        <Field label="Nombre">
          <InputControl className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="EL ANDÉN" disabled={creating} />
        </Field>
        <Field label="La idea, notas o el guion" hint="Puedes empezar con una frase o pegar el guion completo.">
          <TextControl className="textarea" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Una despedida en un andén de los años 40. Ella se queda, él sube al tren con una maleta…" disabled={creating} />
        </Field>
        <Dropzone onFiles={addFiles} disabled={creating} />
        <FileList files={files} onRemove={(i) => setFiles((x) => x.filter((_, k) => k !== i))} />
        {material && (
          <p className="hint" style={{ margin: 0 }}>
            {hasLlm
              ? "El asistente organizará tu material en guion, personajes, lugares y planos. No se generarán imágenes ni vídeos."
              : "Sin modelo conectado, RIUI procesa los guiones estructurados en tu equipo y guarda el resto como material."}
          </p>
        )}
      </Modal>
    </GlobalShell>
  );
}

function ProjectDropCard({ row, busy, disabled, onFiles }: { row: Row; busy: boolean; disabled: boolean; onFiles: (files: File[]) => void }) {
  const [failed, setFailed] = useState(false);
  const cover = row.cover ? mediaUrl(row.cover) : posterUrl(row.previewVideo);
  const { over, handlers } = useFileDrop({ onFiles, disabled: disabled || busy });
  return (
    <Link href={`/p/${row.id}`} className={`project-card${over ? " is-over" : ""}`} {...handlers}>
      <div className="project-card__cover">{cover && !failed ? <img src={cover} alt="" loading="lazy" onError={() => setFailed(true)} /> : <Icon name="board" size={28} />}</div>
      <div className="project-card__meta">
        <b>{row.name}</b>
        <span className="hint mono">{row.shots} {row.shots === 1 ? "plano" : "planos"} · {new Date(row.updatedAt).toLocaleDateString("es")}</span>
      </div>
      {over && <span className="project-card__drop">Soltar para añadir a «{row.name}»</span>}
      {busy && <span className="project-card__busy"><span className="spinner" /> Añadiendo…</span>}
    </Link>
  );
}
