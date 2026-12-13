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
