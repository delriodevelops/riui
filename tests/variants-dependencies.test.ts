import { test } from "node:test";
import assert from "node:assert/strict";
import { continuityAt, type StateEvent } from "@/lib/domain/continuity";
import { buildContext, compileShotImage } from "@/lib/prompting";
import { dependenciesFor, shotFreshness } from "@/lib/prompting/dependencies";
import { ASSETS, elena, maleta, project, shot } from "./fixtures";
import type { Generation, VisualVariant } from "@/lib/domain/types";

const assets = Object.fromEntries(ASSETS.map((asset) => [asset.id, asset]));
const variant: VisualVariant = { id: "wet", assetId: elena.id, name: "Mojada", change: "A rain-soaked dark wool jacket.", role: "outfit", approved: true, mediaId: "wet-image" };
const event: StateEvent = { entityId: elena.id, field: "appearance", beat: "before", next: variant.id, evidence: "She walks through the rain." };

test("appearance persists across hidden shots, isolates projects and excludes the conflicting canonical sheet", () => {
  const a = shot({ id: "a" });
  const b = shot({ id: "b", stateEvents: [event] });
  const c = shot({ id: "c", assetIds: [maleta.id] });
  const d = shot({ id: "d", stateEvents: [{ ...event, next: null }] });
  const p = { ...project([a, b, c, d]), visualVariants: [variant] };
  assert.equal(continuityAt(p, c, assets).before[elena.id].appearance, variant.id);
  const taking = compileShotImage(buildContext(p, assets, b));
  assert(taking.refs.some((ref) => ref.mediaId === "wet-image"));
  assert(taking.refs.some((ref) => ref.mediaId === "m_sheet" && ref.role === "face" && ref.scope.includes("large face panel")));
  assert.match(taking.prompt, /rain-soaked/);
  assert(compileShotImage(buildContext(p, assets, d)).refs.some((ref) => ref.mediaId === "m_sheet"));
  assert(compileShotImage(buildContext(project([b]), assets, b)).refs.some((ref) => ref.mediaId === "m_sheet"));
});

test("new visual dependencies stale only affected results and keep legacy provenance unknown", () => {
  const a = shot({ id: "a" });
  const b = shot({ id: "b", stateEvents: [event] });
  const p = { ...project([a, b]), visualVariants: [variant] };
  const makeGeneration = (s: typeof a): Generation => {
    const ctx = buildContext(p, assets, s);
    const compiled = compileShotImage(ctx);
    return { ...s.keyframe!, model: compiled.model, prompt: compiled.prompt, params: { dependencies: dependenciesFor(ctx, "keyframe", compiled) } };
  };
  const currentA = makeGeneration(a);
  const currentB = makeGeneration(b);
  const updated = { ...p, visualVariants: [{ ...variant, mediaId: "changed" }], edit: { order: [b.id, a.id] } };
  assert.equal(shotFreshness(updated, assets, a, "keyframe", currentA), "current");
  assert.equal(shotFreshness(updated, assets, b, "keyframe", currentB), "stale");
  assert.equal(shotFreshness(updated, assets, b, "keyframe", b.keyframe), "unknown");
});
