import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const SAMPLE = `EL ANDÉN
LOOK / ESTILO VISUAL
Drama íntimo al amanecer, materiales mate.
ELEMENTOS FIJOS (consistencia)
REPARTO · ELENA: Mujer de unos 30 años, abrigo largo GRANATE.
REPARTO · TOMÁS: Hombre de unos 35 años, pelo corto, ABRIGO GRIS oscuro.
ATREZZO · LA MALETA: Una maleta de cuero MARRÓN gastado, a los pies de Elena.
ATREZZO · LA CARTA: Un sobre de papel cerrado, color crema.
ATREZZO · EL RELOJ: Un gran reloj redondo de estación colgado del techo.
ATREZZO · EL TREN: Una locomotora de vapor oscura con vagones, junto al andén.
LOCALIZACIÓN · ANDÉN: Estación antigua con columnas de hierro, niebla y vapor.
NOTAS DE PRODUCCIÓN
— Colores fijados: Elena GRANATE, Tomás GRIS, maleta MARRÓN. Sin texto legible.
SEC. 1 — EXT. ANDÉN - AMANECER
1. GRAN PLANO GENERAL
El andén al amanecer con una locomotora (el TREN). ELENA está con una MALETA a sus pies.
CÁM.: fija, muy amplio
LUZ: amanecer frío
2. PLANO MEDIO
ELENA sostiene un SOBRE crema (la CARTA) y mira el andén.
CÁM.: fija, plano medio
3. PLANO MEDIO
Más adelante, TOMÁS se gira para mirar atrás.
CÁM.: fija, plano medio
4. INSERTO
Las manos de ELENA guardan la CARTA en el bolsillo lateral de la MALETA.
CÁM.: cenital corto, detalle
5. GRAN PLANO GENERAL
El TREN se aleja; ELENA queda sola bajo el RELOJ.
CÁM.: fija, muy amplio`;

test("an existing project can be previewed, rebuilt completely from its document and audited", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-rebuild-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { previewCompleteProject, applyCompleteProject, auditProject } = await import("@/lib/intake/complete-project");
    const doc = await store.saveUpload(Buffer.from(SAMPLE), "guion.md", "text/markdown");
    const project = await store.createProject({ name: "Andén empezado" });
    await store.updateProject(project.id, (current) => {
      current.script = "Borrador viejo que no menciona a Tomás.";
      current.shots.push(store.newShot({ title: "Viejo", description: "Viejo", action: "Old action.", assetIds: [] }));
    });
    await (await import("@/lib/intake/resources")).addResource(project.id, { mediaId: doc.id, name: "Guion", file: "guion.md" });

    const emptyAudit = await auditProject(project.id);
    assert.ok(emptyAudit.items.some((item) => item.title.includes("no coincide con")));
    assert.ok(emptyAudit.items.some((item) => item.title.includes("sin assets")));

    await assert.rejects(previewCompleteProject((await store.createProject({ name: "Vacío" })).id, { useLLM: false }), /No hay PDF/);

    const preview = await previewCompleteProject(project.id, { useLLM: false });
    assert.equal(preview.source.fromDocument, true);
    assert.equal(preview.assets.create.length, 7);
    assert.equal(preview.assets.update.length, 0);
    assert.equal(preview.shots.count, 5);
    assert.equal(preview.shots.replaces, true);
    assert.equal(preview.script.replaces, true);
    assert.equal(preview.llmUsed, false);
    assert.ok(preview.warnings.some((warning) => warning.includes("guion actual")));
    assert.ok(preview.warnings.some((warning) => warning.includes("planos actuales")));

    const another = await store.createProject({ name: "Otro proyecto" });
    await assert.rejects(applyCompleteProject(another.id, { previewId: preview.previewId }), /vista previa ha caducado o el proyecto cambió/);
    const applied = await applyCompleteProject(project.id, { previewId: preview.previewId });
    await assert.rejects(applyCompleteProject(project.id, { previewId: preview.previewId }), /vista previa ha caducado o el proyecto cambió/);
    assert.equal(applied.added, 7);
    assert.equal(applied.shots, 5);
    const saved = (await store.getProject(project.id))!;
    assert.match(saved.script, /REPARTO · TOMÁS/);
    assert.equal(saved.assetIds.length, 7);
    assert.equal(saved.shots.length, 5);
    const lib = await store.getLibrary();
    const slugOf = (id: string) => lib.assets.find((asset) => asset.id === id)?.slug;
    assert.deepEqual(saved.shots[0].assetIds.map(slugOf).sort(), ["anden", "elena", "maleta", "tren"]);
    assert.deepEqual(saved.shots[2].assetIds.map(slugOf).sort(), ["anden", "tomas"]);
    assert.match(saved.bible.look, /Drama íntimo/);
    assert.ok(saved.bible.rules.length > 0);
    assert.ok(saved.lastIntake?.summary);

    const second = await previewCompleteProject(project.id, { useLLM: false });
    assert.equal(second.assets.create.length, 0);
    assert.equal(second.assets.update.length, 7);
    await store.updateProject(project.id, (current) => { current.name = "Andén revisado"; });
    await assert.rejects(applyCompleteProject(project.id, { previewId: second.previewId }), /vista previa ha caducado o el proyecto cambió/);
    assert.equal((await store.getProject(project.id))!.assetIds.length, 7);

    const audit = await auditProject(project.id);
    assert.equal(audit.checked.shots, 5);
    assert.equal(audit.checked.linkedShots, 5);
    assert.ok(audit.items.some((item) => item.pending && item.title.includes("falta la plancha")));
    assert.ok(!audit.items.some((item) => item.title === "Falta el guion"));
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});

