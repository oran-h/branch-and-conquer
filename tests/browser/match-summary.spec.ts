import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { MatchTip } from "../../apps/web/src/ui/match-tip";
import { resultAnnouncementText } from "../../apps/web/src/ui/result-announcement";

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
  /** Blue's unspent credits, formatted by the page's own toLocaleString. */
  creditsText: string;
  /** The page's `matchTip` of the final snapshot (`null` when none applies). */
  tip: MatchTip | null;
}

// Same tick-to-mm:ss convention as the HUD match clock (20 ticks/second).
const clock = (tick: number) => {
  const seconds = Math.floor(tick / 20);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

const finalState = (page: Page): Promise<Final> =>
  page.evaluate(async () => {
    // Evaluated in the page, so the tip uses the browser's locale.
    const path = "/src/ui/match-tip.ts";
    const { matchTip } = await import(/* @vite-ignore */ path);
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
      creditsText: state.players[0].credits.toLocaleString(),
      tip: matchTip(state) as MatchTip | null,
    };
  });

/**
 * The snapshot numbers each rule's text must quote, formatted exactly as the
 * summary table shows them.
 */
const tipNumbers = (final: Final, rule: MatchTip["rule"]): string[] => {
  const { you, red } = final.text;
  // A Blue that produced nothing is named in words rather than as "0".
  const yours =
    final.you.produced === 0 ? "you produced none" : `to your ${you.produced}`;
  return {
    "unspent-credits": [final.creditsText, red.produced, yours],
    "production-gap": [red.produced, yours],
    "economy-gap": [red.gathered, you.gathered],
    losses: [you.lost, red.lost],
  }[rule];
};

/**
 * The tip below the summary table matches the final snapshot: the same text
 * as `matchTip`, quoting that match's real numbers formatted like the table,
 * or hidden when no rule applies.
 */
async function openMatchDetails(page: Page): Promise<void> {
  const details = page.locator("#result-details");
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open)))
    await details.locator("summary").click();
}

async function expectTip(page: Page, final: Final) {
  await openMatchDetails(page);
  const tip = page.locator("#result-tip");
  expect(
    await tip.evaluate((element) => [
      element.previousElementSibling?.className,
      element.nextElementSibling?.id,
    ]),
  ).toEqual(["result-summary", "result-bests"]);
  // The table keeps its existing 8px gap above the tip or the bests.
  await expect(page.locator(".result-summary")).toHaveCSS(
    "margin-bottom",
    "8px",
  );
  if (!final.tip) {
    await expect(tip).toBeHidden();
    await expect(tip).toHaveText("");
    return;
  }
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText(final.tip.text);
  for (const value of tipNumbers(final, final.tip.rule))
    expect(final.tip.text).toContain(value);
}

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

  await openMatchDetails(page);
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
  await expectTip(page, final);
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

/** The whole card, all three of its actions included, fits the current viewport. */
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
  for (const action of ["#restart", "#inspect-battlefield", "#result-menu"])
    await expect(page.locator(action)).toBeInViewport();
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

test("result screen hides the coaching tip when no rule applies, without keeping the last match's tip", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);

  // Match 1: actual defeat with idle Blue, which ends with a tip.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(end.outcome).toBe("red");
  const defeat = await expectSummary(page, "Command lost.");
  expect(defeat.tip).not.toBeNull();
  await expect(page.locator("#result-tip")).toBeVisible();

  // Match 2: Red's headquarters falls on the first tick. Nobody has gathered,
  // produced or spent anything yet, so no rule applies and the tip is hidden.
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stageHeadquartersLoss(page, [1]);
  const victory = await expectSummary(page, "Victory.");
  expect(victory.tip).toBeNull();
  await expect(page.locator("#result-tip")).toBeHidden();
  await expectCardFits(page, info, "match-tip-none.png");

  expect(errors).toEqual([]);
});

type Counters = Partial<Record<Key | "credits", number>>;

/**
 * Final counters that select each rule with its longest realistic text
 * (six-digit amounts, five-digit unit counts). Unset counters are zero.
 */
