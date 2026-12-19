import "server-only";
import { promises as fs } from "node:fs";
import { z } from "zod";
import type { Asset, AssetKind, IntakeReport, Media, Project, RefRole } from "@/lib/domain/types";
import { REF_ROLES_BY_KIND, SHOT_SIZES } from "@/lib/domain/types";
import { slugify, takenSlugs, uniqueSlug } from "@/lib/domain/mentions";
import { getLLM } from "@/lib/llm/providers";
import type { ChatImage, ToolSpec } from "@/lib/llm/types";
import { voiceVideo } from "@/lib/generation/voice";
import { getLibrary, getMedia, getProject, mediaPath, newAsset, newId, newShot, now, updateLibrary, updateProject } from "@/lib/store/store";
import { DEFAULT_ROLE } from "./resources";
import { StateEventInput, STATE_EVENT_TOOL } from "@/lib/http/schemas";
import { readDocument } from "./documents";

/**
 * Intake: the user drops whatever they have (an idea, notes, a script, photos
 * of a character, a location, a prop, a voice, a video reference) and one
 * language-model call sorts it into the project: assets with their reference
 * roles, loose resources, the bible, a draft script and draft shots when
 * there are none. One call, with small thumbnails, keeps it fast and cheap.
 * Nothing is generated (law 5); nothing dropped is lost: whatever the model
 * does not place becomes a resource with an @slug.
 */

export interface IntakeInput {
  notes: string;
  files: { mediaId: string; name: string }[];
  docs: { name: string; text: string }[];
  provider?: string;
  /** false: just store everything (no model call). */
  organize?: boolean;
}

const MAX_IMAGES = 24;
const MAX_DOC_CHARS = 40_000;
const THUMB_PX = 640;

/* ---------------- what the model returns ---------------- */

const kinds = ["character", "location", "prop", "style"] as const;
const roles = ["face", "outfit", "sheet", "plate", "reverse", "object", "style"] as const;
const sizes = SHOT_SIZES.map((s) => s.id) as [string, ...string[]];

const Plan = z.object({
  summary: z.string().default(""),
  questions: z.array(z.string()).default([]),
  scriptFromDoc: z.number().int().nullish(),
  script: z.string().nullish(),
  bible: z
    .object({ logline: z.string(), look: z.string(), light: z.string(), geography: z.string(), rules: z.array(z.string()), forbidden: z.array(z.string()) })
    .partial()
    .nullish(),
  assets: z
    .array(
      z.object({
        existingId: z.string().nullish(),
        kind: z.enum(kinds),
        name: z.string(),
        slug: z.string().nullish(),
        handle: z.string().nullish(),
        description: z.string().nullish(),
        scale: z.string().nullish(),
        locks: z.array(z.string()).nullish(),
        files: z.array(z.object({ file: z.number().int(), role: z.enum(roles).nullish() })).default([]),
        voiceFile: z.number().int().nullish(),
        voiceDesign: z.string().nullish(),
        speaks: z.boolean().nullish(),
      }),
    )
    .default([]),
  resources: z.array(z.object({ file: z.number().int(), name: z.string().nullish(), note: z.string().nullish() })).default([]),
  shots: z
    .array(
      z.object({
        title: z.string(),
        size: z.enum(sizes).catch("PM"),
        description: z.string().default(""),
        action: z.string().default(""),
        camera: z.string().nullish(),
        lens: z.string().nullish(),
        duration: z.number().min(1).max(15).catch(5),
        assets: z.array(z.string()).default([]),
        stateEvents: z.array(StateEventInput).max(40).nullish(),
        stillBeat: z.enum(["before", "during", "after"]).nullish(),
        stillAction: z.string().nullish(),
      }),
    )
    .default([]),
});
type Plan = z.infer<typeof Plan>;

