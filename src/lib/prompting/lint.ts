import { startFrameOf, type Asset, type Project, type Shot } from "@/lib/domain/types";
import type { ImageModel, PromptSkill, VideoModel } from "@/lib/providers/catalog";

/**
 * Best-practice linter. Every rule comes from docs/PRODUCTION_BIBLE.md and
 * cites its source, so the user sees not only what is wrong but why.
 */

export type Severity = "error" | "warning" | "info";

export interface Issue {
  rule: string;
  severity: Severity;
  message: string;
  /** Where the rule comes from (skill, guide video or our own tests). */
  source: string;
  /** The text that triggered it, if any. */
  match?: string;
}

export interface LintInput {
  prompt: string;
  kind: "image" | "video";
  skill: PromptSkill | "castkit";
  /** Names of characters and props: they must never appear in a prompt. */
  names: string[];
  refCount: number;
  imageModel?: ImageModel;
  videoModel?: VideoModel;
  duration?: number;
}

/** True when the match sits right after a negation ("no fog", "never pans"). */
function negated(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 40), index).toLowerCase();
  return /\b(no|not|never|without|nor|none|zero|don't|doesn't)\b[^.;:]*$/.test(before);
}

function findAll(text: string, re: RegExp, skipNegated = true): string[] {
  const out: string[] = [];
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
  for (const m of text.matchAll(g)) {
    if (skipNegated && negated(text, m.index ?? 0)) continue;
    out.push(m[0]);
  }
  return out;
}

/** Joey: smoke or fog that is part of the story is declared as a physical thing, and then allowed. */
const storySmoke = (p: string) => /\bTHE (SMOKE|FOG|MIST|HAZE|STEAM) IS REAL\b/i.test(p);

