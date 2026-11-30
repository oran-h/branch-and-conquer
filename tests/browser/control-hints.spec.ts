import { expect, test, type Locator, type Page } from "@playwright/test";
import { startMode } from "./menu-helpers";

/** Moves keyboard focus to `target` with Tab, as a keyboard user would. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error("Tab never reached the target");
}

async function expectHintUnclipped(page: Page, hint: Locator): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  const metrics = await hint.evaluate((el) => {
    const header = el.closest(".topbar")!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    // The two-line clamp sits on the inner text (#465, #466).
    const text = el.querySelector<HTMLElement>(".topbar-hint-text")!;
    return {
      scrollWidth: text.scrollWidth,
      clientWidth: text.clientWidth,
      scrollHeight: text.scrollHeight,
      clientHeight: text.clientHeight,
      top: box.top,
      bottom: box.bottom,
      headerTop: header.top,
      headerBottom: header.bottom,
    };
  });
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 1);
  expect(metrics.top).toBeGreaterThanOrEqual(metrics.headerTop - 1);
  expect(metrics.bottom).toBeLessThanOrEqual(metrics.headerBottom + 1);
}

test("shows the next battlefield action without intercepting orders or hiding feedback", async ({
  page,
}) => {
  const hint = page.locator("#control-hint");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(hint).toBeHidden();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(hint).toContainText("Click a unit");
  await expectHintUnclipped(page, hint);
  const hintBounds = await hint.boundingBox();
  const gameBounds = await page.locator("#game canvas").boundingBox();
  expect(hintBounds).not.toBeNull();
  expect(gameBounds).not.toBeNull();
  // Control hint sits in the top bar above the battlefield, never covering the map.
  expect(hintBounds!.y + hintBounds!.height).toBeLessThanOrEqual(
    gameBounds!.y + 1,
  );
  const point = {
    x: gameBounds!.x + gameBounds!.width / 2,
    y: gameBounds!.y + gameBounds!.height / 2,
  };

  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect(hint).toContainText("an enemy to attack");
  await expectHintUnclipped(page, hint);
  await page.getByRole("button", { name: "Attack move" }).click();
  await expect(hint).toContainText("destination to attack-move");
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  await expect(hint).toContainText("an enemy to attack");

  // Changing selection during attack-move leaves it armed with no mobile units.
  await page.getByRole("button", { name: "Attack move" }).click();
  await page.locator("#home").click();
  await expect(hint).toContainText("Esc to leave attack-move");
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("Click a unit");

  await page.locator("#home").click();
  await expect(hint).toContainText("rally point");
  await page.locator("#airstrike").click();
  await expect(hint).toContainText("center of the airstrike");
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("rally point");
  await page.locator("#build-turret").click();
  await expect(hint).toContainText("open ground");
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("rally point");

  await page.getByRole("button", { name: "How to play" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Field manual");
  await expect(hint).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(hint).toContainText("rally point");
  expect(errors).toEqual([]);
});

test("remembers a keyboard user's hint preference through reload and restores it on request", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const toggle = page.locator("#toggle-control-hint");
  const hint = page.locator("#control-hint");
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space", { delay: 120 });
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(hint).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(toggle).toHaveAccessibleName("Show control hint");
  await expect(hint).toBeHidden();
  await expect(toggle).toBeVisible();
  await toggle.focus();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(hint).toBeVisible();
});

/**
 * The hint shares the top bar with the brand, resources and buttons. On
 * narrower windows (and in Survival, whose wave timer also takes room) it
 * used to shrink to a sliver whose text wrapped one letter per line far
 * beyond the bar (#465). At every supported width it must stay inside the
 * bar, wide enough to read, without pushing any other control out of view,
 * and keep its full text available (see the next test).
 */
for (const mode of ["skirmish", "survival"] as const)
  test(`keeps the hint readable inside the top bar on narrow windows (${mode})`, async ({
    page,
  }) => {
    const hint = page.locator("#control-hint");
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");
    await startMode(page, mode);
    await expect(hint).toContainText("Click a unit");
    for (const [width, height] of [
      [1024, 768],
      [1100, 720],
      [1180, 720],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const select of [false, true]) {
        // The idle hint, then the longer combat-unit hint.
        if (select)
          await page
            .getByRole("button", { name: "Select combat units" })
            .click();
        else await page.keyboard.press("Escape");
        await expect(hint).toContainText(
          select ? "an enemy to attack" : "Click a unit",
        );
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
        });
        const metrics = await hint.evaluate((el) => {
          const bar = el.closest(".topbar")!;
          const header = bar.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          const actions = bar.querySelector(".top-actions")!;
          return {
            width: box.width,
            top: box.top,
            bottom: box.bottom,
            headerTop: header.top,
            headerBottom: header.bottom,
            barOverflow: bar.scrollWidth - bar.clientWidth,
            actionsRight: actions.getBoundingClientRect().right,
            viewport: window.innerWidth,
            full: el.querySelector(".topbar-hint-full")!.textContent,
            text: el.querySelector(".topbar-hint-text")!.textContent,
          };
        });
        const where = `${mode} at ${width}×${height}${select ? ", units selected" : ""}`;
        expect(metrics.top, where).toBeGreaterThanOrEqual(
          metrics.headerTop - 1,
        );
        expect(metrics.bottom, where).toBeLessThanOrEqual(
          metrics.headerBottom + 1,
        );
        expect(metrics.width, where).toBeGreaterThanOrEqual(90);
        expect(metrics.barOverflow, where).toBeLessThanOrEqual(0);
        expect(metrics.actionsRight, where).toBeLessThanOrEqual(
          metrics.viewport,
        );
        expect(metrics.full, where).toBe(metrics.text);
      }
    }
  });

