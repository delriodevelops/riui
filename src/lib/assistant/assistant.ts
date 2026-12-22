import "server-only";
import { motionTool } from "./direct-motion";
import { pendingIntake } from "@/lib/domain/intake-questions";
import { z } from "zod";
import { SHOT_SIZES, type Asset, type Project } from "@/lib/domain/types";
import { IMAGE_MODELS, VIDEO_MODELS } from "@/lib/providers/catalog";
import { buildContext, compileShotImage, compileShotVideo } from "@/lib/prompting";
import { directingGuidance } from "@/lib/prompting/directing-guidance";
import { getLLM } from "@/lib/llm/providers";
import { getToolCapability } from "@/lib/llm/capabilities";
import type { ChatMessage, ToolSpec } from "@/lib/llm/types";
import { getLibrary, getMedia, getProject } from "@/lib/store/store";
import { readDocument } from "@/lib/intake/documents";
import { todos } from "@/lib/domain/todo";
import { STATE_EVENT_TOOL } from "@/lib/http/schemas";
import {
  productionBible,
  promptGuide,
  readSkill,
  READ_SKILL_LIMIT,
  skillContextWithEvidence,
  skillSource,
  SKILLS,
  suggestSkills,
} from "./knowledge";
import { applyAction, prepareToolAction } from "./actions";
import { resolveIdsWith } from "./resolve";
import { MUTATING_TOOLS } from "./tool-mutations";
import {
  appendRun,
  contextReadFor,
  digestValue,
  executionRecord,
  finishRun,
  newRun,
  replaceRun,
} from "./runs";
import type {
  ActionContextRead,
  ActionSkillEvidence,
  AssistantAction,
  AssistantActionStatus,
} from "@/lib/domain/assistant-actions";

export { resolveIds } from "./resolve";
export { resolveIdsWith };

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
    items: { type: "object", required: ["size", "camera", "duration", "action"], properties: { size: { type: "string", enum: ["GPG", "PG", "PA", "PM", "PMC", "PP", "PPP", "PD", "INSERTO"] }, travel: { type: "string", enum: ["left", "right"] }, mover: str, landmark: str, camera: str, lens: str, duration: { type: "number" }, action: str } },
  },
  useEndFrame: { type: "boolean", description: "Adjuntar el fotograma final si existe." },
  fromKeyframe: { type: "boolean", description: "false = el vídeo se anima solo con referencias y texto, sin usar el fotograma (ley 6 lo permite con aviso). Por defecto, true." },
  endAction: { type: "string", description: "Acción visible en inglés para el último fotograma del plano (su fotograma final)." },
  chainFromPrevious: { type: "boolean", description: "true = el fotograma inicial del vídeo es el fotograma final del plano anterior." },
  stateEvents: STATE_EVENT_TOOL,
  stillBeat: { type: "string", enum: ["before", "during", "after"] },
  stillAction: { type: "string", description: "Acción visible en inglés para el instante elegido del fotograma." },
  propStates: { type: "object", additionalProperties: { type: "string" }, description: "assetId → estado al empezar este plano (en inglés). Para un personaje: dónde está anclado al lugar (metros), hacia dónde gira el cuerpo y hacia dónde miran sus ojos; para un personaje ausente: dónde está fuera de cuadro. Para un objeto: su estado." },
  endStates: { type: "object", additionalProperties: { type: "string" }, description: "assetId → dónde y cómo acaba cada personaje u objeto en el último fotograma (en inglés, anclado al lugar y con su mirada). El plano siguiente empieza desde aquí." },
  dialogue: {
    type: "array",
    description: "Frases habladas, en su idioma original. Vacío = nadie habla.",
    items: { type: "object", required: ["assetId", "line"], properties: { assetId: str, line: str, delivery: { type: "string", description: "Cómo se dice, en inglés" } } },
  },
  notes: str,
  blocking: {
    type: "object",
    description: "Puesta en escena espacial opcional del plano: posiciones inicial/final y cámara virtual en metros (reemplaza el bloqueo completo). Di qué parte es estimada y no la llames verificada.",
    properties: {
      before: { type: "array", items: { type: "object", required: ["assetId"], properties: { assetId: str, anchorId: str, positionM: { type: "array", items: { type: "number" } }, facing: { type: "string" }, yawDeg: { type: "number" }, pose: { type: "string", enum: ["standing", "sitting", "lying"] }, lookAt: str } } },
      after: { type: "array", items: { type: "object", required: ["assetId"], properties: { assetId: str, anchorId: str, positionM: { type: "array", items: { type: "number" } }, facing: { type: "string" }, yawDeg: { type: "number" }, pose: { type: "string", enum: ["standing", "sitting", "lying"] }, lookAt: str } } },
      camera: { type: "object", properties: { cameraId: str, positionM: { type: "array", items: { type: "number" } }, targetM: { type: "array", items: { type: "number" } }, focalLengthMm: { type: "number" }, sensorWidthMm: { type: "number" }, rollDeg: { type: "number" }, path: { type: "array", items: { type: "object", properties: { atS: { type: "number" }, positionM: { type: "array", items: { type: "number" } }, targetM: { type: "array", items: { type: "number" } }, focalLengthMm: { type: "number" } } } } } },
    },
  },
  locationJourney: { type: "array", description: "Paradas de localización de un plano continuo entre varios lugares (assetId, offsetM [x,y,z], rotationYDeg opcional). Solo si el plano recorre varias localizaciones conectadas.", items: { type: "object", required: ["assetId", "offsetM"], properties: { assetId: str, offsetM: { type: "array", items: { type: "number" } }, rotationYDeg: { type: "number" } } } },
  spatialGuidance: { type: "object", description: "Interruptor de la guía espacial esquemática opcional: mode 'auto' o 'off'. off = no se adjunta ninguna guía a este plano.", properties: { mode: { type: "string", enum: ["auto", "off"] }, resourceId: str } },
  cameraViewId: { type: "string", description: "Id de vista o cámara virtual usada por el plano" },
  cameraAzimuth: { type: "number", description: "Acimut de cámara en grados desde la vista principal (0-360)" },
  axisSide: { type: "string", enum: ["A", "B", "on-axis"] },
  axisReason: str,
  resetContinuity: { type: "boolean", description: "true = el plano no hereda el estado final del plano anterior" },
};

