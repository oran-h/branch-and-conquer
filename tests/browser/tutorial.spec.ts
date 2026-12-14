import { expect, test, type Page } from "@playwright/test";
import { openResultDetails, selectBattlefield } from "./menu-helpers";
import { TWO_RESTART_BUDGET } from "./keyboard-match";
import type { Point } from "../../packages/shared/src";
import {
  TUTORIAL_CREDITS,
  TUTORIAL_KINDS,
} from "../../packages/computer-ai/src/tutorial";

const { harvester: HARVESTER, unit: UNIT, building: BUILDING } = TUTORIAL_KINDS;

/**
 * The guided first match (#182), played with real clicks: each step card
 * holds the battlefield until its order is given, the order then runs to its
 * result, and the next card appears.
 */

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

/**
 * Screen position of a world point. The camera scales both axes alike, so
 * the headquarters and the farthest other own entity give the scale.
 */
async function screenOf(page: Page, point: Point) {
  return page.evaluate((p) => {
    const game = window.__BAC__!;
    const own = game.snapshot().state.entities.filter((e) => e.owner === 0);
    const hq = own.find((e) => e.kind === "headquarters")!;
    const far = (e: { x: number; y: number }) =>
      Math.hypot(e.x - hq.x, e.y - hq.y);
    const other = own.reduce((a, b) => (far(b) > far(a) ? b : a));
    const pa = game.screenPoint(hq.id)!,
      pb = game.screenPoint(other.id)!;
    const scale = Math.hypot(pb.x - pa.x, pb.y - pa.y) / far(other);
    return {
      x: pa.x + (p.x - hq.x) * scale,
      y: pa.y + (p.y - hq.y) * scale,
    };
  }, point);
}

async function entityPoint(page: Page, id: number) {
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    id,
  );
  return point!;
}

const ids = async (page: Page, kind: string) =>
  (await state(page)).entities
    .filter((e) => e.owner === 0 && e.kind === kind)
    .map((e) => e.id);

/** Runs time forward until the next card holds; returns the ticks run. */
const advance = (page: Page) =>
  page.evaluate(() => window.__BAC__!.advance(3000).advanced);

const card = (page: Page) => page.getByRole("region", { name: "Tutorial" });

/** The card for step `n` waits for its order, and time stands still. */
async function expectHolding(page: Page, n: number) {
  await expect(card(page)).toContainText(`STEP ${n} OF 6`);
  await expect(card(page)).toContainText("YOUR MOVE");
  const tick = (await state(page)).tick;
  await page.waitForTimeout(400);
  expect((await state(page)).tick).toBe(tick);
}

async function selectHeadquarters(page: Page) {
  const [hq] = await ids(page, "headquarters");
  const point = await entityPoint(page, hq!);
  await page.mouse.click(point.x, point.y);
}

async function boxSelect(page: Page, units: number[]) {
  const points = await Promise.all(units.map((id) => entityPoint(page, id)));
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  await page.mouse.move(Math.min(...xs) - 25, Math.min(...ys) - 25);
  await page.mouse.down();
  await page.mouse.move(Math.max(...xs) + 25, Math.max(...ys) + 25, {
    steps: 5,
  });
  await page.mouse.up();
}

