import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";

function scriptPdf(text: string): Buffer {
  const stream = "BT /F1 14 Tf 40 700 Td (" + text + ") Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += (i + 1) + " 0 obj\n" + object + "\nendobj\n";
    return offset.toString().padStart(10, "0") + " 00000 n \n";
  });
  const table = pdf.length;
  pdf += "xref\n0 6\n0000000000 65535 f \n" + offsets.join("") + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + table + "\n%%EOF\n";
  return Buffer.from(pdf);
}

test("intake reads PDF, Word and Markdown and preserves originals even for unreadable files", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-documents-"));
  process.env.RIUI_DATA_DIR = dir;
  const { createProject, getProject, saveUpload } = await import("@/lib/store/store");
  const { readDocument } = await import("@/lib/intake/documents");
  const { runIntake } = await import("@/lib/intake/intake");
  try {
    const pdf = await saveUpload(scriptPdf("Primer plano de las manos enguantadas"), "anden.pdf", "application/pdf");
    const word = await saveUpload(Buffer.from(zipSync({
      "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      "word/document.xml": strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>El abrigo es granate.</w:t></w:r></w:p><w:p><w:r><w:t>La cámara permanece fija.</w:t></w:r></w:p></w:body></w:document>'),
    })), "vestuario.docx");
    const notes = await saveUpload(Buffer.from("# Luz\nAmanecer frío con vapor."), "luz.md", "text/markdown");
    const packed = await saveUpload(Buffer.from([0, 1, 2, 255]), "archivo.desconocido");
    assert.match((await readDocument(pdf, "anden.pdf", 0)).text, /Primer plano de las manos enguantadas/);
    assert.match((await readDocument(word)).text, /El abrigo es granate\.[\s\S]*La cámara permanece fija\./);
    assert.match((await readDocument(notes)).text, /Amanecer frío con vapor/);
    assert((await readDocument(packed)).warning);

    const project = await createProject({ name: "Prueba de ingesta" });
    const files = [pdf, word, notes, packed].map((media) => ({ mediaId: media.id, name: media.originalName! }));
    await runIntake(project.id, { notes: "", docs: [], files, organize: false });
    const report = await runIntake(project.id, { notes: "", docs: [], files, organize: false });
    const saved = await getProject(project.id);
    assert.equal(saved?.resources.length, files.length);
    assert(saved?.resources.every((item) => item.type === "document"));
    assert.equal(report.documents?.length, files.length);
    assert.equal(saved?.script, "");
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});

test("intake asks for continuity states and keeps them in the shot plan", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-intake-continuity-"));
  const previousDir = process.env.RIUI_DATA_DIR;
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.RIUI_DATA_DIR = dir;
  process.env.OPENAI_API_KEY = "test-key";
  try {
    let requestBody: Record<string, unknown> | undefined;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({ choices: [{ message: { tool_calls: [{ id: "organize-1", type: "function", function: { name: "organize", arguments: JSON.stringify({
        summary: "Two connected shots.", assets: [{ kind: "character", name: "Elena", slug: "elena", files: [] }, { kind: "prop", name: "Maleta", slug: "maleta", files: [] }], resources: [],
        shots: [{ title: "Arrival", size: "PM", description: "Elena steps off the train.", action: "She sets the suitcase down and walks toward the platform clock.", duration: 5, assets: ["elena", "maleta"], propStates: { elena: "at the open carriage door, body facing west, eyes on the platform clock", maleta: "in Elena's right hand at the open carriage door" }, endStates: { elena: "walking west toward the platform clock", maleta: "standing beside the open carriage door" } }],
      }) } }] } }] });
    }) as typeof fetch;
    const { planFromText } = await import("@/lib/intake/intake");
    const result = await planFromText({ text: "A woman leaves a train and walks toward the clock.", docName: "scene.txt", provider: "openai" });
    assert.equal(result.llmUsed, true);
    assert.equal(result.plan?.shots[0]?.propStates.elena, "at the open carriage door, body facing west, eyes on the platform clock");
    assert.equal(result.plan?.shots[0]?.endStates.maleta, "standing beside the open carriage door");
    assert.match(String((requestBody?.messages as { role: string; content: string }[] | undefined)?.[0]?.content), /Continuity is required for EVERY shot/);
    assert.match(String((requestBody?.messages as { role: string; content: string }[] | undefined)?.[0]?.content), /Read the whole script in both directions/);
    assert.match(String((requestBody?.messages as { role: string; content: string }[] | undefined)?.[0]?.content), /do not assign one/);
    assert.match(String((requestBody?.messages as { role: string; content: string }[] | undefined)?.[0]?.content), /riui-continuity-planning/);
    assert.match(String((requestBody?.messages as { role: string; content: string }[] | undefined)?.[0]?.content), /riui-spatial-continuity/);
    const tools = requestBody?.tools as { function: { parameters: { properties: { shots: { items: { properties: Record<string, unknown> } } } } } }[];
    assert.ok(tools[0]?.function.parameters.properties.shots.items.properties.propStates);
    assert.ok(tools[0]?.function.parameters.properties.shots.items.properties.endStates);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey;
    if (previousDir === undefined) delete process.env.RIUI_DATA_DIR; else process.env.RIUI_DATA_DIR = previousDir;
    await rm(dir, { recursive: true, force: true });
  }
});