/** Multi-shot prompts: the timing header must add up, and shots shorter than ~2.5 s get compressed (Joey, IVY #52→#53). */
function lintMultishot(p: string, duration: number | undefined, add: (i: Issue) => void) {
  const head = /\b(\d+) shots?\.\s*Total (\d+(?:\.\d+)?) seconds?/i.exec(p);
  if (!head) return;
  const n = Number(head[1]);
  const total = Number(head[2]);
  if (n < 2) return;
  const runs = [...p.matchAll(/shot (\d+) runs (\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)\s*s/gi)].map((m) => [Number(m[2]), Number(m[3])]);
  const src = "Joey (cabecera de tiempos en todos sus multiplano)";
  if (runs.length !== n)
    add({ rule: "multishot-timing", severity: "warning", message: `Dice ${n} planos pero hay ${runs.length} tramos «shot k runs a–b s». Cada plano necesita su tramo.`, source: src });
  else if (Math.abs(runs[runs.length - 1][1] - total) > 0.05 || runs.some(([a], i) => i > 0 && Math.abs(a - runs[i - 1][1]) > 0.05))
    add({ rule: "multishot-timing", severity: "warning", message: "Los tramos de tiempo no encadenan o no suman la duración total.", source: src });
  if (duration !== undefined && Math.abs(duration - total) > 0.05)
    add({ rule: "multishot-timing", severity: "warning", message: `La cabecera dice ${total} s y el plano dura ${duration} s.`, source: src });
  if (n > 10 || total / n < 2.5)
    add({ rule: "multishot-density", severity: "warning", message: `${n} planos en ${total} s: con menos de ~2,5 s por plano el modelo comprime o salta acciones. Parte la secuencia.`, source: "Joey (IVY #52→#53: 11 planos en 30 s → 3 en 10 s)" });
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function lintPrompt(input: LintInput): Issue[] {
  const { prompt: p } = input;
  const issues: Issue[] = [];
  const add = (i: Issue) => issues.push(i);

  for (const name of input.names.filter((n) => n.trim().length > 1)) {
    const hits = findAll(p, new RegExp(`\\b${escape(name.trim())}\\b`, "i"), false);
    if (hits.length)
      add({ rule: "no-names", severity: "error", message: `El nombre «${name}» aparece en el prompt. Usa su apodo visual: el nombre no aporta nada y a veces hace que el modelo invente.`, source: "skills (castkit, shotcaller) + pruebas", match: hits[0] });
  }

  // Prompts go in English: models follow it better. Dialogue in quotes keeps its own language.
  const outside = p.replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/g, " ");
  const esWords = outside.match(/\b(que|del|los|las|una|unos|unas|está|están|para|pero|muy|sobre|entre|hacia|desde|mientras|también|cuando|donde|sus|hay|sin|con|por|como)\b/gi) ?? [];
  if (esWords.length >= 3 || (esWords.length >= 1 && /[ñ¿¡]|[áéíóú]\w/i.test(outside)))
    add({ rule: "english-prompt", severity: "warning", message: "Hay texto en español en el prompt. Los modelos siguen mejor el inglés: tradúcelo (o pide al asistente que lo traduzca). Solo las frases de diálogo, entre comillas, van en su idioma.", source: "constitución §3 + pruebas", match: esWords.slice(0, 3).join(" ") });

  const ages = findAll(p, /\b\d{1,2}[- ]?(years?[- ]old|yo)\b|\bin (his|her|their) (twenties|thirties|forties|fifties)\b/i, false);
  if (ages.length) add({ rule: "age-blind", severity: "warning", message: "Las edades no se escriben: describe lo visible (piel, pelo, complexión).", source: "skills (shotcaller house rules)", match: ages[0] });

  if (!/NO ON-SCREEN TEXT/.test(p))
    add({ rule: "no-text-line", severity: "warning", message: "Falta la línea NO ON-SCREEN TEXT. Sin ella aparecen subtítulos y rótulos.", source: "skills (scenecraft, shotcaller)" });

  const relative = findAll(p, /\b(beside|next to|by|at|on|to) (her|his|their) (own )?(left|right)( (boot|foot|feet|side|shoulder|leg))?\b/i);
  if (relative.length)
    add({ rule: "world-anchored", severity: "warning", message: "Dirección relativa al personaje: cambia de lado en cuanto se gira. Ánclala al lugar («between her and the platform edge») o al encuadre por vista.", source: "pruebas (la maleta cambió de lado)", match: relative[0] });

  const fine = findAll(p, /\b(buckl(e|es|ing) (it|the strap)|threads? (the|a) strap|threading|ties? (a|the) (knot|lace)|button(s|ing)? up|zips? up|lac(es|ing) up|writes? (a|the|on)|fasten(s|ing)? the (strap|buckle))\b/i);
  if (fine.length)
    add({ rule: "no-fine-motor", severity: "warning", message: "Gesto fino de dedos: sale irreal. Simplifícalo (un clic de presión con el pulgar) y dale más tiempo.", source: "pruebas (hebilla irreal)", match: fine[0] });

  const big = /\b(train|locomotive|building|bus|truck|lorry|ship|boat|aircraft|plane|tower|bridge)\b/i.exec(p);
  if (big && !/\b\d+(\.\d+)?\s?(m|cm|metres|meters|ft|feet)\b|\b(as tall as|twice (her|his|their) height|times (her|his|their) height|full-size)\b/i.test(p))
    add({ rule: "measured-scale", severity: "warning", message: `Hay un objeto grande («${big[0]}») sin medidas. Sin escala el modelo lo hace de juguete: da medidas respecto al cuerpo.`, source: "pruebas (tren de juguete)", match: big[0] });

  if (input.kind === "video") {
    const risky = findAll(p, /\b(pull(s|ing)? back|dolly(ing)? out|zoom(s|ing)? out|pans? (left|right|across)|panning|whip[- ]pan)\b/i);
    if (risky.length)
      add({ rule: "safe-camera", severity: "warning", message: "Alejar o panear descubre zonas nuevas y el modelo inventa decorado. Usa acercamientos o un último fotograma.", source: "pruebas (MiniMax H3)", match: risky[0] });

    if (/\b([2-9]|\d{2,}) SHOTS?\b|HARD CUT/.test(p))
      add({ rule: "one-shot-per-clip", severity: "info", message: "Varios planos en un solo clip. Con las referencias del reparto y del lugar suele funcionar mejor que un plano por clip desde su fotograma (HANAMI); revisa que el lugar y las posiciones aguanten en cada corte.", source: "pruebas EL ANDÉN y HANAMI (18/12)" });
    lintMultishot(p, input.duration, add);

    if (!/\b(no music|no bgm|no score)\b/i.test(p))
      add({ rule: "no-music", severity: "warning", message: "Falta prohibir la música. Sin «no music» el modelo añade banda sonora y hay que separarla después.", source: "Joey (ZARA, IVY: «NO MUSIC — CRITICAL») + vídeos-guía" });

    const speaks = /\bsays\b[^"\n]{0,80}"|\bTHE SCRIPT\b|\bDIALOGUE:/i.test(p);
    if (speaks) {
      if (!/nothing improvised|exactly as written/i.test(p))
        add({ rule: "dialogue-script", severity: "warning", message: "Diálogo sin la fórmula anti-improvisación: añade que se dice tal cual, en orden, sin improvisar, añadir ni saltar nada.", source: "Joey (SW, RE: THE SCRIPT)" });
      if (!/never (to|into|at) the (camera|lens)|nobody looks into the lens|fourth wall/i.test(p))
        add({ rule: "dialogue-addressee", severity: "warning", message: "El diálogo no tiene destinatario: sin él, el actor habla a cámara. Di a quién se dirige dentro de la escena.", source: "Joey (SW #27→#28, ZARA #25→#34)" });
    }
  }

  const door = /\bdoors?\b/i.exec(p);
  if (door && !/\bhinged?\b|\bopens? (inward|outward|toward|away|to the)|\b(exactly|only) (one|two) doors?\b|\b(single|double) door\b|\bdoor (stays|remains|is) (open|closed|shut)\b/i.test(p))
    add({ rule: "door-spec", severity: "info", message: "Hay una puerta sin especificar. Fija cuántas hay, de qué lado está la bisagra y hacia dónde abre (o que está abierta o cerrada todo el plano).", source: "Joey (RE #412→#416, IVY)", match: door[0] });

  const tags = [...new Set(p.match(/@image\d+/g) ?? [])];
  const ungoverned = tags.filter((t) => !p.split("\n").some((sent) => sent.includes(t) && /\b(governs?|controls?|only|source of truth|not used|never for|100% (this|match))\b/i.test(sent)));
  if (ungoverned.length)
    add({ rule: "ref-governance", severity: "warning", message: `${ungoverned.join(", ")} no dice qué gobierna. Cada referencia controla una cosa («governs face and outfit only, never the backdrop»); si no, el modelo copia también encuadre, luz o vestuario.`, source: "Joey (RE #27→#28, ZARA #8)", match: ungoverned[0] });

  if (input.skill === "shotcaller") {
    const fog = storySmoke(p) ? [] : findAll(p, /\b(fog|mist|haze|smoke|god ?rays?|volumetric (shafts?|light))\b/i);
    if (fog.length)
      add({ rule: "shotcaller-no-fog", severity: "error", message: "Seedance (shotcaller): nada de niebla, humo ni rayos como decorado. El aire es densidad; el vapor solo si sale de una fuente visible. Si el humo es parte de la historia, decláralo como objeto físico («THE SMOKE IS REAL, heavy, never thin»).", source: "skill shotcaller-v2 §11 + Joey (RE #547→#549)", match: fog[0] });
    if (p.includes("IF ANY OF THE BELOW"))
      add({ rule: "shotcaller-no-negative-block", severity: "error", message: "Seedance (shotcaller): nunca un bloque de negativos; cada negación va dentro de su apartado.", source: "skill shotcaller-v2" });
    const critical = (p.match(/— CRITICAL:/g) ?? []).length - (p.includes("NO ON-SCREEN TEXT — CRITICAL") ? 1 : 0);
    if (critical > 8)
      add({ rule: "shotcaller-max-critical", severity: "warning", message: `Hay ${critical} bloques CRITICAL. Con tantos, ninguno destaca: fusiona los afines y deja arriba los de este plano.`, source: "skill shotcaller-v2 §4 + Joey (mediana 5, máximo 13)" });
    else if (critical > 4)
      add({ rule: "shotcaller-max-critical", severity: "info", message: `Hay ${critical} bloques CRITICAL; la skill pide 4 como máximo. Joey usa 5 de mediana sin problemas: vale si cada uno cubre un riesgo real de este plano.`, source: "skill shotcaller-v2 §4 + Joey" });
  }

  if (input.skill === "magicut") {
    const fog = storySmoke(p) ? [] : findAll(p, /\b(fog|mist|smoke|god ?rays?|volumetric (shafts?|light))\b/i);
    if (fog.length)
      add({ rule: "magicut-no-fog", severity: "error", message: "MAGI-2 (magicut): nada de niebla ni rayos volumétricos salvo que se pidan; el vapor solo de una fuente visible.", source: "skill magicut-v1 §11", match: fog[0] });
    const fx = findAll(p, /\b(film grain|grain|halation|bloom|chromatic aberration|lens flares?)\b/i);
    if (fx.length)
      add({ rule: "magicut-no-lens-fx", severity: "error", message: "MAGI-2 (magicut): sin grano, halation, bloom, aberración ni destellos. Quita el «look» de la biblia de este prompt.", source: "skill magicut-v1 (house rules)", match: fx[0] });
    if (p.includes("IF ANY OF THE BELOW"))
      add({ rule: "magicut-no-negative-block", severity: "error", message: "MAGI-2 (magicut): nunca un bloque de negativos.", source: "skill magicut-v1" });
    if (/\b\d+\.\d+\s?s\b/.test(p))
      add({ rule: "magicut-whole-seconds", severity: "warning", message: "MAGI-2: duraciones y cortes solo en segundos enteros.", source: "skill magicut-v1 §0" });
  }

  if (input.skill === "happydirector") {
    if (!p.includes("IF ANY OF THE BELOW HAPPENS, THE SCENE IS WRONG:"))
      add({ rule: "happydirector-final-block", severity: "warning", message: "HappyWan: falta el bloque final «IF ANY OF THE BELOW HAPPENS, THE SCENE IS WRONG:».", source: "skill happydirector-v1" });
  }

  const vm = input.videoModel;
  if (vm?.promptLimit) {
    const tags = (p.match(/@image\d+/g) ?? []).length;
    const used = p.length + tags * (vm.tagCost ?? 0);
    if (used > vm.promptLimit)
      add({ rule: "prompt-limit", severity: "error", message: `El prompt ocupa ${used.toLocaleString("es")} caracteres (contando ${vm.tagCost} por cada tag); el límite de ${vm.label} es ${vm.promptLimit.toLocaleString("es")}.`, source: vm.skill === "happydirector" ? "skill happydirector-v1" : "catálogo de modelos" });
  }
  if (vm && input.duration !== undefined && (input.duration < vm.minDuration || input.duration > vm.maxDuration))
    add({ rule: "duration-range", severity: "error", message: `${vm.label} admite de ${vm.minDuration} a ${vm.maxDuration} s; el plano dura ${input.duration} s.`, source: "catálogo de modelos" });

  const max = input.imageModel?.maxRefs ?? vm?.maxRefImages;
  if (max !== undefined && input.refCount > max)
    add({ rule: "too-many-refs", severity: "error", message: `Hay ${input.refCount} referencias y el modelo admite ${max}. Las sobrantes no se enviarán.`, source: "catálogo de modelos" });

  return issues;
}

/** Rules the provider itself would reject: only these stop a generation. Everything else advises. */
export const HARD_RULES = new Set(["duration-range", "prompt-limit"]);
export const blockingIssues = (issues: Issue[]) => issues.filter((i) => i.severity === "error" && HARD_RULES.has(i.rule));

/** Data checks on a shot, independent of the prompt text. */
export function lintShot(shot: Shot, project: Project, assets: Record<string, Asset>, kind: "image" | "video"): Issue[] {
  const issues: Issue[] = [];
  const used = shot.assetIds.map((id) => assets[id]).filter(Boolean);
  for (const a of used) {
    if (a.refs.length === 0)
      issues.push({ rule: "asset-has-ref", severity: "warning", message: `«${a.name}» no tiene imagen de referencia: solo llegará como texto y la identidad o el diseño variarán.`, source: "biblia §3" });
    if (a.kind === "prop" && !shot.propStates[a.id] && project.shots.some((s) => s.id !== shot.id && s.propStates[a.id]))
      issues.push({ rule: "prop-state", severity: "info", message: `«${a.name}» tiene estado en otros planos pero no en este. Escríbelo para que no cambie solo.`, source: "biblia §4" });
  }
  if (!used.some((a) => a.kind === "location") && project.assetIds.some((id) => assets[id]?.kind === "location"))
    issues.push({ rule: "shot-location", severity: "warning", message: "El plano no usa la localización: el lugar se reinventará.", source: "biblia §3" });
  for (const d of shot.dialogue) {
    const a = assets[d.assetId];
    if (!a) continue;
    if (!shot.assetIds.includes(d.assetId))
      issues.push({ rule: "dialogue-speaker-in-shot", severity: "error", message: `«${a.name}» tiene una frase pero no está en el plano.`, source: "biblia §4" });
    if (kind === "image" && d.line.trim())
      issues.push({ rule: "dialogue-in-still", severity: "warning", message: `«${a.name}» tiene una frase pero este fotograma no lleva voz ni audio: la frase se ignora. El diálogo solo se genera en el plano de vídeo.`, source: "biblia §4" });
    if (kind === "video" && !d.audioMediaId && !a.voice?.videoMediaId)
      issues.push({ rule: "dialogue-voice", severity: "warning", message: `La frase de «${a.name}» no tiene audio ni voz de referencia: el modelo inventará la voz y cambiará de un plano a otro. Genera la frase con ElevenLabs.`, source: "skill voicesheet-v1" });
  }
  // Everyone in frame has their own action, micro-action and expression, not only whoever drives the shot.
  const cast = used.filter((a) => a.kind === "character");
  if (cast.length >= 2 && shot.action.trim()) {
    const text = shot.action.toLowerCase();
    // The context may already have resolved @slug to the visual handle.
    for (const c of new Set(cast))
      if (!text.includes(`@${c.slug.toLowerCase()}`) && !(c.handle && text.includes(c.handle.toLowerCase())))
        issues.push({
          rule: "everyone-acts",
          severity: "warning",
          message: `La acción no dice qué hace «${c.name}» (menciónalo con @${c.slug}): escribe su acción, su microacción y su expresión con segundos, aunque no sea quien lleva el plano. Si no, se queda congelado mientras otro actúa.`,
          source: "biblia §4",
        });
  }
  // HANAMI 04→07: with no place written for each person, every clip set the cast down anew.
  const unplaced = cast.filter((c) => !shot.propStates[c.id]?.trim());
  if (cast.length >= 2 && unplaced.length)
    issues.push({
      rule: "cast-placed",
      severity: "warning",
      message: `No dice dónde está ${unplaced.map((c) => `«${c.name}»`).join(", ")} al empezar (en metros del lugar y a qué lado): el modelo los colocará a su manera y cambiarán de sitio respecto al plano anterior. Escríbelo en «Dónde está cada cosa», o en el plano anterior dónde acaba cada uno.`,
      source: "biblia §8 (HANAMI)",
    });
  if (!shot.action.trim())
    issues.push({ rule: "shot-action", severity: "warning", message: "Falta la acción visible en inglés: es lo que el modelo convierte en imagen.", source: "skill shotcaller (escribe lo visible)" });
  if (kind === "video" && !startFrameOf(shot))
    issues.push({ rule: "video-needs-keyframe", severity: "warning", message: "Sin fotograma, el vídeo se construye solo con referencias y texto, y el lugar, la escala y las posiciones pueden cambiar respecto a los otros planos. Se puede; lo recomendado es aprobar antes un fotograma.", source: "constitución, ley 6 (recomendación)" });
  if (kind === "video" && startFrameOf(shot) && !shot.approved)
    issues.push({ rule: "video-approved-keyframe", severity: "info", message: "El fotograma no está aprobado. Animar un fotograma con fallos cuesta más que repetirlo.", source: "biblia §7" });
  return issues;
}
