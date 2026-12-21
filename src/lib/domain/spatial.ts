import { plateFor, type Asset, type AssetRef, type Project, type Shot, type SpatialView } from "./types";

export function resolveLocationView(project: Project, shot: Shot, asset: Asset): {
  ref?: AssetRef;
  verified?: SpatialView;
  fallback?: "selection" | "light" | "reverse";
} {
  const view = shot.view === "reverse" ? "reverse" : "master";
  const light = shot.lightState?.trim().toLowerCase();
  const baseLight = project.bible.lightStates?.[0]?.name.trim().toLowerCase();
  const normalize = (value?: string) => value?.trim().toLowerCase() || baseLight || "";
  const fits = (entry: SpatialView) => entry.assetId === asset.id && entry.verified && normalize(entry.light) === normalize(light);
  const views = project.spatialViews ?? [];
  const angle = (a: number, b: number) => {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  };
  const nearest = shot.cameraAzimuth !== undefined && Number.isFinite(shot.cameraAzimuth)
    ? views
      .filter((entry) => fits(entry) && entry.azimuth !== undefined)
      .map((entry) => ({ entry, delta: angle(entry.azimuth!, shot.cameraAzimuth!) }))
      .filter((candidate) => candidate.delta <= 60)
      .sort((a, b) => a.delta - b.delta)[0]?.entry
    : undefined;
  const calibratedViews = views.some((entry) => fits(entry) && entry.azimuth !== undefined);
  const chosen = shot.cameraViewId
    ? views.find((entry) => entry.id === shot.cameraViewId && fits(entry))
    : shot.cameraAzimuth !== undefined && calibratedViews
      ? nearest
      : views.find((entry) => entry.view === view && fits(entry));
  if (chosen) return {
    verified: chosen,
    ref: { mediaId: chosen.mediaId, role: chosen.view === "reverse" ? "reverse" : "plate", view: chosen.view, light: chosen.light },
  };
  const ref = plateFor(asset, view, light);
  const fallback = shot.cameraViewId || (shot.cameraAzimuth !== undefined && calibratedViews) ? "selection" :
    view === "reverse" && ref?.role !== "reverse" ? "reverse" :
      ref && normalize(ref.light) !== normalize(light) ? "light" : undefined;
  return { ref, fallback };
}

export function unexplainedAxisCrossing(project: Project, shot: Shot, assets: Record<string, Asset>) {
  if (!shot.axisSide || shot.axisSide === "on-axis" || shot.axisReason?.trim()) return false;
  const place = shot.assetIds.find((id) => assets[id]?.kind === "location");
  if (!place) return false;
  const previous = project.shots[project.shots.findIndex((entry) => entry.id === shot.id) - 1];
  return !!previous?.assetIds.includes(place) && !!previous.axisSide && previous.axisSide !== "on-axis" && previous.axisSide !== shot.axisSide;
}
