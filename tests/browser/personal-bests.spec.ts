import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openResultDetails } from "./menu-helpers";

const KEY = "bac-records";

// Same tick-to-mm:ss convention as the HUD match clock (20 ticks/second).
const clock = (tick: number) => {
  const seconds = Math.floor(tick / 20);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

const stored = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), KEY);
const storedCount = async (page: Page) =>
  (JSON.parse((await stored(page)) ?? "[]") as unknown[]).length;
const tick = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state.tick);

async function open(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
}

/** Starts a match and pauses it, so only test steps advance it. */
async function startPaused(page: Page) {
  if (await page.locator("#result-screen").isVisible())
    await page.getByRole("button", { name: /Play again/ }).click();
  else await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await page.getByRole("button", { name: /^Pause/ }).click();
}

/** A real defeat: Blue stays idle while the opponent attacks. */
async function defeat(page: Page) {
  await startPaused(page);
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(end.outcome).toBe("red");
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-title")).toHaveText("Command lost.");
}

/**
 * A staged victory after `ticks`: Red's headquarters is set to zero health,
 * so the next tick removes it and decides the match, as combat would.
 */
async function victory(page: Page, ticks: number) {
  await startPaused(page);
  await page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "headquarters",
    ).health = 0;
  });
  const end = await page.evaluate(() => window.__BAC__!.advance(1));
  expect(end.outcome).toBe("blue");
  // The hidden card's default title is already "Victory.", so wait for the
  // card itself before reading it.
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-title")).toHaveText("Victory.");
  return tick(page);
}

/** The whole card, its actions included, fits the current viewport. */
async function expectCardFits(page: Page, info: TestInfo, name: string) {
  const card = page.locator("#result-screen .start-card");
  const box = (await card.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await expect(page.locator("#restart")).toBeInViewport();
  await expect(page.locator("#clear-records")).toBeInViewport();
  await page.screenshot({ path: info.outputPath(name) });
}

test("finished matches are recorded once and their bests persist until cleared", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);
  const bests = page.getByRole("region", { name: "Personal bests" });

  // A defeat counts as played, but sets no best.
  await defeat(page);
  await expect(page.locator("#result-record")).toHaveText(
    "Matches played 1 · won 0",
  );
  await expect(page.locator("#best-time")).toHaveText("—");
  await expect(page.locator("#best-lost")).toHaveText("—");

  // The first victory sets both bests.
  const firstWin = await victory(page, 900);
  await expect(page.locator("#result-record")).toHaveText(
    "Matches played 2 · won 1",
  );
  await expect(page.locator("#best-time")).toHaveText(
    `${clock(firstWin)} New best`,
  );
  await expect(page.locator("#best-lost .best-new")).toHaveText("New best");
  // A first victory beats no earlier result, so it is not celebrated.
  await expect(page.locator("#best-celebration")).toBeHidden();
  await expect(page.locator("#confetti")).toHaveCount(0);
  await expectCardFits(page, info, "personal-bests-victory.png");

  // The card keeps refreshing after the match ends; still one record each.
  await page.evaluate(
    () =>
      new Promise((done) => requestAnimationFrame(() => setTimeout(done, 500))),
  );
  expect(await storedCount(page)).toBe(2);
  // Inspecting the battlefield and returning shows the card again for the
  // same match, without recording it again.
  await page.getByRole("button", { name: "Inspect battlefield" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await page.locator("#return-to-results").click();
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-record")).toHaveText(
    "Matches played 2 · won 1",
  );
  expect(await storedCount(page)).toBe(2);

  // After a reload, a slower victory is counted but does not beat the time.
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__);
  await victory(page, 2400);
  await expect(page.locator("#result-record")).toHaveText(
    "Matches played 3 · won 2",
  );
  await expect(page.locator("#best-time")).toHaveText(clock(firstWin));
  await expect(bests.locator("#best-time .best-new")).toHaveCount(0);
  expect(await storedCount(page)).toBe(3);
  await expect(page.locator("#best-celebration")).toBeHidden();

  // A faster victory beats the stored time: congratulations and confetti.
  const fasterWin = await victory(page, 300);
  expect(fasterWin).toBeLessThan(firstWin);
  await expect(page.locator("#best-celebration")).toBeVisible();
  await expect(page.locator("#best-celebration")).toContainText(
    "Well done! New personal best.",
  );
  await expect(page.locator("#best-time .best-new")).toHaveText("New best");
  // Losses only equal the earlier best, so that best is not new.
  await expect(page.locator("#best-lost .best-new")).toHaveCount(0);
  await expect(page.locator("#confetti span")).toHaveCount(100);
  await page.screenshot({
    path: info.outputPath("personal-bests-confetti.png"),
  });
  // The confetti never covers the actions: the button is hit at its center.
  const restart = (await page.locator("#restart").boundingBox())!;
  expect(
    await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x!, y!)?.closest("#restart"),
      [restart.x + restart.width / 2, restart.y + restart.height / 2],
    ),
  ).toBe(true);
  await expectCardFits(page, info, "personal-bests-celebration.png");
  // It falls once and removes itself.
  await expect(page.locator("#confetti")).toHaveCount(0, { timeout: 9000 });

  // Clear records empties the stored list and the shown bests.
  await page.getByRole("button", { name: "Clear records" }).click();
  await expect(page.locator("#result-record")).toHaveText(
    "Matches played 0 · won 0",
  );
  await expect(page.locator("#best-time")).toHaveText("—");
  await expect(page.locator("#best-celebration")).toBeHidden();
  expect(await stored(page)).toBeNull();
  // The cleared match is not recorded again while its card stays open.
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  expect(await stored(page)).toBeNull();

  // Play again still works from the keyboard-reachable button.
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  expect(errors).toEqual([]);
});