test("selected audit findings are repaired one by one or all at once without generating media", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-audit-fix-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { auditProject, applyAuditFixes } = await import("@/lib/intake/complete-project");
    const doc = await store.saveUpload(Buffer.from(SAMPLE), "guion.md", "text/markdown");
    const project = await store.createProject({ name: "Auditoría y arreglos" });
    await store.updateProject(project.id, (current) => { current.script = "Guion viejo sin Tomás ni el PDF."; });
    await (await import("@/lib/intake/resources")).addResource(project.id, { mediaId: doc.id, name: "Guion", file: "guion.md" });

    const first = await auditProject(project.id);
    const scriptItem = first.items.find((item) => item.title.startsWith("El guion no coincide"));
    const assetItem = first.items.find((item) => item.title.includes("Falta el asset «Tomás»"));
    assert.ok(scriptItem?.fix?.type === "replace-script");
    assert.ok(assetItem?.fix?.type === "create-asset");

    // Fix just one item: only the script changes.
    const one = await applyAuditFixes(project.id, [scriptItem!.id], { useLLM: false });
    assert.equal(one.applied.length, 1);
    const afterOne = (await store.getProject(project.id))!;
    assert.match(afterOne.script, /REPARTO · TOMÁS/);
    assert.equal(afterOne.assetIds.length, 0);

    // Add a shot with a name and unlinked assets; fix all fixable items together.
    await store.updateProject(project.id, (current) => {
      current.shots.push(store.newShot({
        title: "Prueba",
        description: "Elena espera con la maleta en el andén.",
        action: "Elena waits with the maleta on the platform.",
        stillAction: "Elena looks towards @elena.",
      }));
    });
    const second = await auditProject(project.id);
    const selected = second.items.filter((item) => item.fix).map((item) => item.id);
    assert.ok(selected.length >= 8);
    const all = await applyAuditFixes(project.id, selected, { useLLM: false, cascade: true });
    assert.ok(all.applied.length > 0);
    assert.ok(all.skipped.some((entry: { reason: string }) => entry.reason.includes("generar")) === false);
    const saved = (await store.getProject(project.id))!;
    const lib = await store.getLibrary();
    assert.equal(saved.assetIds.length, 7);
    assert.match(saved.bible.look, /Drama íntimo/);
    const elena = lib.assets.find((asset) => saved.assetIds.includes(asset.id) && asset.slug === "elena")!;
    const maleta = lib.assets.find((asset) => saved.assetIds.includes(asset.id) && asset.slug === "maleta")!;
    assert.ok(saved.shots[0].assetIds.includes(elena.id));
    assert.ok(saved.shots[0].assetIds.includes(maleta.id));
    assert.doesNotMatch(saved.shots[0].action, /\bElena\b/);
    assert.match(saved.shots[0].action, new RegExp(elena.handle, "i"));
    assert.equal(saved.shots[0].stillAction, `${elena.handle} looks towards @elena.`);
    assert.match(saved.shots[0].description, /Elena/);
    assert.ok(all.applied.every(fix => !all.audit.items.some(item => item.id === fix.id)));
    const after = await auditProject(project.id);
    assert.ok(!after.items.some((item) => item.title.includes("Falta el asset")));
    assert.ok(!after.items.some((item) => item.title.includes("sin assets enlazados")));
    assert.ok(!after.items.some((item) => item.title.includes("El nombre «Elena»")));

    // Manual/generation items are reported as skipped, not silently applied.
    const refsItem = after.items.find((item) => item.pending && item.title.includes("falta la plancha"));
    assert.ok(refsItem);
    const skip = await applyAuditFixes(project.id, [refsItem!.id], { useLLM: false });
    assert.equal(skip.applied.length, 0);
    assert.equal(skip.skipped[0]?.id, refsItem!.id);
    assert.match(skip.skipped[0]!.reason, /generar|manual/);
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});

