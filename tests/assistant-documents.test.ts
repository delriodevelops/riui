import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { LLMProvider } from "@/lib/llm/types";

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

test("the assistant reads a project PDF by id or @slug, filters text and searches inside it", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-assistant-doc-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const { createProject, getProject, saveUpload } = await import("@/lib/store/store");
    const { runIntake } = await import("@/lib/intake/intake");
    const { runTool } = await import("@/lib/assistant/assistant");
    const pdf = await saveUpload(scriptPdf("Primer plano de las manos enguantadas sobre la maleta"), "guion.pdf", "application/pdf");
    const project = await createProject({ name: "PDF assistant" });
    await runIntake(project.id, { notes: "", docs: [], files: [{ mediaId: pdf.id, name: "guion.pdf" }], organize: false });
    const saved = await getProject(project.id);
    const resource = saved!.resources.find((item) => item.type === "document");
    assert.ok(resource);
    assert.match(resource!.slug, /\S/);

    const full = (await runTool(project.id, "read_document", { id: resource!.id })).result as { text: string; chars: number; truncated: boolean; name: string };
    assert.equal(full.name, "guion");
    assert.match(full.text, /manos enguantadas/);
    assert.equal(full.truncated, false);

    const bySlug = (await runTool(project.id, "read_document", { id: "@" + resource!.slug })).result as { text: string };
    assert.match(bySlug.text, /manos enguantadas/);

    const query = (await runTool(project.id, "read_document", { id: "@" + resource!.slug, query: "maleta" })).result as { text: string; warning?: string };
    assert.match(query.text, /manos enguantadas/);
    assert.match(query.warning ?? "", /Búsqueda/);

    await assert.rejects(runTool(project.id, "read_document", { id: "no-existe" }), /Documento no encontrado/);
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});

test("the assistant tool loop calls read_document instead of refusing a project PDF", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-assistant-loop-doc-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const { createProject, getProject, saveUpload } = await import("@/lib/store/store");
    const { runIntake } = await import("@/lib/intake/intake");
    const { runAssistantWithTestLLM, TOOLS } = await import("@/lib/assistant/assistant");
    assert(TOOLS.some((tool) => tool.name === "read_document"));
    const pdf = await saveUpload(scriptPdf("La grabadora cambia de manos al final del anden"), "traspaso.pdf", "application/pdf");
    const project = await createProject({ name: "PDF loop" });
    await runIntake(project.id, { notes: "", docs: [], files: [{ mediaId: pdf.id, name: "traspaso.pdf" }], organize: false });
    const resource = (await getProject(project.id))!.resources.find((item) => item.type === "document")!;
    let step = 0;
    const llm: LLMProvider = {
      id: "fake", label: "Fake", defaultModel: "vision", available: () => true, listModels: async () => [],
      async chat(request) {
        step++;
        if (step === 1) {
          return { content: "", toolCalls: [{ id: "t1", name: "read_document", arguments: { id: "@" + resource.slug } }] };
        }
        const toolMessage = request.messages.find((message) => message.role === "tool");
        assert(toolMessage && toolMessage.role === "tool");
        const parsed = JSON.parse(toolMessage.content) as { text: string };
        assert.match(parsed.text, /grabadora cambia de manos/);
        return { content: "He leído el PDF: la grabadora cambia de manos al final del andén.", toolCalls: [] };
      },
    };
    const turn = await runAssistantWithTestLLM(project.id, [{ role: "user", content: "Lee el PDF del proyecto y dime qué pasa con la grabadora." }], llm);
    assert.equal(turn.toolLog[0]?.name, "read_document");
    assert.equal(turn.toolLog[0]?.ok, true);
    assert.match(turn.reply, /grabadora cambia de manos/);
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});
