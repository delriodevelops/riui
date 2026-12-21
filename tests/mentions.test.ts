import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext, compileShotImage, compileShotVideo } from "@/lib/prompting";
import { ensureLibrarySlugs, ensureProjectShape, findMentions, mentionAtCaret, mentionables, replaceMentions, searchMentionables, slugify, uniqueSlug } from "@/lib/domain/mentions";
import { todos } from "@/lib/domain/todo";
import type { Asset, Project, Resource } from "@/lib/domain/types";
import { ASSETS, elena, maleta, project, shot, tomas } from "./fixtures.ts";

const map = Object.fromEntries(ASSETS.map((a) => [a.id, a]));

test("face lock keeps identity in a mixed wardrobe sentence, and tied hair travels with the cast", async () => {
  const { compileFaceLock, compileSheet, compileOutfit } = await import("@/lib/prompting/castkit");
  const actor = { ...elena, description: "Woman with hair pulled back, calm and sad gaze, wearing a long garnet coat and dark gloves. Standing at the platform saying goodbye.", locks: ["hair pulled back", "long garnet coat"] };
  const face = compileFaceLock(actor);
  assert.match(face, /calm and sad gaze/);
  assert.doesNotMatch(face, /garnet|gloves|platform/);
  const s = shot();
  const ctx = buildContext(project([s]), { ...map, [actor.id]: actor }, s);
  for (const prompt of [face, compileOutfit(actor), compileSheet(actor), compileShotImage(ctx).prompt, compileShotVideo(ctx).prompt]) {
    assert.match(prompt, /hair gathered and secured/i);
  }
  assert.match(compileFaceLock({ ...actor, description: "A woman.", locks: ["pelo recogido"] }), /hair gathered and secured/i);
  assert.doesNotMatch(compileFaceLock({ ...actor, description: "A woman with her hair down.", locks: [] }), /hair gathered and secured/i);
});
const pistola: Resource = { id: "r1", slug: "pistola", name: "Pistola", mediaId: "m_gun", type: "image", note: "a black 1940s revolver with a worn wooden grip", createdAt: "" };

test("slugs: accents and spaces go, reserved video tags are never slugs, collisions get a suffix", () => {
  assert.equal(slugify("Tomás el del Andén"), "tomas-el-del-anden");
  assert.equal(slugify("image1"), "recurso");
  assert.equal(uniqueSlug("Elena", new Set(["elena", "elena-2"])), "elena-3");
});

test("mentions: found case-insensitively, never inside e-mails, reserved @image tags left alone", () => {
  assert.deepEqual(findMentions("@Elena mira a @tomas, escribe a ana@mail.com y usa @image1"), ["elena", "tomas"]);
  assert.equal(replaceMentions("con @maleta y @image2", (s) => (s === "maleta" ? "the suitcase" : null)), "con the suitcase y @image2");
  assert.deepEqual(mentionAtCaret("junto a @ele", 12), { start: 8, query: "ele" });
  assert.equal(mentionAtCaret("ana@ele", 7), null);
});

test("slug upkeep keeps existing slugs and never steals one", () => {
  const lib = { assets: [{ ...elena, slug: "" }, { ...tomas, name: "Elena", slug: "elena" }] as Asset[] };
  ensureLibrarySlugs(lib);
  assert.equal(lib.assets[1].slug, "elena", "the asset that already had the slug keeps it");
  assert.equal(lib.assets[0].slug, "elena-2");
  const p = project([shot({ slug: "" }), shot({ id: "s2", slug: "", title: "Plano nuevo" })]) as Project;
  ensureProjectShape(p);
  assert.deepEqual(p.shots.map((s) => s.slug), ["elena-espera", "plano-2"]);
});

test("autocomplete ranks slug prefix first and covers assets, shots and resources", () => {
  const p = { ...project(), resources: [pistola] };
  const all = mentionables(p, map);
  assert.deepEqual(new Set(all.map((m) => m.kind)), new Set(["character", "location", "prop", "shot", "resource"]));
  assert.equal(searchMentionables(all, "pis")[0].slug, "pistola");
  assert.equal(searchMentionables(all, "mal")[0].slug, "maleta");
});