test("intake keeps later revelations and forward changes in the saved timeline", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-intake-timeline-"));
  const previousKey = process.env.OPENAI_API_KEY;
  process.env.RIUI_DATA_DIR = dir;
  process.env.OPENAI_API_KEY = "test-key";
  t.after(async () => {
    delete process.env.RIUI_DATA_DIR;
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previousKey;
    await rm(dir, { recursive: true, force: true });
  });
  const script = "1. A woman waits beside a broken clock, then walks to the stone bench in the second cut of the same clip. 2. She raises the letter she is holding. 3. She puts it into her bag. 4. Her gloved hands close the bag.";
  const shots = ["Wait", "Reveal", "Stow", "Close"].map((title, index) => ({
    title, size: "PM", description: "", action: "", duration: 5,
    assets: index === 3 ? ["woman", "clock"] : ["woman", "clock", "letter"],
    propStates: { woman: "Gloved hands" },
    cuts: index === 0 ? [
      { size: "PM", camera: "Static.", action: "She waits.", duration: 3 },
      { size: "PM", camera: "Static.", action: "She walks away from the clock.", duration: 3 },
    ] : undefined,
    stateEvents: index === 0 ? [
      { entityId: "letter", field: "holder", beat: "before", next: "woman", evidence: "Inferred from shot 2: the letter she is holding" },
      { entityId: "clock", field: "condition", beat: "before", next: "broken", evidence: "Shot 1: a broken clock" },
      { entityId: "clock", field: "placement", beat: "before", next: "Mounted flush over the doorway, covering its lintel.", evidence: "Inferred from shot 1" },
      { entityId: "letter", field: "placement", beat: "before", next: null, evidence: "Handheld in shot 2" },
      { entityId: "woman", field: "placement", beat: "before", next: "X=0 m next to the clock", evidence: "Shot 1: waits beside the clock" },
      { entityId: "woman", cut: 2, field: "placement", beat: "after", next: "X=4 m beside the stone bench", expected: "X=0 m next to the clock", evidence: "Second cut ends at the stone bench" },
    ] : index === 2 ? [
      { entityId: "letter", field: "holder", beat: "during", expected: "woman", next: null, evidence: "Shot 3: puts it into her bag" },
    ] : [],
  }));
  const payload = {
    assets: [
      { kind: "character", name: "Woman", slug: "woman", locks: ["Gloves of unspecified colour"] },
      { kind: "prop", name: "Letter", slug: "letter" },
      { kind: "prop", name: "Clock", slug: "clock" },
    ],
    shots,
  };
  let system = "";
  let source = "";
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    system = body.messages[0].content;
    source = body.messages[1].content;
    return Response.json({ choices: [{ message: { tool_calls: [{
      id: "organize-timeline", type: "function", function: { name: "organize", arguments: JSON.stringify(payload) },
    }] } }] });
  });
  const { runIntake } = await import("@/lib/intake/intake");
  const { createProject, getProject, getLibrary, updateProject } = await import("@/lib/store/store");
  const { continuityAt } = await import("@/lib/domain/continuity");
  const project = await createProject({ name: "Timeline" });
  await runIntake(project.id, { notes: script, docs: [], files: [], provider: "openai" });
  assert.ok(source.includes(script));
  assert.match(system, /Read forward[\s\S]*Read backward[\s\S]*Replay forward/);
  assert.match(system, /riui-continuity-planning/);
  assert.match(system, /Criterios de dirección del muestreo de prompts:[\s\S]*coloca los cortes entre frases/);
  const saved = (await getProject(project.id))!;
  const { assets } = await getLibrary();
  const assetMap = Object.fromEntries(assets.map((asset) => [asset.id, asset]));
  const id = (slug: string) => assets.find((asset) => asset.slug === slug)!.id;
  const snapshots = saved.shots.map((shot) => continuityAt(saved, shot, assetMap));
  assert.equal(snapshots.length, 4);
  assert.equal(snapshots[0].before[id("letter")].holder, id("woman"));
  assert.equal(snapshots[1].before[id("letter")].holder, id("woman"));
  assert.equal(snapshots[2].after[id("letter")].holder, null);
  assert.equal(snapshots[3].before[id("letter")].holder, null);
  assert.equal(snapshots[3].before[id("clock")].condition, "broken");
  assert.match(system, /placement stateEvent/);
  assert.equal(snapshots[3].before[id("clock")].placement, "Mounted flush over the doorway, covering its lintel.");
  assert.equal(snapshots[0].before[id("letter")].placement, null);
  assert.ok(snapshots.every((snapshot) => snapshot.conflicts.length === 0));
  assert.ok(saved.shots[0].assetIds.includes(id("letter")));
  assert.ok(assetMap[id("woman")].locks.includes("Gloves of unspecified colour"));
  assert.match(saved.shots[0].stateEvents![0].evidence, /shot 2/);

  const { runTool } = await import("@/lib/assistant/assistant");
  const directions = await runTool(project.id, "read_prompt_guide", { chapter: 9 });
  assert.match(String(directions.result), /## 9\. Audio y diálogo/);
  const guide = await runTool(project.id, "read_prompt_guide", { chapter: "all" });
  assert.match(String(guide.result), /## 0\.[\s\S]*## 11\./);
  const { prepareToolAction, applyAction } = await import("@/lib/assistant/actions");
  const { auditProject } = await import("@/lib/intake/complete-project");
  const compile = async () => (await runTool(project.id, "compile_prompt", {
    shotId: saved.shots[1].id, kind: "video", model: "bytedance/seedance-2-6",
  })).result as { prompt: string; continuity: { opening: Record<string, { placement?: string }> } };
  assert.match((await compile()).prompt, /X=4 m beside the stone bench/);
  const first = (await runTool(project.id, "compile_prompt", {
    shotId: saved.shots[0].id, kind: "video", model: "bytedance/seedance-2-6",
  })).result as { prompt: string };
  assert.match(first.prompt, /SHOT 2[^\n]*By the end[^\n]*X=4 m beside the stone bench/);
  assert.doesNotMatch(first.prompt, /SHOT 1[^\n]*X=4 m beside the stone bench/);
  const cutId = `cut-position-${saved.shots[1].id}`;
  const hasJump = async () => (await auditProject(project.id)).items.some(item => item.id === cutId);
  assert.equal(await hasJump(), false);
  const revise = async (position: string) => {
    const action = await prepareToolAction(project.id, "update_shot", {
      id: saved.shots[1].id,
      stateEvents: [{ entityId: id("woman"), field: "placement", beat: "before", next: position, evidence: "Blocking revision" }],
    });
    assert.equal((await applyAction(project.id, action.id)).status, "verified");
  };
  await revise("X=8 m near the far gate");
  assert.equal((await compile()).continuity.opening[id("woman")].placement, "X=8 m near the far gate");
  assert.equal(await hasJump(), true);
  await revise("X=4 m beside the stone bench");
  assert.match((await compile()).prompt, /X=4 m beside the stone bench/);
  assert.equal(await hasJump(), false);
  const shotId = saved.shots[1].id;
  await updateProject(project.id, p => {
    const shot = p.shots.find(s => s.id === shotId)!;
    shot.lightState = "Unregistered light";
    shot.cuts = [
      { size: "PM", camera: "Static.", action: "She lifts the letter.", duration: 1 },
      { size: "PP", camera: "Static.", action: "She reads it.", duration: 8 },
    ];
    shot.stateEvents?.push({ entityId: id("woman"), cut: 3, field: "placement", beat: "after", next: "X=8 m near the far gate", evidence: "An invalid edit" });
  });
  const audited = await auditProject(project.id);
  assert.ok(audited.items.some(item => item.id === `prompt-warn-${shotId}-multishot-density`));
  assert.ok(audited.items.some(item => item.id === `prompt-warn-${shotId}-unknown-light-state`));
  assert.ok(audited.items.some(item => item.id === `cont-${shotId}-${id("woman")}-placement-3` && item.title.includes("toma 3")));
});
