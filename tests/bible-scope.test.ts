import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildContext, compileLocationPlate, compileShotImage, compileShotSetImage, compileShotVideo } from "@/lib/prompting";
import { parseStructuredDocument } from "@/lib/intake/screenplay";
import { anden, ASSETS, project, shot } from "./fixtures.ts";

const POLLUTED_LOOK = [
  "Photoreal intimate drama, matte materials.",
  "CAST · the woman in the garnet coat: A woman in a garnet coat. She says goodbye on the platform.",
  "CAST · the man in the grey overcoat: A man of about 35. He wears a heavy grey coat.",
  "PROPS · the suitcase: A brown suitcase with straps.",
  "PROPS · the envelope: A closed cream envelope.",
].join(" ");

const POLLUTED_RULES = [
  "ORIGINAL, neutral material, intended only as a sample to test ingestion.",
  "The sheets above are the expected truth: the extractor should detect 2 characters.",
  "Fixed colours: the woman in the garnet coat GARNET, the man in the grey overcoat GREY, the envelope CREAM.",
  "Matte materials and motivated light.",
  "Exactly one suitcase exists.",
];

test("empty location plate and empty set never name the cast or props, even with a polluted bible", () => {
  const p = project();
  p.bible.look = POLLUTED_LOOK;
  p.bible.rules = [...POLLUTED_RULES];

  const plate = compileLocationPlate(anden, p.bible, "master");
  assert.match(plate, /Photoreal intimate drama/);
  assert.doesNotMatch(plate, /garnet|overcoat|envelope|suitcase|CAST ·|PROPS ·|ingestion/i);

  const set = compileShotSetImage(buildContext(p, ASSETS, shot()));
  assert.match(set.prompt, /THE SET IS EMPTY/);
  assert.doesNotMatch(set.prompt, /garnet|overcoat|envelope|suitcase|CAST ·|PROPS ·|ingestion|extractor/i);
});

test("shot prompts draw bible look and rules only for assets present in that shot", () => {
  const p = project();
  p.bible.look = POLLUTED_LOOK;
  p.bible.rules = [...POLLUTED_RULES];
  const s = shot();
  const ctx = buildContext(p, ASSETS, s);
  const kf = compileShotImage(ctx);
  assert.match(kf.prompt, /the woman in the garnet coat/);
  assert.match(kf.prompt, /brown leather suitcase/);
  assert.doesNotMatch(kf.prompt, /envelope|He wears a heavy grey coat|CAST ·|PROPS ·|ingestion|extractor/i);
  // The absent character only appears in the explicit "is not visible" line.
  assert.equal(kf.prompt.match(/the man in the grey overcoat/gi)?.length, 1);
  assert.match(kf.prompt, /the man in the grey overcoat is not visible in this shot/i);

  for (const model of ["bytedance/seedance-2-5", "alibaba/happywan", "sand-ai/magi-2", "kling/kling-4"]) {
    const video = compileShotVideo(ctx, model);
    assert.doesNotMatch(video.prompt, /envelope|He wears a heavy grey coat|CAST ·|PROPS ·|sample to test ingestion|extractor should/i, model);
  }
});

test("empty place plates and sets drop locomotive, steam and story-train wording", () => {
  const p = project();
  p.bible.look = "A train station at dawn, amid steam from the visible locomotive.";
  p.bible.light = "Cold dawn, backlit steam.";
  p.bible.geography = "The platform; steam from the visible locomotive at dawn. Keep screen direction.";
  const polluted = {
    ...anden,
    description: "An old station platform with iron columns; steam from the visible locomotive at dawn. A black steam locomotive waits by the platform.",
  };
  const assets = ASSETS.map((asset) => (asset.id === polluted.id ? polluted : asset));

  const plate = compileLocationPlate(polluted, p.bible, "master");
  assert.match(plate, /An old station platform with iron columns at dawn/);
  assert.match(plate, /THE PLATE IS EMPTY[^\n]*zero people[^\n]*no animals, trains, locomotives/);
  assert.doesNotMatch(plate, /steam|visible locomotive|black steam locomotive|backlit/i);

  const set = compileShotSetImage(buildContext(p, assets, shot()));
  assert.match(set.prompt, /THE SET IS EMPTY: no people, no animals, no trains, no locomotives/);
  assert.doesNotMatch(set.prompt, /steam|visible locomotive|black steam locomotive|backlit/i);
  // Without an attached plate the set is built from the location description, which is sanitized too.
  const bare = assets.map((asset) => (asset.id === polluted.id ? { ...polluted, refs: [] } : asset));
  const setFromText = compileShotSetImage(buildContext(p, bare, shot()));
  assert.match(setFromText.prompt, /An old station platform with iron columns at dawn/);
  assert.doesNotMatch(setFromText.prompt, /steam|visible locomotive|black steam locomotive|backlit/i);
});