const s = { type: "string" };
const sArr = { type: "array", items: s };
const ORGANIZE: ToolSpec = {
  name: "organize",
  description: "Organiza en el proyecto todo el material recibido.",
  parameters: {
    type: "object",
    required: ["summary", "assets", "resources"],
    properties: {
      summary: { type: "string", description: "En español, 2–4 frases: qué has entendido y qué has organizado." },
      questions: { ...sArr, description: "En español, como mucho 3 preguntas cuyas respuestas cambian el trabajo. Vacío si no hace falta." },
      scriptFromDoc: { type: "integer", description: "Índice (desde 0) del documento que ES el guion, si lo hay y el proyecto no tiene guion. Se copia tal cual." },
      script: { type: "string", description: "Solo si el proyecto no tiene guion y ningún documento lo es: un borrador de guion corto (4–6 planos) en el idioma del usuario, sacado de su idea." },
      bible: {
        type: "object",
        description: "Solo lo que se deduzca del material. En inglés salvo logline (en el idioma del usuario).",
        properties: { logline: s, look: s, light: s, geography: { type: "string", description: "Map of the place with world-anchored positions and distances in metres" }, rules: sArr, forbidden: sArr },
      },
      assets: {
        type: "array",
        description: "Personajes, lugares, objetos y estilos. Uno por entidad real: varias fotos de la misma persona van al mismo asset.",
        items: {
          type: "object",
          required: ["kind", "name", "files"],
          properties: {
            existingId: { type: "string", description: "Id de un asset que ya existe, si el material es de él (no lo dupliques)." },
            kind: { type: "string", enum: kinds },
            name: { type: "string", description: "Nombre para el usuario (p. ej. «Elena», «La pistola»)." },
            slug: { type: "string", description: "Para @menciones: minúsculas y guiones, corto (elena, pistola, anden)." },
            handle: { type: "string", description: "Visual handle in English, never a name: 'the woman in the garnet coat'." },
            description: { type: "string", description: "Canonical visible description in English, no names or ages. Only what the material shows or says." },
            scale: { type: "string", description: "Real size in English (height and build; metres for big things)." },
            locks: { ...sArr, description: "What never changes, in English." },
            files: {
              type: "array",
              description: "Archivos que son referencia de este asset, con su papel.",
              items: {
                type: "object",
                required: ["file"],
                properties: {
                  file: { type: "integer", description: "Número de archivo (#n)." },
                  role: { type: "string", enum: roles, description: "face = cara/retrato; outfit = cuerpo entero con ropa; sheet = hoja de personaje en paneles; plate = lugar vacío; reverse = contraplano; object = objeto; style = look." },
                },
              },
            },
            voiceFile: { type: "integer", description: "Número de un audio que es la voz de este personaje." },
            voiceDesign: { type: "string", description: "If the character speaks: voice design in English (gender, visible age range, accent, timbre, attitude)." },
            speaks: { type: "boolean", description: "El personaje habla en la historia." },
          },
        },
      },
      resources: {
        type: "array",
        description: "Archivos que no son referencia de un asset (moodboard, vídeo de referencia, música, boceto): se guardan como material con @.",
        items: { type: "object", required: ["file"], properties: { file: { type: "integer" }, name: { type: "string", description: "Nombre corto en español." }, note: { type: "string", description: "What it shows, in English, one line." } } },
      },
      shots: {
        type: "array",
        description: "Solo si el proyecto no tiene planos y hay historia: 4–6 planos de borrador.",
        items: {
          type: "object",
          required: ["title", "size", "description", "action"],
          properties: {
            title: { type: "string", description: "Título corto en español." },
            size: { type: "string", enum: sizes },
            description: { type: "string", description: "Del guion, en español." },
            action: { type: "string", description: "Visible action in English, no names (use handles), no fine finger gestures." },
            camera: { type: "string", description: "In English: height, distance in metres, movement." },
            lens: s,
            duration: { type: "number" },
            assets: { ...sArr, description: "Slugs de los assets que salen." },
            stateEvents: STATE_EVENT_TOOL,
            stillBeat: { type: "string", enum: ["before", "during", "after"] },
            stillAction: { type: "string", description: "Only when the still shows a different instant from the opening: visible still action in English." },
          },
        },
      },
    },
  },
};

/* ---------------- building the request ---------------- */

async function thumbnail(m: Media): Promise<ChatImage | null> {
  try {
    const sharp = (await import("sharp")).default;
    const buf = await sharp(mediaPath(m)).rotate().resize(THUMB_PX, THUMB_PX, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 72 }).toBuffer();
    return { mime: "image/jpeg", data: buf.toString("base64") };
  } catch {
    // Without sharp, send the original if it is small enough.
    const st = await fs.stat(mediaPath(m)).catch(() => null);
    if (!st || st.size > 3_500_000 || !/^image\/(jpeg|png|webp)$/.test(m.mime)) return null;
    return { mime: m.mime, data: (await fs.readFile(mediaPath(m))).toString("base64") };
  }
}