test("teaches six steps in order, holding the battlefield for each order", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  // Unlimited money in the tutorial, shown as such in the top bar.
  await expect(page.locator("#credits")).toHaveText("Unlimited");
  expect((await state(page)).players[0].credits).toBe(TUTORIAL_CREDITS);

  // 1. Gather: the Harvester is sent to the crystals and delivers a load.
  await expectHolding(page, 1);
  const [harvester] = await ids(page, HARVESTER);
  let point = await entityPoint(page, harvester!);
  await page.mouse.click(point.x, point.y);
  const deposit = (await state(page)).map.deposits[0]!;
  point = await screenOf(page, deposit);
  await page.mouse.click(point.x, point.y, { button: "right" });
  expect(await advance(page)).toBeGreaterThan(0);

  // 2. Train the basic fighter at headquarters.
  await expectHolding(page, 2);
  await selectHeadquarters(page);
  const trainButton = page.locator(`#produce-${UNIT}`);
  await expect(trainButton).toHaveClass(/tutorial-command-cue/);
  await expect
    .poll(async () =>
      trainButton.evaluate((button) => {
        const sidebar = button.closest(".sidebar")!;
        const bounds = button.getBoundingClientRect();
        const panel = sidebar.getBoundingClientRect();
        return bounds.top >= panel.top && bounds.bottom <= panel.bottom;
      }),
    )
    .toBe(true);
  const sidebar = page.locator(".sidebar");
  await sidebar.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.waitForTimeout(350);
  expect(await sidebar.evaluate((element) => element.scrollTop)).toBe(0);
  // A collapsed production category is hinted before its unit button.
  const category = trainButton.locator(
    "xpath=ancestor::section[contains(@class,'production-group')]",
  );
  const categoryToggle = category.locator(".production-group-toggle");
  await categoryToggle.click();
  await expect(categoryToggle).toHaveClass(/tutorial-command-cue/);
  await categoryToggle.click();
  await expect(trainButton).toHaveClass(/tutorial-command-cue/);
  await page.locator(`#produce-${UNIT}`).click();
  expect(await advance(page)).toBeGreaterThan(0);
  expect(await ids(page, UNIT)).toHaveLength(4);
  await expect(trainButton).not.toHaveClass(/tutorial-command-cue/);

  // 3. Build the cheapest building beside the base.
  await expectHolding(page, 3);
  await selectHeadquarters(page);
  await expect(page.locator(`#build-${BUILDING}`)).toHaveClass(
    /tutorial-command-cue/,
  );
  await page.locator(`#build-${BUILDING}`).click();
  await expect(page.locator(`#build-${BUILDING}`)).not.toHaveClass(
    /tutorial-command-cue/,
  );
  const hq = (await state(page)).entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  point = await screenOf(page, { x: hq.x + 3000, y: hq.y + 4000 });
  await page.mouse.click(point.x, point.y);
  expect(await advance(page)).toBeGreaterThan(0);
  expect(await ids(page, BUILDING)).toHaveLength(1);

  // 4. Scout: box-select the fighters and send them into the dark.
  await expectHolding(page, 4);
  const fighters = await ids(page, UNIT);
  await boxSelect(page, fighters);
  point = await screenOf(page, { x: hq.x + 9000, y: hq.y });
  await page.mouse.click(point.x, point.y, { button: "right" });
  expect(await advance(page)).toBeGreaterThan(0);

  // 5. Attack: an enemy fighter walks into view; attack it as a group.
  await expectHolding(page, 5);
  const walker = await page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/create-renderer");
    return battle.tutorial!.walker!;
  });
  await boxSelect(page, await ids(page, UNIT));
  point = await entityPoint(page, walker);
  await page.mouse.click(point.x, point.y, { button: "right" });
  expect(await advance(page)).toBeGreaterThan(0);
  expect((await state(page)).entities.some((e) => e.id === walker)).toBe(false);

  // 6. Airstrike on open ground.
  await expectHolding(page, 6);
  await selectHeadquarters(page);
  await expect(page.locator("#airstrike")).toHaveClass(/tutorial-command-cue/);
  await page.locator("#airstrike").click();
  await expect(page.locator("#airstrike")).not.toHaveClass(
    /tutorial-command-cue/,
  );
  point = await screenOf(page, { x: hq.x + 6000, y: hq.y - 4000 });
  await page.mouse.click(point.x, point.y);
  // The advance stops as soon as the completion card holds the match.
  expect(
    await page.evaluate(() => window.__BAC__!.advance(300).advanced),
  ).toBeGreaterThan(0);

  // Done: the last card. Playing on, nothing holds and Red fights back.
  await expect(card(page).getByRole("heading")).toHaveText(
    "You're ready, commander.",
  );
  const heldTick = (await state(page)).tick;
  expect(await page.evaluate(() => window.__BAC__!.advance(100).advanced)).toBe(
    0,
  );
  expect((await state(page)).tick).toBe(heldTick);
  // The Field manual must not release the completion hold when closed.
  await card(page)
    .getByRole("button", { name: /Field manual/ })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Field manual" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close field manual" }).click();
  await expect(page.getByRole("dialog", { name: "Field manual" })).toBeHidden();
  expect(await page.evaluate(() => window.__BAC__!.advance(10).advanced)).toBe(
    0,
  );
  expect((await state(page)).tick).toBe(heldTick);

  // Ordinary pause and resume must not dismiss the completion hold either.
  await page.locator("#pause").click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await page.locator("#pause").click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  expect(await page.evaluate(() => window.__BAC__!.advance(10).advanced)).toBe(
    0,
  );
  expect((await state(page)).tick).toBe(heldTick);
  // The tutorial's money ended with it.
  await expect(page.locator("#credits")).not.toHaveText("Unlimited");
  await expect(page.locator(".resources")).toContainText("CREDITS");
  expect((await state(page)).players[0].credits).toBeLessThan(TUTORIAL_CREDITS);
  await card(page)
    .getByRole("button", { name: /Keep playing this match/ })
    .click();
  await expect(card(page)).toBeHidden();
  const red = async () =>
    (await state(page)).entities.filter((e) => e.owner === 1).length;
  const before = await red();
  expect(
    await page.evaluate(() => window.__BAC__!.advance(1200).advanced),
  ).toBe(1200);
  // Red trains an army again, as in any skirmish.
  expect(await red()).toBeGreaterThan(before);
  expect((await state(page)).outcome).toBe("playing");
});