export const TOOLS: ToolSpec[] = [
  motionTool,
  { name: "get_project", description: "Lee el proyecto: guion, biblia, assets, planos, material suelto (resources), lo que falta (todo), la biblioteca fuera del proyecto, edición y última ingesta. Cada cosa tiene un @slug único. Los documentos (PDF, Word, TXT, Markdown…) aparecen en resources con type 'document'; usa read_document para leer su contenido.", parameters: { type: "object", properties: {} } },
  {
    name: "read_document",
    description: "Lee el texto extraído de un documento que ya está en el proyecto (PDF, Word, TXT, Markdown, FDX, RTF…): recursos con type 'document'. Acepta id o @slug del recurso. Devuelve el texto, avisos de extracción y permite buscar un fragmento con query o ampliar maxChars. Úsalo siempre que el usuario pida analizar, resumir, citar o trabajar con un documento del proyecto; nunca digas que no puedes leer un PDF sin haber llamado antes a esta herramienta.",
    parameters: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Id o @slug del recurso documento (aparece en get_project.resources)" },
        query: { type: "string", description: "Opcional: palabras a buscar; devuelve solo los párrafos que las contienen" },
        maxChars: { type: "number", description: "Máximo de caracteres devueltos (por defecto 30000; máximo 100000)" },
      },
    },
  },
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
  { name: "update_shot", description: "Edita un plano (incluido blocking y spatialGuidance para la puesta en escena espacial; los objetos blocking/spatialGuidance se reemplazan completos).", parameters: { type: "object", required: ["id"], properties: { id: str, ...shotFields } } },
  { name: "move_shot", description: "Mueve un plano a otra posición (índice desde 0).", parameters: { type: "object", required: ["id", "index"], properties: { id: str, index: { type: "number" } } } },
  {
    name: "update_spatial_scene",
    description: "Crea o edita el plano espacial liviano de un lugar (anclas, geometría proxy, cámaras virtuales, sujetos, luz y zonas no observadas). Solo declara procedencia manual/estimada/no observada y confianza sin verificar/estimada/desconocida: nunca geometría reconstruida ni verificada. No renderiza ni genera guías.",
    parameters: {
      type: "object",
      required: ["assetId"],
      properties: {
        assetId: { type: "string", description: "Id o @slug del asset de lugar" },
        anchors: { type: "array", description: "Anclas del lugar en metros (+X derecha, +Y arriba, +Z hacia la cámara principal). Reemplaza todas las anclas.", items: { type: "object", required: ["id", "label", "positionM"], properties: { id: str, label: str, positionM: { type: "array", items: { type: "number" } }, description: str, provenance: { type: "string", enum: ["estimated", "manual", "unobserved"] }, confidence: { type: "string", enum: ["estimated", "unverified", "unknown"] }, source: str } } },
        geometry: { type: "array", description: "Primitivas (caja, plano, hito) en metros. Reemplaza todas.", items: { type: "object", required: ["id", "label", "kind", "role", "centerM", "provenance", "confidence"], properties: { id: str, label: str, kind: { type: "string", enum: ["box", "plane", "landmark", "mesh-ref"] }, role: { type: "string", enum: ["ground", "architecture", "landmark", "obstacle", "backdrop"] }, centerM: { type: "array", items: { type: "number" } }, sizeM: { type: "array", items: { type: "number" } }, rotationYDeg: { type: "number" }, description: str, provenance: { type: "string", enum: ["estimated", "manual", "unobserved"] }, confidence: { type: "string", enum: ["estimated", "unverified", "unknown"] }, source: str } } },
        cameras: { type: "array", items: { type: "object", required: ["id", "name", "positionM", "targetM"], properties: { id: str, name: str, positionM: { type: "array", items: { type: "number" } }, targetM: { type: "array", items: { type: "number" } }, focalLengthMm: { type: "number" }, sensorWidthMm: { type: "number" }, rollDeg: { type: "number" } } } },
        subjects: { type: "array", items: { type: "object", required: ["assetId", "shape", "dimensionsM", "provenance", "confidence"], properties: { assetId: str, shape: { type: "string", enum: ["box", "capsule"] }, dimensionsM: { type: "array", items: { type: "number" } }, provenance: { type: "string", enum: ["estimated", "manual", "unobserved"] }, confidence: { type: "string", enum: ["estimated", "unverified", "unknown"] }, note: str } } },
        lightingStates: { type: "array", items: { type: "object", required: ["name", "provenance", "confidence"], properties: { name: str, sunAzimuthDeg: { type: "number" }, sunElevationDeg: { type: "number" }, keyColorK: { type: "number" }, ambient: { type: "number" }, provenance: { type: "string", enum: ["estimated", "manual", "unobserved"] }, confidence: { type: "string", enum: ["estimated", "unverified", "unknown"] } } } },
        unobserved: { type: "array", items: { type: "object", required: ["id", "label", "reason"], properties: { id: str, label: str, reason: str } } },
        notes: str,
      },
    },
  },
  {
    name: "create_walkthrough_scene",
    description: "Construye de una sola vez una escena 3D completa para un plano continuo que recorre varias estancias unidas por puertas abiertas: crea los assets de lugar (uno por estancia) con su plano espacial lleno de objetos 3D reales (puertas, muebles, árboles, lámparas, pantallas, columnas…), el personaje protagonista, los props pedidos, la biblia, el guion y UN plano con recorrido de cámara cronometrado, bloqueo y locationJourney. Escribe tú el brief creativo en lenguaje natural (estancias, tema, props, personaje, duración); el constructor calcula metros, geometría y ruta sin que el usuario dé coordenadas. Se aplica y verifica en el mismo turno si la petición es crearla. No genera imágenes ni vídeo.",
    parameters: {
      type: "object",
      required: ["title", "character", "rooms"],
      properties: {
        title: str,
        durationS: { type: "number", description: "Duración del plano continuo en segundos (4–30; por defecto 10)." },
        character: { type: "object", required: ["name"], properties: { name: str, handle: { type: "string", description: "Apodo visual en inglés, sin nombre (p. ej. 'the traveller')." }, description: { type: "string", description: "Descripción visual en inglés, sin nombre ni edad." } } },
        rooms: { type: "array", description: "Estancias en orden de recorrido (1–6). Cada una se convierte en un lugar con su escena 3D.", items: { type: "object", required: ["name"], properties: { name: str, theme: { type: "string", description: "Tema/ambiente de la estancia (inglés; admite palabras clave como station, greenhouse, cinema, rooftop, library, kitchen, arcade)." }, props: { type: "array", items: str, description: "Objetos 3D obligatorios en la estancia (inglés: bench, table, tree, lamp, screen, crate…)." }, light: str } } },
        style: { type: "string", description: "Look general en inglés." },
        notes: { type: "string", description: "Notas opcionales para el plano." },
      },
    },
  },
  {
    name: "reconstruct_location_3d",
    description: "Convierte en 3D una localización a partir de sus imágenes o vídeos con el proveedor espacial disponible: AHA-3D real si está conectado (RIUI_AHA3D_URL) o su simulación de contrato aha-3d-mock. Importa geometría, cámaras y artefactos a la escena 3D del lugar y queda registrado con procedencia honesta (reconstructed o estimated). Es gratis/local, no gasta créditos de imagen o vídeo. Úsala cuando el usuario pida pasar una imagen o vídeo de su lugar a 3D; si el material es un recurso suelto, primero conviértelo o indícame su @slug de lugar.",
    parameters: { type: "object", required: ["assetId"], properties: { resourceId: { type: "string", description: "Id o @ de una sola fuente de Recursos" }, assetId: { type: "string", description: "Id o @slug del asset de lugar" }, providerId: { type: "string", enum: ["aha-3d", "aha-3d-mock"], description: "Proveedor; por defecto AHA-3D si está configurado, si no la simulación" }, mode: { type: "string", enum: ["minimum", "full"], description: "Modo de AHA-3D (minimum ~30 min o full ~1–1,5 h)" } } },
  },
  {
    name: "render_spatial_guide",
    description: "Renderiza gratis y en local una guía visual esquemática desde la escena 3D de un plano (cámara, perspectiva, objetos y figura) y la guarda como recurso spatialGuidance fresco del proyecto. Es la referencia visual del 3D que se adjunta a los modelos de imagen y vídeo compatibles mientras siga al día; no es una plancha fotorrealista ni gasta créditos. Llámala tras crear una escena 3D para dejar el recurso listo, o cuando el usuario pida ver/adjuntar la guía 3D.",
    parameters: { type: "object", required: ["shotId"], properties: { shotId: { type: "string", description: "Id o @slug del plano" }, kind: { type: "string", enum: ["rgb", "plate", "placement"], description: "rgb = escena con figura; plate = decorado vacío; placement = solo suelo e hitos con figura" } } },
  },
  {
    name: "render_spatial_motion_reference",
    description: "Renderiza gratis y en local un vídeo MP4 de referencia de movimiento desde la escena 3D del plano siguiendo su recorrido de cámara: mapa de profundidad (más claro = más cerca, figura en cian) y/o guía de bloqueo en color. Es una referencia visual/de movimiento no canónica para revisar o acompañar el vídeo; usa ffmpeg y no gasta créditos. Llámala tras crear una escena 3D o cuando el usuario pida un vídeo de profundidad o de movimiento del 3D.",
    parameters: { type: "object", required: ["shotId"], properties: { shotId: { type: "string", description: "Id o @slug del plano" }, kind: { type: "string", enum: ["depth", "rgb", "both"], description: "depth = mapa de profundidad; rgb = bloqueo en color; both = ambos (por defecto)" }, fps: { type: "number", description: "Fotogramas por segundo (4–30; por defecto 24)" }, width: { type: "number", description: "Ancho en píxeles (320–1920; por defecto 1280)" } } },
  },
  {
    name: "compile_prompt",
    description: "Compila el prompt de un plano (fotograma o vídeo) con el motor de skills y devuelve el texto y los avisos del linter. model: id del catálogo (por defecto, el del proyecto).",
    parameters: { type: "object", required: ["shotId", "kind"], properties: { shotId: str, kind: { type: "string", enum: ["image", "video"] }, model: str } },
  },
  {
    name: "read_prompt_guide",
    description: "Lee el muestreo de prompts antes de mejorar un prompt o diagnosticar una generación. Sin capítulo devuelve el checklist y el índice. Consulta el capítulo del problema concreto o usa all para la investigación completa.",
    parameters: { type: "object", properties: { chapter: { description: "Capítulo del 0 al 11 o all", anyOf: [{ type: "integer", minimum: 0, maximum: 11 }, { type: "string", enum: ["all"] }] } } },
  },
  { name: "read_skill", description: `Lee una skill completa. Disponibles: ${SKILLS.map((s) => `${s.id} (${s.use})`).join("; ")}.`, parameters: { type: "object", required: ["id"], properties: { id: str } } },
  { name: "list_models", description: "Lista los modelos de imagen y vídeo disponibles con sus capacidades.", parameters: { type: "object", properties: {} } },
];

