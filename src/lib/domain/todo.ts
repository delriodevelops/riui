import type { Asset, Project } from "./types";
import { coverOf } from "./mentions";

/**
 * What is still missing, item by item, worked out from the data alone (no
 * model call): the boilerplate the user fills in after dropping their
 * material. "Elena has a face but no outfit → outfit, then sheet"; "speaks but
 * has no voice → voicesheet". Each item says why (production bible) and where
 * it is done, and can hand a ready request to the assistant.
 */

export type TodoGroup = "story" | "cast" | "shots";

export interface Todo {
  id: string;
  group: TodoGroup;
  title: string;
  why: string;
  section: "guion" | "assets" | "storyboard" | "montaje";
  assetId?: string;
  shotId?: string;
  /** Thumbnail. */
  mediaId?: string;
  /** A request the assistant can carry out (it prepares; it never generates). */
  ask?: string;
}

export const TODO_GROUPS: Record<TodoGroup, string> = { story: "Historia", cast: "Reparto, lugares y objetos", shots: "Planos" };

const speaks = (a: Asset, p: Project) => a.tags.includes("habla") || p.shots.some((s) => s.dialogue.some((d) => d.assetId === a.id));
const has = (a: Asset, role: string) => a.refs.some((r) => r.role === role);

export function todos(project: Project, assets: Record<string, Asset>): Todo[] {
  const out: Todo[] = [];
  const used = project.assetIds.map((id) => assets[id]).filter((a): a is Asset => !!a);
  const script = project.script.trim();
  const b = project.bible;

  /* story */
  if (!script)
    out.push({
      id: "script",
      group: "story",
      title: b.logline.trim() ? "Escribir el guion" : "Contar la idea",
      why: "Todo sale del guion. Si solo tienes una idea, el asistente te escribe un borrador.",
      section: "guion",
      ask: "Escribe un borrador de guion corto (4–6 planos) a partir de la idea, el material y los assets del proyecto, y guárdalo en el guion.",
    });
  if (script && (!b.light.trim() || !b.geography.trim()))
    out.push({
      id: "bible",
      group: "story",
      title: "Biblia visual: luz y mapa del lugar",
      why: "La luz y el mapa con distancias se repiten igual en cada prompt: es lo que mantiene el mundo igual entre planos.",
      section: "guion",
      ask: "Escribe la biblia visual: luz, look, mapa del lugar con distancias fijas, reglas y lo que nunca debe pasar.",
    });

  /* cast */
  if (script && !used.some((a) => a.kind === "character" || a.kind === "location"))
    out.push({
      id: "extract",
      group: "cast",
      title: "Sacar personajes, lugares y objetos del guion",
      why: "Cada uno necesita su descripción en inglés y sus referencias.",
      section: "assets",
      ask: "Analiza el guion y crea los personajes, el lugar y los objetos que falten, con descripción en inglés, apodo visual y medidas.",
    });
  for (const a of used) {
    const base = { group: "cast" as const, section: "assets" as const, assetId: a.id, mediaId: coverOf(a) };
    if (!a.description.trim())
      out.push({ ...base, id: `desc-${a.id}`, title: `${a.name}: describir cómo es`, why: "La descripción en inglés viaja a cada prompt donde sale. Sin ella, el modelo improvisa.", ask: `Escribe la descripción canónica en inglés, el apodo visual y la escala de @${a.slug}, a partir del guion y de lo que sepas del proyecto.` });
    if (a.kind === "character") {
      if (!has(a, "face") && !has(a, "sheet")) out.push({ ...base, id: `face-${a.id}`, title: `${a.name}: falta la cara`, why: "Castkit empieza por la cara: fija la identidad antes que la ropa." });
      else if (!has(a, "sheet") && !has(a, "outfit")) out.push({ ...base, id: `outfit-${a.id}`, title: `${a.name}: falta el vestuario`, why: "Solo hay cara. El vestuario (cuerpo entero con esa cara) fija la ropa; después se hace la hoja." });
      else if (!has(a, "sheet")) out.push({ ...base, id: `sheet-${a.id}`, title: `${a.name}: falta la hoja de personaje`, why: "Ya hay cara y vestuario. La hoja de tres paneles es la referencia que usan los planos." });
      if (speaks(a, project) && !a.voice?.clipMediaId)
        out.push(
          a.voice?.design.trim()
            ? { ...base, id: `voice-${a.id}`, title: `${a.name}: generar la voz`, why: "Ya tiene diseño de voz. Falta el clip de referencia y su vídeo de voz (voicesheet)." }
            : { ...base, id: `voice-${a.id}`, title: `${a.name}: diseñar la voz`, why: "Habla en la historia y no tiene voz. Sin ella, cada plano inventa una distinta.", ask: `Diseña la voz de @${a.slug} con la skill voicesheet: diseño en inglés y frase de muestra con etiquetas.` },
        );
    }
    if (a.kind === "location") {
      if (!has(a, "plate")) out.push({ ...base, id: `plate-${a.id}`, title: `${a.name}: falta la plancha`, why: "El lugar vacío en su vista principal fija la geografía de todos los planos." });
      else if (!has(a, "reverse") && project.shots.some((s) => s.view === "reverse" && s.assetIds.includes(a.id)))
        out.push({
          ...base,
          id: `reverse-${a.id}`,
          title: `${a.name}: falta el contraplano`,
          why: "Hay planos en contraplano. Sin esa vista, el modelo se inventa el otro lado. Con un barrido 360° salen el contraplano y los laterales del mismo sitio.",
        });
    }
    if (a.kind === "prop") {
      if (!has(a, "object")) out.push({ ...base, id: `object-${a.id}`, title: `${a.name}: falta la imagen del objeto`, why: "El objeto sobre gris fija su diseño en todos los planos." });
      if (!a.scale?.trim()) out.push({ ...base, id: `scale-${a.id}`, title: `${a.name}: falta la medida`, why: "Sin medidas respecto al cuerpo, lo grande sale de juguete y lo pequeño, gigante.", ask: `Escribe la escala real de @${a.slug} en inglés, con medidas respecto al cuerpo.` });
    }
  }
  const loose = (project.resources ?? []).filter((r) => r.type === "image" && !r.note.trim()).length;
  if (loose)
    out.push({ id: "resources", group: "cast", title: `${loose} imagen${loose === 1 ? "" : "es"} sin clasificar en la galería`, why: "Conviértelas en personaje, lugar u objeto, o descríbelas para poder mencionarlas con @.", section: "assets" });

  /* shots */
  const shots = project.shots;
  if (script && shots.length === 0)
    out.push({ id: "shots", group: "shots", title: "Proponer los planos", why: "De 4 a 6 planos con acción visible, cámara y estado de cada objeto.", section: "storyboard", ask: "Propón entre 4 y 6 planos con acción visible, cámara, lente y estado de cada objeto." });
  const noAction = shots.filter((s) => !s.action.trim());
  if (noAction.length)
    out.push({ id: "action", group: "shots", title: `${noAction.length} plano${noAction.length === 1 ? "" : "s"} sin acción`, why: "La acción visible, en inglés y en orden, es lo que compone el fotograma y el clip.", section: "storyboard", shotId: noAction[0].id, ask: "Escribe la acción visible, la cámara y la lente de los planos que no la tienen." });
  const noFrame = shots.filter((s) => s.fromKeyframe !== false && !s.chainFromPrevious && s.action.trim() && s.keyframe?.status !== "done");
  if (noFrame.length)
    out.push({ id: "frames", group: "shots", title: `${noFrame.length} plano${noFrame.length === 1 ? "" : "s"} sin fotograma`, why: "Un fotograma por plano fija el espacio antes de animar.", section: "storyboard", shotId: noFrame[0].id });
  const unapproved = shots.filter((s) => s.fromKeyframe !== false && !s.chainFromPrevious && s.keyframe?.status === "done" && !s.approved);
  if (unapproved.length)
    out.push({ id: "approve", group: "shots", title: `${unapproved.length} fotograma${unapproved.length === 1 ? "" : "s"} por aprobar`, why: "Revisa continuidad y aprueba antes de animar.", section: "storyboard", shotId: unapproved[0].id, mediaId: unapproved[0].keyframe?.mediaId });
  const silentLines = shots.flatMap((s) => s.dialogue.filter((d) => d.line.trim() && !d.audioMediaId && assets[d.assetId]?.voice?.clipMediaId).map(() => s));
  if (silentLines.length)
    out.push({ id: "lines", group: "shots", title: `${silentLines.length} frase${silentLines.length === 1 ? "" : "s"} sin audio`, why: "Con el audio de la frase adjunto, los modelos que lo admiten sincronizan los labios.", section: "storyboard", shotId: silentLines[0].id });
  return out;
}