function describeProject(p: Project, assets: Asset[]) {
  const used = assets.filter((a) => p.assetIds.includes(a.id));
  return [
    `PROYECTO: «${p.name}»`,
    p.script.trim() ? `GUION ACTUAL (no lo sustituyas):\n${p.script.slice(0, 6000)}` : "GUION ACTUAL: vacío.",
    `BIBLIA ACTUAL: ${JSON.stringify(p.bible)}`,
    used.length
      ? `ASSETS QUE YA EXISTEN (si el material es de uno de ellos, usa existingId):\n${used.map((a) => `- ${a.id} @${a.slug} ${a.kind} «${a.name}»: ${a.description.slice(0, 160)} [refs: ${a.refs.map((r) => r.role).join(", ") || "ninguna"}${a.voice?.clipMediaId ? "; voz: sí" : ""}]`).join("\n")}`
      : "ASSETS QUE YA EXISTEN: ninguno.",
    `PLANOS QUE YA EXISTEN: ${p.shots.length}${p.shots.length ? " (no propongas planos nuevos)" : ""}.`,
  ].join("\n\n");
}

const SYSTEM = `Eres el ayudante de entrada de RIUI, una app que convierte una idea o un guion en un storyboard y un vídeo coherentes con IA.
El usuario te pasa lo que tiene, a menudo desordenado: una idea, notas, un guion, fotos de personajes, lugares u objetos, audios de voz, vídeos de referencia. Tu trabajo es entenderlo y organizarlo llamando a la herramienta organize. No generas nada.

Cómo clasificar:
- Una persona o criatura que actúa → character. Varias fotos de la misma persona → un solo asset. Retrato o cara → role face; cuerpo entero con ropa → outfit; hoja con varios paneles/vistas → sheet.
- Un sitio → location (role plate; si es el mismo sitio visto desde el lado contrario, reverse).
- Un objeto concreto que importa en la historia (una pistola, una carta, una maleta) → prop, role object.
- Una imagen que solo marca el look, el color o el grano → style.
- Lo que no es ninguna de esas cosas (moodboard mezclado, vídeo de referencia de movimiento, música, boceto de storyboard) → resources, con una nota en inglés de lo que muestra.
- Un audio con una voz que encaja con un personaje → voiceFile de ese personaje. Si no sabes de quién es, a resources.
- Usa el nombre del archivo como pista (p. ej. «elena_cara.jpg»).

Reglas de oficio (biblia de producción): descripciones en inglés, solo lo visible, sin nombres ni edades; handle visual en inglés; medidas reales para lo grande; posiciones ancladas al lugar con distancias; recuentos de objetos únicos.
No inventes lo que no está en el material: si falta algo importante (por ejemplo, el vestuario o la voz), déjalo vacío; la app lo detecta y le propone al usuario cómo completarlo.
Si el proyecto no tiene guion, escribe un borrador corto a partir de la idea (o usa scriptFromDoc si un documento ya es el guion). Si no tiene planos y hay historia, propón 4–6 planos de borrador.
Propón cambios narrativos solo con cita del guion. Distingue estar fuera de cuadro de desaparecer del mundo. En stateEvents usa los slugs declarados como entityId y para holder o location. Si el guion ya enumera 4–6 planos, respétalos.
Cada archivo #n va en un solo sitio: en files de un asset, en voiceFile o en resources.`;

/* ---------------- applying the plan ---------------- */

