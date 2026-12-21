import type { Asset } from "./types";

/**
 * A normal real-world size for a prop whose description has no measurements.
 * Deterministic and editable: the audit proposes this value and the user can change it.
 * Sizes are written in English with a body-scale comparison, as prompts require
 * (docs/PRODUCTION_BIBLE.md §3 and §4: without scale, big things come out toy-sized).
 */

const norm = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

interface RealSizeRule {
  id: string;
  pattern: RegExp;
  scale: string;
}

const RULES: RealSizeRule[] = [
  {
    id: "train",
    pattern: /\b(?:train|locomotive|steam\s+engine|tren|locomotora|ferrocarril|carriage|coach|vagon)\b/,
    scale: "full-size train: coach roofs rise to almost twice a person's height and the driving wheels are as tall as a person",
  },
  {
    id: "bus",
    pattern: /\b(?:bus|autobus|coach\s+bus)\b/,
    scale: "about 12 m long and 3 m tall, twice a person's height",
  },
  {
    id: "car",
    pattern: /\b(?:car|automobile|coche|automovil|sedan|taxi)\b/,
    scale: "about 4.5 m long and 1.5 m tall, up to an adult's shoulder",
  },
  {
    id: "van",
    pattern: /\b(?:van|furgoneta|camioneta|pickup|truck|camion)\b/,
    scale: "about 5 m long and 2 m tall, taller than a person",
  },
  {
    id: "bicycle",
    pattern: /\b(?:bicycle|bike|bicicleta|motorbike|motorcycle|moto)\b/,
    scale: "about 1.7 m long, wheels about 70 cm across, reaching an adult's hip",
  },
  {
    id: "suitcase",
    pattern: /\b(?:suitcase|maleta|valise|luggage|equipaje|trunk|baul)\b/,
    scale: "about 65 cm wide, 45 cm tall and 25 cm deep, reaching just below an adult's knee",
  },
  {
    id: "briefcase",
    pattern: /\b(?:briefcase|maletin|attach[eé]\s+case)\b/,
    scale: "about 45 cm wide and 33 cm tall, the size of a folded newspaper",
  },
  {
    id: "duffel",
    pattern: /\b(?:duffel|duffle|bolsa|bag|backpack|mochila|saco)\b/,
    scale: "about 55 cm long and 28 cm tall, the size of a carry-on bag",
  },
  {
    id: "envelope",
    pattern: /\b(?:envelope|letter|sobre|carta|missive)\b/,
    scale: "about 16 cm by 11 cm, the size of an open hand",
  },
  {
    id: "station-clock",
    pattern: /\b(?:station\s+clock|wall\s+clock|reloj\s+de\s+estacion|grande?\s+reloj|round\s+clock)\b/,
    scale: "about 90 cm across, hanging about 1 m above a person's head",
  },
  {
    id: "clock",
    pattern: /\b(?:clock|reloj|watch|pocket\s+watch)\b/,
    scale: "about 30 cm across, the size of a dinner plate",
  },
  {
    id: "recorder",
    pattern: /\b(?:cassette\s+recorder|tape\s+recorder|grabadora|recorder|radio)\b/,
    scale: "about 22 cm wide and 13 cm tall, fitting in two open hands",
  },
  {
    id: "camera",
    pattern: /\b(?:camera|instant\s+camera|camara|polaroid)\b/,
    scale: "about 12 cm wide and 9 cm tall, fitting in two hands",
  },
  {
    id: "phone",
    pattern: /\b(?:phone|mobile|smartphone|telefono|movil)\b/,
    scale: "about 15 cm tall and 7 cm wide, fitting in one hand",
  },
  {
    id: "lantern",
    pattern: /\b(?:lantern|farol|farolillo|linterna|lamp|lampara)\b/,
    scale: "about 30 cm tall, the size of a large jar",
  },
  {
    id: "bench",
    pattern: /\b(?:bench|banco)\b/,
    scale: "about 1.8 m long and 45 cm high at the seat, the seat of an adult",
  },
  {
    id: "table",
    pattern: /\b(?:table|mesa|desk|escritorio)\b/,
    scale: "about 1.5 m long and 75 cm tall, up to an adult's hip",
  },
  {
    id: "chair",
    pattern: /\b(?:chair|silla|stool|taburete)\b/,
    scale: "about 90 cm tall with a 45 cm seat height, up to an adult's knee at the seat",
  },
  {
    id: "door",
    pattern: /\b(?:door|puerta|gate|porton|verja)\b/,
    scale: "about 2 m tall and 90 cm wide, taller than a person",
  },
  {
    id: "book",
    pattern: /\b(?:book|libro|notebook|cuaderno|journal|diario)\b/,
    scale: "about 20 cm tall and 13 cm wide, the size of two open hands",
  },
  {
    id: "bottle",
    pattern: /\b(?:bottle|botella|flask|frasco|jar|tarro)\b/,
    scale: "about 30 cm tall, from palm to mid-forearm",
  },
  {
    id: "cup",
    pattern: /\b(?:cup|taza|mug|vaso|glass|bowl|plato)\b/,
    scale: "about 9 cm tall, the size of a fist",
  },
  {
    id: "key",
    pattern: /\b(?:key|llave)\b/,
    scale: "about 6 cm long, the size of a finger",
  },
  {
    id: "umbrella",
    pattern: /\b(?:umbrella|paraguas)\b/,
    scale: "about 90 cm long, from the ground to an adult's hip",
  },
  {
    id: "sword",
    pattern: /\b(?:sword|espada|sabre|sable)\b/,
    scale: "about 1 m long, the length of an adult's arm",
  },
  {
    id: "knife",
    pattern: /\b(?:knife|cuchillo|dagger|daga|machete)\b/,
    scale: "about 30 cm long, the length of a forearm",
  },
  {
    id: "handgun",
    pattern: /\b(?:pistol|handgun|revolver|pistola|rifle|escopeta)\b/,
    scale: "about 20 cm long, the size of an open hand",
  },
  {
    id: "hat",
    pattern: /\b(?:hat|sombrero|gorra|cap|bonnet|coif)\b/,
    scale: "about 25 cm across, wider than a head",
  },
  {
    id: "blanket",
    pattern: /\b(?:blanket|manta|mantel|cloth|tela|sheet|sabana)\b/,
    scale: "about 1.5 m by 2 m, large enough to cover a person",
  },
  {
    id: "box",
    pattern: /\b(?:box|caja|case|estuche|chest|cofre|crate|cajon)\b/,
    scale: "about 40 cm wide and 30 cm tall, the size of a shoebox",
  },
];