const LONGEST_TIPS: Record<MatchTip["rule"], { you: Counters; red: Counters }> =
  {
    "unspent-credits": { you: { credits: 999_999 }, red: { produced: 99_999 } },
    "production-gap": {
      you: { produced: 49_999 },
      red: { produced: 99_999 },
    },
    "economy-gap": {
      you: { gathered: 666_666 },
      red: { gathered: 999_999 },
    },
    losses: { you: { lost: 99_998 }, red: { lost: 49_998 } },
  };

/** Staged counters: the test overwrites both players' final counters. */
async function stageCounters(page: Page, you: Counters, red: Counters) {
  await page.evaluate(
    async ({ you, red }) => {
      const path = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ path);
      const zero = { credits: 0, gathered: 0, produced: 0, lost: 0 };
      Object.assign(view.state.players[0], zero, you);
      Object.assign(view.state.players[1], zero, red);
    },
    { you, red },
  );
}

test("the longest tip of every rule keeps every result action in view", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const outcomes = [
    // The first victory also shows "New best" cues, the tallest bests block.
    { name: "victory", losers: [1], title: "Victory." },
    // The defeat description wraps to two lines.
    { name: "defeat", losers: [0], title: "Command lost." },
    // The draw has the longest title.
    { name: "draw", losers: [0, 1], title: "Mutual destruction." },
  ];
  let first = true;
  for (const outcome of outcomes)
    for (const [rule, { you, red }] of Object.entries(LONGEST_TIPS)) {
      if (!first) {
        await page.getByRole("button", { name: /Play again/ }).click();
        await expect(page.locator("#result-screen")).toBeHidden();
      }
      first = false;
      await page.getByRole("button", { name: /^Pause/ }).click();
      await stageCounters(page, you, red);
      await stageHeadquartersLoss(page, outcome.losers);
      const final = await expectSummary(page, outcome.title);
      // The economy rule does not apply to a victory, so that card has no tip.
      const expected =
        outcome.name === "victory" && rule === "economy-gap" ? null : rule;
      expect(final.tip?.rule ?? null, `${outcome.name} ${rule}`).toBe(expected);
      await expectCardFits(page, info, `match-tip-${outcome.name}-${rule}.png`);
    }
  expect(errors).toEqual([]);
});

test("Tab reaches every result action under the longest tip at 1366x768", async ({
  page,
}, info) => {
  // The size is set explicitly; a second project would only repeat it.
  test.skip(info.project.name !== "desktop", "runs once at 1366x768");
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const { you, red } = LONGEST_TIPS["unspent-credits"];
  await stageCounters(page, you, red);
  await stageHeadquartersLoss(page, [0]);
  const final = await expectSummary(page, "Command lost.");
  expect(final.tip?.rule).toBe("unspent-credits");
  await expect(page.locator("#result-tip")).toBeVisible();

  // Start with nothing focused and tab forward, as a keyboard player would.
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  const restart = page.locator("#restart");
  for (let presses = 0; ; presses++) {
    if (await restart.evaluate((el) => el === document.activeElement)) break;
    expect(presses, "Tab presses before Play again").toBeLessThan(100);
    await page.keyboard.press("Tab");
  }
  // Every visible result action follows in tab order (main may add more, such
  // as the replay buttons): Play again first, then Inspect battlefield, Main
  // menu last. Each is fully visible and reachable by scrolling the overlay.
  const actions = await page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        "#result-screen .result-actions button",
      ),
    ]
      .filter((button) => !button.hidden)
      .map((button) => `#${button.id}`),
  );
  expect(actions.slice(0, 2)).toEqual(["#restart", "#inspect-battlefield"]);
  expect(actions.at(-1)).toBe("#result-menu");
  for (const [index, selector] of actions.entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    const action = page.locator(selector);
    await expect(action).toBeFocused();
    await expect(action).toBeInViewport({ ratio: 1 });
    await expectReachable(page, selector);
    await expect(action).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Take the field." }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("a Survival result shows no coaching tip, even right after a skirmish tip", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  const { you, red } = LONGEST_TIPS["unspent-credits"];

  // Skirmish: these counters earn the unspent-credits tip.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stageCounters(page, you, red);
  await stageHeadquartersLoss(page, [0]);
  const skirmish = await expectSummary(page, "Command lost.");
  expect(skirmish.tip?.rule).toBe("unspent-credits");
  await expect(page.locator("#result-tip")).toBeVisible();

  // Survival with the same counters: no tip, and nothing left from above.
  await page.getByRole("button", { name: "Main menu" }).click();
  await page.locator("#mode-survival").click();
  await expect(page.locator("#start")).toContainText("Start survival");
  await page.locator("#start").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stageCounters(page, you, red);
  await stageHeadquartersLoss(page, [0]);
  const survival = await expectSummary(page, "Command lost.");
  await expect(page.locator("#result-eyebrow")).toHaveText("SURVIVAL COMPLETE");
  await expect(page.locator("#result-bests")).toBeHidden();
  expect(survival.tip).toBeNull();
  await expect(page.locator("#result-tip")).toBeHidden();
  await expect(page.locator("#result-tip")).toHaveText("");
  expect(errors).toEqual([]);
});