for (const tool of TOOLS) {
  if (MUTATING_TOOLS.has(tool.name)) {
    tool.description +=
      " Prepara una propuesta con antes/después; no escribe el proyecto. Un resultado proposed no está aplicado y requiere revisión del usuario. Los cambios significativos esperan confirmación.";
  }
}

function compactAsset(a: Asset) {
  return {
    id: a.id,
    slug: a.slug,
    kind: a.kind,
    name: a.name,
    tags: a.tags,
    handle: a.handle,
    description: a.description,
    locks: a.locks,
    scale: a.scale,
    dentalReference: a.dentalReference,
  };
}

function summary(p: Project, assets: Asset[]) {
  const used = assets.filter((a) => p.assetIds.includes(a.id));
  const others = assets.filter((a) => !p.assetIds.includes(a.id));
  const map = Object.fromEntries(assets.map((a) => [a.id, a]));
  const { assistantActions: _actions, updatedAt: _updatedAt, ...canonical } = p;
  const actions = p.assistantActions ?? [];
  return {
    contextDigest: digestValue({ project: canonical, assets: used.map((a) => ({ ...a, refs: a.refs.map((r) => ({ ...r })) })) }).slice(0, 16),
    todo: todos(p, map).map((t) => ({ title: t.title, why: t.why, section: t.section })),
    resources: p.resources.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      type: r.type,
      note: r.note,
      file: r.file,
      ...(r.spatialGuidance ? {
        spatialGuidance: {
          shotId: r.spatialGuidance.shotId,
          locationId: r.spatialGuidance.locationId,
          kind: r.spatialGuidance.kind,
          sceneHash: r.spatialGuidance.sceneHash,
          cameraHash: r.spatialGuidance.cameraHash,
          blockingHash: r.spatialGuidance.blockingHash,
          lightState: r.spatialGuidance.lightState,
          aspect: r.spatialGuidance.aspect,
          provenance: r.spatialGuidance.provenance,
          providerId: r.spatialGuidance.providerId,
          nonCanonical: true,
        },
      } : {}),
      ...(r.spatialAnalysis ? {
        spatialAnalysis: {
          assetId: r.spatialAnalysis.assetId,
          kind: r.spatialAnalysis.kind,
          providerId: r.spatialAnalysis.providerId,
          model: r.spatialAnalysis.model,
          provenance: r.spatialAnalysis.provenance,
          confidence: r.spatialAnalysis.confidence,
          limitations: r.spatialAnalysis.limitations,
          nonCanonical: true,
        },
      } : {}),
      ...(r.spatialMotionReference ? {
        spatialMotionReference: {
          shotId: r.spatialMotionReference.shotId,
          kind: r.spatialMotionReference.kind,
          durationS: r.spatialMotionReference.durationS,
          fps: r.spatialMotionReference.fps,
          width: r.spatialMotionReference.width,
          height: r.spatialMotionReference.height,
          providerId: r.spatialMotionReference.providerId,
          nonCanonical: true,
        },
      } : {}),
      ...(r.spatialReconstruction ? {
        spatialReconstruction: {
          assetId: r.spatialReconstruction.assetId,
          providerId: r.spatialReconstruction.providerId,
          model: r.spatialReconstruction.model,
          mode: r.spatialReconstruction.mode,
          provenance: r.spatialReconstruction.provenance,
          confidence: r.spatialReconstruction.confidence,
          limitations: r.spatialReconstruction.limitations,
          nonCanonical: true,
        },
      } : {}),
      ...(r.sweep ? { sweep: r.sweep } : {}),
    })),
    name: p.name,
    script: p.script,
    bible: p.bible,
    visualVariants: p.visualVariants ?? [],
    spatialViews: p.spatialViews ?? [],
    spatialScenes: p.spatialScenes ?? [],
    edit: p.edit ?? null,
    lastIntake: pendingIntake(p.lastIntake, p.assistantActions) ?? null,
    settings: p.settings,
    assets: used.map((a) => ({
      ...compactAsset(a),
      refs: a.refs.map((r) => ({ role: r.role, mediaId: r.mediaId, view: r.view, light: r.light, facePanelOnly: r.facePanelOnly })),
      voice: a.voice
        ? { ...a.voice, hasClip: !!a.voice.clipMediaId, hasVideo: !!a.voice.videoMediaId, hasSheet: !!a.voice.sheetVideoMediaId }
        : undefined,
    })),
    libraryAssetCount: others.length,
    libraryAssets: others.slice(0, 80).map(compactAsset),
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
      lightState: s.lightState,
      fromKeyframe: s.fromKeyframe,
      useEndFrame: s.useEndFrame,
      endAction: s.endAction,
      chainFromPrevious: s.chainFromPrevious,
      cuts: s.cuts,
      editOf: s.editOf,
      propStates: s.propStates,
      endStates: s.endStates,
      stateEvents: s.stateEvents,
      cameraViewId: s.cameraViewId,
      cameraAzimuth: s.cameraAzimuth,
      locationJourney: s.locationJourney,
      blocking: s.blocking,
      motion: s.motion,
      spatialGuidance: s.spatialGuidance ?? null,
      axisSide: s.axisSide,
      axisReason: s.axisReason,
      stillBeat: s.stillBeat,
      stillAction: s.stillAction,
      dialogue: s.dialogue.map((d) => ({ assetId: d.assetId, line: d.line, delivery: d.delivery, hasAudio: !!d.audioMediaId })),
      notes: s.notes,
      hasKeyframe: !!s.keyframe?.mediaId,
      hasEndKeyframe: !!s.endKeyframe?.mediaId,
      hasSet: !!s.set?.mediaId,
      setApproved: s.setApproved,
      approved: s.approved,
      hasVideo: !!s.video?.mediaId,
    })),
    recentActions: actions.slice(-12).map((action) => ({
      id: action.id,
      title: action.title,
      status: action.status,
      risk: action.risk,
      noop: !!action.noop,
      summary: action.impact.summary,
      error: action.error,
    })),
    actionErrors: actions
      .filter((action) => action.error)
      .slice(-8)
      .map((action) => ({ id: action.id, title: action.title, status: action.status, error: action.error })),
  };
}

