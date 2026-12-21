/**
 * Deterministic walkthrough scene builder.
 *
 * Turns a short creative brief (rooms, theme, props, character, duration) into
 * a full multi-location 3D set, a continuous shot with a camera path through
 * the open doors, and the assets/bible the prompt engine needs. Used by the
 * assistant tool `create_walkthrough_scene` and by the showcase seed. It is a
 * designed set (manual/unverified geometry), not a photogrammetric
 * reconstruction: labels say so everywhere.
 */
import type {
  Asset,
  AssetKind,
  Library,
  LocationJourneyStop,
  Project,
  Shot,
  SpatialAnchor,
  SpatialPrimitive,
  SpatialScene,
  Vec3,
  VirtualCamera,
} from "./types";

export interface WalkthroughRoomBrief {
  name: string;
  /** English theme/scene description (also accepts Spanish keywords for matching). */
  theme?: string;
  /** Objects that must exist in the room (English names). */
  props?: string[];
  /** Optional English note about the light or palette. */
  light?: string;
}

export interface WalkthroughBrief {
  title: string;
  durationS?: number;
  character: { name: string; handle?: string; description?: string };
  rooms: WalkthroughRoomBrief[];
  style?: string;
  notes?: string;
}

export interface WalkthroughLocationPlan {
  key: string;
  name: string;
  description: string;
  scale: string;
  scene: Omit<SpatialScene, "assetId"> & { assetId?: string };
  offsetM: Vec3;
}

export interface WalkthroughPropPlan {
  key: string;
  name: string;
  handle: string;
  description: string;
  scale: string;
}

export interface WalkthroughPlan {
  title: string;
  durationS: number;
  locations: WalkthroughLocationPlan[];
  props: WalkthroughPropPlan[];
  character: { name: string; handle: string; description: string; scale: string };
  shot: {
    title: string;
    size: "PG";
    description: string;
    action: string;
    camera: string;
    lens: string;
    duration: number;
    view: "master";
    lightState: string;
    notes: string;
    before: { positionM: Vec3; yawDeg: number; pose: "standing" }[];
    after: { positionM: Vec3; yawDeg: number; pose: "standing" }[];
    cameraPath: { atS: number; positionM: Vec3; targetM: Vec3; focalLengthMm: number }[];
    propState: string;
    endState: string;
  };
  bible: {
    logline: string;
    look: string;
    light: string;
    lightStates: { name: string; light: string }[];
    geography: string;
    rules: string[];
    forbidden: string[];
  };
  script: string;
}

const ROOM_WIDTH = 6;
const ROOM_DEPTH = 6;
const ROOM_HEIGHT = 3.2;
const WALL = 0.2;
const DOOR_WIDTH = 1.5;
const DOOR_HEIGHT = 2.15;
const ROOM_STEP = ROOM_DEPTH + WALL;

const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const paletteFor = (text: string, index: number) => {
  const t = norm(text);
  if (/\b(station|railway|train|anden|estacion|tren|platform)\b/.test(t)) return { floor: "#5b6470", wall: "#8d5a3b", trim: "#1f2937", accent: "#e0a458", door: "#7c4a2d" };
  if (/\b(greenhouse|garden|jungle|forest|invernadero|jardin|selva|bosque|plant)\b/.test(t)) return { floor: "#5f7f4a", wall: "#a7d8c4", trim: "#3f6212", accent: "#f59e0b", door: "#4d7c0f" };
  if (/\b(cinema|theater|theatre|movie|stage|cine|teatro|film)\b/.test(t)) return { floor: "#4c1d24", wall: "#1e293b", trim: "#7f1d1d", accent: "#facc15", door: "#991b1b" };
  if (/\b(rooftop|roof|sky|terrace|azotea|terraza|cielo|skyline)\b/.test(t)) return { floor: "#9ca3af", wall: "#cbd5e1", trim: "#475569", accent: "#38bdf8", door: "#64748b" };
  if (/\b(library|study|book|biblioteca|estudio|libro)\b/.test(t)) return { floor: "#6b4f3a", wall: "#d6c4a8", trim: "#4a2f1b", accent: "#fbbf24", door: "#8b5e3c" };
  if (/\b(kitchen|dining|cocina|comedor)\b/.test(t)) return { floor: "#d1d5db", wall: "#f3f4f6", trim: "#60a5fa", accent: "#f97316", door: "#94a3b8" };
  if (/\b(arcade|neon|club|game|salon|recreativa|juego)\b/.test(t)) return { floor: "#111827", wall: "#312e81", trim: "#a855f7", accent: "#22d3ee", door: "#7c3aed" };
  const fallbacks = [
    { floor: "#6b7280", wall: "#b8a58a", trim: "#374151", accent: "#e11d48", door: "#8b5e3c" },
    { floor: "#5b6b7a", wall: "#9fb3c8", trim: "#1e3a5f", accent: "#f59e0b", door: "#7c4a2d" },
    { floor: "#7a6a5b", wall: "#c7b299", trim: "#4b5563", accent: "#10b981", door: "#854d0e" },
    { floor: "#4b5563", wall: "#a78bfa", trim: "#1f2937", accent: "#f472b6", door: "#6d28d9" },
  ];
  return fallbacks[index % fallbacks.length];
};

type Pt = (id: string, label: string, kind: SpatialPrimitive["kind"], role: SpatialPrimitive["role"], centerM: Vec3, sizeM: Vec3, color: string, description?: string) => void;

