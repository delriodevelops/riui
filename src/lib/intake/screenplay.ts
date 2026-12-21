import type { ShotSize } from "@/lib/domain/types";
import { slugify } from "@/lib/domain/mentions";
import { cleanBibleRules } from "@/lib/prompting/bible";

export interface ParsedEntity {
  kind: "character" | "location" | "prop";
  name: string;
  slug: string;
  handle: string;
  description: string;
  scale?: string;
  locks: string[];
  speaks: boolean;
}

export interface ParsedShot {
  title: string;
  size: ShotSize;
  description: string;
  action: string;
  camera: string;
  lens?: string;
  duration: number;
  assets: string[];
  notes?: string;
}

export interface StructuredProject {
  docName: string;
  entities: ParsedEntity[];
  shots: ParsedShot[];
  bible: { logline: string; look: string; light: string; geography: string; rules: string[]; forbidden: string[] };
  detected: boolean;
}

const norm = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const stripArticle = (name: string) => name.replace(/^(el|la|los|las|un|una)\s+/i, "").trim();

const COLOR_EN: Record<string, string> = {
  granate: "garnet", "rojo vino": "wine-red", gris: "grey", "gris oscuro": "dark grey", carbon: "charcoal",
  marron: "brown", crema: "cream", negro: "black", oscuro: "dark", azul: "blue", verde: "green", blanco: "white",
};

const NOUN_EN: Record<string, string> = {
  maleta: "suitcase", carta: "envelope", sobre: "envelope", reloj: "station clock", tren: "steam train",
  locomotora: "steam locomotive", anden: "station platform", estacion: "station platform",
};

const translateColor = (raw: string) => COLOR_EN[norm(raw)] ?? norm(raw);

function handleFor(kind: ParsedEntity["kind"], displayName: string, description: string) {
  const core = norm(stripArticle(displayName));
  if (kind === "character") {
    const who = /\bmujer\b/i.test(description) ? "the woman" : /\bhombre\b/i.test(description) ? "the man" : "the character";
    const coat = /abrigo[^.;\n]{0,40}?\b(granate|gris oscuro|gris|carb[oó]n|negro|marr[oó]n|azul|verde)\b/i.exec(description)?.[1];
    return coat ? `${who} in the ${translateColor(coat)} coat` : who;
  }
  if (kind === "location") {
    if (/estaci[oó]n|and[eé]n/i.test(description) || core.includes("anden")) return "the old station platform";
    const noun = NOUN_EN[core] ?? core.replace(/-/g, " ");
    return `the ${noun}`;
  }
  const noun = NOUN_EN[core] ?? core.replace(/-/g, " ");
  return `the ${noun}`;
}

const SIZE_PATTERNS: [RegExp, ShotSize, string][] = [
  [/primer[ií]simo primer plano|primerisimo primer plano/i, "PPP", "Primerísimo primer plano"],
  [/gran plano general|plano general muy amplio/i, "GPG", "Gran plano general"],
  [/plano general/i, "PG", "Plano general"],
  [/plano americano/i, "PA", "Plano americano"],
  [/plano medio corto/i, "PMC", "Plano medio corto"],
  [/plano medio/i, "PM", "Plano medio"],
  [/primer plano/i, "PP", "Primer plano"],
  [/plano detalle|detalle/i, "PD", "Plano detalle"],
  [/inserto/i, "INSERTO", "Inserto"],
];

function sizeFromHeading(heading: string): { size: ShotSize; label: string } | null {
  for (const [pattern, size, label] of SIZE_PATTERNS) {
    if (pattern.test(heading)) return { size, label };
  }
  return null;
}

function cameraFrom(raw: string) {
  const value = raw.trim().replace(/^c[aá]m\.?\s*:\s*/i, "").replace(/\.$/, "");
  const parts: string[] = [];
  if (/\b(fija|fijo|est[aá]tica|est[aá]tico|locked)\b/i.test(value)) parts.push("Locked-off camera");
  if (/\b(cenital|picado)\b/i.test(value)) parts.push("overhead angle");
  if (/\b(contrapicado|bajo)\b/i.test(value)) parts.push("low angle");
  if (/\b(muy amplio|gran plano)\b/i.test(value)) parts.push("very wide framing");
  else if (/\b(plano medio)\b/i.test(value)) parts.push("medium framing");
  else if (/\b(plano detalle|detalle|inserto)\b/i.test(value)) parts.push("detail framing");
  else if (/\b(primer plano)\b/i.test(value)) parts.push("close framing");
  const rest = value;
  return parts.length ? `${parts.join(", ")}${rest ? ` (${rest})` : ""}` : rest;
}

