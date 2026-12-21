import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { suggestRealScale } from "@/lib/domain/real-size";

test("vague props get a normal real-world size, and explicit measurements are reused", () => {
  assert.match(suggestRealScale({ kind: "prop", name: "Maleta", slug: "maleta", handle: "the brown leather suitcase", description: "A worn BROWN leather suitcase with buckles." }) ?? "", /65 cm wide.*45 cm tall.*knee/);
  assert.match(suggestRealScale({ kind: "prop", name: "La carta", slug: "carta", handle: "the envelope", description: "A closed cream-colored paper envelope." }) ?? "", /16 cm by 11 cm.*open hand/);
  assert.match(suggestRealScale({ kind: "prop", name: "El reloj", slug: "reloj", handle: "the station clock", description: "A large round station clock hanging from the ceiling." }) ?? "", /90 cm across/);
  assert.match(suggestRealScale({ kind: "prop", name: "Objeto raro", slug: "objeto", handle: "the strange object", description: "A vague thing nobody can identify." }) ?? "", /30 cm across.*large book/);
  assert.match(suggestRealScale({ kind: "prop", name: "Caja", slug: "caja", handle: "the object", description: "A wooden crate 120 cm long with iron corners." }) ?? "", /120 cm long/);
  assert.equal(suggestRealScale({ kind: "character", name: "Elena", slug: "elena", handle: "the woman", description: "A woman." }), undefined);
});

test("audit offers and applies local fixes for side contradictions, reverse geography and missing prop sizes", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-audit-fixes-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { auditProject, applyAuditFixes } = await import("@/lib/intake/complete-project");
    const project = await store.createProject({ name: "Andén con medidas" });
    const place = store.newAsset({
      kind: "location", name: "Andén", slug: "anden", handle: "the old station platform",
      description: "An old station platform with iron columns.",
      refs: [{ role: "plate", mediaId: "m_plate", view: "master" }, { role: "reverse", mediaId: "m_reverse", view: "reverse", derivedFrom: "m_plate" }],
    });
    const suitcase = store.newAsset({
      kind: "prop", name: "Maleta", slug: "maleta", handle: "the brown leather suitcase",
      description: "A worn brown leather suitcase with buckles.", refs: [{ role: "object", mediaId: "m_suitcase" }],
    });
    const letter = store.newAsset({
      kind: "prop", name: "La carta", slug: "carta", handle: "the envelope",
      description: "A closed cream-colored paper envelope.", refs: [{ role: "object", mediaId: "m_letter" }],
    });
    const clock = store.newAsset({
      kind: "prop", name: "El reloj", slug: "reloj", handle: "the station clock",
      description: "A large round station clock hanging from the ceiling.", refs: [{ role: "object", mediaId: "m_clock" }],
    });
    await store.updateLibrary((library) => {
      library.assets.push(place, suitcase, letter, clock);
    });
    const lib = await store.getLibrary();
    const bySlug = (slug: string) => lib.assets.find((asset) => asset.slug === slug)!;
    await store.updateProject(project.id, (current) => {
      current.script = "Una despedida en el andén.";
      current.bible = {
        logline: "Una despedida.",
        look: "Intimate period drama, matte materials.",
        light: "Cold dawn.",
        geography: "Master view: train and rails frame-left, wall and columns frame-right.",
        rules: ["Exactly one suitcase exists."],
        forbidden: ["a second suitcase appears"],
      };
      current.assetIds.push(place.id, suitcase.id, letter.id, clock.id);
      current.shots.push(
        store.newShot({
          title: "Principal", size: "PG", description: "El andén.", action: "The locomotive stands at frame-right while the snow falls.",
          camera: "Locked-off camera, wide shot", lens: "35mm", duration: 5,
          assetIds: [place.id, suitcase.id], view: "master", propStates: { [suitcase.id]: "upright, left of frame" },
        }),
        store.newShot({
          title: "Contraplano", size: "PM", description: "El tren desde el otro lado.", action: "The train stands at frame-right.",
          camera: "Locked-off camera, medium shot", lens: "50mm", duration: 5,
          assetIds: [place.id], view: "reverse", propStates: {},
        }),
      );
    });

    const audit = await auditProject(project.id);
    const side = audit.items.find((item) => item.id === "prompt-warn-side-contradiction");
    assert.equal(side?.fix?.type, "fix-side-labels");
    assert.equal(side?.target?.section, "storyboard");
    const reverseGeo = audit.items.find((item) => item.id === "prompt-warn-reverse-geography");
    assert.equal(reverseGeo?.fix?.type, "add-reverse-geography");
    assert.equal(reverseGeo?.target?.section, "guion");
    for (const asset of [suitcase, letter, clock]) {
      const todo = audit.items.find((item) => item.id === `todo-scale-${asset.id}`);
      assert.equal(todo?.fix?.type, "fill-asset-scale", asset.name);
      assert.match(todo?.detail ?? "", /Medida real normal propuesta:/);
      assert.equal(todo?.target?.assetId, asset.id);
    }

    const result = await applyAuditFixes(project.id, audit.items.filter((item) => item.fix).map((item) => item.id), { useLLM: false, cascade: true });
    assert.ok(result.applied.some((item) => item.label.includes("lados")));
    const saved = (await store.getProject(project.id))!;
    assert.match(saved.shots[0].action, /locomotive stands at frame-left/);
    assert.match(saved.bible.geography, /Reverse view: train, track frame-right; wall, column frame-left\./);
    const savedLib = await store.getLibrary();
    assert.match(savedLib.assets.find((asset) => asset.id === suitcase.id)!.scale ?? "", /65 cm wide/);
    assert.match(savedLib.assets.find((asset) => asset.id === letter.id)!.scale ?? "", /16 cm by 11 cm/);
    assert.match(savedLib.assets.find((asset) => asset.id === clock.id)!.scale ?? "", /90 cm across/);

    const after = await auditProject(project.id);
    assert.ok(!after.items.some((item) => item.id === "prompt-warn-side-contradiction"));
    assert.ok(!after.items.some((item) => item.id === "prompt-warn-reverse-geography"));
    for (const asset of [suitcase, letter, clock]) assert.ok(!after.items.some((item) => item.id === `todo-scale-${asset.id}`), asset.name);
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});