function addPrimitive(list: SpatialPrimitive[], prefix: string, id: string, label: string, kind: SpatialPrimitive["kind"], role: SpatialPrimitive["role"], centerM: Vec3, sizeM: Vec3, color: string, description?: string) {
  const clean = `${prefix}-${id}`.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 60);
  if (list.some((entry) => entry.id === clean)) return;
  list.push({
    id: clean, label, kind, role, centerM, sizeM, color,
    description: description ?? `${label} (designed set object, not a photogrammetric scan)`,
    provenance: "manual", confidence: "unverified", source: "assistant scene builder",
  });
}

function doorAndRoomShell(list: SpatialPrimitive[], prefix: string, p: ReturnType<typeof paletteFor>, roomIndex: number, last: boolean) {
  const W = ROOM_WIDTH, D = ROOM_DEPTH, H = ROOM_HEIGHT, T = WALL;
  const add: Pt = (id, label, kind, role, centerM, sizeM, color, description) =>
    addPrimitive(list, prefix, id, label, kind, role, centerM, sizeM, color, description);
  add("floor", "room floor", "box", "ground", [0, -0.05, 0], [W + 2 * T, 0.1, D + 2 * T], p.floor);
  add("wall-left", "left wall", "box", "architecture", [-W / 2 - T / 2, H / 2, 0], [T, H, D + 2 * T], p.wall);
  add("wall-right", "right wall", "box", "architecture", [W / 2 + T / 2, H / 2, 0], [T, H, D + 2 * T], p.wall);
  add("ceiling-beam", "ceiling beam", "box", "architecture", [0, H + 0.08, 0], [W + 2 * T, 0.16, 0.24], p.trim);
  for (const side of ["near", "far"] as const) {
    const z = side === "far" ? -D / 2 - T / 2 : D / 2 + T / 2;
    if (side === "far" && last) {
      add("wall-back", "back wall", "box", "architecture", [0, H / 2, z], [W + 2 * T, H, T], p.wall);
      continue;
    }
    const segment = (W - DOOR_WIDTH) / 2;
    const offset = DOOR_WIDTH / 2 + segment / 2;
    add(`wall-${side}-left`, `${side} wall left of door`, "box", "architecture", [-offset, H / 2, z], [segment, H, T], p.wall);
    add(`wall-${side}-right`, `${side} wall right of door`, "box", "architecture", [offset, H / 2, z], [segment, H, T], p.wall);
    add(`wall-${side}-lintel`, `${side} wall above door`, "box", "architecture", [0, (DOOR_HEIGHT + H) / 2, z], [DOOR_WIDTH, H - DOOR_HEIGHT, T], p.wall);
    // Door frame and an open door leaf. The leaf is hinged on the left post and swung into this room.
    add(`door-${side}-frame-left`, "door frame post", "box", "architecture", [-DOOR_WIDTH / 2 - 0.06, DOOR_HEIGHT / 2, z], [0.12, DOOR_HEIGHT + 0.1, T + 0.08], p.trim);
    add(`door-${side}-frame-right`, "door frame post", "box", "architecture", [DOOR_WIDTH / 2 + 0.06, DOOR_HEIGHT / 2, z], [0.12, DOOR_HEIGHT + 0.1, T + 0.08], p.trim);
    add(`door-${side}-lintel`, "door lintel", "box", "architecture", [0, DOOR_HEIGHT + 0.05, z], [DOOR_WIDTH + 0.24, 0.12, T + 0.08], p.trim);
    // Door leaf hinged on the left post and swung 78° into this room, clear of the walk axis.
    const leafWidth = DOOR_WIDTH - 0.12;
    const hingeX = -DOOR_WIDTH / 2 + 0.05;
    const rotationYDeg = side === "far" ? -78 : 78;
    const angle = (rotationYDeg * Math.PI) / 180;
    const leafCenter: Vec3 = [hingeX + (Math.cos(angle) * leafWidth) / 2, (DOOR_HEIGHT - 0.08) / 2, z - (Math.sin(angle) * leafWidth) / 2];
    add(`door-${side}-leaf`, "open door leaf", "box", "architecture", leafCenter, [leafWidth, DOOR_HEIGHT - 0.08, 0.06], p.door,
      "Open door leaf swung into the room; the doorway walk path stays clear.");
    const leaf = list[list.length - 1];
    if (leaf) leaf.rotationYDeg = rotationYDeg;
  }
  void roomIndex;
}

