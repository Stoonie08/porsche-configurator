import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
});

test("mobile users can retry when WebGL is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === "webgl2" ? null : original.call(this, type, ...args);
    };
  });
  await page.goto("/porsche-configurator/");
  await expect(page.locator(".porsche-loading-detail")).toContainText("WebGL 2");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(page.locator("#app")).toHaveJSProperty("inert", false);
});

test("mobile viewer loads and accepts touch input on a high-DPI phone", async ({ page }) => {
  await page.goto("/porsche-configurator/");
  await expect(page.locator(".porsche-loading-screen")).toHaveCount(0, { timeout: 150_000 });
  const canvas = page.locator("#viewer canvas").first();
  const ratio = await canvas.evaluate(el => el.width / el.clientWidth);
  expect(ratio).toBeCloseTo(2, 1);
  const overlay = page.locator("#performance-overlay");
  await expect(overlay).toBeHidden();
  await page.locator("#toggle-admin-tools").tap();
  await expect(overlay).toContainText("AO off");
  await expect(overlay.locator("strong")).toHaveText(/\d+ FPS/);
  await expect(overlay.locator('path[d*="v-"]').first()).toBeAttached();
  await page.getByLabel("Performance overlay").uncheck();
  await expect(overlay).toBeHidden();
  await page.getByLabel("Performance overlay").check();
  await expect(overlay).toBeVisible();
  await page.locator("#toggle-admin-tools").tap();
  await expect(overlay).toBeHidden();
  await page.locator('.swatch[aria-label="Chalk"]').tap();
  await expect(page.locator("#paint-label")).toHaveText("Chalk");
  await page.locator("#viewer-render-image").tap();
  await expect(page.getByLabel("Output resolution")).toBeVisible();
});