export async function runIntake(projectId: string, input: IntakeInput): Promise<IntakeReport> {
  const [project, lib] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new Error("Proyecto no encontrado");
  const medias = (await Promise.all(input.files.map(async (f) => ({ ...f, media: await getMedia(f.mediaId) })))).filter((f): f is typeof f & { media: Media } => !!f.media);
  const llm = input.organize === false ? null : getLLM(input.provider);
  const docs = input.docs.filter((d) => d.text.trim());
  const scans: ChatImage[] = [];
  const pageLabels = new Map<number, string>();
  const documents: { name: string; warning?: string }[] = [];
  for (const file of medias.filter((f) => f.media.type === "document")) {
    const extracted = await readDocument(file.media, file.media.originalName || file.name, llm ? Math.max(0, 6 - scans.length) : 0);
    documents.push({ name: file.name, warning: extracted.warning });
    if (input.organize !== false && (extracted.text || extracted.pages.length)) {
      const labels = extracted.pages.map((page, i) => "Página " + page.page + " · imagen adjunta " + (scans.length + i + 1));
      if (labels.length) pageLabels.set(docs.length, labels.join("\n"));
      scans.push(...extracted.pages.map((page) => page.image));
      docs.push({ name: file.name, text: extracted.text });
    }
  }

  let plan: Plan | null = null;
  let note = "";
  if (llm && (medias.length || docs.length || input.notes.trim())) {
    const images: ChatImage[] = [...scans];
    const fileLines: string[] = [];
    for (const [i, f] of medias.entries()) {
      let shown = "";
      if (f.media.type === "image" && images.length < MAX_IMAGES) {
        const t = await thumbnail(f.media);
        if (t) {
          images.push(t);
          shown = ` (imagen adjunta ${images.length})`;
        }
      }
      fileLines.push(`#${i} ${f.media.type} «${f.name}»${shown}`);
    }
    let budget = MAX_DOC_CHARS;
    const docText = docs
      .map((d, i) => {
        const t = d.text.slice(0, Math.max(0, budget));
        budget -= t.length;
        return ["=== DOCUMENTO " + i + ": «" + d.name + "» ===", t, pageLabels.get(i)].filter(Boolean).join("\n");
      })
      .join("\n\n");
    const content = [
      describeProject(project, lib.assets),
      input.notes.trim() ? `NOTAS DEL USUARIO:\n${input.notes.trim()}` : "",
      docText,
      fileLines.length ? `ARCHIVOS:\n${fileLines.join("\n")}` : "ARCHIVOS: ninguno.",
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      const res = await llm.chat({ system: SYSTEM, messages: [{ role: "user", content, images }], tools: [ORGANIZE], toolChoice: ORGANIZE.name, maxTokens: 8192 });
      const call = res.toolCalls.find((c) => c.name === ORGANIZE.name);
      if (call) plan = Plan.parse(call.arguments);
      else note = "El modelo no devolvió una organización; lo he guardado todo como material.";
    } catch (e) {
      note = `No pude organizarlo con IA (${(e as Error).message.slice(0, 160)}). Lo he guardado todo como material.`;
    }
  } else if (!llm && input.organize !== false) {
    note = "No hay modelo de lenguaje configurado: he guardado todo como material sin clasificar. Añade la clave de un modelo de lenguaje en Ajustes para que lo organice la IA.";
  }

  return applyPlan(project, lib.assets, medias, docs, input.notes, plan, note, documents);
}