test("the grouped Spanish-prompt warning has a one-click translation fix and explains when no LLM is configured", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-translate-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { auditProject, applyAuditFixes } = await import("@/lib/intake/complete-project");
    const project = await store.createProject({ name: "Traducir" });
    await store.updateLibrary((lib) => {
      lib.assets.push(store.newAsset({
        kind: "character", name: "Elena", slug: "elena", handle: "the woman in the garnet coat",
        description: "Mujer joven con un abrigo largo granate.", refs: [],
      }));
    });
    const lib = await store.getLibrary();
    await store.updateProject(project.id, (current) => {
      current.assetIds.push(lib.assets[0].id);
      current.shots.push(store.newShot({
        title: "Espera", description: "Elena espera.", action: "She waits on the platform.",
        camera: "Locked-off camera, wide shot", assetIds: [lib.assets[0].id],
      }));
    });
    const audit = await auditProject(project.id);
    const item = audit.items.find((entry) => entry.fix?.type === "translate-content");
    assert.ok(item, "grouped Spanish warning is offered as fixable");
    assert.match(item!.title, /español/i);
    const result = await applyAuditFixes(project.id, [item!.id], { useLLM: false });
    assert.equal(result.applied.length, 0);
    assert.match(result.skipped[0]!.reason, /modelo de lenguaje/i);

    const fake = {
      id: "fake", label: "Fake", defaultModel: "fake-model", available: () => true, listModels: async () => [],
      async chat(request: { tools?: unknown[]; messages: { content: string }[] }) {
        assert.equal(request.tools?.length, 0, "translation no longer depends on tool calling");
        const payload = JSON.parse(request.messages[0].content) as { assets: { id: string }[]; shots: { id: string }[] };
        return {
          content: "```json\n" + JSON.stringify({
            assets: payload.assets.map((asset) => ({ id: asset.id, description: "A young woman in a long garnet coat.", handle: "the woman in the garnet coat", locks: [] })),
            bible: { look: "Intimate dawn drama.", light: "Cold dawn.", geography: "An old station platform." },
            shots: payload.shots.map((entry) => ({ id: entry.id, action: "She waits on the platform.", camera: "Locked-off camera, wide shot", notes: "", propStates: {}, endStates: {} })),
          }) + "\n```",
          toolCalls: [],
        };
      },
    };
    const fixed = await applyAuditFixes(project.id, [item!.id], { llm: fake as never });
    assert.equal(fixed.applied.length, 1);
    const saved = (await store.getProject(project.id))!;
    const savedAsset = (await store.getLibrary()).assets.find((asset) => asset.id === saved.assetIds[0])!;
    assert.match(savedAsset.description, /garnet coat/);
    assert.ok(!fixed.audit.items.some((entry) => entry.fix?.type === "translate-content"));
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});

test("Seedance fog errors are grouped across shots and fixed in one click without losing physical steam", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-fog-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { auditProject, applyAuditFixes } = await import("@/lib/intake/complete-project");
    const project = await store.createProject({ name: "Niebla" });
    await store.updateLibrary((lib) => {
      lib.assets.push(store.newAsset({
        kind: "location", name: "Andén", slug: "anden", handle: "the old station platform",
        description: "An old station platform at dawn, amid fog and steam from the locomotive.", refs: [],
      }));
    });
    const lib = await store.getLibrary();
    const shotBase = {
      description: "El andén al amanecer.",
      camera: "Locked-off camera, wide shot",
      assetIds: [lib.assets[0].id],
      propStates: {},
    };
    await store.updateProject(project.id, (current) => {
      current.assetIds.push(lib.assets[0].id);
      current.bible = { ...current.bible, look: "Intimate drama amid fog and steam.", light: "Cold dawn, backlit steam." };
      current.shots.push(
        store.newShot({ ...shotBase, title: "Uno", action: "The platform at dawn, amid fog and steam." }),
        store.newShot({ ...shotBase, title: "Dos", action: "The empty platform in mist." }),
      );
    });
    const audit = await auditProject(project.id);
    const fogItems = audit.items.filter((item) => item.title.includes("nada de niebla"));
    assert.equal(fogItems.length, 1, "one grouped finding instead of one per shot");
    assert.equal(fogItems[0].severity, "error");
    assert.ok(fogItems[0].title.includes("2 planos"));
    assert.equal(fogItems[0].fix?.type, "clean-prompt-fog");
    const result = await applyAuditFixes(project.id, [fogItems[0].id], { useLLM: false, cascade: true });
    assert.ok(result.applied.some((item) => item.id === fogItems[0].id), "the fog fix itself was applied");
    assert.ok(result.applied.length >= 1);
    const saved = (await store.getProject(project.id))!;
    assert.doesNotMatch(saved.bible.look, /fog|mist|haze/i);
    assert.match(saved.bible.look, /steam from the visible locomotive/i);
    assert.doesNotMatch(saved.shots[0].action, /fog/i);
    assert.doesNotMatch(saved.shots[1].action, /mist/i);
    assert.ok(!result.audit.items.some((item) => item.title.includes("nada de niebla")));
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});