function explicitMeasure(description: string): string | undefined {
  const sentences = description.split(/(?<=[.!?])\s+/);
  for (const sentence of sentences) {
    const match = /\b(\d+(?:[.,]\d+)?\s*(?:cm|mm|m|metres?|meters?|ft|feet|inches?|in)\b[^.;]*)/i.exec(sentence);
    if (match) return match[1].replace(/\s+/g, " ").trim();
  }
  return undefined;
}

/** Normal real-world size for a prop that has no scale written yet. */
export function suggestRealScale(asset: Pick<Asset, "kind" | "name" | "slug" | "handle" | "description">): string | undefined {
  if (asset.kind !== "prop") return undefined;
  const description = `${asset.description ?? ""} ${asset.name ?? ""} ${asset.handle ?? ""}`.trim();
  if (!description) return undefined;
  const measured = explicitMeasure(description);
  if (measured) return measured.startsWith("about ") ? measured : `about ${measured}`;
  const key = `${asset.name ?? ""} ${asset.slug ?? ""} ${asset.handle ?? ""} ${asset.description ?? ""}`;
  const text = norm(key);
  for (const rule of RULES) if (rule.pattern.test(text)) return rule.scale;
  if (/\b(?:small|tiny|little|minute|pequen[oa]|chic[oa]|mini)\b/.test(text)) return "about 10 cm across, the size of a palm";
  if (/\b(?:large|big|huge|giant|enormous|gran|grande|gigante)\b/.test(text)) return "about 1 m across, reaching an adult's knee";
  return "about 30 cm across, the size of a large book";
}
