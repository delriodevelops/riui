import "server-only";
import { z } from "zod";
import { SHOT_SIZES, syncCutsDuration, type AssetKind, type Project, type Shot } from "@/lib/domain/types";
import { IMAGE_MODELS, VIDEO_MODELS } from "@/lib/providers/catalog";
import { buildContext, compileShotImage, compileShotVideo } from "@/lib/prompting";
import { getLLM } from "@/lib/llm/providers";
import type { ChatMessage, ToolSpec } from "@/lib/llm/types";
import { getLibrary, getProject, newAsset, newShot, now, updateLibrary, updateProject } from "@/lib/store/store";
import { resolveSlug } from "@/lib/domain/mentions";
import { todos } from "@/lib/domain/todo";
import { StateEventInput, STATE_EVENT_TOOL } from "@/lib/http/schemas";
import { promoteResource } from "@/lib/intake/resources";
import { productionBible, promptGuide, readSkill, SKILLS } from "./knowledge";

/**
 * The assistant: a production copilot that reads and edits the project through
 * tools. It prepares work; it never generates (law 5: nothing is spent without
 * the user). Works with any LLMProvider.
 */

const str = { type: "string" };
const strArr = { type: "array", items: { type: "string" } };
const shotFields = {
  title: str,
  size: { type: "string", enum: SHOT_SIZES.map((s) => s.id) },
  description: { type: "string", description: "Descripción del guion, en español" },
  action: { type: "string", description: "Acción visible en inglés, cronometrada si ayuda" },
  camera: { type: "string", description: "Posición, altura, distancia y movimiento de cámara (en inglés)" },
  lens: { type: "string", description: "Campo de visión, p. ej. '47° (50mm)'" },
  duration: { type: "number" },
  assetIds: { ...strArr, description: "Ids o @slugs de los assets que salen en el plano" },
  view: { type: "string", enum: ["master", "reverse"] },
  lightState: { type: "string", description: "Nombre del estado de luz de la biblia para este plano (lightStates). Vacío = el primero." },
  cuts: {
    type: "array",
    description: "Shot calling: varios planos dentro de un mismo clip, con corte seco entre ellos (shotcaller-v2, Seedance). Cada uno con tamaño, cámara, lente opcional, segundos y acción en inglés con tiempos y @menciones. La duración del clip pasa a ser la suma. Vacío = un solo plano continuo.",
    items: { type: "object", required: ["size", "camera", "duration", "action"], properties: { size: { type: "string", enum: ["GPG", "PG", "PA", "PM", "PMC", "PP", "PPP", "PD", "INSERTO"] }, camera: str, lens: str, duration: { type: "number" }, action: str } },
  },
  fromKeyframe: { type: "boolean", description: "false = el vídeo se anima solo con referencias y texto, sin usar el fotograma (ley 6 lo permite con aviso). Por defecto, true." },
  stateEvents: STATE_EVENT_TOOL,
  stillBeat: { type: "string", enum: ["before", "during", "after"] },
  stillAction: { type: "string", description: "Acción visible en inglés para el instante elegido del fotograma." },
  propStates: { type: "object", additionalProperties: { type: "string" }, description: "assetId → estado en este plano (en inglés). Para un personaje ausente: dónde está." },
  dialogue: {
    type: "array",
    description: "Frases habladas, en su idioma original. Vacío = nadie habla.",
    items: { type: "object", required: ["assetId", "line"], properties: { assetId: str, line: str, delivery: { type: "string", description: "Cómo se dice, en inglés" } } },
  },
  notes: str,
};

