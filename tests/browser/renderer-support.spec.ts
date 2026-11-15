import { expect, test, type Page } from "@playwright/test";
import { startWithWebGL } from "./webgl";

// Recovery cases include two page boots under isolated software WebGL.
test.setTimeout(60000);

async function unavailable(page: Page) {
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "WebGL required." }),
  ).toBeFocused();
  await expect(page.getByRole("alert")).toContainText(
    "enable graphics acceleration",
  );
  await expect(
    page.getByRole("link", { name: /Check WebGL support/ }),
  ).toHaveAttribute("href", "https://get.webgl.org/");
  await expect(
    page.getByRole("button", { name: "Start skirmish" }),
  ).toHaveCount(0);
  await expect(page.locator("#game canvas")).toHaveCount(0);
  await expect(page.locator("#pause")).toBeDisabled();
  expect(await page.evaluate(() => typeof window.__BAC__)).toBe("undefined");
  // Canvas 2D still works in this browser; the game deliberately requires WebGL.
  expect(
    await page.evaluate(
      () => !!document.createElement("canvas").getContext("2d"),
    ),
  ).toBe(true);
}

test("disabled WebGL shows accessible guidance and keyboard retry", async ({
  playwright,
  baseURL,
  viewport,
}, info) => {
  const browser = await playwright.chromium.launch({
    args: ["--disable-webgl", "--disable-3d-apis"],
  });
  try {
    const page = await browser.newPage({
      baseURL,
      viewport: viewport ?? undefined,
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await unavailable(page);
    await page.screenshot({ path: info.outputPath("webgl-unavailable.png") });
    const retry = page.getByRole("button", { name: "Retry" });
    await page.keyboard.press("Tab");
    await expect(retry).toBeFocused();
    const reload = page.waitForEvent("domcontentloaded");
    await page.keyboard.press("Enter");
    await reload;
    await unavailable(page);
    await page.setViewportSize({ width: 1200, height: 700 });
    await page.keyboard.press("Space");
    await expect(page.locator("#match-time")).toHaveText("00:00");
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
});

for (const mode of ["null", "throws", "lost"] as const)
  test(
    `a ${mode} graphics context cannot start a partial game and can recover on retry`,
    { tag: "@built-game" },
    async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript((mode) => {
        if (sessionStorage.getItem("test-allow-webgl") === "yes") return;
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          type: string,
          ...args: unknown[]
        ) {
          if (
            type === "webgl" ||
            type === "experimental-webgl" ||
            type === "webgl2"
          ) {
            if (mode === "null") return null;
            if (mode === "throws")
              throw new DOMException(
                "Graphics creation rejected",
                "NotSupportedError",
              );
            const context = Reflect.apply(original, this, [type, ...args]);
            if (!context) return null;
            return new Proxy(context, {
              get(target, key) {
                if (key === "isContextLost") return () => true;
                return Reflect.get(target, key, target);
              },
            });
          }
          return Reflect.apply(original, this, [type, ...args]);
        } as typeof original;
      }, mode);
      await page.goto("/");
      await unavailable(page);
      await page.setViewportSize({ width: 1200, height: 700 });
      await page.evaluate(() =>
        sessionStorage.setItem("test-allow-webgl", "yes"),
      );
      const reload = page.waitForEvent("domcontentloaded");
      await page.getByRole("button", { name: "Retry" }).press("Enter");
      await reload;
      await startWithWebGL(page);
      expect(errors).toEqual([]);
    },
  );
