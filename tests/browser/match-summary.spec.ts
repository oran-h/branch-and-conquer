import { expect, test, type Page, type TestInfo } from "@playwright/test";

const KEYS = ["gathered", "produced", "lost"] as const;
type Key = (typeof KEYS)[number];
const LABELS: Record<Key, string> = {
  gathered: "Credits gathered",
  produced: "Units produced",
  lost: "Units and buildings lost",
};
interface Final {
  tick: number;
  outcome: string;
  you: Record<Key, number>;
  red: Record<Key, number>;
  /** Counters formatted by the page's own toLocaleString. */
  text: { you: Record<Key, string>; red: Record<Key, string> };
}

// Same tick-to-mm:ss convention as the HUD match clock (20 ticks/second).
const clock = (tick: number) => {
  const seconds = Math.floor(tick / 20);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

const finalState = (page: Page): Promise<Final> =>
  page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    const pick = (p: (typeof state.players)[number]) => ({
      gathered: p.gathered,
      produced: p.produced,
      lost: p.lost,
    });
    const text = (p: (typeof state.players)[number]) => ({
      gathered: p.gathered.toLocaleString(),
      produced: p.produced.toLocaleString(),
      lost: p.lost.toLocaleString(),
    });
    return {
      tick: state.tick,
      outcome: state.outcome,
      you: pick(state.players[0]),
      red: pick(state.players[1]),
      text: { you: text(state.players[0]), red: text(state.players[1]) },
    };
  });

/** Every displayed value must equal the final snapshot of this match. */
async function expectSummary(page: Page, title: string): Promise<Final> {
  const final = await finalState(page);
  const result = page.locator("#result-screen");
  await expect(result).toBeVisible();
  await expect(page.locator("#result-title")).toHaveText(title);
  await expect(page.locator("#match-time")).toHaveText(clock(final.tick));
  await expect(page.locator("#result-time")).toHaveText(clock(final.tick));
  await expect(result.locator(".result-time")).toHaveText(
    `Match time ${clock(final.tick)}`,
  );

  const table = result.getByRole("table", { name: "Match summary" });
  await expect(table).toBeVisible();
  await expect(
    table.getByRole("columnheader", { name: "You (Blue)" }),
  ).toBeVisible();
  await expect(
    table.getByRole("columnheader", { name: "Red", exact: true }),
  ).toBeVisible();
  await expect(table.getByRole("rowheader")).toHaveText(
    KEYS.map((key) => LABELS[key]),
  );
  for (const key of KEYS) {
    const row = table.getByRole("row", { name: new RegExp(`^${LABELS[key]}`) });
    await expect(row.getByRole("cell")).toHaveText([
      final.text.you[key],
      final.text.red[key],
    ]);
    await expect(page.locator(`#result-you-${key}`)).toHaveText(
      final.text.you[key],
    );
    await expect(page.locator(`#result-red-${key}`)).toHaveText(
      final.text.red[key],
    );
  }
  return final;
}