test("tutorial waits for a hidden command before revealing it", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/create-renderer");
    Object.assign(battle.tutorial!, { index: 1 });
    document.getElementById("produce-soldier")!.style.display = "none";
  });
  await expectHolding(page, 2);
  await selectHeadquarters(page);
  const train = page.locator(`#produce-${UNIT}`);
  await expect(train).not.toHaveClass(/tutorial-command-cue/);
  await train.evaluate((element) => {
    element.style.display = "";
  });
  await expect(train).toHaveClass(/tutorial-command-cue/);
  await expect
    .poll(() =>
      train.evaluate((button) => {
        const sidebar = button.closest(".sidebar")!.getBoundingClientRect();
        const target = button.getBoundingClientRect();
        return target.top >= sidebar.top && target.bottom <= sidebar.bottom;
      }),
    )
    .toBe(true);
});

test("tutorial cues preserve keyboard focus through resizing and clear after restart", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/create-renderer");
    Object.assign(battle.tutorial!, { index: 1 });
  });
  await expectHolding(page, 2);
  await selectHeadquarters(page);
  const train = page.locator(`#produce-${UNIT}`);
  await expect(train).toHaveClass(/tutorial-command-cue/);
  const toggle = train
    .locator("xpath=ancestor::section[contains(@class,'production-group')]")
    .locator(".production-group-toggle");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveClass(/tutorial-command-cue/);
  await expect(toggle).toBeFocused();
  expect(
    await toggle.evaluate((element) => getComputedStyle(element).boxShadow),
  ).toContain("242, 201, 76");
  await page.keyboard.press("Enter");
  await expect(train).toHaveClass(/tutorial-command-cue/);
  await expect(toggle).toBeFocused();
  const size = page.viewportSize()!;
  await page.setViewportSize({
    width: size.width - 80,
    height: size.height - 40,
  });
  await expect(train).toHaveClass(/tutorial-command-cue/);
  await expect(toggle).toBeFocused();
  await page.locator("#pause").click();
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  await expectHolding(page, 1);
  await expect(train).not.toHaveClass(/tutorial-command-cue/);
});

test("the last card starts a fresh skirmish", async ({ page }) => {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await expect(card(page)).toBeVisible();
  // Finish every step at once, as if played.
  await page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/create-renderer");
    Object.assign(battle.tutorial!, { index: 6 });
  });
  await card(page)
    .getByRole("button", { name: "Start a fresh skirmish" })
    .click();
  await expect(card(page)).toBeHidden();
  expect((await state(page)).players[0].credits).toBe(360);
  expect(await page.evaluate(() => window.__BAC__!.advance(50).advanced)).toBe(
    50,
  );
});