test("with reduced motion a beaten best is congratulated without confetti", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await victory(page, 900);
  await victory(page, 300);
  await expect(page.locator("#best-celebration")).toBeVisible();
  await expect(page.locator("#confetti")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("corrupt stored records are ignored", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((key) => {
    if (!sessionStorage.getItem("seeded")) {
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem(key, "{broken");
    }
  }, KEY);
  await open(page);
  await defeat(page);
  await expect(page.locator("#result-record")).toHaveText(
    "Matches played 1 · won 0",
  );
  expect(await storedCount(page)).toBe(1);
  expect(errors).toEqual([]);
});

test("the result screen still works when storage refuses records", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };
  });
  await open(page);
  await defeat(page);
  await openResultDetails(page);
  await expect(page.locator("#result-bests-unavailable")).toBeVisible();
  await expect(page.locator("#result-record")).toBeHidden();
  await expect(page.locator("#clear-records")).toBeHidden();
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  expect(errors).toEqual([]);
});

/**
 * The personal bests styles share dialogs.css with every dialog. An earlier
 * head of this change deleted the shared dialog rules (review on #174), and
 * the result-card checks above could not see it, so check two other dialogs
 * keep their dark, bounded look.
 *
 * The shared rule paints a gradient (#444), which is a background image, so
 * the computed background colour is transparent; check the image instead
 * (#805). The Field manual has no width rule of its own, so its width shows
 * the shared rule's cap; Settings sets its own width.
 */
test("the shared dialog styles still apply to the Field manual and Settings", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  const look = (id: string) =>
    page.locator(`#${id}`).evaluate((dialog) => {
      const style = getComputedStyle(dialog);
      return {
        background: style.backgroundImage,
        border: style.borderTopWidth,
        width: dialog.getBoundingClientRect().width,
      };
    });
  const expected = {
    background: expect.stringMatching(/^linear-gradient\(rgb\(29, 35, 28\)/),
    border: "1px",
  };

  await page.getByRole("button", { name: "How to play" }).first().click();
  await expect(page.locator("#help-dialog")).toBeVisible();
  const manual = await look("help-dialog");
  expect(manual).toMatchObject(expected);
  // `width: min(680px, calc(100vw - 32px))` from the shared rule.
  expect(manual.width).toBeLessThanOrEqual(680);
  await page.keyboard.press("Escape");
  await expect(page.locator("#help-dialog")).toBeHidden();

  await page.getByRole("button", { name: "Settings" }).first().click();
  await expect(page.locator("#settings-dialog")).toBeVisible();
  expect(await look("settings-dialog")).toMatchObject(expected);
});