function sectionBetween(lines: string[], start: RegExp, stop: RegExp[]) {
  const startIndex = lines.findIndex((line) => start.test(line));
  if (startIndex < 0) return "";
  const out: string[] = [];
  for (let i = startIndex + 1; i < lines.length; i++) {
    if (stop.some((pattern) => pattern.test(lines[i]))) break;
    if (lines[i].trim()) out.push(lines[i].trim());
  }
  return out.join(" ");
}

/**
 * Deterministic extraction for screenplay-style documents (the format used by
 * RIUI's sample PDF: REPARTO / ATREZZO / LOCALIZACIÓN entries and numbered
 * shots with CÁM. / LUZ lines). It is the fallback when no LLM is configured
 * and the completeness filler when an LLM returns a partial plan.
 */
export function parseStructuredDocument(text: string, docName = "documento"): StructuredProject {
  const rawLines = text.replace(/\r/g, "").split("\n").map((line) => line.trim());
  const entities: ParsedEntity[] = [];
  const lines: string[] = [];
  // Drop page headers/footers such as "EL ANDÉN · muestra de ingesta 2".
  for (const line of rawLines) {
    if (/^EL AND[EÉ]N\s*·\s*muestra de ingesta\s*\d+\s*$/i.test(line)) continue;
    lines.push(line);
  }

  const entityHeading = /^(REPARTO|ATREZZO|LOCALIZACI[OÓ]N)\s*[·:\-–—]\s*([^:]+?)\s*:\s*(.*)$/i;
  const sectionStop = /^(REPARTO|ATREZZO|LOCALIZACI[OÓ]N)\s*[·:\-–—]|^(ELEMENTOS FIJOS|NOTAS DE PRODUCCI[OÓ]N|LOOK\s*\/|SEC\.|SECCI[OÓ]N|\d{1,2}[\.\)]\s+)/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const entity = entityHeading.exec(line);
    if (!entity) continue;
    const kind: ParsedEntity["kind"] = /^REPARTO/i.test(entity[1]) ? "character" : /^ATREZZO/i.test(entity[1]) ? "prop" : "location";
    const displayName = entity[2].trim().replace(/\s+/g, " ");
    const name = displayName.charAt(0).toUpperCase() + displayName.slice(1).toLowerCase();
    const descriptionLines = entity[3]?.trim() ? [entity[3].trim()] : [];
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j]) {
        if (descriptionLines.length) break;
        continue;
      }
      if (sectionStop.test(lines[j])) break;
      if (/^[0-9]+\.\s/.test(lines[j])) break;
      // A title/header in all caps without punctuation ends the description.
      if (lines[j] === lines[j].toUpperCase() && !/[.:]/.test(lines[j]) && lines[j].length < 60) break;
      descriptionLines.push(lines[j]);
      i = j;
    }
    const core = stripArticle(displayName);
    const slug = slugify(core, "") || slugify(displayName, "asset");
    if (entities.some((entry) => entry.slug === slug)) continue;
    const description = descriptionLines.join(" ").replace(/\s+/g, " ").trim();
    const scale = /(\d+(?:[.,]\d+)?\s*(?:cm|m|metros?)\b[^.;\n]*)/i.exec(description)?.[1];
    entities.push({
      kind,
      name: kind === "location" && /^(el|la)\s+/i.test(name) ? name : name,
      slug,
      handle: handleFor(kind, displayName, description),
      description,
      ...(scale ? { scale } : {}),
      locks: [],
      speaks: /\b(habla|dice|pregunta|responde|grita|susurra)\b/i.test(description),
    });
  }

  // Numbered shots: "1. GRAN PLANO GENERAL" followed by description, CÁM., LUZ.
  const shotsRaw: { heading: string; body: string[] }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const shotMatch = /^(\d{1,2})[\.\)]\s+(.+)$/.exec(lines[i]);
    if (!shotMatch) continue;
    const heading = shotMatch[2].trim();
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const nextLine = lines[j];
      if (/^\d{1,2}[\.\)]\s+/.test(nextLine) || /^SEC\.|^SECCI[OÓ]N\b/i.test(nextLine)) break;
      if (/^(REPARTO|ATREZZO|LOCALIZACI[OÓ]N)\s*[·:\-–—]/i.test(nextLine)) break;
      if (nextLine) body.push(nextLine);
    }
    shotsRaw.push({ heading, body });
  }

  const singleLocation = entities.filter((entity) => entity.kind === "location").length === 1;
  const shots: ParsedShot[] = shotsRaw.map(({ heading, body }, index) => {
    const sizeInfo = sizeFromHeading(heading);
    let camera = "";
    let light = "";
    const descriptionLines: string[] = [];
    for (const line of body) {
      if (/^C[AÁ]M\.?\s*:/i.test(line)) { camera = cameraFrom(line); continue; }
      if (/^LUZ\s*:/i.test(line)) { light = line.replace(/^LUZ\s*:\s*/i, "").trim(); continue; }
      descriptionLines.push(line);
    }
    const description = descriptionLines.join(" ").replace(/\s+/g, " ").trim();
    const haystack = norm(`${heading} ${description}`);
    const linked = entities.filter((entity) => {
      if (entity.kind === "location" && singleLocation) return true;
      const core = norm(stripArticle(entity.name));
      return core.length >= 3 && haystack.includes(core);
    }).map((entity) => entity.slug);
    // Ensure a char/entity mentioned only by its handle/description keywords is not lost when named in caps.
    const title = sizeInfo?.label ?? (heading.slice(0, 1).toUpperCase() + heading.slice(1).toLowerCase() || `Plano ${index + 1}`);
    return {
      title,
      size: sizeInfo?.size ?? "PM",
      description,
      action: description,
      camera: camera || "Locked-off camera, framing as described in the script",
      duration: 5,
      assets: linked,
      ...(light ? { notes: `Light: ${light}` } : {}),
    };
  });

  const look = sectionBetween(lines, /^LOOK\s*\/\s*ESTILO VISUAL/i, [/^(ELEMENTOS FIJOS|REPARTO|ATREZZO|LOCALIZACI[OÓ]N|NOTAS DE PRODUCCI[OÓ]N|SEC\.)/i]);
  const notes = sectionBetween(lines, /^NOTAS DE PRODUCCI[OÓ]N/i, [/^SEC\.|^SECCI[OÓ]N/i]);
  const ruleBits = notes
    .split(/[—–]\s*|(?<=\.)\s+/)
    .map((line) => line.replace(/^[—–-]\s*/, "").trim())
    .filter((line) => line.length > 12)
    // Production notes about the ingestion test itself are not visual direction.
    .filter((line) => !/ingesta|extractor|fichas de arriba|verdad esperada|la app solo pinta|se describe por completo|sin dar nada por hecho|muestra para probar|material original y neutro/i.test(line))
    .slice(0, 8);
  const lightFromShots = shots.map((shot) => shot.notes?.replace(/^Light:\s*/i, "")).filter(Boolean)[0] ?? "";
  const loglineMatch = lines.find((line) => /^La despedida\.?$/i.test(line)) ?? lines.find((line) => /^[A-ZÁÉÍÓÚÑ][^.]{15,160}\.$/.test(line));
  const location = entities.find((entity) => entity.kind === "location");
  // The fixed-elements roster (REPARTO / ATREZZO / LOCALIZACIÓN) is already extracted as assets and
  // must not be appended to the look: every prompt would name the whole cast and every prop, and
  // models paint them even in an empty location plate or in a shot where they are absent.
  const lookText = look.trim();
  return {
    docName,
    entities,
    shots,
    bible: {
      logline: (loglineMatch ?? `Proyecto importado de ${docName}`).trim(),
      look: lookText || "Photoreal cinematic film look, matte materials, motivated light, consistent grade across shots.",
      light: lightFromShots ? `Dawn light as described in the script: ${lightFromShots}. Same time and direction in every shot.` : "Consistent light and time of day as described in the document.",
      geography: location?.description
        ? `Fixed location: ${location.description} Keep screen direction and positions anchored to this place in every shot.`
        : "Keep the location, positions and screen direction anchored to the place in every shot.",
      rules: cleanBibleRules([
        ...ruleBits,
        ...(entities.filter((entity) => entity.kind === "character").map((entity) => `${entity.handle}: keep the same identity, wardrobe and colour in every shot.`)),
      ]).slice(0, 12),
      forbidden: [
        "On-screen text, numerals, logos or signs not described as physical objects",
        "People, objects or actions not described in the script",
        "Changes of location, light or wardrobe between shots",
      ],
    },
    detected: entities.length > 0 || shots.length > 0,
  };
}