const PROP_HANDLES: { pattern: RegExp; kind: SpatialPrimitive["kind"]; sizeM: Vec3; handle: string; color: string; scale: string }[] = [
  { pattern: /\b(bench|banco)\b/, kind: "box", sizeM: [1.6, 0.85, 0.55], handle: "a wooden bench", color: "#9a6b3f", scale: "1.6 m long" },
  { pattern: /\b(table|mesa|desk|escritorio)\b/, kind: "box", sizeM: [1.4, 0.76, 0.8], handle: "a wooden table", color: "#a16207", scale: "1.4 m wide" },
  { pattern: /\b(chair|silla|stool|taburete)\b/, kind: "box", sizeM: [0.5, 0.9, 0.5], handle: "a wooden chair", color: "#92400e", scale: "0.5 m wide" },
  { pattern: /\b(bed|cama)\b/, kind: "box", sizeM: [1.5, 0.55, 2.0], handle: "a made bed", color: "#d6d3d1", scale: "2 m long" },
  { pattern: /\b(sofa|couch|sof[aá])\b/, kind: "box", sizeM: [1.9, 0.8, 0.9], handle: "a worn sofa", color: "#7c3aed", scale: "1.9 m wide" },
  { pattern: /\b(shelf|shelves|estanter[ií]a|bookcase)\b/, kind: "box", sizeM: [1.2, 1.9, 0.35], handle: "a tall bookshelf", color: "#5c3d2e", scale: "1.9 m high" },
  { pattern: /\b(lamp|l[aá]mpara|lantern|farol)\b/, kind: "cylinder", sizeM: [0.26, 1.6, 0.26], handle: "a standing lamp", color: "#fbbf24", scale: "1.6 m high" },
  { pattern: /\b(tree|[aá]rbol|pine|pino|palm|palmera)\b/, kind: "cylinder", sizeM: [0.28, 2.2, 0.28], handle: "a leafy tree", color: "#3f6212", scale: "2.2 m high" },
  { pattern: /\b(plant|planta|fern|flower|flor)\b/, kind: "cylinder", sizeM: [0.45, 0.75, 0.45], handle: "a potted plant", color: "#15803d", scale: "0.75 m high" },
  { pattern: /\b(clock|reloj)\b/, kind: "sphere", sizeM: [0.8, 0.8, 0.2], handle: "a station clock", color: "#f8fafc", scale: "0.8 m across" },
  { pattern: /\b(crate|box|caja|suitcase|maleta|trunk|ba[uú]l)\b/, kind: "box", sizeM: [0.7, 0.55, 0.55], handle: "a strapped travel crate", color: "#b45309", scale: "0.7 m wide" },
  { pattern: /\b(screen|pantalla|projector|proyector)\b/, kind: "box", sizeM: [2.4, 1.35, 0.12], handle: "a lit projection screen", color: "#e2e8f0", scale: "2.4 m wide" },
  { pattern: /\b(column|columna|pillar|pilar)\b/, kind: "cylinder", sizeM: [0.42, 3.2, 0.42], handle: "an iron column", color: "#334155", scale: "3.2 m high" },
  { pattern: /\b(statue|estatua|bust|busto)\b/, kind: "sphere", sizeM: [0.7, 1.2, 0.7], handle: "a pale stone statue", color: "#e7e5e4", scale: "1.2 m high" },
  { pattern: /\b(counter|mostrador|bar)\b/, kind: "box", sizeM: [1.8, 1.0, 0.7], handle: "a wooden counter", color: "#78350f", scale: "1.8 m wide" },
  { pattern: /\b(barrel|barril|tank|tanque)\b/, kind: "cylinder", sizeM: [1.1, 1.4, 1.1], handle: "a metal tank", color: "#64748b", scale: "1.4 m high" },
  { pattern: /\b(rug|alfombra)\b/, kind: "plane", sizeM: [2.2, 0.04, 1.4], handle: "a patterned rug", color: "#be123c", scale: "2.2 m wide" },
  { pattern: /\b(window|ventana)\b/, kind: "box", sizeM: [0.1, 1.3, 1.5], handle: "a tall window", color: "#7dd3fc", scale: "1.5 m wide" },
];

function propSpec(name: string) {
  const t = norm(name);
  return PROP_HANDLES.find((entry) => entry.pattern.test(t));
}

function handleOf(name: string): string {
  return propSpec(name)?.handle ?? `a ${norm(name).replace(/[^a-z0-9 ]+/g, "").trim() || "prop"}`;
}

function titleCase(value: string) {
  return value.trim().replace(/^\p{Ll}/u, (char) => char.toUpperCase());
}

