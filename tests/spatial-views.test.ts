import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveLocationView, unexplainedAxisCrossing } from "@/lib/domain/spatial";
import { buildContext, compileShotSetImage } from "@/lib/prompting";
import { ASSETS, anden, project, shot } from "./fixtures";
import type { SpatialView } from "@/lib/domain/types";

test("verified atlas selection respects location and light and an unverified sweep never wins", () => {
  const entry: SpatialView = {
    id: "view", assetId: anden.id, mediaId: "calibrated", name: "Reloj hacia la vía", view: "reverse",
    light: "night", landmarks: "Station clock by the inner pillars", verified: true,
  };
  const reverse = shot({ view: "reverse", lightState: "night", cameraViewId: entry.id });
  const p = { ...project([reverse]), spatialViews: [entry] };
  assert.equal(resolveLocationView(p, reverse, anden).ref?.mediaId, "calibrated");
  assert.match(compileShotSetImage(buildContext(p, ASSETS, reverse)).prompt, /Verified landmarks/);
  const daylight = { ...reverse, lightState: "day" };
  assert.equal(resolveLocationView(p, daylight, anden).fallback, "selection");
  assert.equal(resolveLocationView({ ...p, spatialViews: [{ ...entry, verified: false }] }, reverse, anden).ref?.mediaId, "m_reverse");
});

test("crossing the recorded axis warns only when the neighboring shot uses the same location and no reason is supplied", () => {
  const a = shot({ id: "a", axisSide: "A" });
  const b = shot({ id: "b", axisSide: "B" });
  const p = project([a, b]);
  const assets = Object.fromEntries(ASSETS.map((asset) => [asset.id, asset]));
  assert(unexplainedAxisCrossing(p, b, assets));
  assert(!unexplainedAxisCrossing(p, { ...b, axisReason: "Moving camera crosses the axis visibly." }, assets));
});