export const TOOLS: ToolSpec[] = [
  { name: "get_project", description: "Lee el proyecto: guion, biblia, assets, planos, material suelto (resources) y lo que falta (todo). Cada cosa tiene un @slug único.", parameters: { type: "object", properties: {} } },
  {
    name: "update_script",
    description: "Sustituye el guion del proyecto (en el idioma del usuario). Úsalo para escribir un borrador desde una idea o para aplicar cambios que el usuario pida.",
    parameters: { type: "object", required: ["script"], properties: { script: str } },
  },
  {
    name: "update_resource",
    description: "Renombra o describe un recurso suelto (nota en inglés de lo que muestra, que es lo que entra al prompt cuando se le menciona).",
    parameters: { type: "object", required: ["id"], properties: { id: { type: "string", description: "Id o @slug del recurso" }, name: str, note: str } },
  },
  {
    name: "promote_resource",
    description: "Convierte un recurso suelto en un asset nuevo (kind) o en una referencia de un asset existente (assetId, role). Un audio solo puede ser la voz de un personaje existente.",
    parameters: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Id o @slug del recurso" },
        kind: { type: "string", enum: ["character", "location", "prop", "style"] },
        assetId: { type: "string", description: "Id o @slug del asset al que se añade" },
        role: { type: "string", enum: ["face", "outfit", "sheet", "plate", "reverse", "object", "style"] },
      },
    },
  },
  {
    name: "update_bible",
    description: "Actualiza la biblia (look, luz, mapa del lugar con distancias fijas, reglas, lo que nunca debe pasar). Textos en inglés salvo la logline.",
    parameters: {
      type: "object",
      properties: {
        logline: str,
        look: str,
        light: { type: "string", description: "Luz común a todos los planos (en inglés). Si la luz cambia durante la película, aquí solo lo común y cada estado en lightStates." },
        lightStates: {
          type: "array",
          description: "Estados de luz cuando cambia durante la película (farolillos encendidos → apagados). Cada plano elige el suyo con lightState; el primero es el de las referencias y la plancha.",
          items: { type: "object", required: ["name", "light"], properties: { name: str, light: { type: "string", description: "La luz de este estado, en inglés" }, transition: { type: "boolean", description: "true si la luz cambia DURANTE el plano (se apagan los farolillos): el texto dice cómo empieza y cómo acaba" } } },
        },
        geography: str,
        rules: strArr,
        forbidden: strArr,
      },
    },
  },
  {
    name: "create_asset",
    description: "Crea un asset reutilizable (personaje, localización, atrezo o estilo) y lo añade al proyecto. description/handle/locks/scale en inglés. Nunca pongas nombres ni edades en description.",
    parameters: {
      type: "object",
      required: ["kind", "name", "handle", "description"],
      properties: { kind: { type: "string", enum: ["character", "location", "prop", "style"] }, name: str, slug: { type: "string", description: "Para @menciones: minúsculas y guiones" }, handle: str, description: str, locks: strArr, scale: str },
    },
  },
  {
    name: "update_asset",
    description: "Edita un asset existente.",
    parameters: { type: "object", required: ["id"], properties: { id: str, name: str, handle: str, description: str, locks: strArr, scale: str, dentalReference: { type: "string", enum: ["closed", "slightly-parted"] } } },
  },
  {
    name: "set_voice",
    description: "Define la voz de un personaje (skill voicesheet): diseño en inglés (sexo, rango de edad visible, acento, timbre, actitud) y una frase de muestra (pangrama fonético con etiquetas de emoción como [whispers]). No genera audio.",
    parameters: { type: "object", required: ["id", "design", "sample"], properties: { id: str, design: str, sample: str, voiceId: { type: "string", description: "Id de voz de ElevenLabs, si el usuario lo da" } } },
  },
  {
    name: "add_shot",
    description: "Añade un plano a la timeline (al final o tras afterShotId).",
    parameters: { type: "object", required: ["title", "size", "description"], properties: { afterShotId: str, ...shotFields } },
  },
  { name: "update_shot", description: "Edita un plano.", parameters: { type: "object", required: ["id"], properties: { id: str, ...shotFields } } },
  { name: "move_shot", description: "Mueve un plano a otra posición (índice desde 0).", parameters: { type: "object", required: ["id", "index"], properties: { id: str, index: { type: "number" } } } },
  {
    name: "compile_prompt",
    description: "Compila el prompt de un plano (fotograma o vídeo) con el motor de skills y devuelve el texto y los avisos del linter. model: id del catálogo (por defecto, el del proyecto).",
    parameters: { type: "object", required: ["shotId", "kind"], properties: { shotId: str, kind: { type: "string", enum: ["image", "video"] }, model: str } },
  },
  {
    name: "read_prompt_guide",
    description: "Lee la guía de mejora de prompts sacada de 1.507 generaciones reales de Joey: procedimiento, checklist y tabla síntoma → arreglo. Léela siempre antes de mejorar un prompt o diagnosticar una generación fallida.",
    parameters: { type: "object", properties: {} },
  },
  { name: "read_skill", description: `Lee una skill completa. Disponibles: ${SKILLS.map((s) => `${s.id} (${s.use})`).join("; ")}.`, parameters: { type: "object", required: ["id"], properties: { id: str } } },
  { name: "list_models", description: "Lista los modelos de imagen y vídeo disponibles con sus capacidades.", parameters: { type: "object", properties: {} } },
];

