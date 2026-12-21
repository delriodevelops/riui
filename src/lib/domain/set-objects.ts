import type { Asset, Project, Shot } from "./types";
import { resolveLocationView } from "./spatial";
import { stableHash } from "./spatial-math";
import type { continuityAt, StateBeat } from "./continuity";

// Only physical subjects linked to this shot can occupy its set. A mention
// in the location description (e.g. "train station") is never enough.
const classes = [
  ["rail", /\b(?:train|locomotive|tram|railcar|tren|locomotora|tranvía)\b/i],
  ["water", /\b(?:ship|boat|ferry|yacht|sailboat|barco|lancha|velero|buque)\b/i],
  ["road", /\b(?:car|bus|coach bus|van|truck|taxi|automobile|motorcycle|autobús|camión|coche|furgoneta|moto)\b/i],
  ["air", /\b(?:airplane|airliner|aircraft|helicopter|avión|helicóptero)\b/i],
  ["fixture", /\b(?:sofa|couch|piano|bookshelf|wardrobe cabinet|dining table|kiosk|fountain|statue|sofá|fuente|estatua)\b/i],
] as const;

export function setObjectKind(asset: Asset) {
  const identity = [asset.name, asset.handle].join(" ");
  if (/\b(?:toy|model|miniature|poster|photo|ticket|key|figurine|juguete|maqueta|billete|llave|foto)\b/i.test(identity)) return;
  return classes.find(([, pattern]) => pattern.test(identity))?.[0] ?? (asset.tags.includes("set-object") ? "fixture" : undefined);
}

type Scene = { shot: Shot; assets: Record<string, Asset>; continuity?: ReturnType<typeof continuityAt>; placementBeat?: StateBeat };

export function placementAt(ctx: Scene, id: string) {
  return ctx.continuity?.[ctx.placementBeat ?? ctx.shot.stillBeat ?? "before"][id]?.placement;
}

export function setObjects(ctx: Scene) {
  const states = ctx.continuity?.[ctx.placementBeat ?? ctx.shot.stillBeat ?? "before"];
  return ctx.shot.assetIds.map(id => ctx.assets[id]).filter((a): a is Asset => {
    if (a?.kind !== "prop" || states?.[a.id]?.presence === "absent") return false;
    if (/\b(?:off[- ]?(?:screen|camera)|out of (?:the )?(?:frame|shot|view)|not visible|already gone|fuera de (?:cuadro|plano)|no visible)\b/i.test(ctx.shot.propStates[a.id] ?? "")) return false;
    const placement = placementAt(ctx, a.id);
    // Older projects have no placement events. Never override an explicit decision.
    return placement === undefined ? !!setObjectKind(a) : placement !== null;
  });
}

/** Reuse only an explicitly described, approved state of this site, in this project. */
export function siteStateKey(ctx: Scene & { project: Project }) {
  const { project, shot, assets } = ctx;
  const site = shot.assetIds.map(id => assets[id]).find(a => a?.kind === "location");
  const objects = setObjects(ctx);
  if (!site || !objects.length || objects.some(a => !placementAt(ctx, a.id))) return;
  const states = ctx.continuity?.[ctx.placementBeat ?? shot.stillBeat ?? "before"];
  const view = resolveLocationView(project, shot, site);
  return stableHash({
    project: project.id, site: site.id, view: shot.view, plate: view.ref?.mediaId, azimuth: shot.cameraAzimuth,
    aspect: project.settings.aspect, light: shot.lightState, lighting: project.bible.light,
    look: project.bible.look, geography: project.bible.geography, description: site.description,
    objects: objects.map(a => ({ id: a.id, appearance: states?.[a.id]?.appearance,
      placement: placementAt(ctx, a.id), condition: states?.[a.id]?.condition,
      description: a.description, locks: a.locks, scale: a.scale, refs: a.refs }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
}