function placeRoomObjects(list: SpatialPrimitive[], prefix: string, p: ReturnType<typeof paletteFor>, room: WalkthroughRoomBrief, roomIndex: number) {
  const add: Pt = (id, label, kind, role, centerM, sizeM, color, description) =>
    addPrimitive(list, prefix, id, label, kind, role, centerM, sizeM, color, description);
  const W = ROOM_WIDTH, D = ROOM_DEPTH;
  const text = norm(`${room.name} ${room.theme ?? ""}`);
  const wants = (pattern: RegExp) => pattern.test(text);
  const sideSlots: [number, number][] = [[-W / 2 + 0.65, -1.6], [W / 2 - 0.65, -1.6], [-W / 2 + 0.65, 0.4], [W / 2 - 0.65, 0.4], [-W / 2 + 0.65, 1.9], [W / 2 - 0.65, 1.9]];
  let slot = 0;
  const nextSlot = (): [number, number, number] => {
    const [x, z] = sideSlots[slot % sideSlots.length];
    const rotation = x < 0 ? 90 : -90;
    slot += 1;
    return [x, z, rotation];
  };

  if (wants(/\b(station|railway|train|anden|estacion|tren|platform)\b/)) {
    for (const [i, z] of [-1.8, 0.3, 2.0].entries()) {
      const x = i % 2 === 0 ? -W / 2 + 0.52 : W / 2 - 0.52;
      add(`bench-${i + 1}`, "platform bench", "box", "obstacle", [x, 0.44, z], [0.55, 0.88, 1.55], "#9a6b3f");
    }
    add("column-1", "iron column", "cylinder", "architecture", [W / 2 - 0.45, 1.6, -2.2], [0.32, 3.2, 0.32], "#334155");
    add("column-2", "iron column", "cylinder", "architecture", [W / 2 - 0.45, 1.6, 1.6], [0.32, 3.2, 0.32], "#334155");
    add("clock-face", "station clock", "sphere", "landmark", [0, 2.55, -D / 2 + 0.16], [0.62, 0.62, 0.2], "#f8fafc");
    add("clock-arm", "clock bracket", "box", "architecture", [0, 2.9, -D / 2 + 0.12], [0.08, 0.45, 0.18], "#1f2937");
    add("luggage-1", "leather suitcase", "box", "obstacle", [W / 2 - 0.6, 0.3, 2.2], [0.62, 0.5, 0.42], "#92400e");
    add("luggage-2", "strapped crate", "box", "obstacle", [W / 2 - 0.62, 0.78, 2.2], [0.5, 0.42, 0.42], "#b45309");
    add("lamp-post-1", "trackside lamp", "cylinder", "landmark", [-W / 2 + 0.45, 1.55, -0.8], [0.14, 3.1, 0.14], "#1f2937");
    add("lamp-globe-1", "lamp globe", "sphere", "landmark", [-W / 2 + 0.45, 3.15, -0.8], [0.34, 0.34, 0.34], "#fde68a");
    add("destination-board", "destination board", "box", "landmark", [0, 2.2, D / 2 - 0.22], [1.5, 0.42, 0.08], "#0f172a");
    slot = 6;
  } else if (wants(/\b(greenhouse|garden|jungle|forest|invernadero|jardin|selva|bosque)\b/)) {
    for (const [i, [x, z]] of [[-1.85, -1.8], [1.9, -1.2], [-1.9, 0.9], [1.85, 1.6]].entries()) {
      add(`tree-${i + 1}-trunk`, "tree trunk", "cylinder", "obstacle", [x, 0.9, z], [0.24, 1.8, 0.24], "#78350f");
      add(`tree-${i + 1}-crown`, "leafy crown", "sphere", "obstacle", [x, 2.15, z], [1.35, 1.35, 1.35], i % 2 ? "#15803d" : "#22c55e");
      add(`tree-${i + 1}-crown-top`, "leafy crown", "sphere", "obstacle", [x + 0.15, 2.8, z - 0.1], [0.95, 0.95, 0.95], "#4ade80");
    }
    add("planter-1", "raised planter", "box", "obstacle", [0, 0.32, -2.35], [1.7, 0.64, 0.5], "#7c4a2d");
    add("planter-1-flowers", "flower cluster", "sphere", "landmark", [0, 0.85, -2.35], [1.2, 0.5, 0.45], "#f472b6");
    add("watering-can", "watering can", "cylinder", "obstacle", [1.65, 0.24, 2.25], [0.34, 0.48, 0.34], "#60a5fa");
    add("green-bench", "garden bench", "box", "obstacle", [-W / 2 + 0.55, 0.44, 2.2], [0.55, 0.88, 1.5], "#a16207");
    slot = 6;
  } else if (wants(/\b(cinema|theater|theatre|movie|stage|cine|teatro|film)\b/)) {
    add("screen", "projection screen", "box", "landmark", [W / 2 - 0.22, 1.75, 0], [0.08, 1.55, 2.7], "#f8fafc");
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        add(`seat-${row + 1}-${col + 1}`, "cinema seat", "box", "obstacle",
          [-1.95 + col * 0.78, 0.5, -2.0 + row * 1.15], [0.62, 1.0, 0.62], "#991b1b");
      }
    }
    add("projector", "film projector", "cylinder", "obstacle", [-W / 2 + 0.7, 0.85, 2.35], [0.42, 0.5, 1.15], "#334155");
    add("curtain-left", "velvet curtain", "box", "architecture", [-W / 2 + 0.12, 1.7, -2.25], [0.12, 2.6, 1.3], "#7f1d1d");
    add("curtain-right", "velvet curtain", "box", "architecture", [-W / 2 + 0.12, 1.7, 2.25], [0.12, 2.6, 1.3], "#7f1d1d");
    add("popcorn", "popcorn tub", "cone", "landmark", [1.9, 0.35, 2.3], [0.36, 0.52, 0.36], "#fef3c7");
    slot = 6;
  } else if (wants(/\b(rooftop|roof|sky|terrace|azotea|terraza|cielo|skyline|city)\b/)) {
    add("parapet-left", "low parapet", "box", "architecture", [-W / 2 + 0.1, 0.5, 0], [0.2, 1.0, D + 0.4], "#cbd5e1");
    add("parapet-right", "low parapet", "box", "architecture", [W / 2 - 0.1, 0.5, 0], [0.2, 1.0, D + 0.4], "#cbd5e1");
    for (const [i, z] of [-2.2, -1.25, -0.3, 0.65, 1.6, 2.4].entries()) {
      add(`railing-post-left-${i + 1}`, "railing post", "cylinder", "architecture", [-W / 2 + 0.1, 1.3, z], [0.06, 0.6, 0.06], "#334155");
      add(`railing-post-right-${i + 1}`, "railing post", "cylinder", "architecture", [W / 2 - 0.1, 1.3, z], [0.06, 0.6, 0.06], "#334155");
    }
    add("water-tank", "water tank", "cylinder", "obstacle", [-1.85, 1.55, -1.6], [1.25, 1.6, 1.25], "#64748b");
    add("water-tank-leg", "water tank stand", "box", "obstacle", [-1.85, 0.38, -1.6], [1.05, 0.76, 1.05], "#475569");
    add("antenna-mast", "antenna mast", "cylinder", "landmark", [1.9, 1.6, -1.9], [0.08, 3.2, 0.08], "#334155");
    add("antenna-ball", "antenna beacon", "sphere", "landmark", [1.9, 3.25, -1.9], [0.18, 0.18, 0.18], "#ef4444");
    add("roof-bench", "rooftop bench", "box", "obstacle", [1.85, 0.44, 1.7], [0.55, 0.88, 1.5], "#92400e");
    slot = 6;
  } else if (wants(/\b(library|study|book|biblioteca|estudio|libro)\b/)) {
    for (const [i, z] of [-2.0, -0.6, 0.8, 2.2].entries()) {
      add(`shelf-${i + 1}`, "bookcase", "box", "obstacle", [-W / 2 + 0.35, 1.05, z], [0.36, 2.1, 1.15], "#5c3d2e");
      add(`books-${i + 1}`, "row of books", "box", "obstacle", [-W / 2 + 0.57, 1.35, z], [0.12, 0.55, 0.92], i % 2 ? "#dc2626" : "#2563eb");
    }
    add("reading-table", "reading table", "box", "obstacle", [1.25, 0.76, 0.1], [2.0, 0.08, 1.0], "#a16207");
    add("reading-table-leg", "table base", "box", "obstacle", [1.25, 0.38, 0.1], [1.7, 0.72, 0.65], "#78350f");
    add("lamp-base", "banker lamp", "cylinder", "landmark", [1.25, 0.95, 0.1], [0.18, 0.34, 0.18], "#fbbf24");
    add("lamp-shade", "banker lamp shade", "cone", "landmark", [1.25, 1.2, 0.1], [0.5, 0.28, 0.5], "#14532d");
    add("globe", "library globe", "sphere", "landmark", [2.05, 1.15, 2.15], [0.55, 0.55, 0.55], "#38bdf8");
    add("globe-stand", "globe stand", "cylinder", "landmark", [2.05, 0.45, 2.15], [0.2, 0.9, 0.2], "#78350f");
    slot = 6;
  } else if (wants(/\b(kitchen|dining|cocina|comedor)\b/)) {
    add("counter-main", "kitchen counter", "box", "obstacle", [W / 2 - 0.45, 0.48, 0.2], [0.7, 0.96, 2.7], "#f1f5f9");
    add("counter-top", "counter top", "box", "obstacle", [W / 2 - 0.45, 1.0, 0.2], [0.76, 0.08, 2.8], "#475569");
    add("fridge", "refrigerator", "box", "obstacle", [W / 2 - 0.5, 1.05, -2.25], [0.8, 2.1, 0.85], "#e2e8f0");
    add("kitchen-table", "dining table", "box", "obstacle", [-1.1, 0.76, 0.6], [1.5, 0.08, 0.95], "#a16207");
    add("kitchen-table-leg", "dining table base", "box", "obstacle", [-1.1, 0.38, 0.6], [1.2, 0.72, 0.65], "#78350f");
    for (const [i, [x, z]] of [[-1.95, 0.15], [-0.25, 0.15], [-1.95, 1.05], [-0.25, 1.05]].entries()) {
      add(`kitchen-chair-${i + 1}`, "kitchen chair", "box", "obstacle", [x, 0.48, z], [0.44, 0.92, 0.44], "#3f6212");
    }
    add("pendant-cord", "pendant cord", "cylinder", "landmark", [-1.1, 2.4, 0.6], [0.05, 0.8, 0.05], "#1f2937");
    add("pendant-shade", "pendant shade", "cone", "landmark", [-1.1, 1.95, 0.6], [0.55, 0.38, 0.55], "#f97316");
    add("fruit-bowl", "fruit bowl", "sphere", "landmark", [-1.1, 0.9, 0.6], [0.42, 0.28, 0.42], "#facc15");
    slot = 6;
  } else if (wants(/\b(arcade|neon|club|game|salon|recreativa|juego)\b/)) {
    for (let i = 0; i < 3; i++) {
      const x = -W / 2 + 0.55;
      const z = -1.9 + i * 1.35;
      add(`cabinet-${i + 1}`, "arcade cabinet", "box", "obstacle", [x, 0.95, z], [0.66, 1.9, 0.9], i % 2 ? "#4c1d95" : "#0f172a");
      add(`cabinet-${i + 1}-screen`, "arcade screen", "box", "landmark", [x + 0.34, 1.3, z], [0.05, 0.52, 0.62], "#22d3ee");
      add(`cabinet-${i + 1}-button`, "joystick ball", "sphere", "landmark", [x + 0.38, 0.95, z - 0.15], [0.11, 0.11, 0.11], "#f472b6");
    }
    add("neon-column-1", "neon column", "cylinder", "architecture", [W / 2 - 0.4, 1.6, -1.5], [0.22, 3.2, 0.22], "#a855f7");
    add("neon-column-2", "neon column", "cylinder", "architecture", [W / 2 - 0.4, 1.6, 1.5], [0.22, 3.2, 0.22], "#22d3ee");
    add("neon-ball-1", "hanging neon orb", "sphere", "landmark", [0.6, 2.65, -1.8], [0.38, 0.38, 0.38], "#f472b6");
    add("neon-ball-2", "hanging neon orb", "sphere", "landmark", [0.7, 2.45, 1.2], [0.42, 0.42, 0.42], "#22d3ee");
    slot = 6;
  }

  // Explicit props requested by the user: always materialise them as 3D objects.
  for (const [index, propName] of (room.props ?? []).entries()) {
    const spec = propSpec(propName);
    const [x, z, rotation] = nextSlot();
    const kind = spec?.kind ?? "box";
    const sizeM = spec?.sizeM ?? [0.55, 0.65, 0.55];
    const color = spec?.color ?? p.accent;
    const id = `prop-${index + 1}`;
    add(id, propName, kind, kind === "cylinder" && /tree/i.test(propName) ? "obstacle" : "obstacle", [x, sizeM[1] / 2, z], sizeM, color,
      `Requested prop «${propName}» built as a 3D ${kind}; it is a reference object in the set.`);
    if (spec?.pattern.test("tree") && kind === "cylinder" && spec.sizeM[1] > 1.5) {
      add(`${id}-crown`, `${propName} crown`, "sphere", "obstacle", [x, spec.sizeM[1] + countCrownOffset(spec.sizeM[1]), z], [1.15, 1.15, 1.15], "#4ade80");
    }
    const primitive = list.find((entry) => entry.id.endsWith(id));
    if (primitive && rotation && kind !== "cylinder" && kind !== "sphere") primitive.rotationYDeg = rotation;
  }
  void roomIndex;
}