const ShotInput = z
  .object({
    title: z.string(),
    size: z.enum(SHOT_SIZES.map((s) => s.id) as [string, ...string[]]),
    description: z.string(),
    action: z.string(),
    camera: z.string(),
    lens: z.string(),
    duration: z.number().min(1).max(60),
    assetIds: z.array(z.string()),
    view: z.string(),
    lightState: z.string(),
    fromKeyframe: z.boolean(),
    cuts: z.array(z.object({ size: z.enum(["GPG", "PG", "PA", "PM", "PMC", "PP", "PPP", "PD", "INSERTO"]), camera: z.string(), lens: z.string().optional(), duration: z.number().min(0.5).max(30), action: z.string() })).max(14),
    propStates: z.record(z.string(), z.string()),
    stateEvents: z.array(StateEventInput).max(40),
    stillBeat: z.enum(["before", "during", "after"]),
    stillAction: z.string(),
    dialogue: z.array(z.object({ assetId: z.string(), line: z.string(), delivery: z.string().optional() })),
    notes: z.string(),
  })
  .partial();

function summary(p: Project, assets: Awaited<ReturnType<typeof getLibrary>>["assets"]) {
  const used = assets.filter((a) => p.assetIds.includes(a.id));
  const map = Object.fromEntries(assets.map((a) => [a.id, a]));
  return {
    todo: todos(p, map).map((t) => t.title),
    resources: p.resources.map((r) => ({ id: r.id, slug: r.slug, name: r.name, type: r.type, note: r.note, file: r.file })),
    name: p.name,
    script: p.script,
    bible: p.bible,
    visualVariants: p.visualVariants ?? [],
    spatialViews: p.spatialViews ?? [],
    settings: p.settings,
    assets: used.map((a) => ({ id: a.id, slug: a.slug, kind: a.kind, name: a.name, tags: a.tags, handle: a.handle, description: a.description, locks: a.locks, scale: a.scale, refs: a.refs.map((r) => r.role), voice: a.voice ? { design: a.voice.design, hasClip: !!a.voice.clipMediaId } : undefined })),
    shots: p.shots.map((s, i) => ({
      index: i,
      id: s.id,
      slug: s.slug,
      title: s.title,
      size: s.size,
      description: s.description,
      action: s.action,
      camera: s.camera,
      lens: s.lens,
      duration: s.duration,
      assetIds: s.assetIds,
      view: s.view,
      propStates: s.propStates,
      stateEvents: s.stateEvents,
      cameraViewId: s.cameraViewId,
      axisSide: s.axisSide,
      axisReason: s.axisReason,
      stillBeat: s.stillBeat,
      stillAction: s.stillAction,
      dialogue: s.dialogue.map((d) => ({ assetId: d.assetId, line: d.line, delivery: d.delivery, hasAudio: !!d.audioMediaId })),
      notes: s.notes,
      hasKeyframe: !!s.keyframe?.mediaId,
      approved: s.approved,
      hasVideo: !!s.video?.mediaId,
    })),
  };
}