test("a location without any plate warns before generating its keyframe", () => {
  const bare = { ...anden, refs: [] };
  const assets = ASSETS.map((asset) => (asset.id === bare.id ? bare : asset));
  const c = compileShotImage(buildContext(project(), assets, shot()));
  const issue = c.issues.find((entry) => entry.rule === "location-without-plate");
  assert.ok(issue, "missing plate warning is shown");
  assert.match(issue.message, /plancha/i);
  assert.equal(c.issues.filter((entry) => entry.rule === "asset-has-ref" && entry.message.includes("Andén")).length, 0, "no duplicate asset-has-ref warning for the same location");
});

test("structured screenplay import keeps the roster out of the look and ingestion notes out of rules", () => {
  const sample = `EL ANDÉN
LOOK / ESTILO VISUAL
Drama íntimo al amanecer, materiales mate.
ELEMENTOS FIJOS (consistencia)
REPARTO · ELENA: Mujer de unos 30 años, abrigo largo GRANATE.
REPARTO · TOMÁS: Hombre de unos 35 años, ABRIGO GRIS oscuro.
ATREZZO · LA CARTA: Un sobre de papel cerrado, color crema.
LOCALIZACIÓN · ANDÉN: Estación antigua con columnas de hierro.
NOTAS DE PRODUCCIÓN
— Material ORIGINAL y neutro, pensado solo como muestra para probar la ingesta. Las fichas de arriba son la verdad esperada: el extractor debería detectar 2 personajes.
— Colores fijados: Elena GRANATE, Tomás GRIS. Sin texto legible.
SEC. 1 — EXT. ANDÉN - AMANECER
1. GRAN PLANO GENERAL
El andén al amanecer. ELENA está sola.
CÁM.: fija, muy amplio
LUZ: amanecer frío`;
  const parsed = parseStructuredDocument(sample, "muestra.pdf");
  assert.equal(parsed.detected, true);
  assert.match(parsed.bible.look, /Drama íntimo al amanecer/);
  assert.doesNotMatch(parsed.bible.look, /REPARTO|ATREZZO|LOCALIZACIÓN|TOMÁS|GRANATE/i);
  assert.ok(parsed.bible.rules.some((rule) => /Colores fijados/.test(rule)));
  assert.ok(!parsed.bible.rules.some((rule) => /ingesta|extractor|verdad esperada/i.test(rule)));
});

test("audit finds and fixes a polluted bible in one click", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-bible-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { auditProject, applyAuditFixes } = await import("@/lib/intake/complete-project");
    const created = await store.createProject({ name: "Biblia sucia" });
    await store.updateProject(created.id, (current) => {
      current.bible.look = POLLUTED_LOOK;
      current.bible.rules = [...POLLUTED_RULES];
    });
    const audit = await auditProject(created.id);
    const item = audit.items.find((entry) => entry.fix?.type === "clean-bible");
    assert.ok(item, "polluted bible is reported with a one-click fix");
    assert.equal(item.severity, "warning");
    const result = await applyAuditFixes(created.id, [item.id], { useLLM: false });
    assert.equal(result.applied.length, 1);
    const saved = (await store.getProject(created.id))!;
    assert.equal(saved.bible.look, "Photoreal intimate drama, matte materials.");
    assert.deepEqual(saved.bible.rules, ["Fixed colours: the woman in the garnet coat GARNET, the man in the grey overcoat GREY, the envelope CREAM.", "Matte materials and motivated light.", "Exactly one suitcase exists."]);
    const after = await auditProject(created.id);
    assert.ok(!after.items.some((entry) => entry.fix?.type === "clean-bible"));
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});
