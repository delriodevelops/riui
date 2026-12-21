import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWalkthroughPlan, applyWalkthrough, WALKTHROUGH_CONSTANTS } from "@/lib/domain/scene-recipe";
import { applyToolMutation, MUTATING_TOOLS } from "@/lib/assistant/tool-mutations";
import { journeySceneForShot, resolveEffectiveSpatial } from "@/lib/domain/spatial-scene";
import { guidanceFingerprint, guidanceStatus } from "@/lib/domain/spatial-guidance";
import { newAsset, newId, newShot } from "@/lib/store/store";
import { project } from "./fixtures";
import type { Asset } from "@/lib/domain/types";

const brief = {
  title: "Las cuatro puertas",
  durationS: 10,
  character: { name: "Mara", handle: "the traveller", description: "A lone traveller in a dark coat and leather shoes walking forward." },
  rooms: [
    { name: "Estación", theme: "old coastal railway station platform at dawn", props: ["bench", "suitcase"] },
    { name: "Invernadero", theme: "overgrown glass greenhouse", props: ["tree", "watering can"] },
    { name: "Cine", theme: "small red velvet cinema", props: ["screen", "chair"] },
    { name: "Azotea", theme: "rooftop above the city at dusk", props: ["water tank", "lamp"] },
  ],
};

