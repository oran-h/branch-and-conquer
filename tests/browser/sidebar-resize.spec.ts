import { expect, test, type Page } from "@playwright/test";

// The resizable Command panel (#188) at both sizes: dragging the divider or
// using the arrow keys changes the panel width within its limits, the
// battlefield canvas follows, the choice survives a reload, and Home or a
// double-click returns to the default width.

const sidebarWidth = (page: Page) =>
  page.evaluate(() =>
    Math.round(
      document.querySelector(".sidebar")!.getBoundingClientRect().width,
    ),
  );

/** Waits until the renderer's canvas fills the resized battlefield. */
async function expectCanvasFillsBattlefield(page: Page) {
  await page.waitForFunction(() => {
    const field = document.querySelector(".battlefield")!;
    const canvas = document.querySelector("#game canvas")!;
    return (
      Math.abs(
        canvas.getBoundingClientRect().width -
          field.getBoundingClientRect().width,
      ) <= 1
    );
  });
}

async function startMatch(page: Page) {
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

async function dragDivider(page: Page, dx: number) {
  const box = (await page.locator("#sidebar-divider").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 8 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("bac-sidebar-width"));
  await page.reload();
  await startMatch(page);
});

test("drags, persists and resets the Command panel width", async ({ page }) => {
  const viewport = page.viewportSize()!;
  const initial = await sidebarWidth(page);
  // The default layout is unchanged until the player chooses a width.
  expect(initial).toBe(viewport.height >= 900 ? 336 : 308);
  const divider = page.getByRole("separator", { name: "Command panel width" });
  await expect(divider).toHaveAttribute("aria-valuenow", String(initial));

  const commands = await page.evaluate(
    () => window.__BAC__!.snapshot().state.commands.length,
  );
  await dragDivider(page, -100);
  const wider = await sidebarWidth(page);
  expect(Math.abs(wider - (initial + 100))).toBeLessThanOrEqual(2);
  await expect(divider).toHaveAttribute("aria-valuenow", String(wider));
  await expectCanvasFillsBattlefield(page);
  // Resizing is not a battlefield click: no order or selection change.
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.commands.length),
  ).toBe(commands);
  // A wider panel shows more tiles per row rather than stretching them.
  const columns = await page.evaluate(
    () =>
      getComputedStyle(
        document.querySelector(".production-group-grid")!,
      ).gridTemplateColumns.split(" ").length,
  );
  expect(columns).toBeGreaterThanOrEqual(4);

  // Dragging far past the limit stops at the maximum width.
  await dragDivider(page, -1000);
  expect(await sidebarWidth(page)).toBe(480);

  await page.reload();
  await startMatch(page);
  expect(await sidebarWidth(page)).toBe(480);
  await expectCanvasFillsBattlefield(page);

  await page.locator("#sidebar-divider").dblclick();
  expect(await sidebarWidth(page)).toBe(initial);
  expect(
    await page.evaluate(() => localStorage.getItem("bac-sidebar-width")),
  ).toBeNull();
  await expectCanvasFillsBattlefield(page);
});

test("resizes the Command panel from the keyboard", async ({ page }) => {
  const initial = await sidebarWidth(page);
  const divider = page.locator("#sidebar-divider");
  await divider.focus();
  await expect(divider).toBeFocused();

  await page.keyboard.press("ArrowLeft");
  expect(await sidebarWidth(page)).toBe(initial + 16);
  await page.keyboard.press("Shift+ArrowLeft");
  expect(await sidebarWidth(page)).toBe(initial + 16 + 64);
  await page.keyboard.press("ArrowRight");
  expect(await sidebarWidth(page)).toBe(initial + 64);
  // Narrowing stops at the minimum width.
  for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight");
  expect(await sidebarWidth(page)).toBe(260);
  await expectCanvasFillsBattlefield(page);

  await page.keyboard.press("Home");
  expect(await sidebarWidth(page)).toBe(initial);
  await expect(divider).toBeFocused();
});