/** Records every write to the result live region, as its full text after it. */
async function recordAnnouncements(page: Page) {
  await page.evaluate(() => {
    const region = document.getElementById("result-announcement")!;
    const log: string[] = [];
    (window as unknown as { announcements: string[] }).announcements = log;
    new MutationObserver((records) => {
      for (let i = 0; i < records.length; i++)
        log.push(region.textContent ?? "");
    }).observe(region, { childList: true, characterData: true, subtree: true });
  });
}
const announcements = (page: Page) =>
  page.evaluate(() => [
    ...(window as unknown as { announcements: string[] }).announcements,
  ]);

/** The announcement the visible card should produce, read from the card. */
async function cardAnnouncement(page: Page): Promise<string> {
  const read = async (id: string) =>
    (await page.locator(`#${id}`).textContent()) ?? "";
  const rows = [];
  for (const key of KEYS)
    rows.push({
      label: LABELS[key],
      you: await read(`result-you-${key}`),
      red: await read(`result-red-${key}`),
    });
  return resultAnnouncementText({
    heading: await read("result-eyebrow"),
    title: await read("result-title"),
    description: await read("result-description"),
    time: await read("result-time"),
    rows,
    tip: (await page.locator("#result-tip").isVisible())
      ? await read("result-tip")
      : null,
  });
}

/**
 * The result keeps updating at the UI's 100 ms interval while it is shown;
 * call `showResult` directly as well, then let the timer run several times.
 */
async function repeatResultUpdates(page: Page) {
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const screen = "/src/ui/result-screen.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const { showResult } = await import(/* @vite-ignore */ screen);
    for (let i = 0; i < 5; i++) showResult(view.state);
  });
  // A bounded wait for absence: no further write may happen meanwhile.
  await page.waitForTimeout(500);
}

