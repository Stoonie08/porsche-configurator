import { expect, test } from "@playwright/test";

test("a failed PNG encode restores the viewer and allows a retry", async ({ page }) => {
  test.setTimeout(300_000);
  // Software WebGL on CI can take over 15 seconds to render a capture.
  const captureTimeout = 120_000;

  await page.goto("/porsche-configurator/");
  await expect(page.locator('.swatch[aria-label="Chalk"]')).toBeEnabled({ timeout: 180_000 });

  const canvas = page.locator("#viewer canvas").first();
  const originalSize = await canvas.evaluate(({ width, height }) => ({ width, height }));
  await page.evaluate(() => {
    const originalToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      HTMLCanvasElement.prototype.toBlob = originalToBlob;
      callback(null);
    };
  });

  await page.locator("#viewer-render-image").click();
  await page.getByLabel("Output resolution").selectOption("1920");
  await page.locator("#still-masked").uncheck();
  const captureButton = page.getByRole("button", { name: "Capture" });
  await captureButton.click();

  const status = page.locator("#still-status");
  await expect(status).toContainText("Export failed: PNG encoding failed.", { timeout: captureTimeout });
  await expect(captureButton).toBeEnabled();
  await expect.poll(() => canvas.evaluate(({ width, height }) => ({ width, height })))
    .toEqual(originalSize);

  const retryDownload = page.waitForEvent("download", { timeout: captureTimeout });
  await captureButton.click();
  const download = await retryDownload;
  expect(download.suggestedFilename()).toMatch(/-Overview\.png$/);
  await expect(status).toContainText(/Saved \d+ × \d+ PNG/);
  await expect.poll(() => canvas.evaluate(({ width, height }) => ({ width, height })))
    .toEqual(originalSize);
});