test("walkthrough plan builds four connected rooms with real 3D objects, doors, camera path and one 10 s shot", () => {
  const plan = buildWalkthroughPlan(brief);
  assert.equal(plan.durationS, 10);
  assert.equal(plan.locations.length, 4);
  assert.equal(plan.props.length, 8, "all requested props become assets");
  assert.deepEqual(plan.locations.map((location) => location.offsetM[2]), [0, -6.2, -12.4, -18.6]);
  const kinds = new Set(plan.locations.flatMap((location) => location.scene.geometry ?? []).map((primitive) => primitive.kind));
  for (const kind of ["box", "cylinder", "sphere", "cone"]) assert.ok(kinds.has(kind as never), `3D primitive ${kind} is present`);
  for (const [index, location] of plan.locations.entries()) {
    const geometry = location.scene.geometry ?? [];
    assert.ok(geometry.some((entry) => entry.id.includes("floor")), "room has a floor");
    assert.ok(geometry.filter((entry) => entry.id.includes("door") && entry.id.includes("leaf")).length >= 1, "room has an open door leaf");
    assert.ok(geometry.every((entry) => entry.color && /^#[0-9a-f]{6}$/i.test(entry.color)), "every object has a display colour");
    assert.ok(geometry.every((entry) => entry.provenance === "manual" && entry.confidence === "unverified"), "designed set, never claimed verified");
    const anchorIds = (location.scene.anchors ?? []).map((anchor) => anchor.id);
    assert.ok(anchorIds.includes(`room-${index + 1}-centre`));
    if (index === 3) assert.ok(geometry.some((entry) => entry.id.includes("wall-back")), "last room has a closed back wall");
    else assert.ok(geometry.some((entry) => entry.id.includes("door-far-leaf")), "connecting rooms have a far doorway");
  }
  const shot = plan.shot;
  assert.equal(shot.duration, 10);
  assert.equal(shot.cameraPath[0].atS, 0);
  assert.equal(shot.cameraPath[shot.cameraPath.length - 1].atS, 10);
  assert.ok(shot.cameraPath.length >= 5, "camera has intermediate keyframes");
  const start = shot.before[0].positionM;
  const end = shot.after[0].positionM;
  assert.ok(start[2] > 0 && end[2] < plan.locations[3].offsetM[2] + 3, "protagonist walks through the rooms in order");
  assert.match(shot.action, /^One continuous walk with no cuts:/);
  assert.ok(!shot.action.includes("Mara"), "the prompt uses the visual handle, never the name");
  assert.equal(shot.propState.includes("Mara"), false);
  assert.match(plan.bible.geography, /room 1 spanning z 3\.0 m to -3\.0 m/);
  assert.match(plan.bible.geography, /open and centred on x = 0/);
});

test("the assistant tool materialises assets, spatial scenes and the journey shot in one mutation", () => {
  assert.ok(MUTATING_TOOLS.has("create_walkthrough_scene"));
  const state = { project: project([]), library: { assets: [] as Asset[] } };
  const result = applyToolMutation(state, "create_walkthrough_scene", brief);
  assert.match(result.changed ?? "", /escena 3D/);
  assert.equal(state.library.assets.filter((asset) => asset.kind === "location").length, 4);
  assert.equal(state.library.assets.filter((asset) => asset.kind === "character").length, 1);
  assert.equal(state.library.assets.filter((asset) => asset.kind === "prop").length, 8);
  assert.equal(state.project.spatialScenes?.length, 4);
  assert.equal(state.project.shots.length, 1);
  const shot = state.project.shots[0];
  assert.equal(shot.duration, 10);
  assert.equal(shot.locationJourney?.length, 4);
  assert.equal(shot.assetIds.filter((id) => state.library.assets.find((asset) => asset.id === id)?.kind === "location").length, 4);
  assert.equal(shot.blocking?.camera?.path?.length, 5);
  assert.equal(shot.blocking?.before?.[0].assetId, state.library.assets.find((asset) => asset.kind === "character")?.id);
  assert.equal(shot.slug.length > 0, true, "ensureProjectShape fills the shot slug");
  const locationIds = new Set(state.library.assets.filter((asset) => asset.kind === "location").map((asset) => asset.id));
  for (const scene of state.project.spatialScenes ?? []) {
    assert.ok(locationIds.has(scene.assetId), "every scene belongs to a location asset");
    assert.ok(scene.geometry!.length > 10);
    assert.equal(scene.provider?.id, "assistant-scene-builder");
  }
});

test("a journey shot resolves all location scenes together and walking through doors is valid", () => {
  const state = { project: project([]), library: { assets: [] as Asset[] } };
  applyToolMutation(state, "create_walkthrough_scene", brief);
  const assets = Object.fromEntries(state.library.assets.map((asset) => [asset.id, asset]));
  const shot = state.project.shots[0];
  const journey = journeySceneForShot(state.project, shot, assets)!;
  assert.ok(journey);
  assert.equal(journey.scene.anchors.length, 4 * 3 - 1, "three anchors per room except the last far door");
  assert.ok(journey.scene.geometry!.some((primitive) => primitive.id.includes("room-4") && primitive.label === "water tank"));
  assert.ok(journey.scene.cameras!.length === 4);
  const resolved = resolveEffectiveSpatial(state.project, shot, assets, { aspect: "16:9" })!;
  assert.ok(resolved.scene.geometry!.length > 60);
  assert.equal(resolved.camera?.positionM[2], 2.4);
  assert.equal(resolved.before[0].positionM[2], 0.7);
  assert.equal(resolved.after[0].positionM[2], -18.6 - 1.05);
  assert.ok(resolved.issues.every((issue) => issue.rule !== "blocking-teleport"));
  const fp = guidanceFingerprint(state.project, shot, assets, { aspect: "16:9" });
  assert.ok(fp?.canRender);
  const status = guidanceStatus(state.project, shot, assets, { aspect: "16:9" });
  assert.equal(status.reason, "missing");
});

test("the walkthrough tool works on an empty project state and builds one shot per call", () => {
  const state = { project: project([]), library: { assets: [] as Asset[] } };
  applyWalkthrough(state, { ...brief, durationS: 8, rooms: brief.rooms.slice(0, 2) }, { newId, newAsset, newShot, now: new Date().toISOString() });
  assert.equal(state.project.shots.length, 1);
  assert.equal(state.project.shots[0].duration, 8);
  assert.equal(state.project.shots[0].locationJourney!.length, 2);
  const span = WALKTHROUGH_CONSTANTS.ROOM_STEP;
  assert.equal(state.project.shots[0].locationJourney![1].offsetM[2], -span);
});
