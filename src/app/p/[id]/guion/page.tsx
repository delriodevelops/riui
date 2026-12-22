"use client";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { useState } from "react";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { ProjectStrip } from "@/components/project-strip";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Disclosure, Field, Input, LinesField, TextArea } from "@/components/ui";

type Key = "logline" | "light" | "geography" | "look" | "rules" | "forbidden";

/**
 * The script and visual bible share the workspace. The bible holds the
 * text repeated in every prompt. Each bible entry is folded and shows a
 * one-line peek, so the page reads as the script first.
 */
export default function ScriptPage() {
  const { project, patchProject } = useProject();
  const a = useAssistant();
  const [writing, setWriting] = useState(true);
  const b = project.bible;
  const bible = (patch: Partial<typeof b>) => patchProject({ bible: patch });
  const [open, setOpen] = useState<Key | null>(null);
  const t = (k: Key) => setOpen((o) => (o === k ? null : k));
  const peek = (v: string | string[]) => (Array.isArray(v) ? (v.length ? `${v.length} · ${v[0]}` : "Vacío") : v.trim() || "Vacío");

  return (
    <>
      <Topbar title="Guion">
        <Button variant="default" size="sm" onClick={() => a.ask("Analiza el guion: crea los personajes, el lugar y los objetos, escribe la biblia visual (luz, look, mapa con distancias fijas, reglas, lo que nunca debe pasar) y propón entre 4 y 6 planos.")}>
          <Icon name="wand" size={14} /> Analizar guion
        </Button>
      </Topbar>
      <div className="page">
        <div className="page__inner writing-room">
          <div className="seg" role="group" aria-label="Vista del guion">
            <Button variant="custom" aria-pressed={writing} onClick={() => setWriting(true)}>Guion</Button>
            <Button variant="custom" aria-pressed={!writing} onClick={() => setWriting(false)}>Biblia visual</Button>
          </div>
          <section hidden={!writing} className="script-paper">
            <h2>{project.name}</h2>
            <TextArea value={project.script} onCommit={(script) => patchProject({ script })} rows={14} maxHeight={4000} placeholder="Escribe o pega el guion…" bare />
          </section>

          <section hidden={writing} className="card" style={{ overflow: "hidden" }}>
            <div className="card__head" style={{ paddingBottom: 6 }}>
              <h3>Biblia visual</h3>
            </div>
            <p className="hint" style={{ margin: "0 20px 14px" }}>
              Escribe en inglés los detalles que deben mantenerse entre planos.
            </p>
            <Disclosure title="Premisa" peek={peek(b.logline)} open={open === "logline"} onToggle={() => t("logline")}>
              <TextArea value={b.logline} onCommit={(logline) => bible({ logline })} />
            </Disclosure>
            <Disclosure
              title="Luz"
              peek={(b.lightStates?.length ? `${b.lightStates.length} estados · ` : "") + peek(b.light)}
              open={open === "light"}
              onToggle={() => t("light")}
            >
              <Field label="Dirección, calidad y temperatura" hint={b.lightStates?.length ? "Lo común a todos los planos." : "No cambia entre planos."}>
                <TextArea value={b.light} onCommit={(light) => bible({ light })} placeholder="Late-afternoon winter sun from frame-left, low and warm…" />
              </Field>
              <LightStates states={b.lightStates ?? []} onChange={(lightStates) => bible({ lightStates })} />
            </Disclosure>
            <Disclosure title="Mapa del lugar" peek={peek(b.geography)} open={open === "geography"} onToggle={() => t("geography")}>
              <Field label="Posiciones con distancias en metros" hint="Ancladas al lugar, nunca «a su derecha».">
                <TextArea value={b.geography} onCommit={(geography) => bible({ geography })} placeholder="The clock hangs at 0 m. The train door is 12 m down the platform…" />
              </Field>
            </Disclosure>
            <Disclosure title="Look" peek={peek(b.look) === "Vacío" ? "Por defecto" : peek(b.look)} open={open === "look"} onToggle={() => t("look")}>
              <TextArea value={b.look} onCommit={(look) => bible({ look })} />
            </Disclosure>
            <Disclosure title="Reglas de continuidad" peek={peek(b.rules)} open={open === "rules"} onToggle={() => t("rules")}>
              <LinesField label="Una por línea" hint="Recuentos, estados, quién nunca coincide en plano." value={b.rules} onCommit={(rules) => bible({ rules })} placeholder="Exactly one suitcase exists" />
            </Disclosure>
            <Disclosure title="Lo que nunca debe pasar" peek={peek(b.forbidden)} open={open === "forbidden"} onToggle={() => t("forbidden")}>
              <LinesField label="Una por línea, como hecho" value={b.forbidden} onCommit={(forbidden) => bible({ forbidden })} placeholder="a second suitcase appears" />
            </Disclosure>
          </section>
          <ProjectStrip />
        </div>
      </div>
    </>
  );
}

/**
 * When the light changes during the film (lanterns go out), one entry per
 * state. Each shot picks its own in Planos; the first is the master look of
 * references, plates and sweeps.
 */
type LS = { name: string; light: string; transition?: boolean };
function LightStates({ states, onChange }: { states: LS[]; onChange: (s: LS[]) => void }) {
  const set = (i: number, patch: Partial<LS>) => onChange(states.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  return (
    <div className="stack-s">
      <span className="label">Estados de luz</span>
      <span className="hint">Solo si la luz cambia durante la película. Cada plano lleva solo el suyo; el primero es el de las referencias y la plancha.</span>
      {states.map((s, i) => (
        <div key={i} className="light-state stack-s">
          <div className="row">
            <Input value={s.name} onCommit={(name) => set(i, { name })} placeholder={i === 0 ? "lanterns on" : "lanterns off"} />
            {i === 0 && <span className="badge">principal</span>}
            <Button variant="ghost" size="sm" className="btn--icon" onClick={() => onChange(states.filter((_, k) => k !== i))} aria-label={`Quitar el estado ${s.name}`}>
              <Icon name="trash" size={13} />
            </Button>
          </div>
          <TextArea value={s.light} onCommit={(light) => set(i, { light })} placeholder="Every lantern glows warm amber and lights the faces from frame-left…" />
          <label className="row hint" style={{ gap: 6 }}>
            <InputControl type="checkbox" checked={!!s.transition} onChange={(e) => set(i, { transition: e.target.checked || undefined })} />
            La luz cambia durante el plano (di cómo empieza y cómo acaba)
          </label>
        </div>
      ))}
      <Button variant="default" size="sm" style={{ justifySelf: "start" }} onClick={() => onChange([...states, { name: states.length ? `estado ${states.length + 1}` : "principal", light: "" }])}>
        <Icon name="plus" size={13} /> Añadir estado de luz
      </Button>
    </div>
  );
}
