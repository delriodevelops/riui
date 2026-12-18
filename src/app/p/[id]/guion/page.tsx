"use client";
import { useState } from "react";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Disclosure, Field, LinesField, TextArea } from "@/components/ui";

type Key = "logline" | "light" | "geography" | "look" | "rules" | "forbidden";

/**
 * The script, written like a document, and below it the visual bible: the
 * text repeated in every prompt. Each bible entry is folded and shows a
 * one-line peek, so the page reads as the script first.
 */
export default function ScriptPage() {
  const { project, patchProject } = useProject();
  const a = useAssistant();
  const b = project.bible;
  const bible = (patch: Partial<typeof b>) => patchProject({ bible: patch });
  const [open, setOpen] = useState<Key | null>(null);
  const t = (k: Key) => setOpen((o) => (o === k ? null : k));
  const peek = (v: string | string[]) => (Array.isArray(v) ? (v.length ? `${v.length} · ${v[0]}` : "Vacío") : v.trim() || "Vacío");

  return (
    <>
      <Topbar title="Guion">
        <button className="btn btn--sm" onClick={() => a.ask("Analiza el guion: crea los personajes, el lugar y los objetos, escribe la biblia visual (luz, look, mapa con distancias fijas, reglas, lo que nunca debe pasar) y propón entre 4 y 6 planos.")}>
          <Icon name="wand" size={14} /> Analizar guion
        </button>
      </Topbar>
      <div className="page">
        <div className="page__inner page__inner--narrow stack" style={{ gap: 48 }}>
          <section>
            <TextArea value={project.script} onCommit={(script) => patchProject({ script })} rows={14} maxHeight={4000} placeholder="Escribe o pega el guion…" bare />
          </section>

          <section className="card" style={{ overflow: "hidden" }}>
            <div className="card__head" style={{ paddingBottom: 6 }}>
              <h3>Biblia visual</h3>
            </div>
            <p className="hint" style={{ margin: "0 20px 14px" }}>
              En inglés. Se repite igual en cada prompt; es lo que mantiene el mundo igual entre planos.
            </p>
            <Disclosure title="Logline" peek={peek(b.logline)} open={open === "logline"} onToggle={() => t("logline")}>
              <TextArea value={b.logline} onCommit={(logline) => bible({ logline })} />
            </Disclosure>
            <Disclosure title="Luz" peek={peek(b.light)} open={open === "light"} onToggle={() => t("light")}>
              <Field label="Dirección, calidad y temperatura" hint="No cambia entre planos.">
                <TextArea value={b.light} onCommit={(light) => bible({ light })} placeholder="Late-afternoon winter sun from frame-left, low and warm…" />
              </Field>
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
        </div>
      </div>
    </>
  );
}