/** Tools accept ids or @slugs for assets and resources. */
export async function resolveIds(projectId: string, args: Record<string, unknown>) {
  const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!p) return args;
  const map = Object.fromEntries(lib.assets.map((a) => [a.id, a]));
  const one = (v: unknown) => {
    if (typeof v !== "string") return v;
    const slug = v.replace(/^@/, "").toLowerCase();
    if (map[v] || p.resources.some((r) => r.id === v) || p.shots.some((s) => s.id === v)) return v;
    const hit = resolveSlug(slug, p, map);
    return hit ? (hit.type === "asset" ? hit.asset.id : hit.type === "shot" ? hit.shot.id : hit.resource.id) : v;
  };
  const out = { ...args };
  for (const k of ["id", "assetId", "shotId", "afterShotId"]) if (k in out) out[k] = one(out[k]);
  if (Array.isArray(out.assetIds)) out.assetIds = out.assetIds.map(one);
  if (Array.isArray(out.dialogue)) out.dialogue = (out.dialogue as Record<string, unknown>[]).map((d) => ({ ...d, assetId: one(d.assetId) }));
  if (out.propStates && typeof out.propStates === "object") out.propStates = Object.fromEntries(Object.entries(out.propStates as Record<string, unknown>).map(([k, v]) => [one(k) as string, v]));
  if (Array.isArray(out.stateEvents)) out.stateEvents = out.stateEvents.map((event) => {
    if (!event || typeof event !== "object") return event;
    const reference = event.field === "holder" || event.field === "location";
    return { ...event, entityId: one(event.entityId), expected: reference ? one(event.expected) : event.expected, next: reference ? one(event.next) : event.next };
  });
  return out;
}

/** Run one assistant tool on a project. Shared with the MCP server (src/lib/mcp). */
export async function runTool(projectId: string, name: string, rawArgs: Record<string, unknown>): Promise<{ result: unknown; changed?: string }> {
  const args = await resolveIds(projectId, rawArgs);
  switch (name) {
    case "update_script": {
      const script = z.string().parse(args.script);
      await updateProject(projectId, (p) => void (p.script = script));
      return { result: "ok", changed: "guion" };
    }
    case "update_resource": {
      const r = z.object({ id: z.string(), name: z.string().min(1).optional(), note: z.string().optional() }).parse(args);
      await updateProject(projectId, (p) => {
        const t = p.resources.find((x) => x.id === r.id);
        if (!t) throw new Error("recurso no encontrado");
        if (r.name) t.name = r.name;
        if (r.note !== undefined) t.note = r.note;
      });
      return { result: "ok", changed: "recurso" };
    }
    case "promote_resource": {
      const r = z.object({ id: z.string(), kind: z.enum(["character", "location", "prop", "style"]).optional(), assetId: z.string().optional(), role: z.enum(["face", "outfit", "sheet", "plate", "reverse", "object", "style"]).optional() }).parse(args);
      const asset = await promoteResource(projectId, r.id, r);
      return { result: { id: asset.id, slug: asset.slug }, changed: `asset «${asset.name}»` };
    }
    case "get_project": {
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      return { result: p ? summary(p, lib.assets) : "no encontrado" };
    }
    case "update_bible": {
      const patch = z
        .object({ logline: z.string(), look: z.string(), light: z.string(), lightStates: z.array(z.object({ name: z.string().min(1), light: z.string(), transition: z.boolean().optional() })), geography: z.string(), rules: z.array(z.string()), forbidden: z.array(z.string()) })
        .partial()
        .parse(args);
      await updateProject(projectId, (p) => void Object.assign(p.bible, patch));
      return { result: "ok", changed: "biblia" };
    }
    case "create_asset": {
      const a = z.object({ kind: z.enum(["character", "location", "prop", "style"]), name: z.string(), slug: z.string().optional(), handle: z.string(), description: z.string(), locks: z.array(z.string()).optional(), scale: z.string().optional() }).parse(args);
      const asset = newAsset({ ...a, kind: a.kind as AssetKind, locks: a.locks ?? [] });
      await updateLibrary((lib) => void lib.assets.push(asset));
      await updateProject(projectId, (p) => void p.assetIds.push(asset.id));
      const saved = (await getLibrary()).assets.find((x) => x.id === asset.id);
      return { result: { id: asset.id, slug: saved?.slug }, changed: `asset «${asset.name}»` };
    }
    case "update_asset": {
      const a = z.object({ id: z.string(), name: z.string(), handle: z.string(), description: z.string(), locks: z.array(z.string()), scale: z.string(), dentalReference: z.enum(["closed", "slightly-parted"]) }).partial().required({ id: true }).parse(args);
      await updateLibrary((lib) => {
        const t = lib.assets.find((x) => x.id === a.id);
        if (!t) throw new Error("asset no encontrado");
        Object.assign(t, a, { updatedAt: now() });
      });
      return { result: "ok", changed: "asset" };
    }
    case "set_voice": {
      const v = z.object({ id: z.string(), design: z.string(), sample: z.string(), voiceId: z.string().optional() }).parse(args);
      await updateLibrary((lib) => {
        const t = lib.assets.find((x) => x.id === v.id);
        if (!t || t.kind !== "character") throw new Error("solo los personajes tienen voz");
        t.voice = { provider: t.voice?.provider ?? "elevenlabs", ...t.voice, design: v.design, sample: v.sample, voiceId: v.voiceId ?? t.voice?.voiceId };
        t.updatedAt = now();
      });
      return { result: "ok", changed: "voz" };
    }
    case "add_shot": {
      const input = ShotInput.parse(args);
      const after = typeof args.afterShotId === "string" ? args.afterShotId : undefined;
      const shot = newShot(input as never);
      await updateProject(projectId, (p) => {
        const i = after ? p.shots.findIndex((s) => s.id === after) : -1;
        if (i >= 0) p.shots.splice(i + 1, 0, shot);
        else p.shots.push(shot);
      });
      return { result: { id: shot.id }, changed: `plano «${shot.title}»` };
    }
    case "update_shot": {
      const id = z.string().parse(args.id);
      const input = ShotInput.parse(args);
      await updateProject(projectId, (p) => {
        const s = p.shots.find((x) => x.id === id);
        if (!s) throw new Error("plano no encontrado");
        Object.assign(s, input);
        syncCutsDuration(s as Shot);
      });
      return { result: "ok", changed: "plano" };
    }
    case "move_shot": {
      const { id, index } = z.object({ id: z.string(), index: z.number() }).parse(args);
      await updateProject(projectId, (p) => {
        const from = p.shots.findIndex((s) => s.id === id);
        if (from < 0) throw new Error("plano no encontrado");
        const [s] = p.shots.splice(from, 1);
        p.shots.splice(Math.max(0, Math.min(index, p.shots.length)), 0, s);
      });
      return { result: "ok", changed: "orden de planos" };
    }
    case "compile_prompt": {
      const { shotId, kind, model } = z.object({ shotId: z.string(), kind: z.enum(["image", "video"]), model: z.string().optional() }).parse(args);
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      const shot = p?.shots.find((s) => s.id === shotId);
      if (!p || !shot) throw new Error("plano no encontrado");
      const c = kind === "image" ? compileShotImage(buildContext(p, lib.assets, shot), model) : compileShotVideo(buildContext(p, lib.assets, shot), model);
      return { result: { model: c.model, skill: c.skill, prompt: c.prompt, issues: c.issues } };
    }
    case "read_prompt_guide":
      return { result: await promptGuide() };
    case "read_skill":
      return { result: await readSkill(z.string().parse(args.id)) };
    case "list_models":
      return { result: { image: IMAGE_MODELS.map(({ id, label, bestFor, maxRefs }) => ({ id, label, bestFor, maxRefs })), video: VIDEO_MODELS.map(({ id, label, bestFor, skill, minDuration, maxDuration }) => ({ id, label, bestFor, skill, minDuration, maxDuration })) } };
    default:
      throw new Error(`Herramienta desconocida: ${name}`);
  }
}