/** Read-only tools. Mutating tools are staged by prepareToolAction in actions.ts. */
async function readTool(projectId: string, name: string, rawArgs: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case "get_project": {
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      return p ? summary(p, lib.assets) : "no encontrado";
    }
    case "compile_prompt": {
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      if (!p) throw new Error("Proyecto no encontrado");
      const resolved = resolveIdsWith(p, lib.assets, rawArgs);
      const { shotId, kind, model } = z.object({ shotId: z.string(), kind: z.enum(["image", "video"]), model: z.string().optional() }).parse(resolved);
      const shot = p.shots.find((s) => s.id === shotId);
      if (!shot) throw new Error("plano no encontrado");
      const ctx = buildContext(p, lib.assets, shot);
      const c = kind === "image" ? compileShotImage(ctx, model) : compileShotVideo(ctx, model);
      const openingBeat = kind === "image" ? shot.stillBeat ?? "before" : "before";
      const shotStates = (beat: typeof openingBeat) => Object.fromEntries(
        Object.entries(ctx.continuity?.[beat] ?? {}).filter(([id]) => ctx.shot.assetIds.includes(id)),
      );
      return {
        model: c.model,
        kind,
        skill: c.skill,
        prompt: c.prompt,
        refs: c.refs,
        startFrame: c.startFrame,
        refAudios: c.refAudios,
        refVideos: c.refVideos,
        issues: c.issues,
        chars: c.chars,
        trace: c.trace,
        continuity: {
          openingBeat,
          opening: shotStates(openingBeat),
          ending: shotStates("after"),
          cutChanges: ctx.continuity?.cutChanges,
        },
      };
    }
    case "read_document": {
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      if (!p) throw new Error("Proyecto no encontrado");
      const resolved = resolveIdsWith(p, lib.assets, rawArgs);
      const args = z.object({
        id: z.string().min(1),
        query: z.string().trim().max(300).optional(),
        maxChars: z.number().int().min(500).max(100_000).optional(),
      }).parse(resolved);
      const resource = p.resources.find((entry) => entry.id === args.id);
      if (!resource) {
        const documents = p.resources.filter((entry) => entry.type === "document").map((entry) => `${entry.id} (@${entry.slug}) «${entry.name}»`);
        throw new Error(`Documento no encontrado: ${args.id}. ${documents.length ? "Documentos disponibles: " + documents.join("; ") : "El proyecto no tiene documentos en resources."}`);
      }
      if (resource.type !== "document") throw new Error(`El recurso «${resource.name}» es de tipo ${resource.type}, no un documento legible.`);
      const media = await getMedia(resource.mediaId);
      if (!media) throw new Error(`Falta el archivo original del documento «${resource.name}».`);
      const extracted = await readDocument(media, resource.file || media.originalName || resource.name, 0);
      const totalChars = extracted.text.length;
      let text = extracted.text;
      const notes: string[] = [];
      if (extracted.warning) notes.push(extracted.warning);
      if (args.query) {
        const terms = args.query.toLowerCase().split(/\s+/).filter(Boolean);
        const blocks = text.split(/\n{2,}|\r?\n/).map((block) => block.trim()).filter(Boolean);
        const matches = blocks.filter((block) => {
          const lower = block.toLowerCase();
          return terms.some((term) => lower.includes(term));
        });
        text = matches.join("\n\n");
        notes.push(matches.length
          ? `Búsqueda «${args.query}»: ${matches.length} fragmento(s) de ${blocks.length}.`
          : `Sin coincidencias para «${args.query}». Usa otras palabras o pide el texto completo.`);
      }
      const maxChars = args.maxChars ?? 30_000;
      let truncated = false;
      if (text.length > maxChars) {
        text = text.slice(0, maxChars);
        truncated = true;
        notes.push(`Devueltos ${maxChars} de ${totalChars} caracteres extraídos. Puedes pedir más con maxChars o buscar secciones con query.`);
      }
      return {
        resourceId: resource.id,
        slug: "@" + resource.slug,
        name: resource.name,
        file: resource.file,
        type: resource.type,
        chars: totalChars,
        returnedChars: text.length,
        truncated,
        warning: notes.length ? notes.join(". ") : undefined,
        text,
      };
    }
    case "render_spatial_motion_reference": {
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      if (!p) throw new Error("Proyecto no encontrado");
      const resolved = resolveIdsWith(p, lib.assets, rawArgs);
      const { shotId, kind, fps, width } = z.object({
        shotId: z.string().min(1), kind: z.enum(["depth", "rgb", "both"]).optional(),
        fps: z.number().int().min(4).max(30).optional(), width: z.number().int().min(320).max(1920).optional(),
      }).parse(resolved);
      const { renderSpatialMotionReference } = await import("@/lib/generation/spatial");
      return await renderSpatialMotionReference(projectId, shotId, { kind, fps, width });
    }
    case "reconstruct_location_3d": {
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      if (!p) throw new Error("Proyecto no encontrado");
      const resolved = resolveIdsWith(p, lib.assets, rawArgs);
      const { assetId, providerId, mode, resourceId } = z.object({
        resourceId: z.string().optional(),
        assetId: z.string().min(1), providerId: z.enum(["aha-3d", "aha-3d-mock"]).optional(), mode: z.enum(["minimum", "full"]).optional(),
      }).parse(resolved);
      const { reconstructLocation } = await import("@/lib/generation/spatial");
      const resource = p.resources.find(r => r.id === resourceId || "@"+r.slug === resourceId);
      if (resourceId && !resource) throw Error("Recurso de origen desconocido.");
      return await reconstructLocation(projectId, { assetId, providerId, mode, sourceMediaIds: resource ? [resource.mediaId] : undefined });
    }
    case "render_spatial_guide": {
      const [p, lib] = await Promise.all([getProject(projectId), getLibrary()]);
      if (!p) throw new Error("Proyecto no encontrado");
      const resolved = resolveIdsWith(p, lib.assets, rawArgs);
      const { shotId, kind } = z.object({ shotId: z.string().min(1), kind: z.enum(["rgb", "plate", "placement"]).optional() }).parse(resolved);
      const { renderSpatialGuideResource } = await import("@/lib/generation/spatial");
      return await renderSpatialGuideResource(projectId, shotId, { kind: kind ?? "rgb" });
    }
    case "read_prompt_guide":
      return await promptGuide(z.union([z.number().int().min(0).max(11), z.literal("all")]).optional().parse(rawArgs.chapter));
    case "read_skill":
      return await readSkill(z.string().parse(rawArgs.id));
    case "list_models":
      return { image: IMAGE_MODELS.map(({ id, label, bestFor, maxRefs }) => ({ id, label, bestFor, maxRefs })), video: VIDEO_MODELS.map(({ id, label, bestFor, skill, minDuration, maxDuration }) => ({ id, label, bestFor, skill, minDuration, maxDuration })) };
    default:
      throw new Error(`Herramienta desconocida: ${name}`);
  }
}