async function applyPlan(
  project: Project,
  library: Asset[],
  files: { mediaId: string; name: string; media: Media }[],
  docs: IntakeInput["docs"],
  notes: string,
  plan: Plan | null,
  note: string,
  documents: NonNullable<IntakeReport["documents"]>,
): Promise<IntakeReport> {
  const created: string[] = [];
  const used = new Set<number>();
  const fileAt = (n: number | null | undefined) => (n === null || n === undefined || !files[n] ? undefined : files[n]);

  /* script and bible */
  let script: string | undefined;
  if (!project.script.trim()) {
    const fromDoc = plan?.scriptFromDoc ?? null;
    if (fromDoc !== null && docs[fromDoc]?.text.trim()) script = docs[fromDoc].text;
    else if (plan?.script?.trim()) script = plan.script.trim();
    else if (!plan) {
      const readable = docs.filter((d) => d.text.trim());
      script = readable.length === 1 && !notes.trim() ? readable[0].text
        : [notes.trim(), ...readable.map((d) => d.text)].filter(Boolean).join("\n\n");
    }
    if (script) created.push(plan?.script && fromDoc === null ? "Borrador de guion" : "Guion");
  }

  /* assets */
  const assetBySlug = new Map<string, string>(library.filter((a) => project.assetIds.includes(a.id)).map((a) => [a.slug, a.id]));
  const newAssets: Asset[] = [];
  const touched: { id: string; patch: (a: Asset) => void }[] = [];
  const voiceClips: { assetId: string; mediaId: string }[] = [];
  const takenLib = new Set(library.map((a) => a.slug));

  for (const pa of plan?.assets ?? []) {
    const images = pa.files
      .map((f) => ({ f: fileAt(f.file), n: f.file, role: f.role }))
      .filter((x): x is { f: (typeof files)[number]; n: number; role: (typeof roles)[number] | null | undefined } => !!x.f && x.f.media.type === "image" && !used.has(x.n));
    const voice = fileAt(pa.voiceFile);
    const kind = pa.kind as AssetKind;
    const refsFor = (k: AssetKind) => {
      const out: Asset["refs"] = [];
      for (const img of images) {
        const role: RefRole = img.role && REF_ROLES_BY_KIND[k].includes(img.role) ? img.role : DEFAULT_ROLE[k];
        if (out.some((r) => r.role === role)) continue; // one image per role; the rest stay as resources
        out.push({ role, mediaId: img.f.mediaId, view: role === "reverse" ? "reverse" : role === "plate" ? "master" : undefined });
        used.add(img.n);
      }
      return out;
    };
    const existing = pa.existingId ? library.find((a) => a.id === pa.existingId) : undefined;
    if (existing) {
      const refs = refsFor(existing.kind);
      touched.push({
        id: existing.id,
        patch: (a) => {
          a.refs = [...refs, ...a.refs.filter((r) => !refs.some((x) => x.role === r.role))];
          if (!a.description.trim() && pa.description) a.description = pa.description;
          if (!a.handle.trim() && pa.handle) a.handle = pa.handle;
          if (!a.scale && pa.scale) a.scale = pa.scale;
          if (pa.speaks && !a.tags.includes("habla")) a.tags = [...a.tags, "habla"];
          if (pa.voiceDesign && a.kind === "character" && !a.voice?.design) a.voice = { provider: a.voice?.provider ?? "elevenlabs", sample: a.voice?.sample ?? "", ...a.voice, design: pa.voiceDesign };
        },
      });
      if (voice?.media.type === "audio" && existing.kind === "character" && pa.voiceFile !== null && pa.voiceFile !== undefined && !used.has(pa.voiceFile)) {
        used.add(pa.voiceFile);
        voiceClips.push({ assetId: existing.id, mediaId: voice.mediaId });
      }
      if (refs.length || voiceClips.some((v) => v.assetId === existing.id)) created.push(`${existing.name}: ${refs.length} referencia${refs.length === 1 ? "" : "s"} nueva${refs.length === 1 ? "" : "s"}`);
      continue;
    }
    const slug = uniqueSlug(pa.slug || pa.name, takenLib);
    takenLib.add(slug);
    const asset = newAsset({
      kind,
      name: pa.name.trim() || "Sin nombre",
      slug,
      handle: pa.handle ?? "",
      description: pa.description ?? "",
      scale: pa.scale ?? undefined,
      locks: pa.locks ?? [],
      refs: refsFor(kind),
      tags: pa.speaks ? ["habla"] : [],
      ...(kind === "character" && pa.voiceDesign ? { voice: { provider: "elevenlabs", design: pa.voiceDesign, sample: "" } } : {}),
    });
    if (voice?.media.type === "audio" && kind === "character" && pa.voiceFile !== null && pa.voiceFile !== undefined && !used.has(pa.voiceFile)) {
      used.add(pa.voiceFile);
      voiceClips.push({ assetId: asset.id, mediaId: voice.mediaId });
    }
    newAssets.push(asset);
    assetBySlug.set(asset.slug, asset.id);
    created.push(`${kindLabel(kind)} «${asset.name}» (@${asset.slug}) con ${asset.refs.length} referencia${asset.refs.length === 1 ? "" : "s"}`);
  }

  // Voice videos (voicesheet stage 4) need ffmpeg; the clip is kept either way.
  const voiceVideos = new Map<string, string>();
  for (const v of voiceClips) {
    const vid = await voiceVideo(v.mediaId).catch(() => null);
    if (vid) voiceVideos.set(v.mediaId, vid.media.id);
  }

  if (newAssets.length || touched.length || voiceClips.length) {
    await updateLibrary((l) => {
      l.assets.push(...newAssets);
      for (const t of touched) {
        const a = l.assets.find((x) => x.id === t.id);
        if (a) {
          t.patch(a);
          a.updatedAt = now();
        }
      }
      for (const v of voiceClips) {
        const a = l.assets.find((x) => x.id === v.assetId);
        if (a) a.voice = { provider: a.voice?.provider ?? "upload", design: a.voice?.design ?? "", sample: a.voice?.sample ?? "", ...a.voice, clipMediaId: v.mediaId, videoMediaId: voiceVideos.get(v.mediaId) ?? a.voice?.videoMediaId };
      }
    });
  }

  /* resources: what the plan placed there, then everything left over */
  const lib = await getLibrary();
  const resourceMeta = new Map<number, { name?: string | null; note?: string | null }>();
  for (const r of plan?.resources ?? []) if (fileAt(r.file)) resourceMeta.set(r.file, r);
  const leftovers = files.map((f, i) => ({ f, i })).filter(({ i }) => !used.has(i));

  /* shots */
  const candidateShots = plan?.shots ?? [];
  const validCount = candidateShots.length >= 4 && candidateShots.length <= 6;
  if (candidateShots.length && !validCount && !project.shots.length) {
    note = [note, "El desglose no quedó dentro de 4–6 planos. Revisa el guion antes de guardar el storyboard."].filter(Boolean).join(" ");
  }
  const assetId = (value: string) => assetBySlug.get(slugify(value.replace(/^@/, ""), "")) ?? value;
  const shotsToAdd =
    project.shots.length === 0 && validCount
      ? candidateShots.map((ps) =>
          newShot({
            title: ps.title,
            size: ps.size as never,
            description: ps.description,
            action: ps.action,
            camera: ps.camera ?? "",
            lens: ps.lens ?? "",
            duration: Math.round(ps.duration),
            stillBeat: ps.stillBeat ?? undefined,
            stillAction: ps.stillAction ?? undefined,
            stateEvents: ps.stateEvents?.map((event) => {
              const reference = event.field === "holder" || event.field === "location";
              const resolve = (value: string | null | undefined) => reference && typeof value === "string" ? assetId(value) : value;
              return { ...event, entityId: assetId(event.entityId), expected: resolve(event.expected), next: resolve(event.next)! };
            }),
            assetIds: [...new Set(ps.assets.map((x) => assetBySlug.get(slugify(x.replace(/^@/, ""), "")) ?? "").filter(Boolean))],
          }),
        )
      : [];
  if (shotsToAdd.length) created.push(`${shotsToAdd.length} planos de borrador`);

  const b = plan?.bible;
  await updateProject(project.id, (p) => {
    if (script && !p.script.trim()) p.script = script;
    if (b) {
      for (const k of ["logline", "look", "light", "geography"] as const) if (b[k]?.trim() && !p.bible[k].trim()) p.bible[k] = b[k]!.trim();
      for (const k of ["rules", "forbidden"] as const) for (const line of b[k] ?? []) if (line.trim() && !p.bible[k].includes(line.trim())) p.bible[k].push(line.trim());
    }
    for (const a of newAssets) if (!p.assetIds.includes(a.id)) p.assetIds.push(a.id);
    const taken = takenSlugs(p, lib.assets);
    const existing = new Set(p.resources.map((resource) => resource.mediaId));
    let added = 0;
    for (const { f, i } of leftovers) {
      if (existing.has(f.mediaId)) continue;
      existing.add(f.mediaId);
      added++;
      const meta = resourceMeta.get(i);
      const name = meta?.name?.trim() || f.name.replace(/\.[^.]+$/, "") || "Recurso";
      const slug = uniqueSlug(name, taken);
      taken.add(slug);
      p.resources.push({ id: newId("res"), slug, name, mediaId: f.mediaId, type: f.media.type, note: meta?.note?.trim() ?? "", file: f.name, createdAt: now() });
    }
    if (!p.shots.length) p.shots.push(...shotsToAdd);
    p.lastIntake = {
      at: now(),
      summary: [plan?.summary?.trim(), note].filter(Boolean).join(" ") || "Material añadido.",
      questions: (plan?.questions ?? []).slice(0, 3),
      ...(documents.length ? { documents } : {}),
      created: [...created, ...(added ? [`${added} archivo${added === 1 ? "" : "s"} como material con @`] : [])],
    };
  });
  return (await getProject(project.id))!.lastIntake!;
}

const kindLabel = (k: AssetKind) => ({ character: "Personaje", location: "Lugar", prop: "Objeto", style: "Estilo" })[k];
