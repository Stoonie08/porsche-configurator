import assert from "node:assert/strict";
import test from "node:test";
import { calculateStillRenderDimensions } from "../src/still_export.js";

const maxTextureSize = 16384;

test("1080p and 4K retain 2x supersampling at a landscape aspect", () => {
  const capture1080 = calculateStillRenderDimensions({
    viewerWidth: 600,
    viewerHeight: 300,
    longEdge: 1920,
    maxTextureSize,
  });
  assert.deepEqual(capture1080, {
    outputWidth: 1920,
    outputHeight: 960,
    renderWidth: 3840,
    renderHeight: 1920,
    factor: 2,
  });
  const capture1080Portrait = calculateStillRenderDimensions({
    viewerWidth: 300,
    viewerHeight: 600,
    longEdge: 1920,
    maxTextureSize,
  });
  assert.deepEqual(capture1080Portrait, {
    outputWidth: 960,
    outputHeight: 1920,
    renderWidth: 1920,
    renderHeight: 3840,
    factor: 2,
  });

  const capture4k = calculateStillRenderDimensions({
    viewerWidth: 600,
    viewerHeight: 300,
    longEdge: 3840,
    maxTextureSize,
  });
  assert.deepEqual(capture4k, {
    outputWidth: 3840,
    outputHeight: 1920,
    renderWidth: 7680,
    renderHeight: 3840,
    factor: 2,
  });
  const capture4kPortrait = calculateStillRenderDimensions({
    viewerWidth: 300,
    viewerHeight: 600,
    longEdge: 3840,
    maxTextureSize,
  });
  assert.deepEqual(capture4kPortrait, {
    outputWidth: 1920,
    outputHeight: 3840,
    renderWidth: 3840,
    renderHeight: 7680,
    factor: 2,
  });
});

test("8K uses native sampling for landscape and portrait views", () => {
  const landscape = calculateStillRenderDimensions({
    viewerWidth: 600,
    viewerHeight: 300,
    longEdge: 7680,
    maxTextureSize: 8192,
  });
  assert.deepEqual(landscape, {
    outputWidth: 7680,
    outputHeight: 3840,
    renderWidth: 7680,
    renderHeight: 3840,
    factor: 1,
  });

  const portrait = calculateStillRenderDimensions({
    viewerWidth: 300,
    viewerHeight: 600,
    longEdge: 7680,
    maxTextureSize: 8192,
  });
  assert.deepEqual(portrait, {
    outputWidth: 3840,
    outputHeight: 7680,
    renderWidth: 3840,
    renderHeight: 7680,
    factor: 1,
  });
});

test("rejects dimensions that exceed the GPU texture limit", () => {
  assert.throws(
    () => calculateStillRenderDimensions({
      viewerWidth: 600,
      viewerHeight: 300,
      longEdge: 7680,
      maxTextureSize: 4096,
    }),
    /GPU texture limit is 4096px/,
  );
});

test("rejects dimensions that exceed the safe pixel budget", () => {
  assert.throws(
    () => calculateStillRenderDimensions({
      viewerWidth: 1,
      viewerHeight: 1,
      longEdge: 7680,
      maxTextureSize,
    }),
    /too large for safe browser capture/,
  );
});