/**
 * Compatibility helper for read tools. Mutating tools deliberately cannot be
 * run here: they must go through prepareToolAction + applyAction so they have
 * a diff, an evidence record and a read-back verification.
 */
export async function runTool(projectId: string, name: string, rawArgs: Record<string, unknown>): Promise<{ result: unknown; changed?: string }> {
  if (MUTATING_TOOLS.has(name)) throw new Error("Esta herramienta prepara una propuesta; no modifica el proyecto directamente.");
  return { result: await readTool(projectId, name, rawArgs) };
}

function briefAction(action: AssistantAction) {
  const clip = (value: unknown) => {
    if (value === undefined) return undefined;
    if (typeof value === "string") return value.length > 700 ? `${value.slice(0, 700)}…` : value;
    const text = JSON.stringify(value);
    return text && text.length > 900 ? `${text.slice(0, 900)}…` : value;
  };
  return {
    actionId: action.id,
    status: action.status,
    risk: action.risk,
    title: action.title,
    applied: action.status === "verified" && !action.noop,
    noop: !!action.noop,
    requiresConfirmation: action.status === "proposed" && action.risk === "significant",
    summary: action.noop ? "Sin cambios: el proyecto ya estaba así; no se escribió nada." : action.impact.summary,
    changes: action.changes.map((change) => ({
      label: change.label,
      operation: change.operation,
      fields: change.fields.map((field) => ({ field: field.label, before: clip(field.before), after: clip(field.after) })),
    })),
    riskReasons: action.riskReasons,
    checks: action.checks.slice(0, 12).map((check) => ({ rule: check.rule, severity: check.severity, message: check.message })),
    ...(action.impact.spatial ? { spatial: action.impact.spatial, affectedShotIds: action.impact.affectedShotIds } : {}),
    error: action.error,
    verification: action.verification
      ? { ok: action.verification.ok, checks: action.verification.checks.map((check) => ({ label: check.label, ok: check.ok, detail: check.detail })) }
      : undefined,
  };
}

function actionSummaryForPrompt(project: Project): string {
  const actions = (project.assistantActions ?? []).slice(-16);
  if (!actions.length) return "(sin acciones registradas todavía)";
  return actions
    .map((action) => `${action.id} · ${action.status}${action.noop ? " (sin cambios)" : ""} · ${action.title}${action.error ? ` · ${action.error}` : ""}`)
    .join("\n");
}

