import { expect, test, type Page } from "@playwright/test";

// Recovery cases include two page boots under isolated software WebGL.
test.setTimeout(120000);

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
    timeout: 60000,
    args: ["--disable-webgl", "--disable-3d-apis"],
  });
  try {
    const page = await browser.newPage({
      baseURL,
      viewport: viewport ?? undefined,
    });
    page.setDefaultTimeout(60000);
    page.setDefaultNavigationTimeout(60000);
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