test("each result is announced once to screen readers, without stale advice", async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  const region = page.locator("#result-announcement");
  // A polite, atomic status outside the result overlay, empty before a result.
  await expect(region).toHaveAttribute("role", "status");
  await expect(region).toHaveAttribute("aria-live", "polite");
  await expect(region).toHaveAttribute("aria-atomic", "true");
  await expect(page.locator("#result-screen #result-announcement")).toHaveCount(
    0,
  );
  await expect(region).toHaveText("");
  await recordAnnouncements(page);

  // Result 1: a defeat with a tip.
  const { you, red } = LONGEST_TIPS["unspent-credits"];
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stageCounters(page, you, red);
  await stageHeadquartersLoss(page, [0]);
  const defeat = await expectSummary(page, "Command lost.");
  expect(defeat.tip?.rule).toBe("unspent-credits");
  const first = await cardAnnouncement(page);
  expect(first).toContain(`Tip: ${defeat.tip!.text}`);
  await expect.poll(() => announcements(page)).toEqual([first]);
  // In the accessibility tree: one status that holds the whole result.
  const status = page.getByRole("status").filter({ hasText: "Command lost." });
  await expect(status).toHaveCount(1);
  await expect(status).toHaveText(first);
  // The whole result as one status node (quoted, as it contains colons).
  expect(await region.ariaSnapshot()).toBe(`- status: "${first}"`);

  // The same ended result, shown again and again: still one announcement.
  await repeatResultUpdates(page);
  expect(await announcements(page)).toEqual([first]);

  // Inspect battlefield and back: no repeat, and the advice is still this
  // match's own.
  await page.getByRole("button", { name: "Inspect battlefield" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(region).toHaveText(first);
  await page.keyboard.press("Escape");
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-tip")).toHaveText(defeat.tip!.text);
  await repeatResultUpdates(page);
  expect(await announcements(page)).toEqual([first]);

  // Result 2, the next match: cleared while it plays, then a new
  // announcement without a tip.
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect.poll(() => announcements(page)).toEqual([first, ""]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stageHeadquartersLoss(page, [1]);
  const victory = await expectSummary(page, "Victory.");
  expect(victory.tip).toBeNull();
  const second = await cardAnnouncement(page);
  expect(second).not.toContain("Tip");
  expect(second).not.toContain(defeat.tip!.text);
  await expect.poll(() => announcements(page)).toEqual([first, "", second]);
  await repeatResultUpdates(page);
  expect(await announcements(page)).toEqual([first, "", second]);

  // Result 3, Survival with counters that would earn a skirmish tip.
  await page.getByRole("button", { name: "Main menu" }).click();
  await expect.poll(() => announcements(page)).toEqual([first, "", second, ""]);
  await page.locator("#mode-survival").click();
  await expect(page.locator("#start")).toContainText("Start survival");
  await page.locator("#start").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stageCounters(page, you, red);
  await stageHeadquartersLoss(page, [0]);
  const survival = await expectSummary(page, "Command lost.");
  expect(survival.tip).toBeNull();
  const third = await cardAnnouncement(page);
  expect(third).toMatch(/^Survival complete\. Command lost\. Waves survived/);
  expect(third).not.toContain("Tip");
  await expect
    .poll(() => announcements(page))
    .toEqual([first, "", second, "", third]);
  await repeatResultUpdates(page);
  expect(await announcements(page)).toEqual([first, "", second, "", third]);
  expect(errors).toEqual([]);
});

test("a Combat Laboratory result shows no coaching tip and announces none", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.locator("#menu-tools-toggle").click();
  const open = page.locator("#start-laboratory");
  await expect(open).toBeEnabled();
  await open.click();
  await page.locator("#laboratory-fight").click();
  await expect(page.locator("#laboratory-dialog")).toBeHidden();
  // Counters that would earn the unspent-credits tip in a skirmish.
  const { you, red } = LONGEST_TIPS["unspent-credits"];
  await stageCounters(page, you, red);
  // The laboratory's tick limit is 3,600 ticks; play the fight to its end.
  await page.evaluate(() => {
    for (
      let step = 0;
      step < 10 && window.__BAC__!.snapshot().state.outcome === "playing";
      step++
    )
      window.__BAC__!.advance(500);
  });
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-eyebrow")).toHaveText("COMBAT LABORATORY");
  await expect(page.locator("#result-tip")).toBeHidden();
  await expect(page.locator("#result-tip")).toHaveText("");
  // The screen-reader announcement still reads the result, without a tip.
  const region = page.locator("#result-announcement");
  await expect(region).toHaveText(/^Combat laboratory\. /);
  await expect(region).not.toContainText("Tip");
  await expect(region).toHaveText(await cardAnnouncement(page));
  expect(errors).toEqual([]);
});

test.describe("in a German browser", () => {
  test.use({ locale: "de-DE" });

  test("the tip formats numbers exactly like the summary table", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.waitForFunction(() => !!window.__BAC__);
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.getByRole("button", { name: /^Pause/ }).click();
    await stageCounters(page, { gathered: 3100 }, { gathered: 4650 });
    await stageHeadquartersLoss(page, [0]);
    const final = await expectSummary(page, "Command lost.");
    expect(final.tip?.rule).toBe("economy-gap");
    // German groups thousands with a period; table and tip agree.
    await expect(page.locator("#result-you-gathered")).toHaveText("3.100");
    await expect(page.locator("#result-red-gathered")).toHaveText("4.650");
    await expect(page.locator("#result-tip")).toHaveText(
      "Next match, train extra Harvesters early: Red gathered 4.650 credits to your 3.100.",
    );
    expect(errors).toEqual([]);
  });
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

test("result screen keeps the title and every action reachable in short viewports", async ({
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
    for (const selector of [
      "#result-title",
      "#restart",
      "#inspect-battlefield",
      "#result-menu",
    ])
      await expectReachable(page, selector);
  }

  await page.locator("#result-menu").click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Take the field." }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
