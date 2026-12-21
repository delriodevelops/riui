import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const SAMPLE = `EL ANDÉN · muestra de ingesta 1
EL ANDÉN
Secuencia ORIGINAL de muestra · 1 secuencia · 5 planos
LOOK / ESTILO VISUAL
Drama íntimo y atmosférico. Una estación de tren al amanecer, entre niebla y vapor.
Tono sobrio y cinematográfico, luz muy motivada, materiales mate.
ELEMENTOS FIJOS (consistencia)
REPARTO · ELENA: Mujer de unos 30 años, pelo recogido, mirada serena y triste.
Viste un ABRIGO largo GRANATE. Se despide en el andén.
REPARTO · TOMÁS: Hombre de unos 35 años, pelo corto. Viste un ABRIGO GRIS oscuro.
Es quien se marcha en el tren.
ATREZZO · LA MALETA: Una maleta de cuero MARRÓN gastado, con hebillas, a los pies
de Elena.
ATREZZO · LA CARTA: Un sobre de papel cerrado, color crema.
ATREZZO · EL RELOJ: Un gran reloj redondo de estación colgado del techo del andén.
ATREZZO · EL TREN: Una locomotora de vapor oscura con sus vagones, detenida junto
al andén.
LOCALIZACIÓN · ANDÉN: El andén de una estación de tren antigua, con columnas de
hierro y una marquesina; niebla y vapor al amanecer.
NOTAS DE PRODUCCIÓN
— Colores fijados: Elena abrigo GRANATE, Tomás abrigo GRIS, maleta MARRÓN. Sin texto legible.
— Un sujeto claro por plano; los dos personajes no aparecen en contacto. Materiales mate.
SEC. 1 — EXT. ANDÉN DE LA ESTACIÓN - AMANECER
La despedida.
1. GRAN PLANO GENERAL
El andén de una estación de tren antigua al amanecer, con columnas de hierro y una
marquesina. Junto al andén, una locomotora de vapor oscura (el TREN) soltando vapor.
ELENA, una mujer con un ABRIGO largo GRANATE, está sola de pie con una MALETA a sus pies.
CÁM.: fija, muy amplio
LUZ: amanecer frío, vapor retroiluminado
2. PLANO MEDIO
ELENA, con su ABRIGO GRANATE, sostiene contra el pecho un SOBRE de papel crema
cerrado (la CARTA) y mira a lo largo del andén.
CÁM.: fija, plano medio
LUZ: amanecer suave sobre su cara
3. PLANO MEDIO
Más adelante en el andén, TOMÁS, un hombre con un ABRIGO GRIS oscuro, se gira para
mirar atrás hacia ella.
CÁM.: fija, plano medio
LUZ: amanecer frío, vapor al fondo
4. INSERTO
Primer plano de las manos enguantadas de ELENA guardando la CARTA de papel crema en
el bolsillo lateral de la MALETA de cuero MARRÓN.
CÁM.: cenital corto, detalle
LUZ: amanecer lateral
5. GRAN PLANO GENERAL
El TREN de vapor se aleja entre una nube de vapor; ELENA queda sola en el andén,
bajo un gran RELOJ redondo de estación.
CÁM.: fija, muy amplio
LUZ: amanecer + vapor, contraluz`;

test("complete mode builds the whole project from a structured document without an LLM", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-complete-"));
  process.env.RIUI_DATA_DIR = dir;
  try {
    const { createProject, getProject, saveUpload } = await import("@/lib/store/store");
    const { runIntake } = await import("@/lib/intake/intake");
    const doc = await saveUpload(Buffer.from(SAMPLE), "guion-anden.md", "text/markdown");
    const project = await createProject({ name: "Desde PDF" });
    const report = await runIntake(project.id, {
      notes: "",
      files: [{ mediaId: doc.id, name: "guion-anden.md" }],
      docs: [],
      organize: false,
      complete: true,
    });
    assert.equal(report.documents?.length, 1);
    assert.equal(report.documents?.[0]?.warning, undefined);
    const saved = (await getProject(project.id))!;
    assert.match(saved.script, /REPARTO · ELENA/);
    assert.match(saved.script, /5\. GRAN PLANO GENERAL/);
    assert.equal(saved.resources.length, 1);
    assert.equal(saved.resources[0].type, "document");

    const assets = saved.assetIds.length;
    assert.equal(assets, 7);
    const library = (await import("@/lib/store/store")).getLibrary;
    const lib = await library();
    const bySlug = Object.fromEntries(lib.assets.filter((asset) => saved.assetIds.includes(asset.id)).map((asset) => [asset.slug, asset]));
    assert.equal(bySlug.elena.kind, "character");
    assert.equal(bySlug.tomas.kind, "character");
    assert.equal(bySlug.anden.kind, "location");
    assert.deepEqual(["maleta", "carta", "reloj", "tren"].map((slug) => bySlug[slug]?.kind), ["prop", "prop", "prop", "prop"]);
    assert.match(bySlug.tomas.description, /ABRIGO GRIS oscuro/);
    assert.equal(bySlug.elena.handle, "the woman in the garnet coat");
    assert.equal(bySlug.maleta.handle, "the suitcase");

    assert.equal(saved.shots.length, 5);
    const links = saved.shots.map((shot) => shot.assetIds.map((id) => lib.assets.find((asset) => asset.id === id)?.slug).sort());
    assert.deepEqual(links[0], ["anden", "elena", "maleta", "tren"]);
    assert.deepEqual(links[1], ["anden", "carta", "elena"]);
    assert.deepEqual(links[2], ["anden", "tomas"]);
    assert.deepEqual(links[3], ["anden", "carta", "elena", "maleta"]);
    assert.deepEqual(links[4], ["anden", "elena", "reloj", "tren"]);
    assert.equal(saved.shots[0].size, "GPG");
    assert.equal(saved.shots[3].size, "INSERTO");
    assert.match(saved.shots[0].camera, /Locked-off camera/);
    assert.match(saved.bible.look, /Drama íntimo/);
    assert.ok(saved.bible.rules.length > 0);
    assert.match(report.summary, /7 assets|5 planos|Proyecto completo/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
    delete process.env.RIUI_DATA_DIR;
  }
});