test("safe audit fixes keep a missing cast position open for review", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-more-fixes-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { auditProject, applyAuditFixes } = await import("@/lib/intake/complete-project");
    const project = await store.createProject({ name: "Arreglos" });
    const elena = store.newAsset({ kind: "character", name: "Elena Fix", slug: "elena-fix", handle: "the woman in the garnet coat", description: "A woman.", refs: [] });
    const tomas = store.newAsset({ kind: "character", name: "Tomás Fix", slug: "tomas-fix", handle: "the man in the grey coat", description: "A man.", refs: [] });
    const anden = store.newAsset({ kind: "location", name: "Andén Fix", slug: "anden-fix", handle: "the old station platform", description: "A platform.", refs: [] });
    await store.updateLibrary((lib) => { lib.assets.push(elena, tomas, anden); });
    await store.updateProject(project.id, (current) => {
      current.assetIds.push(elena.id, tomas.id, anden.id);
      current.shots.push(store.newShot({
        title: "Corto", duration: 3, assetIds: [elena.id, tomas.id, anden.id],
        description: "Dos personas esperan.",
        action: "The woman in the garnet coat waits under the clock.",
        propStates: { [elena.id]: "in frame, placed as described in the action" },
        camera: "Locked-off camera, medium shot",
        notes: "Quiet dawn.",
        dialogue: [{ assetId: tomas.id, line: "Vámonos." }],
      }));
    });
    const audit = await auditProject(project.id);
    const ids = audit.items.filter((item) => item.fix).map((item) => item.id);
    assert.ok(audit.items.some((item) => item.fix?.type === "fix-duration-range"));
    assert.ok(audit.items.some((item) => item.id === "prompt-warn-cast-placed" && !item.fix));
    assert.ok(audit.items.some((item) => item.fix?.type === "add-cast-actions"));
    const result = await applyAuditFixes(project.id, ids, { useLLM: false, cascade: true });
    assert.ok(result.applied.length > 0);
    const saved = (await store.getProject(project.id))!;
    assert.equal(saved.shots[0].duration, 4);
    assert.equal(saved.shots[0].propStates[elena.id], "in frame, placed as described in the action");
    assert.equal(saved.shots[0].propStates[tomas.id], undefined);
    assert.match(saved.shots[0].action, /the man in the grey coat/);
    assert.ok(saved.shots[0].assetIds.includes(tomas.id));
    const after = await auditProject(project.id);
    assert.ok(!after.items.some((item) => item.fix?.type === "fix-duration-range"));
    assert.ok(!after.items.some((item) => item.fix?.type === "add-cast-actions"));
    assert.ok(after.items.some((item) => item.id === "prompt-warn-cast-placed" && !item.fix));
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});

test("rebuilding a project with generated shots requires explicit confirmation", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-rebuild-media-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const store = await import("@/lib/store/store");
    const { applyCompleteProject } = await import("@/lib/intake/complete-project");
    const doc = await store.saveUpload(Buffer.from(SAMPLE), "guion.md", "text/markdown");
    const project = await store.createProject({ name: "Con medios" });
    await (await import("@/lib/intake/resources")).addResource(project.id, { mediaId: doc.id, name: "Guion", file: "guion.md" });
    const image = await store.saveMedia(Buffer.from("image"), "image/png");
    await store.updateProject(project.id, (current) => {
      current.shots.push(store.newShot({
        title: "Hecho",
        keyframe: { id: "g1", kind: "image", provider: "mock", model: "m", prompt: "", refs: [], params: {}, status: "done", mediaId: image.id, createdAt: new Date().toISOString() },
      }));
    });
    await assert.rejects(applyCompleteProject(project.id, { useLLM: false }), /material generado/);
    const applied = await applyCompleteProject(project.id, { useLLM: false, replaceGenerated: true });
    assert.equal(applied.shots, 5);
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});