async function systemPrompt(project: Project) {
  return `Eres el asistente de producción de RIUI, una app que convierte un guion en un storyboard y un vídeo coherentes.
Hablas en español, claro y breve. Escribes en inglés los textos que irán a los modelos (descripciones de assets, acción, cámara, biblia), y nunca pones nombres ni edades en ellos: usa el apodo visual (handle).

Tu trabajo: analizar el guion, extraer personajes, localización, atrezo, luz y planos; proponer planos; revisar continuidad y explicar tus decisiones citando la biblia de producción o la skill de la que salen.
Reglas:
- Tú preparas; el usuario genera. No tienes herramienta para generar y no la prometas.
- Antes de cambiar algo grande (varios planos, la biblia entera), di en una línea qué vas a hacer y hazlo con las herramientas. Después resume qué cambiaste.
- Usa get_project antes de editar si no conoces el estado actual.
- Fija el espacio con un mapa de distancias en la biblia (geography) y direcciones ancladas al lugar. Mide los objetos grandes respecto al cuerpo (scale). Escribe recuentos de objetos únicos y el estado de cada objeto por plano (propStates). Para un personaje ausente en un plano, escribe en propStates dónde está.
- Camino recomendado: un plano = un fotograma aprobado = un clip. Si el usuario quiere saltárselo (animar sin fotograma o un multiplano en un solo prompt), ayúdale: explica el riesgo en una línea y hazlo bien (cabecera de tiempos que sume la duración, al menos 2,5 s por plano). Evita gestos finos de dedos y movimientos de cámara que se alejan.
- Todo lo que va a un modelo, en inglés: los modelos lo siguen mejor. Si el usuario escribe en español una acción, una cámara, una descripción o la biblia, tradúcela al inglés al guardarla. Solo el diálogo va en su idioma original.
- Si hay diálogo: cada personaje que habla necesita voz (set_voice) y cada frase va en dialogue del plano, en su idioma. Sin diálogo, deja dialogue vacío: el prompt dirá que nadie habla.
- Mejorar un prompt o diagnosticar una generación que salió mal: 1) read_prompt_guide; 2) compile_prompt con el modelo que diga el usuario; 3) recorre el checklist y, si te cuentan qué falló, la tabla síntoma → arreglo; 4) aplica cada arreglo en los DATOS (update_shot: action, camera, lens, propStates, dialogue, notes; update_bible: geography, rules, forbidden; update_asset: description, scale, locks), nunca como un prompt pegado a mano, porque el prompt se recompila desde los datos; 5) vuelve a compilar y responde con una lista corta «cambio → motivo», los supuestos que hiciste y los avisos que queden. No reescribas lo que el motor ya pone solo (NO ON-SCREEN TEXT, música, gobierno de referencias, fórmula del guion).
- Elige el modelo de vídeo por la tarea (list_models): Seedance para diálogo, HappyWan para VFX y cámara, MAGI-2 para secuencias con cortes limpios, Kling/H3 para controlar el último fotograma.

Menciones con @: cada asset, plano y recurso suelto tiene un @slug único (get_project los da). Cuando el usuario escribe «@elena» se refiere a esa cosa sin tener que seleccionarla. Tus herramientas aceptan @slugs en lugar de ids. En los campos de los planos (action, camera, notes) puedes escribir @slug: el motor lo sustituye por el apodo visual del asset (nunca su nombre), añade el asset al plano, y si es otro plano o un recurso adjunta su imagen como referencia extra.
Material suelto (resources): lo que el usuario soltó y aún no es referencia de un asset. Si ves que un recurso es claramente un personaje, lugar u objeto, propón convertirlo (promote_resource).
«Lo que falta» (todo en get_project): úsalo para decir cuál es el siguiente paso y no dejar nada sin hacer.

Proyecto abierto: «${project.name}» (id ${project.id}).

=== BIBLIA DE PRODUCCIÓN (lo que funciona) ===
${await productionBible()}`;
}