function countCrownOffset(height: number) {
  return 0.35 - height / 2 + height * 0.08 + (height > 2 ? 0.15 : 0.25);
}

function roomScene(room: WalkthroughRoomBrief, roomIndex: number, last: boolean, lightName: string): Omit<SpatialScene, "assetId"> & { assetId?: string } {
  const key = `room-${roomIndex + 1}`;
  const themeText = `${room.name} ${room.theme ?? ""} ${(room.props ?? []).join(" ")}`;
  const p = paletteFor(themeText, roomIndex);
  const geometry: SpatialPrimitive[] = [];
  doorAndRoomShell(geometry, key, p, roomIndex, last);
  placeRoomObjects(geometry, key, p, room, roomIndex);
  const anchors: SpatialAnchor[] = [
    { id: `${key}-centre`, label: `${room.name} centre`, positionM: [0, 0, 0], provenance: "manual", confidence: "unverified", source: "assistant scene builder" },
    { id: `${key}-near-door`, label: `${room.name} entrance door`, positionM: [0, 0, ROOM_DEPTH / 2], provenance: "manual", confidence: "unverified", source: "assistant scene builder" },
    ...(!last ? [{ id: `${key}-far-door`, label: `${room.name} far open doorway`, positionM: [0, 0, -ROOM_DEPTH / 2] as Vec3, provenance: "manual" as const, confidence: "unverified" as const, source: "assistant scene builder" }] : []),
  ];
  const cameras: VirtualCamera[] = [
    { id: `${key}-entry-camera`, name: `${room.name} doorway camera`, positionM: [0, 1.65, ROOM_DEPTH / 2 - 0.55], targetM: [0, 1.3, -1.1], focalLengthMm: 30, sensorWidthMm: 36 },
  ];
  return {
    schemaVersion: 2,
    coordinateSystem: {
      handedness: "right", right: "+X", up: "+Y", towardMasterCamera: "+Z", units: "m",
      azimuthZero: "looks toward -Z, clockwise positive",
      origin: { kind: "master-camera-ground", note: `Designed room scene for ${room.name}: centred on the room, door axis along -Z.` },
    },
    anchors, geometry, cameras,
    lightingStates: [{ name: lightName, sunAzimuthDeg: 135, sunElevationDeg: 32, keyColorK: 5400, ambient: 1.15, provenance: "estimated", confidence: "estimated" }],
    subjects: [],
    unobserved: [{ id: `${key}-unbuilt`, label: "Room outside the designed walls", reason: "Designed 3D set, not a scan: only the listed geometry is modelled." }],
    provider: { id: "assistant-scene-builder", license: "Built-in deterministic scene builder", mode: "local", generatedAt: "" },
    notes: `${room.theme ?? room.name}. ${room.light ?? ""}`.trim(),
    updatedAt: "",
  };
}