test("ending the tutorial returns to the menu, and a skirmish starts as usual", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await expect(card(page)).toBeVisible();
  await card(page).getByRole("button", { name: "End tutorial" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();
  await page.getByRole("button", { name: /Start skirmish/ }).click();
  await expect(card(page)).toBeHidden();
  expect((await state(page)).players[0].credits).toBe(360);
  // A skirmish never holds.
  expect(await page.evaluate(() => window.__BAC__!.advance(50).advanced)).toBe(
    50,
  );
});

test("restarting from the pause menu starts the tutorial again", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await expectHolding(page, 1);
  const [harvester] = await ids(page, HARVESTER);
  let point = await entityPoint(page, harvester!);
  await page.mouse.click(point.x, point.y);
  point = await screenOf(page, (await state(page)).map.deposits[0]!);
  await page.mouse.click(point.x, point.y, { button: "right" });
  await advance(page);
  await expectHolding(page, 2);

  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  // Restarting asks for confirmation (#191): the first click arms it and
  // Enter confirms.
  await page.locator("#restart-match").click();
  await expect(page.locator("#restart-match")).toHaveText("Confirm restart");
  await page.locator("#restart-match").press("Enter");
  await expectHolding(page, 1);
  const restarted = await state(page);
  expect(restarted.tick).toBe(0);
  expect(restarted.players[0].credits).toBe(TUTORIAL_CREDITS);
});

test("is not stranded by a full production queue", async ({ page }) => {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await expectHolding(page, 1);
  // The first card says this is a safe place to learn.
  await expect(page.locator("#tutorial-intro")).toBeVisible();
  await expect(page.locator("#tutorial-intro")).toContainText(
    "This is a safe place for learning",
  );
  const [harvester] = await ids(page, HARVESTER);
  let point = await entityPoint(page, harvester!);
  await page.mouse.click(point.x, point.y);
  point = await screenOf(page, (await state(page)).map.deposits[0]!);
  await page.mouse.click(point.x, point.y, { button: "right" });
  await advance(page);
  await expectHolding(page, 2);
  // Only the first card carries it.
  await expect(page.locator("#tutorial-intro")).toBeHidden();

  // The production queue is already full, so no new order fits; training is
  // already under way, so time runs until a unit comes out.
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/session");
    const hq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    hq.queue = Array.from({ length: 5 }, (_, i) => ({
      kind: "harvester" as const,
      remaining: 200,
      total: 200,
      id: 100 + i,
      price: 220,
    }));
  });
  await expect(card(page)).toContainText("IN PROGRESS");
  expect(await advance(page)).toBeGreaterThan(0);
  await expectHolding(page, 3);
});

test("shows the completion card again after a dismissed run is restarted", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await expectHolding(page, 1);
  // Finish every step at once, as if played, then dismiss the last card.
  const finish = () =>
    page.evaluate(async () => {
      const path = "/src/game/create-renderer.ts";
      const { battle } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../apps/web/src/game/create-renderer");
      Object.assign(battle.tutorial!, { index: 6 });
    });
  await finish();
  const done = card(page).getByRole("heading", {
    name: "You're ready, commander.",
  });
  await expect(done).toBeVisible();
  await card(page)
    .getByRole("button", { name: /Keep playing this match/ })
    .click();
  await expect(card(page)).toBeHidden();

  // Pause, then arm and confirm Restart: the tutorial runs again from step 1.
  await page.keyboard.press("Space");
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  await expectHolding(page, 1);

  // The new run's completion card and its actions are shown again.
  await finish();
  await expect(done).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: /Keep playing this match/ }),
  ).toBeVisible();
  await expect(
    card(page).getByRole("button", { name: "Start a fresh skirmish" }),
  ).toBeVisible();
});

