"use client";
import { useProject } from "@/components/project-context";
import { useAssistant } from "@/components/assistant";
import { Topbar } from "@/components/topbar";
import { Icon } from "@/components/icons";
import { Field, LinesField, TextArea } from "@/components/ui";

/** Script and visual bible. The bible is the text repeated verbatim in every prompt. */
export default function ScriptPage() {
  const { project, patchProject } = useProject();
  const a = useAssistant();
  const b = project.bible;
  const bible = (patch: Partial<typeof b>) => patchProject({ bible: patch });
  return (
    <>
      <Topbar title="Guion y biblia">
        <button className="btn btn--sm" onClick={() => a.ask("Analiza el guion: crea los personajes, el lugar y los objetos, escribe la biblia visual (luz, look, mapa con distancias fijas, reglas, lo que nunca debe pasar) y propón entre 4 y 6 planos.")}>
          <Icon name="wand" size={14} /> Analizar con el asistente
        </button>
      </Topbar>
      <div className="page">
        <div className="page__inner split" style={{ maxWidth: 1240 }}>
          <section className="stack">
            <div>
              <h2 style={{ margin: "0 0 4px", fontSize: "var(--fs-xl)", fontWeight: 600, letterSpacing: "-0.015em" }}>Guion</h2>
              <p className="muted" style={{ margin: 0 }}>En el idioma que quieras. Los nombres se quedan aquí: en los prompts cada personaje es su apodo visual.</p>
            </div>
            <TextArea value={project.script} onCommit={(script) => patchProject({ script })} rows={22} maxHeight={1400} placeholder="INT. ANDÉN — ATARDECER&#10;&#10;Elena espera bajo el reloj con una maleta…" />
          </section>
          <aside className="card sticky">
            <div className="card__head">
              <h3>Biblia visual</h3>
              <span className="spacer" />
              <span className="badge">en inglés</span>
            </div>
            <div className="card__body stack">
              <Field label="Logline" hint="Una frase. Es la única que puede ir en tu idioma.">
                <TextArea value={b.logline} onCommit={(logline) => bible({ logline })} />
              </Field>
              <Field label="Luz y hora" hint="Dirección, calidad y temperatura. No cambia entre planos.">
                <TextArea value={b.light} onCommit={(light) => bible({ light })} placeholder="Late-afternoon winter sun from frame-left, low and warm…" />
              </Field>
              <Field label="Mapa del lugar" hint="Posiciones ancladas al lugar con distancias en metros. Nunca «a su derecha».">
                <TextArea value={b.geography} onCommit={(geography) => bible({ geography })} placeholder="The clock hangs at 0 m. The train door is 12 m down the platform toward the locomotive…" />
              </Field>
              <Field label="Look" hint="Acabado y película. Vacío = el bloque de scenecraft por defecto.">
                <TextArea value={b.look} onCommit={(look) => bible({ look })} />
              </Field>
              <LinesField label="Reglas de continuidad" hint="Una por línea: recuentos, estados, quién nunca coincide en plano." value={b.rules} onCommit={(rules) => bible({ rules })} placeholder="Exactly one suitcase exists" />
              <LinesField label="Lo que nunca debe pasar" hint="Una por línea, como hecho. HappyWan lo recibe como bloque «IF ANY…»; el resto, en línea." value={b.forbidden} onCommit={(forbidden) => bible({ forbidden })} placeholder="a second suitcase appears" />
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
