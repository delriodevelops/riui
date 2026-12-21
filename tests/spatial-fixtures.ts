import type { Project, Shot, SpatialScene } from "@/lib/domain/types";
import { anden, elena, project, shot } from "./fixtures.ts";
import { normalizeSpatialScene } from "@/lib/domain/spatial-proxy";
import { boxesOverlap } from "@/lib/domain/spatial-math";

interface FixtureOptions {
  extraSubjects?: NonNullable<SpatialScene["subjects"]>;
}

export function buildSpatialFixture(options: FixtureOptions = {}) {
  const scene: SpatialScene = normalizeSpatialScene({
    assetId: anden.id,
    anchors: [
      { id: "clock", label: "the station clock", positionM: [0, 3, 0] },
      { id: "door", label: "the train door", positionM: [8, 0, 4] },
      { id: "edge", label: "the platform edge", positionM: [4, 0, 3] },
    ],
    geometry: [
      { id: "ground", label: "ground", kind: "box", role: "ground", centerM: [0, -0.05, 0], sizeM: [14, 0.1, 16], provenance: "estimated", confidence: "estimated" },
      { id: "wall", label: "back wall", kind: "box", role: "architecture", centerM: [0, 1.5, 2.5], sizeM: [10, 3, 0.2], provenance: "estimated", confidence: "estimated" },
      { id: "pillar", label: "pillar", kind: "box", role: "architecture", centerM: [2, 1, 1], sizeM: [0.6, 2, 0.6], provenance: "estimated", confidence: "estimated" },
    ],
    subjects: options.extraSubjects ?? [],
    cameras: [],
  });
  return {
    scene,
    project: projectWithScene(scene, []),
    shotWith: (partial: Partial<Shot> = {}): Shot => shot({ id: "sx", slug: "sx", assetIds: [elena.id, anden.id], ...partial }),
  };
}

export function projectWithScene(scene: SpatialScene, shots: Shot[]): Project {
  const p = project(shots);
  p.spatialScenes = [normalizeSpatialScene(scene)];
  return p;
}

export function boxOverlapForTest(): boolean {
  return boxesOverlap(
    { centerM: [0, 0, 0], sizeM: [1, 1, 1] },
    { centerM: [0.5, 0, 0], sizeM: [1, 1, 1] },
  );
}