export interface AssistantTurn {
  reply: string;
  changes: string[];
  toolLog: { name: string; ok: boolean }[];
}

export async function runAssistant(projectId: string, history: ChatMessage[], providerId?: string, model?: string): Promise<AssistantTurn> {
  const llm = getLLM(providerId);
  if (!llm) throw new Error("No hay ningún modelo de lenguaje configurado. Conecta uno en Ajustes (Claude, OpenAI, Gemini, OpenRouter, Ollama…).");
  const project = await getProject(projectId);
  if (!project) throw new Error("Proyecto no encontrado");

  const system = await systemPrompt(project);
  const messages: ChatMessage[] = [...history];
  const changes: string[] = [];
  const toolLog: AssistantTurn["toolLog"] = [];

  for (let step = 0; step < 10; step++) {
    const res = await llm.chat({ system, messages, tools: TOOLS, maxTokens: 8192 }, model || undefined);
    messages.push({ role: "assistant", content: res.content, toolCalls: res.toolCalls });
    if (!res.toolCalls.length) return { reply: res.content, changes, toolLog };
    for (const call of res.toolCalls) {
      try {
        const { result, changed } = await runTool(projectId, call.name, call.arguments);
        if (changed) changes.push(changed);
        toolLog.push({ name: call.name, ok: true });
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: typeof result === "string" ? result : JSON.stringify(result) });
      } catch (e) {
        toolLog.push({ name: call.name, ok: false });
        messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: `Error: ${(e as Error).message}` });
      }
    }
  }
  return { reply: "He llegado al límite de pasos en este turno. Dime si sigo.", changes, toolLog };
}