async function inspectFinalBattlefield(page: Page, keyboard = false) {
  const snapshot = () => page.evaluate(() => window.__BAC__!.snapshot());
  const before = await snapshot();
  const card = page.locator("#result-screen");
  const summary = await card.locator(".result-summary").innerText();
  const sidebar = page.locator(".sidebar");
  const inspect = card.getByRole("button", { name: "Inspect battlefield" });
  if (keyboard) {
    await inspect.focus();
    await page.keyboard.press("Enter");
  } else await inspect.click();
  await expect(card).toBeHidden();
  const cameraControls = page.getByRole("group", { name: "Camera controls" });
  await expect(cameraControls).toBeVisible();
  const back = page.getByRole("button", { name: "Return to results" });
  await expect(back).toBeVisible();
  await expect(back).toBeFocused();
  const backBox = (await back.boundingBox())!;
  const home = page.locator("#home");
  await expect(home).toBeVisible();
  await expect(home).toBeEnabled();
  const homeBox = (await home.boundingBox())!;
  expect(backBox.y + backBox.height).toBeLessThan(homeBox.y);
  const viewportSize = page.viewportSize()!;
  expect(backBox.x).toBeGreaterThanOrEqual(0);
  expect(backBox.y).toBeGreaterThanOrEqual(0);
  expect(backBox.x + backBox.width).toBeLessThanOrEqual(viewportSize.width);
  expect(backBox.y + backBox.height).toBeLessThanOrEqual(viewportSize.height);
  expect(
    await page.evaluate(
      ({ x, y }) =>
        document.elementFromPoint(x, y)?.id ??
        document.elementFromPoint(x, y)?.parentElement?.id,
      { x: backBox.x + backBox.width / 2, y: backBox.y + backBox.height / 2 },
    ),
  ).toBe("return-to-results");
  expect(await sidebar.evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  const unit = before.state.entities[0];
  if (!unit)
    throw new Error("Expected a surviving entity as a camera reference");
  const point = () =>
    page.evaluate((id) => window.__BAC__!.screenPoint(id), unit.id);
  const start = await point();
  expect(start).not.toBeNull();
  await page.locator("#minimap").click({ position: { x: 20, y: 20 } });
  await expect.poll(point).not.toEqual(start);
  const panned = await point();
  const field = page.locator("#game");
  await field.hover();
  await page.mouse.wheel(0, 150);
  await expect.poll(point).not.toEqual(panned);
  if (
    before.state.entities.some(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )
  ) {
    const awayFromHome = await point();
    await home.click();
    await expect.poll(point).not.toEqual(awayFromHome);
    expect(await snapshot()).toEqual(before);
  } else {
    await home.click({ trial: true });
  }
  await field.click({ button: "right" });
  const fitMap = cameraControls.getByRole("button", { name: "Fit map" });
  if (keyboard) {
    await fitMap.focus();
    await page.keyboard.press("Space");
  } else await fitMap.click();
  await cameraControls
    .getByRole("button", { name: "Zoom in", exact: true })
    .click();
  await page.keyboard.press("e");
  await page.keyboard.press("x");
  expect(await snapshot()).toEqual(before);
  await page.screenshot({ path: test.info().outputPath("inspect-view.png") });
  if (keyboard) await page.keyboard.press("Escape");
  else await back.click();
  await expect(card).toBeVisible();
  await expect(page.locator("#camera-controls")).toBeHidden();
  await expect(inspect).toBeFocused();
  expect(await sidebar.evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  expect(await card.locator(".result-summary").innerText()).toBe(summary);
  await expect(back).toBeHidden();
}

/** The whole card, its actions included, fits the current viewport. */
async function expectCardFits(page: Page, info: TestInfo, name: string) {
  const card = page.locator("#result-screen .start-card");
  const box = (await card.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  const overflow = await card.evaluate((element) => ({
    vertical: element.scrollHeight - element.clientHeight,
    horizontal: element.scrollWidth - element.clientWidth,
  }));
  expect(overflow.vertical).toBeLessThanOrEqual(0);
  expect(overflow.horizontal).toBeLessThanOrEqual(0);
  await expect(page.locator("#restart")).toBeInViewport();
  await expect(page.locator("#result-menu")).toBeInViewport();
  await page.screenshot({ path: info.outputPath(name) });
}

/**
 * Staged outcome: the test sets the listed headquarters to zero health, so
 * the next simulation tick removes them and decides the match, as their
 * destruction in combat would.
 */
async function stageHeadquartersLoss(page: Page, owners: number[]) {
  await page.evaluate(async (owners) => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    for (const owner of owners)
      view.state.entities.find(
        (e: { owner: number; kind: string }) =>
          e.owner === owner && e.kind === "headquarters",
      ).health = 0;
  }, owners);
  const end = await page.evaluate(() => window.__BAC__!.advance(1));
  expect(end.advanced).toBe(1);
}

test("result screen summarizes a real defeat, a staged victory and a staged draw without stale values", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Fixed seed: the guard below compares against a real computer match, and
  // each match gets a fresh seed (and supply-drop sequence) unless `?seed=`
  // fixes it, including the matches started by "Play again".
  await page.goto("/?seed=2026");
  await page.waitForFunction(() => !!window.__BAC__);

  // Match 1: actual defeat. Blue stays idle while the opponent attacks.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(end.outcome).toBe("red");
  const defeat = await expectSummary(page, "Command lost.");
  expect(defeat.you.lost).toBeGreaterThanOrEqual(1);
  await expectCardFits(page, info, "match-summary-defeat.png");
  await inspectFinalBattlefield(page);

  // Match 2: Play again resets the match; Blue produces through the real UI,
  // then a staged victory (Red's headquarters set to zero health).
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  for (let i = 0; i < 3; i++) await page.locator("#produce-soldier").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(900));
  // Red also loses one more unit than in match 1 (its scout can fall to
  // Blue's Sentinels there), so the stale-value guard below cannot pass or
  // fail by coincidence.
  await page.evaluate(
    async ({ count }) => {
      const path = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ path);
      const units = view.state.entities.filter(
        (e: { owner: number; kind: string }) =>
          e.owner === 1 && e.kind !== "headquarters",
      );
      for (const unit of units.slice(0, count)) unit.health = 0;
    },
    { count: defeat.red.lost },
  );
  await stageHeadquartersLoss(page, [1]);
  const victory = await expectSummary(page, "Victory.");
  expect(victory.you.produced).toBeGreaterThanOrEqual(1);
  expect(victory.red.lost).toBeGreaterThan(defeat.red.lost);
  // Guard: every counter and the time differ from match 1, so a summary that
  // kept match 1 values would fail above rather than pass by coincidence.
  expect(victory.tick).not.toBe(defeat.tick);
  expect(clock(victory.tick)).not.toBe(clock(defeat.tick));
  for (const key of KEYS) {
    expect(victory.you[key], `you ${key}`).not.toBe(defeat.you[key]);
    expect(victory.red[key], `red ${key}`).not.toBe(defeat.red[key]);
  }
  await expectCardFits(page, info, "match-summary-victory.png");
  await inspectFinalBattlefield(page, true);

  // Match 3: staged draw, both headquarters fall on the same tick.
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(1500));
  await stageHeadquartersLoss(page, [0, 1]);
  const draw = await expectSummary(page, "Mutual destruction.");
  expect(draw.outcome).toBe("draw");
  expect(draw.you.lost).toBeGreaterThanOrEqual(1);
  expect(draw.red.lost).toBeGreaterThanOrEqual(1);
  expect(clock(draw.tick)).not.toBe(clock(victory.tick));
  await expectCardFits(page, info, "match-summary-draw.png");
  await inspectFinalBattlefield(page);

  expect(errors).toEqual([]);
});