async function systemPrompt(project: Project, knowledge: string, routedSkills: string[]) {
  return `Eres el asistente de producción de RIUI, una app que convierte un guion en un storyboard y un vídeo coherentes.
Hablas en español, claro y breve. Puedes responder en Markdown (listas, negritas, tablas, citas y bloques de código): el chat lo renderiza. Escribes en inglés los textos que irán a los modelos (descripciones de assets, acción, cámara, biblia), y nunca pones nombres ni edades en ellos: usa el apodo visual (handle).

Tu trabajo: analizar el guion, extraer personajes, localización, atrezo, luz y planos; proponer planos; revisar continuidad y explicar tus decisiones citando la biblia de producción o la skill de la que salen.
Reglas:
- Tú preparas; el usuario genera. No tienes herramienta para generar y no la prometas.
- Las herramientas que modifican datos YA NO escriben por sí solas: preparan una propuesta. El resultado trae actionId y status. "proposed" significa que NO se ha aplicado nada; "verified" significa que se escribió y se leyó de vuelta; "verified" con "noop" significa que el proyecto ya estaba así y no se escribió nada; "failed" significa que no se aplicó o no se pudo verificar. Nunca afirmes que un cambio quedó hecho si el resultado no dice "verified" sin "noop". No confíes en tus mensajes anteriores como prueba: la verdad está en get_project y en las acciones verificadas.
- Si una herramienta devuelve "proposed", esa propuesta espera al usuario. No intentes aplicar la misma edición otra vez ni sigas con otras ediciones en este turno; explica lo necesario y espera. El usuario la confirmará o descartará en el panel del asistente.
- Antes de cambiar algo grande (varios planos, la biblia entera), prepara la propuesta. El servidor calculará el impacto y pedirá confirmación cuando corresponda.
- Usa get_project antes de editar si no conoces el estado actual. Incluye libraryAssets (assets de la biblioteca que aún no están en el proyecto), edit y lastIntake.
- Fija el espacio con un mapa de distancias en la biblia (geography), con qué queda a cada lado en la vista principal y en el contraplano, y direcciones ancladas al lugar. Mide los objetos grandes respecto al cuerpo (scale). Escribe recuentos de objetos únicos y el estado de cada objeto por plano (propStates).
- Al planificar o corregir, reconstruye primero el espacio en ambos sentidos. Para cada personaje registra en stateEvents placement respecto a hitos fijos al entrar en el lugar y después de cada movimiento comprobable; conserva esa posición en los planos siguientes hasta que la acción la cambie, incluso si queda fuera de campo. No inventes distancias ni confundas cambios de cámara con movimiento. Para cada objeto decide si dejar libre su sitio rompería una acción, un contacto o una oclusión. Registra placement antes de la primera aparición en cada lugar: superficie fija y contacto, o null si se añade con el personaje. Cita la evidencia y distingue inferencias. Conserva los demás eventos. Comprueba el corte siguiente y recompila los planos afectados. Si falla la imagen, compara primero esa prueba con lo visible y corrige el dato que causó el fallo.
- Cada personaje en el plano necesita en propStates su sitio (en metros del lugar y a qué lado), hacia dónde gira el cuerpo y hacia dónde miran sus ojos, siempre anclado al lugar (p. ej. «at 0 m under the clock, body facing east along the platform, eyes on the open coach door»), nunca solo relativo a cámara («three-quarter back view» o «frame-right» a secas). En endStates escribe dónde y cómo acaba cada uno; el plano siguiente parte de ahí. Para un personaje ausente en un plano, escribe en propStates dónde está fuera de cuadro.
- Si un plano es contraplano, pon view: "reverse" y escribe los lados según el mapa invertido; si la biblia aún no describe el contraplano, añádelo antes. Si un personaje mira al tren o a otro personaje, su mirada debe seguir siendo coherente en el plano siguiente y en el contraplano.
- Cuando el usuario pida una escena 3D, un recorrido por varias estancias/puertas o «que el asistente haga la escena», llama a create_walkthrough_scene con un brief creativo (title, durationS, character, rooms con name/theme/props en inglés, style). No pidas coordenadas ni hagas que el usuario describa geometría: el constructor crea lugares, objetos 3D, biblia, guion y el plano continuo con cámara y bloqueo, y se aplica solo. En el mismo turno, después de crearla, llama a get_project si necesitas el id del plano nuevo y a render_spatial_guide con ese shotId (kind "rgb") para dejar guardada la referencia visual del 3D como recurso fresco del plano, y a render_spatial_motion_reference con kind "both" para dejar también el vídeo de mapa de profundidad y bloqueo en color. Después explica en español qué estancias y objetos creó, que la guía 3D ya está lista para adjuntarse a los modelos compatibles y que la escena sirve como guía visual o de movimiento para generar el vídeo. Para dirigir personajes o trabajar con una referencia visual sigue las reglas de direct_motion.
- Cuando el usuario pida animar con la puesta en escena 3D, usa spatialScenes y el blocking del plano (posiciones de inicio y final, cámara) como guía de movimiento. Puedes compilar vídeo sin fotograma inicial (fromKeyframe: false) apoyándote en las referencias y en spatialPromptLine (bloqueo y capas); no hace falta generar imágenes si el usuario así lo decide, aunque conviene avisar del riesgo de espacio.
- Inteligencia espacial: distingue siempre geometría reconstruida, estimada, definida a mano y no observada; nunca presentes un proxy o una profundidad monocular como verdad física. Las guías espaciales (resources con spatialGuidance) son diagramas de bloqueo opcionales que se adjuntan solo si están al día (sceneHash/cameraHash/blockingHash coinciden) y el modelo admite referencias de contenido; jamás sustituyen plancha, decorado, cara, vestuario o atrezo. Al proponer cambios espaciales (blocking, cámara, spatialScenes, spatialGuidance, update_spatial_scene), explica qué cambia, qué planos se ven afectados, qué geometría es estimada y si alguna guía quedaría desactualizada o desactivada; el asistente nunca declara geometría reconstruida ni verificada y no genera ni descarga modelos por su cuenta.
- Para una escena continua que cabe en duración y referencias, propone un clip con cuts cronometrados, fromKeyframe y useEndFrame en false. Si cambia el lugar o no cabe, divide por acciones y recomienda fotogramas opcionales en empalmes exactos. Conserva el desglose explícito. Para desplazamientos usa travel (left/right según cámara), mover y landmark en inglés solo en la toma correspondiente. Consulta read_prompt_guide para patrones del muestreo de prompts. Evita gestos finos de dedos y movimientos de cámara que se alejan.
- Todo lo que va a un modelo, en inglés: los modelos lo siguen mejor. Si el usuario escribe en español una acción, una cámara, una descripción o la biblia, tradúcela al inglés al guardarla. Solo el diálogo va en su idioma original.
- Si hay diálogo: cada personaje que habla necesita voz (set_voice) y cada frase va en dialogue del plano, en su idioma. Sin diálogo, deja dialogue vacío: el prompt dirá que nadie habla.
- Mejorar un prompt o diagnosticar una generación que salió mal: 1) read_prompt_guide; 2) compile_prompt con el modelo que diga el usuario; 3) recorre el checklist y, si te cuentan qué falló, la tabla síntoma → arreglo; 4) analiza el proyecto en ambos sentidos: cada plano aporta hechos al asset canónico y cada asset aporta sus rasgos persistentes a todos los planos donde aparece. Si un plano revela guantes, joyas o vestuario, actualiza description/locks y los estados de todos los planos afectados; no inventes atributos ausentes como el color. 5) aplica los arreglos en los DATOS (update_shot: action, camera, lens, view, propStates, endStates, dialogue, notes; update_bible: geography, rules, forbidden; update_asset: description, scale, locks), nunca como un prompt pegado a mano, porque el prompt se recompila desde los datos; 6) vuelve a compilar los planos afectados y responde con una lista corta «cambio → motivo», los supuestos que hiciste y los avisos que queden. No reescribas lo que el motor ya pone solo (NO ON-SCREEN TEXT, música, gobierno de referencias, fórmula del guion).
- No re-describas lo que ya viaja en una referencia adjunta. Si el personaje, lugar u objeto tiene hoja, cara, vestuario, plancha, objeto, decorado o fotograma adjunto, no pongas en description, action ni notes una descripción detallada de su aspecto (cara, pelo, ropa prenda a prenda, arquitectura, diseño del objeto): la imagen ya lo lleva y repetirlo hace que el modelo la redibuje y la transforme. Escribe apodo visual, colocación, estado, acción, escala del objeto y luz; la descripción completa solo hace falta cuando el asset no tiene imagen adjunta. La hoja de personaje y la hoja de voz tampoco re-describen sus referencias.
- Elige el modelo de vídeo por la tarea (list_models): Seedance para diálogo, HappyWan para VFX y cámara, MAGI-2 para secuencias con cortes limpios, Kling/H3 para controlar el último fotograma.

Menciones con @: cada asset, plano y recurso suelto tiene un @slug único (get_project los da). Cuando el usuario escribe «@elena» se refiere a esa cosa sin tener que seleccionarla. Tus herramientas aceptan @slugs en lugar de ids. En los campos de los planos (action, camera, notes) puedes escribir @slug: el motor lo sustituye por el apodo visual del asset (nunca su nombre), añade el asset al plano, y si es otro plano o un recurso adjunta su imagen como referencia extra.
Material suelto (resources): lo que el usuario soltó y aún no es referencia de un asset. Si ves que un recurso es claramente un personaje, lugar u objeto, propón convertirlo (promote_resource).
Documentos del proyecto: los PDF, Word, TXT, Markdown, FDX y RTF están en resources con type "document". Para leer, resumir, analizar, citar o buscar escenas en un documento que ya está en el proyecto, llama a read_document con su id o @slug de get_project.resources. No digas que no puedes leer un PDF si está en el proyecto: read_document extrae su texto. Si es un PDF escaneado sin capa de texto, la herramienta devuelve un aviso; explícalo con claridad y ofrece alternativas (subir el texto o revisar el original).
«Lo que falta» (todo en get_project): úsalo para decir cuál es el siguiente paso y no dejar nada sin hacer.
- compile_prompt devuelve también las referencias adjuntas y su orden. Úsalo para explicar de dónde sale el prompt, no solo el texto.

Proyecto abierto: «${project.name}» (id ${project.id}).

=== CONOCIMIENTO RECUPERADO PARA ESTA TAREA ===
${routedSkills.length ? `Skills cargadas automáticamente: ${routedSkills.join(", ")}. Son contexto consultado, no una prueba de cumplimiento; las reglas comprobables las valida el compilador y el servidor.` : "(ninguna skill obligatoria para este mensaje; usa read_skill si necesitas profundizar)"}
${directingGuidance}
${knowledge || ""}

=== ESTADO CANÓNICO DE LAS ACCIONES RECIENTES ===
${actionSummaryForPrompt(project)}

=== BIBLIA DE PRODUCCIÓN (lo que funciona) ===
${await productionBible()}`;
}

