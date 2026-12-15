import { expect, test, type Page } from "@playwright/test";

// The Command panel divider's once-only keyboard hint (#788) at both sizes:
// it appears on the first keyboard focus, beside the divider and clear of the
// production tiles and camera controls, closes on Escape or when focus
// leaves, never appears again, and never appears for a pointer drag. The
// divider's accessible description stays available every time.

const HINT_KEY = "bac-divider-hint-seen";

async function startMatch(page: Page, width?: number) {
  await page.goto("/");
  await page.evaluate(
    ([key, w]) => {
      localStorage.removeItem(key as string);
      if (w) localStorage.setItem("bac-sidebar-width", String(w));
      else localStorage.removeItem("bac-sidebar-width");
    },
    [HINT_KEY, width ?? 0] as const,
  );
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

/** Focus from the keyboard: a key press first makes the focus visible. */
async function keyboardFocus(page: Page) {
  await page.keyboard.press("Shift");
  await page.locator("#sidebar-divider").focus();
}

const overlaps = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

test("shows the keyboard hint once, beside the divider, and keeps the description", async ({
  page,
}) => {
  await startMatch(page);
  const divider = page.getByRole("separator", { name: "Command panel width" });
  const hint = page.locator("#sidebar-divider-hint");
  await expect(divider).toHaveAccessibleDescription(/Home or a double-click/);
  await expect(hint).toBeHidden();

  await keyboardFocus(page);
  await expect(hint).toBeVisible();
  await expect(hint).toContainText("Home");
  expect(await page.evaluate((k) => localStorage.getItem(k), HINT_KEY)).toBe(
    "1",
  );

  // Beside the divider over the battlefield, inside the window, and clear of
  // the production tiles and camera controls.
  const box = (await hint.boundingBox())!;
  const field = (await page.locator(".battlefield").boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(field.x);
  expect(box.x + box.width).toBeLessThanOrEqual(field.x + field.width + 1);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  for (const selector of [".production-group-grid", "#camera-controls"]) {
    const other = await page.locator(selector).first().boundingBox();
    if (other) expect(overlaps(box, other), selector).toBe(false);
  }

  // Escape closes it without leaving the divider or touching the match.
  const commands = await page.evaluate(
    () => window.__BAC__!.snapshot().state.commands.length,
  );
  await page.keyboard.press("Escape");
  await expect(hint).toBeHidden();
  await expect(divider).toBeFocused();
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.commands.length),
  ).toBe(commands);

  // Never again: not on the next focus, not after a reload. The description
  // is still there.
  await page.locator("#help").focus();
  await keyboardFocus(page);
  await expect(hint).toBeHidden();
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await keyboardFocus(page);
  await expect(hint).toBeHidden();
  await expect(divider).toHaveAccessibleDescription(/Home or a double-click/);
});

test("leaving the divider closes the hint", async ({ page }) => {
  await startMatch(page);
  const hint = page.locator("#sidebar-divider-hint");
  await keyboardFocus(page);
  await expect(hint).toBeVisible();
  await page.locator("#help").focus();
  await expect(hint).toBeHidden();
});

for (const close of ["Escape", "leaving"] as const) {
  test(`closed by ${close}, the hint stays closed on the page when storage refuses the write`, async ({
    page,
  }) => {
    await startMatch(page);
    // The browser rejects saving the hint preference, as with a full quota.
    await page.evaluate((key) => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === key) throw new DOMException("full", "QuotaExceededError");
        return setItem.call(this, k, v);
      };
    }, HINT_KEY);
    const divider = page.getByRole("separator", {
      name: "Command panel width",
    });
    const hint = page.locator("#sidebar-divider-hint");

    await keyboardFocus(page);
    await expect(hint).toBeVisible();
    expect(
      await page.evaluate((k) => localStorage.getItem(k), HINT_KEY),
    ).toBeNull();

    // Close it, then leave and come back with real Tab presses, as a
    // keyboard player would.
    if (close === "Escape") {
      await page.keyboard.press("Escape");
      await expect(hint).toBeHidden();
    }
    await page.keyboard.press("Tab");
    await expect(divider).not.toBeFocused();
    await expect(hint).toBeHidden();
    await page.keyboard.press("Shift+Tab");
    await expect(divider).toBeFocused();
    // Checked once, not polled: a hint that came back would hide itself
    // after a few seconds and fool a retrying assertion. The focus handler
    // runs synchronously, so it would already be visible here.
    expect(await hint.evaluate((el) => (el as HTMLElement).hidden)).toBe(true);
    await expect(divider).toHaveAccessibleDescription(/Home or a double-click/);
  });
}

test("a pointer drag never shows the hint", async ({ page }) => {
  await startMatch(page);
  const box = (await page.locator("#sidebar-divider").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("#sidebar-divider-hint")).toBeHidden();
  expect(
    await page.evaluate((k) => localStorage.getItem(k), HINT_KEY),
  ).toBeNull();
});

for (const width of [260, 480]) {
  test(`stays clear of the panel at its ${width}px width`, async ({ page }) => {
    await startMatch(page, width);
    await keyboardFocus(page);
    const hint = page.locator("#sidebar-divider-hint");
    await expect(hint).toBeVisible();
    const box = (await hint.boundingBox())!;
    const sidebar = (await page.locator(".sidebar").boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(sidebar.x);
    expect(box.x).toBeGreaterThanOrEqual(0);
  });
}