test("a mentioned asset compiles to its visual handle, joins the shot and brings its reference", () => {
  const s = shot({ assetIds: ["a_anden"], action: "@elena waits next to @maleta under the clock." });
  const c = compileShotImage(buildContext(project([s]), ASSETS, s));
  assert.doesNotMatch(c.prompt, /@elena|@maleta|Elena/);
  assert.match(c.prompt, /the woman in the garnet coat waits next to the brown leather suitcase/);
  assert.ok(c.refs.some((r) => r.assetId === elena.id) && c.refs.some((r) => r.assetId === maleta.id));
});

test("a mentioned shot or resource attaches its image as an extra reference", () => {
  const base = shot({ id: "s0", slug: "llegada" });
  const s = shot({ id: "s2", slug: "despedida", keyframe: undefined, notes: "Same bench as @llegada. She hides @pistola in her coat." });
  const p = { ...project([base, s]), resources: [pistola] };
  const c = compileShotImage(buildContext(p, ASSETS, s));
  const extra = c.refs.filter((r) => r.role === "extra");
  assert.deepEqual(extra.map((r) => r.mediaId), ["m_kf", "m_gun"]);
  assert.match(c.prompt, /a black 1940s revolver with a worn wooden grip/);
  assert.doesNotMatch(c.prompt, /@pistola|@llegada/);
  const v = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-5");
  assert.doesNotMatch(v.prompt, /@pistola|@llegada/);
});

test("an unknown mention loses its @ and the linter warns", () => {
  const s = shot({ action: "She looks at @fantasma." });
  const c = compileShotImage(buildContext(project([s]), ASSETS, s));
  assert.doesNotMatch(c.prompt, /@fantasma/);
  assert.ok(c.issues.some((i) => i.rule === "unknown-mention"));
});

test("to-do list: face without outfit asks for the outfit, a speaker without voice asks for one", () => {
  const face: Asset = { ...tomas, refs: [{ role: "face", mediaId: "m_tface" }], tags: ["habla"] };
  const p = { ...project([shot()]), script: "INT. ANDÉN — TARDE. Elena espera…" };
  const list = todos(p, { ...map, [face.id]: face });
  const titles = list.map((t) => t.title);
  assert.ok(titles.includes("Tomás: falta el vestuario"), titles.join(" | "));
  assert.ok(titles.includes("Tomás: diseñar la voz"));
  assert.ok(!titles.some((t) => t.startsWith("Elena: falta")), "Elena has her sheet");
  const empty = todos({ ...project([]), script: "", assetIds: [] }, map);
  assert.equal(empty[0].id, "script");
});

test("the face lock keeps identity and leaves the wardrobe for the outfit", async () => {
  const { compileFaceLock, faceOnly } = await import("@/lib/prompting/castkit");
  const desc = "A woman, 165 cm, olive skin, a black bob with a fringe. A mustard-yellow raincoat, open, hood down; black jeans, white trainers. A cream instant camera hangs at her chest.";
  assert.equal(faceOnly(desc), "A woman, 165 cm, olive skin, a black bob with a fringe.");
  const face = compileFaceLock({ ...elena, description: desc });
  assert.ok(!/raincoat|instant camera|jeans/.test(face));
  assert.match(face, /plain neutral top/);
  // Nothing left without wardrobe: keep the whole description rather than nothing.
  assert.equal(faceOnly("A long grey wool coat."), "A long grey wool coat.");
});

test("the outfit dresses the attached face without redescribing it", async () => {
  const { compileOutfit } = await import("@/lib/prompting/castkit");
  const lucia = {
    ...ASSETS[0],
    description: "A woman, 165 cm, olive skin with faint freckles, dark brown eyes, a blunt black bob. A mustard-yellow raincoat over a charcoal sweater, black jeans, white trainers.",
  };
  const p = compileOutfit(lucia);
  assert.match(p, /The outfit: A mustard-yellow raincoat/);
  assert.ok(!/freckles|dark brown eyes|black bob/.test(p), p);
});
