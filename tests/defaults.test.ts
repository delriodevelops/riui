import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "@/lib/domain/types";
import { aspectLabel, referenceAspect } from "@/lib/domain/reference-aspects";
import { IMAGE_MODELS, VIDEO_MODELS, imageAspectOptions, imageModel, isImageAspectSupported, pixelsFor, recommendImageModel, recommendReferenceModel } from "@/lib/providers/catalog";
import { tomas } from "./fixtures";

test("task recommendations keep project defaults and respect conditioning capability", () => {
  assert(IMAGE_MODELS.some((model) => model.id === DEFAULT_SETTINGS.imageModel));
  assert.equal(DEFAULT_SETTINGS.imageModel, "bytedance/seedream-5-5");
  assert(VIDEO_MODELS.some((model) => model.id === DEFAULT_SETTINGS.videoModel));
  const style = "bytedance/seedream-5-5";
  assert.equal(recommendReferenceModel("face", style, 0).model.id, "google/nano-banana-3");
  assert.equal(recommendReferenceModel("sheet", style, 2).model.id, "google/nano-banana-3");
  assert.equal(recommendReferenceModel("sheet", style, 2).model.refsField, "image_urls");
  assert.equal(recommendReferenceModel("outfit", style, 0).model.id, style);
  assert.equal(recommendReferenceModel("outfit", style, 1).model.id, style);
  assert.equal(recommendReferenceModel("plate", style, 0).model.id, style);
  assert.equal(recommendImageModel(style, 3).model.refsField, "image_urls");
  assert.equal(recommendImageModel(style, 3, true).model.id, style);
  assert.equal(recommendReferenceModel("face", "mock/placeholder", 1).model.provider, "mock");
  assert(IMAGE_MODELS.length > 2 && VIDEO_MODELS.length > 2);
});

test("reference ratios are role-specific, selectable and applied outside the prompt", async () => {
  const { compileAssetRef } = await import("@/lib/prompting/assets");
  assert.equal(referenceAspect("face"), "3:4");
  assert.equal(referenceAspect("outfit"), "2:3");
  assert.equal(referenceAspect("sheet"), "16:9");
  assert.equal(aspectLabel("3:4"), "3:4 · vertical");
  assert.equal(compileAssetRef(tomas, "face").aspect, "3:4");
  assert.equal(compileAssetRef(tomas, "outfit").aspect, "2:3");
  assert.equal(compileAssetRef(tomas, "sheet").aspect, "16:9");
  assert.equal(compileAssetRef(tomas, "outfit", undefined, undefined, undefined, [], "9:16").aspect, "9:16");
  const nano = imageModel("google/nano-banana-3")!;
  const seedream = imageModel("bytedance/seedream-5-5")!;
  assert(imageAspectOptions(nano).includes("3:4"));
  assert(imageAspectOptions(seedream).includes("2:3"));
  assert(isImageAspectSupported(nano, "2:3"));
  assert(isImageAspectSupported(seedream, "2:3"));
  assert(!isImageAspectSupported(nano, "7:5"));
  const pixels = pixelsFor("2:3");
  assert(pixels.height > pixels.width, "2:3 is a tall vertical frame for pixel-size models");
});