test("always teaches on the default battlefield; a fresh skirmish uses the chosen one", async ({
  page,
}) => {
  await page.goto("/");
  const map = async () => (await state(page)).map.id ?? "verdant-divide";
  await selectBattlefield(page, "copper-spring");
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await expectHolding(page, 1);
  // The lesson is the same for everyone: the default battlefield.
  expect(await map()).toBe("verdant-divide");
  // Restarting the tutorial stays there.
  await page.keyboard.press("Space");
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  await expectHolding(page, 1);
  expect(await map()).toBe("verdant-divide");
  // From the last card, a fresh skirmish starts on the menu's choice.
  await page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/create-renderer");
    Object.assign(battle.tutorial!, { index: 6 });
  });
  await card(page)
    .getByRole("button", { name: "Start a fresh skirmish" })
    .click();
  await expect(card(page)).toBeHidden();
  expect(await map()).toBe("copper-spring");
  expect((await state(page)).players[0].credits).toBe(360);
});

test("keeps tutorial-origin results out of personal bests; a fresh skirmish records", async ({
  page,
}) => {
  // Four outcomes and repeated renderer restarts need the existing restart budget.
  test.setTimeout(TWO_RESTART_BUDGET);
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("bac-records"));
  const records = () =>
    page.evaluate(() => localStorage.getItem("bac-records"));
  const count = async () => JSON.parse((await records()) ?? "[]").length;
  const note = page.locator("#result-bests-practice");
  const eyebrow = page.locator("#result-eyebrow");
  /** Staged victory: Red's headquarters falls, and the match ends. */
  const win = async () => {
    await page.evaluate(async () => {
      const path = "/src/game/session.ts";
      const { view } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../apps/web/src/game/session");
      view.state.entities.find(
        (e) => e.owner === 1 && e.kind === "headquarters",
      )!.health = 0;
      window.__BAC__!.advance(5);
    });
    await expect(page.locator("#result-screen")).toBeVisible();
    await openResultDetails(page);
  };
  const finishTutorial = () =>
    page.evaluate(async () => {
      const path = "/src/game/create-renderer.ts";
      const { battle } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../apps/web/src/game/create-renderer");
      Object.assign(battle.tutorial!, { index: 6 });
    });

  // An ordinary skirmish victory is recorded.
  await page.getByRole("button", { name: /^Start skirmish/ }).click();
  await win();
  await expect(note).toBeHidden();
  await expect(eyebrow).toHaveText("SKIRMISH COMPLETE");
  expect(await count()).toBe(1);
  const ordinary = await records();

  // A tutorial victory before the lessons are done: nothing is recorded.
  await page.locator("#result-menu").click();
  await page.locator("#menu-help-toggle").click();
  await page.getByRole("button", { name: "Learn to play" }).click();
  await expectHolding(page, 1);
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view, issue } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/session");
    issue({
      type: "harvest",
      entityIds: view.state.entities
        .filter((e) => e.owner === 0 && e.kind === "harvester")
        .map((e) => e.id),
      depositId: view.state.map.deposits[0]!.id,
    });
  });
  await win();
  await expect(note).toBeVisible();
  await expect(eyebrow).toHaveText("PRACTICE MATCH COMPLETE");
  expect(await records()).toBe(ordinary);

  // Play again restarts the tutorial; a victory after finishing it and
  // choosing "Keep playing this match" is still not recorded.
  await page.locator("#restart").click();
  await expectHolding(page, 1);
  await finishTutorial();
  await card(page)
    .getByRole("button", { name: /Keep playing this match/ })
    .click();
  await win();
  await expect(note).toBeVisible();
  await expect(eyebrow).toHaveText("PRACTICE MATCH COMPLETE");
  expect(await records()).toBe(ordinary);

  // A fresh skirmish from the last card records normally again.
  await page.locator("#restart").click();
  await expectHolding(page, 1);
  await finishTutorial();
  await card(page)
    .getByRole("button", { name: "Start a fresh skirmish" })
    .click();
  await win();
  await expect(note).toBeHidden();
  await expect(eyebrow).toHaveText("SKIRMISH COMPLETE");
  expect(await count()).toBe(2);
});