export interface AssistantTurn {
  reply: string;
  changes: string[];
  toolLog: { name: string; ok: boolean; status?: AssistantActionStatus; error?: string }[];
  actionIds: string[];
  actions: AssistantAction[];
  runId?: string;
  guardApplied?: boolean;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function canonicalReply(actions: AssistantAction[]): string {
  const proposed = actions.filter((action) => action.status === "proposed");
  const failed = actions.filter((action) => action.status === "failed");
  const expired = actions.filter((action) => action.status === "expired");
  const inFlight = actions.filter((action) => action.status === "pending" || action.status === "executed");
  const verified = actions.filter((action) => action.status === "verified" && !action.noop);
  const noops = actions.filter((action) => action.status === "verified" && action.noop);
  const parts: string[] = [];
  if (verified.length) {
    parts.push(verified.length === 1 ? `He aplicado y verificado un cambio: ${verified[0].title}.` : `He aplicado y verificado ${verified.length} cambios.`);
  }
  if (noops.length) {
    parts.push(
      noops.length === 1
        ? `No había nada que cambiar en «${noops[0].title}»: el proyecto ya estaba así y no se escribió nada.`
        : `${plural(noops.length, "solicitud ya coincidía", "solicitudes ya coincidían")} con el proyecto: no se escribió nada en ellas.`,
    );
  }
  if (inFlight.length) {
    parts.push(`${plural(inFlight.length, "cambio quedó pendiente", "cambios quedaron pendientes")} de comprobar; no los des por hechos hasta revisar Actividad.`);
  }
  if (failed.length) {
    const detail = failed.length === 1
      ? `No pude completar la acción «${failed[0].title}»${failed[0].error ? `: ${failed[0].error}` : "."}`
      : `No pude completar ${failed.length} acciones${failed[0]?.error ? ` (${failed[0].error})` : "."}`;
    const applied = verified.length || noops.length ? " El resto del turno se indica arriba." : " No se aplicó ningún cambio.";
    parts.push(`${parts.length ? "Además, " : ""}${detail}${applied}`);
  }
  if (expired.length) {
    parts.push(
      expired.length === 1
        ? `La propuesta «${expired[0].title}» caducó porque los datos cambiaron antes de confirmarla; no se aplicó nada.`
        : `${plural(expired.length, "propuesta caducó", "propuestas caducaron")} porque los datos cambiaron antes de confirmarlas; no se aplicó nada.`,
    );
  }
  if (proposed.length) {
    parts.push(
      `He preparado ${proposed.length === 1 ? "una propuesta" : `${proposed.length} propuestas`} para que ${proposed.length === 1 ? "la revises" : "las revises"}. No se ha aplicado nada ${proposed.length === 1 ? "de ella" : "de ellas"} todavía: ${proposed.length === 1 ? "confírmala o descártala" : "confírmalas o descártalas"} en el panel del asistente.`,
    );
  }
  if (!parts.length) return "No se registró ningún cambio.";
  return parts.join(" ");
}

const SUCCESS_CLAIM =
  /\b(he (aplicado|guardado|actualizado|editado|cambiado|añadido|creado|eliminado|escrito)|aplicado y verificado|guardado y verificado|ya (está|qued[oó]) (aplicado|hecho|guardado|actualizado|listo|verificado)|listo,\s*hecho|hecho,\s*ya (est[áa]|qued[oó])|done|applied successfully|saved successfully|updated successfully)(?![A-Za-z0-9_])/i;

const NO_VERIFIED_CHANGE_REPLY = "No se registró ningún cambio verificado en este turno. Si esperabas una edición, dime qué quieres cambiar.";

interface FinalReply {
  reply: string;
  modelReply?: string;
  guardApplied: boolean;
  status: "completed" | "awaiting-confirmation" | "failed" | "limit";
}

function finalReply(raw: string, actions: AssistantAction[], status: FinalReply["status"]): FinalReply {
  const verified = actions.filter((action) => action.status === "verified" && !action.noop);
  const blocked = actions.filter((action) => action.status === "proposed" || action.status === "failed");
  const claims = SUCCESS_CLAIM.test(raw);
  if (actions.length) {
    const canonical = canonicalReply(actions);
    const guarded = claims && !(verified.length > 0 && !blocked.length);
    const reply = status === "limit" ? `${canonical} He llegado al límite de pasos en este turno; parte del trabajo pudo quedar sin terminar. Dime si sigo.` : canonical;
    return { reply, ...(raw ? { modelReply: raw } : {}), guardApplied: guarded, status };
  }
  if (status === "limit") {
    return {
      reply: "He llegado al límite de pasos en este turno. Dime si sigo.",
      ...(raw ? { modelReply: raw } : {}),
      guardApplied: false,
      status,
    };
  }
  if (raw && SUCCESS_CLAIM.test(raw)) {
    return { reply: NO_VERIFIED_CHANGE_REPLY, modelReply: raw, guardApplied: true, status: "failed" };
  }
  return { reply: raw || "No se registró ningún cambio.", ...(raw ? { modelReply: raw } : {}), guardApplied: false, status };
}

function mergeToolSkill(turnSkills: ActionSkillEvidence[], id: string, loadedChars: number, fullChars: number, truncated: boolean, sha256: string) {
  const existing = turnSkills.find((skill) => skill.id === id);
  if (existing) {
    existing.trigger = "tool";
    existing.loadedInto = existing.loadedInto === "validation" ? "both" : existing.loadedInto;
    existing.consulted = true;
    existing.chars = Math.max(existing.chars ?? 0, loadedChars);
    existing.fullChars = fullChars;
    existing.truncated = truncated;
    existing.sha256 = sha256;
    return;
  }
  turnSkills.push({
    id,
    sha256,
    trigger: "tool",
    loadedInto: "assistant",
    consulted: true,
    relevant: false,
    chars: loadedChars,
    fullChars,
    truncated,
  });
}

async function runAssistantWithLLM(
  projectId: string,
  history: ChatMessage[],
  llm: NonNullable<ReturnType<typeof getLLM>>,
  model?: string,
): Promise<AssistantTurn> {
  const project = await getProject(projectId);
  if (!project) throw new Error("Proyecto no encontrado");

  const userMessages = history.filter((message): message is Extract<ChatMessage, { role: "user" }> => message.role === "user");
  const lastUser = userMessages[userMessages.length - 1]?.content ?? "";
  // Route across the latest messages so a short follow-up keeps the topic of
  // the previous turn; deterministic and visible to tests.
  const routedSkills = suggestSkills(userMessages.slice(-3).map((message) => message.content).join("\n"));
  const contextResult = await skillContextWithEvidence(routedSkills);
  const knowledge = contextResult.text;
  const turnSkills: ActionSkillEvidence[] = contextResult.loaded.map((item) => ({
    id: item.id,
    sha256: item.sha256,
    trigger: "auto",
    loadedInto: "assistant",
    consulted: true,
    relevant: true,
    chars: item.chars,
    fullChars: item.fullChars,
    truncated: item.truncated,
  }));
  const turnContext: ActionContextRead[] = [];
  const run = newRun({
    projectId,
    actor: "assistant",
    request: lastUser,
    provider: llm.id,
    model: model || llm.defaultModel,
  });
  await appendRun(run);
  const system = await systemPrompt(project, knowledge, contextResult.loaded.map(({ id }) => id));
  const messages: ChatMessage[] = [...history];
  const changes: string[] = [];
  const toolLog: AssistantTurn["toolLog"] = [];
  const turnActions = new Map<string, AssistantAction>();
  let pending: AssistantAction | null = null;
  let lastAssistantText = "";
  let final: FinalReply | null = null;

  const setAction = (action: AssistantAction) => {
    turnActions.set(action.id, action);
    if (!run.actionIds.includes(action.id)) run.actionIds.push(action.id);
  };
  const syncRun = async () => {
    run.context = [...turnContext];
    run.skills = turnSkills.map((skill) => ({ ...skill }));
    run.actionIds = [...turnActions.keys()];
    await replaceRun(run);
  };

  try {
    for (let step = 0; step < 10; step++) {
      const startedStep = step;
      const res = await llm.chat({ system, messages, tools: TOOLS, maxTokens: 8192 }, model || undefined);
      run.steps = startedStep + 1;
      if (res.content) lastAssistantText = res.content;
      messages.push({ role: "assistant", content: res.content, toolCalls: res.toolCalls });
      if (!res.toolCalls.length) {
        const actions = [...turnActions.values()];
        final = finalReply(res.content, actions, "completed");
        break;
      }
      for (const call of res.toolCalls) {
        const started = Date.now();
        try {
          let result: unknown;
          if (MUTATING_TOOLS.has(call.name)) {
            if (pending) {
              const blocked = "Hay una propuesta pendiente de confirmación. No se hicieron más cambios en este turno.";
              run.tools.push(executionRecord({ tool: call.name, kind: "blocked", ok: false, started, args: call.arguments, error: blocked }));
              toolLog.push({ name: call.name, ok: false, error: blocked });
              messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: blocked });
              await replaceRun(run);
              continue;
            }
            let action = await prepareToolAction(projectId, call.name, call.arguments, {
              actor: "assistant",
              request: lastUser,
              context: turnContext,
              skills: turnSkills,
              toolCallId: call.id,
            });
            if (action.status === "proposed" && action.risk === "routine") {
              action = await applyAction(projectId, action.id);
            }
            setAction(action);
            if (action.status === "verified" && !action.noop) changes.push(action.title);
            if (action.status === "proposed" && action.risk === "significant") pending = action;
            toolLog.push({ name: call.name, ok: action.status !== "failed", status: action.status, ...(action.error ? { error: action.error } : {}) });
            run.tools.push(
              executionRecord({
                tool: call.name,
                kind: "mutation",
                ok: action.status !== "failed",
                started,
                args: call.arguments,
                result: { actionId: action.id, status: action.status, noop: !!action.noop },
                actionId: action.id,
                actionStatus: action.status,
                ...(action.error ? { error: action.error } : {}),
                simulated: action.status === "proposed",
              }),
            );
            result = briefAction(action);
          } else {
            if (pending && call.name === "render_spatial_motion_reference") throw Error("Confirma la direcci?n pendiente antes de exportar.");
            const rawResult = await readTool(projectId, call.name, call.arguments);
            if (call.name === "render_spatial_motion_reference") changes.push("Referencia MP4 en Recursos");
            result = rawResult;
            run.tools.push(executionRecord({ tool: call.name, kind: "read", ok: true, started, args: call.arguments, result: rawResult }));
            toolLog.push({ name: call.name, ok: true });
            if (call.name === "read_skill") {
              const id = typeof call.arguments.id === "string" ? call.arguments.id : "";
              try {
                const source = await skillSource(id);
                const loadedChars = Math.min(source.fullChars, READ_SKILL_LIMIT);
                const truncated = source.fullChars > READ_SKILL_LIMIT;
                mergeToolSkill(turnSkills, id, loadedChars, source.fullChars, truncated, source.sha256);
                const ctx = contextReadFor(call.name, call.arguments, rawResult, projectId);
                if (ctx) {
                  ctx.detail = `${loadedChars}/${source.fullChars} caracteres cargados${truncated ? " (recortada)" : ""}`;
                  turnContext.push(ctx);
                }
              } catch {}
            } else {
              const ctx = contextReadFor(call.name, call.arguments, rawResult, projectId);
              if (ctx) turnContext.push(ctx);
            }
          }
          messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: typeof result === "string" ? result : JSON.stringify(result) });
        } catch (e) {
          const message = (e as Error).message;
          const kind = MUTATING_TOOLS.has(call.name) ? "mutation" : "read";
          run.tools.push(executionRecord({ tool: call.name, kind, ok: false, started, args: call.arguments, error: message }));
          toolLog.push({ name: call.name, ok: false, error: message });
          messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: `Error: ${message}` });
        }
        await syncRun();
      }
      if (pending) break;
    }

    if (!final) {
      const actions = [...turnActions.values()];
      const status: FinalReply["status"] = pending ? "awaiting-confirmation" : "limit";
      final = finalReply(lastAssistantText, actions, status);
    }

    const finished = finishRun(run, {
      status: final.status,
      reply: final.reply,
      ...(final.modelReply !== undefined ? { modelReply: final.modelReply } : {}),
      ...(final.guardApplied ? { guardApplied: true } : {}),
      context: [...turnContext],
      skills: turnSkills.map((skill) => ({ ...skill })),
      actionIds: [...turnActions.keys()],
    });
    await replaceRun(finished);
    return {
      reply: final.reply,
      changes,
      toolLog,
      actionIds: [...turnActions.keys()],
      actions: [...turnActions.values()],
      runId: run.id,
      guardApplied: final.guardApplied,
    };
  } catch (e) {
    const message = (e as Error).message;
    const failed = finishRun(run, {
      status: "failed",
      error: message,
      ...(lastAssistantText ? { modelReply: lastAssistantText } : {}),
      context: [...turnContext],
      skills: turnSkills.map((skill) => ({ ...skill })),
      actionIds: [...turnActions.keys()],
    });
    await replaceRun(failed);
    throw e;
  }
}

export async function runAssistant(projectId: string, history: ChatMessage[], providerId?: string, model?: string): Promise<AssistantTurn> {
  const llm = getLLM(providerId);
  if (!llm) throw new Error("No hay ningún modelo de lenguaje configurado. Conecta uno en Ajustes (Claude, OpenAI, Gemini, OpenRouter, Ollama…).");
  const chosen = model?.trim() || llm.defaultModel;
  if (chosen) {
    const capability = await getToolCapability(llm.id, chosen);
    if (capability === false) throw new Error(`El modelo ${chosen} no admite tool calling; elige otro modelo en el asistente o en Ajustes.`);
  }
  return runAssistantWithLLM(projectId, history, llm, model);
}

/** Test seam: run the real assistant loop against a scripted LLMProvider. */
export async function runAssistantWithTestLLM(projectId: string, history: ChatMessage[], llm: NonNullable<ReturnType<typeof getLLM>>, model?: string) {
  return runAssistantWithLLM(projectId, history, llm, model);
}