/** Starts a match in `mode`, then resizes; returns the hint locator. */
async function startAt(
  page: Page,
  mode: "skirmish" | "survival",
  width: number,
  height: number,
) {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await startMode(page, mode);
  const hint = page.locator("#control-hint");
  await expect(hint).toContainText("Click a unit");
  await page.setViewportSize({ width, height });
  return hint;
}

test("a cut-off hint shows its full instruction on hover and keyboard focus (#466)", async ({
  page,
}) => {
  // Survival at 1024 px leaves the hint narrow enough that the longer
  // combat-unit instruction is cut off at two lines.
  const hint = await startAt(page, "survival", 1024, 768);
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect(hint).toContainText("an enemy to attack");
  await expect(hint).toHaveClass(/clamped/);
  await expect(hint).toHaveAttribute("tabindex", "0");
  const full = hint.locator(".topbar-hint-full");
  await expect(full).toBeHidden();
  const message = await hint.locator(".topbar-hint-text").textContent();
  // Only the visible copy is hidden from assistive technology.
  await expect(full).toHaveAttribute("aria-hidden", "true");

  await hint.hover();
  await expect(full).toBeVisible();
  await expect(full).toHaveText(message!);
  const box = (await full.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  // Wholly readable: the overlay is not cut off itself.
  expect(
    await full.evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
  ).toBe(true);

  await page.mouse.move(viewport.width / 2, viewport.height - 80);
  await expect(full).toBeHidden();
  await tabTo(page, hint);
  await expect(full).toBeVisible();
});

test("a mouse click on a cut-off hint doesn't leave its full instruction open (#466)", async ({
  page,
}) => {
  const hint = await startAt(page, "survival", 1024, 768);
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect(hint).toHaveClass(/clamped/);
  const full = hint.locator(".topbar-hint-full");

  // A click focuses the hint; while the pointer stays on it, hover shows the
  // full text as before.
  await hint.click();
  await expect(hint).toBeFocused();
  await expect(full).toBeVisible();

  // Moving away closes it although the hint keeps focus: the battlefield
  // canvas doesn't take focus, so it must not depend on mouse focus.
  const viewport = page.viewportSize()!;
  await page.mouse.move(viewport.width / 2, viewport.height - 80);
  await expect(hint).toBeFocused();
  await expect(full).toBeHidden();

  // Keyboard focus still shows it.
  await page.keyboard.press("Shift+Tab");
  await tabTo(page, hint);
  await expect(full).toBeVisible();
});

test("a hint that fits stays out of the tab order", async ({ page }) => {
  const hint = await startAt(page, "skirmish", 1920, 1080);
  await expect(hint).not.toHaveClass(/clamped/);
  await expect(hint).not.toHaveAttribute("tabindex", /.*/);
  await hint.hover();
  await expect(hint.locator(".topbar-hint-full")).toBeHidden();
});

test("the wordmark yields below 1366 px; below 1024 px the hint and its toggle hide (#466)", async ({
  page,
}) => {
  const hint = await startAt(page, "skirmish", 1366, 768);
  // The logo is the crest plus the wordmark (#760); the old "B" mark is gone.
  const home = page.getByRole("link", { name: "Branch and Conquer home" });
  const crest = page.locator(".brand .brand-crest");
  const wordmark = page.locator(".brand .brand-wordmark");
  const toggle = page.locator("#toggle-control-hint");
  await expect(crest).toBeVisible();
  await expect(wordmark).toBeVisible();
  await page.setViewportSize({ width: 1365, height: 768 });
  await expect(wordmark).toBeHidden();
  // The crest stays, and the link keeps its name without the visible text.
  await expect(crest).toBeVisible();
  await expect(home).toBeVisible();
  await expect(hint).toBeVisible();
  await expect(toggle).toBeVisible();
  await page.setViewportSize({ width: 1023, height: 768 });
  await expect(hint).toBeHidden();
  // A toggle for a hint nobody can see would report "expanded" for nothing.
  await expect(toggle).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(hint).toBeVisible();
  await expect(toggle).toBeVisible();
});