/**
 * The element can be brought into view by scrolling and then lies entirely
 * inside both the viewport and the visible box of the result overlay.
 */
async function expectReachable(page: Page, selector: string) {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const overlay = (await page.locator("#result-screen").boundingBox())!;
  const viewport = page.viewportSize()!;
  const edges = {
    top: box.y,
    bottom: box.y + box.height,
    left: box.x,
    right: box.x + box.width,
  };
  const visible = {
    top: Math.max(0, overlay.y),
    bottom: Math.min(viewport.height, overlay.y + overlay.height),
    left: Math.max(0, overlay.x),
    right: Math.min(viewport.width, overlay.x + overlay.width),
  };
  const message = `${selector} ${JSON.stringify(edges)} within ${JSON.stringify(visible)} (viewport ${viewport.width}x${viewport.height})`;
  expect(edges.top, message).toBeGreaterThanOrEqual(visible.top - 0.5);
  expect(edges.bottom, message).toBeLessThanOrEqual(visible.bottom + 0.5);
  expect(edges.left, message).toBeGreaterThanOrEqual(visible.left - 0.5);
  expect(edges.right, message).toBeLessThanOrEqual(visible.right + 0.5);
}

/** Scrolled to its top, the overlay shows the top of the card (nothing clipped above). */
async function expectCardTopReachable(page: Page) {
  const tops = await page.locator("#result-screen").evaluate((overlay) => {
    overlay.scrollTop = 0;
    const card = overlay.querySelector(".start-card")!;
    return {
      overlay: overlay.getBoundingClientRect().top,
      card: card.getBoundingClientRect().top,
    };
  });
  expect(tops.card, JSON.stringify(tops)).toBeGreaterThanOrEqual(
    tops.overlay - 0.5,
  );
}

test("result screen keeps the title and both actions reachable in short viewports", async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  const width = page.viewportSize()!.width;

  // Real defeat: Blue stays idle while the opponent attacks.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.setViewportSize({ width, height: 420 });
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(end.outcome).toBe("red");
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-title")).toHaveText("Command lost.");

  for (const height of [420, 520]) {
    await page.setViewportSize({ width, height });
    await expectCardTopReachable(page);
    for (const selector of ["#result-title", "#restart", "#result-menu"])
      await expectReachable(page, selector);
  }

  await page.locator("#result-menu").click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Take the field." }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
