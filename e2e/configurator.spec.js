import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

async function getPngDimensions(download) {
  const png = await readFile(await download.path());
  assert.equal(png.toString("ascii", 1, 4), "PNG");
  return {
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
  };
}

test("desktop capture controls remain clickable in and out of fullscreen", async ({ page }) => {
  // Exercise native fullscreen and hit testing without rendering the 3D model.
  await page.route("**/porsche-configurator/", route => route.fulfill({
    contentType: "text/html",
    body: `<div id="app"></div><script type="module">
      import { createUI } from "./src/ui.js";
      import { createStillExportController } from "./src/still_export.js";
      createUI().ready(true);
      createStillExportController({ viewer: document.querySelector("#viewer") });
    </script>`,
  }));
  await page.goto("/porsche-configurator/");
  const fullscreen = page.locator("#viewer-fullscreen");
  const camera = page.getByRole("button", { name: "High quality render" });
  const capture = page.getByRole("button", { name: "Capture", exact: true });
  await fullscreen.click();
  await expect(page.locator("#viewer:fullscreen")).toHaveCount(1);
  await camera.click();
  await capture.click({ trial: true, timeout: 5000 });
  await fullscreen.click();
  await expect(page.locator("#viewer:fullscreen")).toHaveCount(0);
  await capture.click({ trial: true });
  await camera.click();
  await expect(capture).toBeHidden();
});

test("paint and camera selection export matching standard and transparent PNGs", async ({ page }) => {
  await page.goto("/porsche-configurator/");
  const chalkSwatch = page.locator('.swatch[aria-label="Chalk"]');
  await expect(chalkSwatch).toBeEnabled({ timeout: 180_000 });
  await chalkSwatch.click();
  await expect(page.locator("#paint-label")).toHaveText("Chalk");
  await page.getByRole("button", { name: "Side view" }).click();

  const canvas = page.locator("#viewer canvas").first();
  const originalSize = await canvas.evaluate(({ width, height }) => ({ width, height }));
  const viewerSize = await page.locator("#viewer").evaluate(({ clientWidth, clientHeight }) => ({
    width: clientWidth,
    height: clientHeight,
  }));
  await page.evaluate(() => {
    window.__stillExportBlobs = [];
    const createObjectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      if (blob instanceof Blob && blob.type === "image/png") {
        window.__stillExportBlobs.push(blob);
      }
      return createObjectURL(blob);
    };
  });
  await page.locator("#viewer-render-image").click();
  await page.getByLabel("Output resolution").selectOption("1920");
  const captureButton = page.getByRole("button", { name: "Capture" });

  const standardDownloadPromise = page.waitForEvent("download");
  await captureButton.click();
  const standardDownload = await standardDownloadPromise;
  const transparentDownloadPromise = page.waitForEvent("download");
  const transparentDownload = await transparentDownloadPromise;
  expect(standardDownload.suggestedFilename()).toBe("Chalk-Side.png");
  expect(transparentDownload.suggestedFilename()).toBe("Chalk-Side-Transparent.png");
  await expect(page.locator("#still-status"))
    .toContainText("Saved", { timeout: 180_000 });

  const expectedHeight = Math.round(1920 / (viewerSize.width / viewerSize.height));
  assert.deepEqual(await getPngDimensions(standardDownload), {
    width: 1920,
    height: expectedHeight,
  });
  assert.deepEqual(await getPngDimensions(transparentDownload), {
    width: 1920,
    height: expectedHeight,
  });
  const alphaCoverage = await page.evaluate(async () => {
    const blob = window.__stillExportBlobs[1];
    if (!blob) throw new Error("Transparent PNG blob was not captured.");
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Unable to inspect transparent PNG.");
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let transparent = 0;
      let opaque = 0;
      for (let index = 3; index < pixels.length; index += 4) {
        if (pixels[index] === 0) transparent += 1;
        if (pixels[index] === 255) opaque += 1;
      }
      return { width: bitmap.width, height: bitmap.height, transparent, opaque };
    } finally {
      bitmap.close();
    }
  });
  expect(alphaCoverage).toEqual(expect.objectContaining({
    width: 1920,
    height: expectedHeight,
  }));
  expect(alphaCoverage.transparent).toBeGreaterThan(0);
  expect(alphaCoverage.opaque).toBeGreaterThan(0);
  await expect.poll(() => canvas.evaluate(({ width, height }) => ({ width, height })))
    .toEqual(originalSize);
  await expect(page.getByRole("button", { name: "Side view" })).toHaveAttribute("aria-pressed", "true");
});
