import { expect, test } from "@playwright/test";

const type = "porsche-configurator:fullscreen";

async function embed(page, baseURL, origin, native, parameter = origin) {
  const url = new URL("/porsche-configurator/", baseURL);
  if (parameter) url.searchParams.set("portfolioOrigin", parameter);
  await page.route(origin + "/", route => route.fulfill({
    contentType: "text/html",
    body: `<script>
      window.messages = [];
      addEventListener("message", event => {
        if (event.data?.type === "${type}") messages.push(event.data);
      });
    </script>
    <iframe width="800" height="360" src="${url}" allow="fullscreen ${native ? "*" : "'none'"}"></iframe>`,
  }));
  // Exercise the real controls without loading the 3D scene.
  await page.route(url.href, route => route.fulfill({
    contentType: "text/html",
    body: `<div id="app"></div><script type="module">
      import { createUI } from "./src/ui.js";
      createUI().ready(true);
    </script>`,
  }));
  await page.goto(origin + "/");
  return page.frameLocator("iframe");
}

for (const [origin, native] of [
  ["https://www.stoneyjimenez.com", true],
  ["https://stoneyjimenez.com", false],
]) {
  test(`portfolio receives ${native ? "native" : "fallback"} fullscreen changes`, async ({ page, baseURL }) => {
    const frame = await embed(page, baseURL, origin, native);
    const messages = () => page.evaluate(() => window.messages);
    await frame.locator("#viewer-fullscreen").click();
    await expect.poll(messages).toEqual([{ type, active: true }]);
    await expect(frame.locator(native ? "#viewer:fullscreen" : "#viewer.viewer-expanded")).toHaveCount(1);
    await frame.locator("#viewer-fullscreen").click();
    await expect.poll(messages).toEqual([{ type, active: true }, { type, active: false }]);
  });
}

test("untrusted parent cannot opt in to fullscreen messages", async ({ page, baseURL }) => {
  const frame = await embed(page, baseURL, "https://stoneyjimenez.com.example.org", false);
  await frame.locator("#viewer-fullscreen").click();
  await expect(frame.locator("#viewer.viewer-expanded")).toHaveCount(1);
  await frame.locator("#viewer-fullscreen").click();
  await expect(frame.locator("#viewer.viewer-expanded")).toHaveCount(0);
  expect(await page.evaluate(() => window.messages)).toEqual([]);
});

test("landscape portfolio fallback avoids a second left safe-area inset", async ({ page, baseURL }) => {
  const frame = await embed(page, baseURL, "https://www.stoneyjimenez.com", false);
  await frame.locator("#viewer").evaluate(viewer => viewer.style.setProperty("--safe-left", "59px"));
  await frame.locator("#viewer-fullscreen").click();
  const options = frame.locator(".fullscreen-options");
  const left = () => options.evaluate(panel => panel.getBoundingClientRect().left);
  await expect.poll(left).toBe(4);
  await options.locator("summary").first().click();
  await expect.poll(left).toBe(4);
});

test.describe("landscape touch controls", () => {
  test.use({ hasTouch: true });

  test("camera strip shares the bottom row when it fits", async ({ page, baseURL }) => {
    const frame = await embed(page, baseURL, "https://www.stoneyjimenez.com", false);
    const iframe = page.locator("iframe");
    await iframe.evaluate(element => { element.width = "725"; });
    await frame.locator("#viewer").evaluate(viewer => viewer.style.setProperty("--safe-left", "59px"));
    await frame.locator("#viewer-fullscreen").click();
    await frame.locator("#scene-toggle").click();
    const layout = () => frame.locator("#viewer > .view-navigation").evaluate(strip => {
      const views = strip.getBoundingClientRect();
      const scene = document.querySelector(".scene-tools").getBoundingClientRect();
      return {
        left: views.left,
        aligned: views.bottom === scene.bottom && views.right + 4 <= scene.left,
        stacked: views.bottom + 4 <= scene.top,
      };
    });
    await expect.poll(layout).toMatchObject({ left: 4, aligned: true });
    const gaps = await frame.locator("#viewer").evaluate(viewer => {
      function gap(selector) {
        const [first, second] = viewer.querySelectorAll(selector);
        return second.getBoundingClientRect().left - first.getBoundingClientRect().right;
      }
      return [gap(".view-thumbnail"), gap(".background-art")];
    });
    expect(gaps[0]).toBeCloseTo(gaps[1], 1);
    await iframe.evaluate(element => { element.width = "568"; });
    await expect.poll(layout).toMatchObject({ left: 4, stacked: true });
    await iframe.evaluate(element => { element.width = "725"; });
    await expect.poll(layout).toMatchObject({ left: 4, aligned: true });
  });
});

test.describe("iPhone Safari landscape", () => {
  test.use({
    hasTouch: true,
    userAgent: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
  });

  test("both left panels clear the cutout without shifting the scene controls", async ({ page, baseURL }) => {
    const frame = await embed(page, baseURL, "https://www.stoneyjimenez.com", false);
    const viewer = frame.locator("#viewer");
    const setInset = value => viewer.evaluate((el, px) => el.style.setProperty("--safe-left", px), value);
    await setInset("59px");
    await frame.locator("#viewer-fullscreen").click();
    const options = frame.locator(".fullscreen-options");
    await options.locator("summary").first().click();
    await expect(options).toHaveCSS("left", "63px");
    await frame.locator("#scene-toggle").click();
    const strip = frame.locator("#viewer > .view-navigation");
    await expect(strip).toHaveCSS("left", "63px");
    await expect(frame.locator(".scene-tools")).toHaveCSS("right", "4px");
    await setInset("0px");
    await expect(options).toHaveCSS("left", "4px");
    await expect(strip).toHaveCSS("left", "4px");
  });
});