export function buildWalkthroughPlan(input: WalkthroughBrief): WalkthroughPlan {
  const rooms = input.rooms.filter((room) => room.name.trim());
  if (rooms.length < 1) throw new Error("El recorrido necesita al menos una estancia.");
  if (rooms.length > 6) throw new Error("Un recorrido puede tener como máximo 6 estancias.");
  const durationS = Math.min(30, Math.max(4, input.durationS ?? 10));
  const title = input.title.trim() || "Recorrido de las puertas";
  const lightName = "journey light";
  const lightText = "Soft mixed practical daylight and warm tungsten lamps along a continuous interior journey; exposure holds steady as the traveller passes each doorway.";
  const locations: WalkthroughLocationPlan[] = rooms.map((room, index) => ({
    key: `room-${index + 1}`,
    name: titleCase(room.name),
    description: `Empty ${room.theme ?? room.name}: a designed ${ROOM_WIDTH} m wide room with open doorways on the walk axis, real 3D set objects and a distinct palette. No people.`,
    scale: `${ROOM_WIDTH} m wide, ${ROOM_HEIGHT} m high, ${ROOM_DEPTH} m deep; doorways ${DOOR_WIDTH} m wide and ${DOOR_HEIGHT} m high`,
    scene: roomScene(room, index, index === rooms.length - 1, lightName),
    offsetM: [0, 0, (-ROOM_STEP * index) || 0] as Vec3,
  }));
  const propMap = new Map<string, WalkthroughPropPlan>();
  for (const room of rooms) {
    for (const raw of room.props ?? []) {
      const name = raw.trim();
      if (!name) continue;
      const key = norm(name);
      if (propMap.has(key)) continue;
      const spec = propSpec(name);
      propMap.set(key, {
        key: `prop-${propMap.size + 1}`,
        name: titleCase(name),
        handle: handleOf(name),
        description: `A single ${name} used as a set object in the continuous walkthrough. ${spec ? spec.scale : ""}`.trim(),
        scale: spec?.scale ?? "about 0.6 m across",
      });
    }
  }
  const props = [...propMap.values()];
  const handle = (input.character.handle?.trim() || "the traveller").toLowerCase();
  const charName = input.character.name.trim() || "Protagonista";
  const charDescription = input.character.description?.trim()
    || `A lone traveller in a simple dark coat and worn leather shoes, carrying a small canvas bag, moving steadily forward and looking ahead through each doorway.`;
  const lastOffsetZ = -ROOM_STEP * (rooms.length - 1);
  const startZ = 2.4;
  const endZ = lastOffsetZ + 1.8;
  const travel = startZ - endZ;
  const pathKeys = Math.max(4, Math.ceil(durationS / 2.5));
  const cameraPath = Array.from({ length: pathKeys + 1 }, (_, index) => {
    const atS = (durationS * index) / pathKeys;
    const t = index / pathKeys;
    const z = startZ - travel * t;
    const sway = Math.sin(t * Math.PI * rooms.length) * 0.08;
    return {
      atS,
      positionM: [sway, 1.65 + Math.sin(t * Math.PI * 2) * 0.02, z] as Vec3,
      targetM: [sway * 0.4, 1.35, z - 3.1] as Vec3,
      focalLengthMm: 30,
    };
  });
  const timings = rooms.map((room, index) => {
    const enter = Math.round((index / rooms.length) * durationS * 10) / 10;
    return `${enter.toFixed(1)} s: ${handle} enters ${room.name}${index < rooms.length - 1 ? " through the open doorway" : ""}`;
  }).join("; ");
  const action = `One continuous walk with no cuts: ${timings}. ${handle} keeps walking forward at a steady pace, shoulders moving with the steps, eyes on the next open doorway. 3D set objects stay fixed in each room; doors are already open and never close.`;
  const roomNames = rooms.map((room) => titleCase(room.name)).join(" → ");
  const shotPlan = {
    title,
    size: "PG" as const,
    description: `Un plano continuo de ${durationS} s sin cortes: ${handle}, el protagonista, cruza puertas abiertas y atraviesa ${roomNames}.`,
    action,
    camera: `One continuous ${durationS}-second follow shot, no cuts and no zoom: the camera floats behind ${handle} at chest height with a 30 mm lens, moving straight forward through every open doorway and keeping the next room visible ahead. Steady speed, natural handheld breathing, no orbit and no cut.`,
    lens: "46° (30mm)",
    duration: durationS,
    view: "master" as const,
    lightState: lightName,
    notes: `${rooms.length} connected location scenes on one straight -Z walk axis, with 3D doors, props and palette per room. Designed set geometry (manual/unverified), not a photogrammetric reconstruction. The 3D scenes can render a fresh spatial guide or motion reference for this clip.`,
    before: [{ positionM: [0, 0, 0.7] as Vec3, yawDeg: 0, pose: "standing" as const }],
    after: [{ positionM: [0, 0, lastOffsetZ - 1.05] as Vec3, yawDeg: 0, pose: "standing" as const }],
    cameraPath,
    propState: `at the centre of ${rooms[0]?.name ?? "the first room"}, body facing the far open doorway, eyes on the doorway, ready to walk forward`,
    endState: `in the middle of ${rooms[rooms.length - 1]?.name ?? "the last room"}, body facing the far side, eyes ahead`,
  };
  const geographyParts = rooms.map((room, index) => `${room.name} is room ${index + 1} spanning z ${(-ROOM_STEP * index + ROOM_DEPTH / 2).toFixed(1)} m to ${(-ROOM_STEP * index - ROOM_DEPTH / 2).toFixed(1)} m`).join("; ");
  return {
    title,
    durationS,
    locations,
    props,
    character: { name: charName, handle, description: charDescription, scale: "1.75 m tall" },
    shot: shotPlan,
    bible: {
      logline: input.title.trim() || `Un recorrido continuo por ${rooms.length} estancias unidas por puertas abiertas.`,
      look: input.style?.trim() || "Painterly cinematic realism, rich colour separation between rooms, practical pools of light and clear readable doorways; every room keeps its own palette and 3D objects.",
      light: lightText,
      lightStates: [{ name: lightName, light: lightText }],
      geography: `One straight walk along -Z, camera and traveller moving forward: ${geographyParts}. Each shared doorway is ${DOOR_WIDTH} m wide and ${DOOR_HEIGHT} m high, open and centred on x = 0; rooms are ${ROOM_WIDTH} m wide and ${ROOM_DEPTH} m deep. ${rooms.map((room) => titleCase(room.name)).join(" → ")}.`,
      rules: [
        "The traveller walks forward through the open doorways in order; the shot is one continuous take with no cuts.",
        "Each room keeps its own palette, lighting mood and fixed 3D set objects visible from the doorway.",
        "The door leaves stay open and never block the walk path.",
      ],
      forbidden: ["jump cuts", "teleporting between rooms", "closing doors", "changing room order"],
    },
    script: `Un plano continuo de ${durationS} segundos. El protagonista camina sin detenerse por una sucesión de puertas abiertas: ${rooms.map((room) => titleCase(room.name)).join(", ")}. Cada estancia tiene su propio ambiente, color y objetos; la cámara le sigue por detrás sin cortar.`,
  };
}

export interface WalkthroughDeps {
  newId(prefix: string): string;
  newAsset(partial: Partial<Asset> & Pick<Asset, "kind" | "name">): Asset;
  newShot(partial: Partial<Shot>): Shot;
  now: string;
}

export interface WalkthroughResult {
  shotId: string;
  characterId: string;
  locationIds: string[];
  propIds: string[];
  assetCount: number;
}

/** Materialise a walkthrough plan into a project + library workspace (used by the assistant tool and the showcase seed). */
export function applyWalkthrough(
  state: { project: Project; library: Library },
  brief: WalkthroughBrief,
  deps: WalkthroughDeps,
): WalkthroughResult {
  const plan = buildWalkthroughPlan(brief);
  const { project: p, library: lib } = state;
  const makeAsset = (kind: AssetKind, name: string, handle: string, description: string, scale: string, tags: string[]) => {
    const asset = deps.newAsset({ kind, name, handle, description, scale, tags });
    asset.id = deps.newId("ast");
    asset.createdAt = deps.now;
    asset.updatedAt = deps.now;
    asset.refs = [];
    lib.assets.push(asset);
    if (!p.assetIds.includes(asset.id)) p.assetIds.push(asset.id);
    return asset;
  };
  const locationAssets = plan.locations.map((location) => {
    const asset = makeAsset("location", location.name, `the ${norm(location.name)} room`, location.description, location.scale, ["walkthrough-3d"]);
    const scene: SpatialScene = {
      ...structuredClone(location.scene),
      assetId: asset.id,
      provider: { ...(location.scene.provider ?? { id: "assistant-scene-builder", mode: "local" as const }), generatedAt: deps.now },
      updatedAt: deps.now,
    };
    p.spatialScenes = [...(p.spatialScenes ?? []).filter((entry) => entry.assetId !== asset.id), scene];
    return { asset, location };
  });
  const character = makeAsset("character", plan.character.name, plan.character.handle, plan.character.description, plan.character.scale, ["walkthrough-3d"]);
  const propAssets = plan.props.map((prop) => ({ asset: makeAsset("prop", prop.name, prop.handle, prop.description, prop.scale, ["walkthrough-3d"]), prop }));
  const journey: LocationJourneyStop[] = locationAssets.map(({ asset, location }) => ({ assetId: asset.id, offsetM: location.offsetM }));
  const propStates: Record<string, string> = {};
  const endStates: Record<string, string> = {};
  for (const { asset } of locationAssets) {
    propStates[asset.id] = "empty designed room at the start of the walk";
    endStates[asset.id] = "still holding its fixed 3D set objects";
  }
  propStates[character.id] = plan.shot.propState;
  endStates[character.id] = plan.shot.endState;
  const shot = deps.newShot({
    title: plan.shot.title,
    slug: "",
    size: plan.shot.size,
    description: plan.shot.description,
    action: plan.shot.action,
    camera: plan.shot.camera,
    lens: plan.shot.lens,
    duration: durationS(plan),
    assetIds: [...locationAssets.map(({ asset }) => asset.id), character.id, ...propAssets.map(({ asset }) => asset.id)],
    view: "master",
    lightState: plan.shot.lightState,
    propStates,
    endStates,
    locationJourney: journey,
    blocking: {
      before: plan.shot.before.map((pose) => ({ assetId: character.id, ...pose })),
      after: plan.shot.after.map((pose) => ({ assetId: character.id, ...pose })),
      camera: { ...plan.shot.cameraPath[0], path: plan.shot.cameraPath },
    },
    dialogue: [],
    notes: plan.shot.notes,
    fromKeyframe: true,
    useEndFrame: false,
    chainFromPrevious: false,
  });
  if (!shot.id) shot.id = deps.newId("shot");
  p.shots.push(shot);
  Object.assign(p.bible, plan.bible);
  p.script = plan.script;
  return {
    shotId: shot.id,
    characterId: character.id,
    locationIds: locationAssets.map(({ asset }) => asset.id),
    propIds: propAssets.map(({ asset }) => asset.id),
    assetCount: locationAssets.length + propAssets.length + 1,
  };
}

function durationS(plan: WalkthroughPlan) {
  return plan.durationS;
}

/** Exposed for tests and seed summaries. */
export const WALKTHROUGH_CONSTANTS = { ROOM_WIDTH, ROOM_DEPTH, ROOM_HEIGHT, DOOR_WIDTH, DOOR_HEIGHT, ROOM_STEP };
