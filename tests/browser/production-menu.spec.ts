import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS, UNIT_KINDS } from "../../packages/content/src/index";
import { groupProductionUnits } from "../../apps/web/src/ui/production-groups";

// The production menu groups unit tiles into collapsible categories with one
// detail line under them. Only the Sentinel category starts expanded.

const PROMPT = "Point or tab to a unit for details.";
const START_CREDITS = 360;
const GROUPS = groupProductionUnits();
const ORDERED_KINDS = GROUPS.flatMap((g) => g.kinds);
// The headquarters lists every category but Ships; a port lists only Ships.
const HQ_GROUPS = GROUPS.filter((g) => g.id !== "ships");
const HQ_KINDS = HQ_GROUPS.flatMap((g) => g.kinds);
const name = (kind: (typeof UNIT_KINDS)[number]) => DEFINITIONS[kind].name;
const describe = (kind: (typeof UNIT_KINDS)[number]) =>
  `${name(kind)} ${DEFINITIONS[kind].description}`;

/** What the idle line says when `credits` buy some units and not others. */
function idleText(credits: number): string {
  const blocked = HQ_KINDS.filter((k) => DEFINITIONS[k].cost > credits).sort(
    (a, b) => UNIT_KINDS.indexOf(a) - UNIT_KINDS.indexOf(b),
  );
  if (blocked.length === 0) return PROMPT;
  if (blocked.length === HQ_KINDS.length) return `${PROMPT}Not enough credits.`;
  return `${PROMPT}${blocked.map(name).join(", ")}: Not enough credits.`;
}

/** Enabled tiles in displayed group order. */
const affordable = (credits: number) =>
  HQ_KINDS.filter((k) => DEFINITIONS[k].cost <= credits);

async function expandAllGroups(page: Page) {
  for (const group of HQ_GROUPS) {
    const toggle = page.locator(`#production-group-toggle-${group.id}`);
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await toggle.click();
    }
  }
}

async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(page.locator("#produce-soldier")).toBeEnabled();
}

/**
 * Gives the unit in training a long build, so no queued unit finishes while
 * a test inspects the layout in real time (#347). The match keeps running,
 * so Cancel still works as it does in play.
 */
async function holdFrontOfQueue(page: Page, headquartersId: number) {
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const front = view.state.entities.find(
      (entity: { id: number }) => entity.id === id,
    ).queue[0];
    front.total = front.remaining = 20 * 60 * 60;
  }, headquartersId);
}

async function setCredits(page: Page, credits: number) {
  await page.evaluate(async (credits) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.players[0].credits = credits;
  }, credits);
}

/** Waits for two rendered frames, so the text checked is what is painted. */
async function settled(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
}

test("production categories start with only Infantry expanded, fit without scrolling, and toggle cleanly", async ({
  page,
}) => {
  await start(page);
  const sidebar = page.locator(".sidebar");
  expect(await sidebar.evaluate((e) => e.scrollTop)).toBe(0);
  const frame = (await sidebar.boundingBox())!;

  // One tile per unit across the ordered categories.
  const ids = await page
    .locator("#production-grid .production-button")
    .evaluateAll((tiles) => tiles.map((t) => t.id));
  expect(ids).toEqual(ORDERED_KINDS.map((k) => `produce-${k}`));

  // Only the Sentinel category starts expanded; the others start collapsed.
  // Ships are listed only at a port.
  await expect(
    page.locator('.production-group[data-group="ships"]'),
  ).toBeHidden();
  for (const group of HQ_GROUPS) {
    const toggle = page.locator(`#production-group-toggle-${group.id}`);
    const body = page.locator(`#production-group-body-${group.id}`);
    await expect(toggle).toHaveAttribute(
      "aria-expanded",
      String(group.defaultExpanded),
    );
    if (group.defaultExpanded) {
      await expect(body).toBeVisible();
    } else {
      await expect(body).toBeHidden();
    }
  }

  // Opening state (Sentinel group + collapsed headers + queue heading) fits without scrolling.
  const queue = (await page.locator(".queue-heading").boundingBox())!;
  const infantryBoxes = [];
  for (const kind of GROUPS[0]!.kinds) {
    const tile = page.locator(`#produce-${kind}`);
    await expect(tile).toBeVisible();
    infantryBoxes.push((await tile.boundingBox())!);
  }
  for (const box of [...infantryBoxes, queue]) {
    expect(box.y).toBeGreaterThanOrEqual(frame.y);
    expect(box.y + box.height).toBeLessThanOrEqual(frame.y + frame.height);
  }

  // Keyboard Enter expands a collapsed category, and clicking collapses it back.
  const vehiclesToggle = page.locator("#production-group-toggle-vehicles");
  await vehiclesToggle.focus();
  await page.keyboard.press("Enter");
  await expect(vehiclesToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#produce-tank")).toBeVisible();

  await expandAllGroups(page);
  const first = (await page.locator(`#produce-${HQ_KINDS[0]}`).boundingBox())!;
  for (const kind of HQ_KINDS) {
    const tile = page.locator(`#produce-${kind}`);
    await expect(tile).toBeVisible();
    const box = (await tile.boundingBox())!;
    expect(box.width).toBeCloseTo(first.width, 0);
    expect(box.height).toBeCloseTo(first.height, 0);
    const definition = DEFINITIONS[kind];
    await expect(tile).toContainText(definition.name);
    await expect(tile).toContainText(`◆ ${definition.cost}`);
    await expect(tile).toContainText(`${definition.buildTicks / 20} sec`);
    await expect(tile).not.toContainText(definition.description);
  }

  // Collapsing Infantry hides its tiles without affecting other categories.
  const infantryToggle = page.locator("#production-group-toggle-infantry");
  await infantryToggle.click();
  await expect(infantryToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#produce-soldier")).toBeHidden();
  await expect(page.locator("#produce-tank")).toBeVisible();
});

test("the first queued unit and its cancel button fit below the full roster", async ({
  page,
}) => {
  await start(page);
  const sidebar = page.locator(".sidebar");
  await page.locator("#produce-soldier").click();
  const row = page.locator("#queue .queue-item").first();
  await expect(row).toContainText(name("soldier"));
  const cancel = row.getByRole("button");
  await expect(cancel).toBeEnabled();
  const panel = (await sidebar.boundingBox())!;
  for (const element of [row, cancel]) {
    const bounds = (await element.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(panel.y);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      panel.y + panel.height,
    );
  }
  expect(await sidebar.evaluate((e) => e.scrollTop)).toBe(0);
  await cancel.click();
  await expect(row).toHaveCount(0);
});

test("the detail line follows the pointer and explains blocked units", async ({
  page,
}) => {
  await start(page);
  await expandAllGroups(page);
  const detail = page.locator("#production-detail");
  // At the opening, units the starting credits cannot buy are listed.
  await expect(detail).toHaveText(idleText(START_CREDITS));
  await page.locator("#produce-tank").hover();
  await expect(detail).toHaveText(describe("tank"));
  await page.locator("#produce-harvester").hover();
  await expect(detail).toHaveText(describe("harvester"));

  // Spend the starting credits on a Harvester and a Sentinel; what is left
  // buys no unit.
  const left =
    START_CREDITS - DEFINITIONS.harvester.cost - DEFINITIONS.soldier.cost;
  expect(affordable(left)).toEqual([]);
  await page.locator("#produce-harvester").click();
  await page.locator("#produce-soldier").click();
  await expect(page.locator("#produce-soldier")).toBeDisabled();
  // A disabled tile still shows its details, with the reason, and the
  // reason stays on the tile for assistive technology.
  await page.locator("#produce-soldier").hover({ force: true });
  await expect(detail).toHaveText(`${describe("soldier")}Not enough credits.`);
  await expect(page.locator("#production-detail em")).toHaveText(
    "Not enough credits.",
  );
  await expect(page.locator("#produce-soldier")).toHaveAttribute(
    "aria-description",
    `${DEFINITIONS.soldier.description}. Not enough credits.`,
  );
  await expect(page.locator("#unavailable-soldier")).toHaveText(
    "Not enough credits.",
  );
  // Away from the grid, the line keeps the prompt and still says why units
  // are blocked: a reason never depends on hovering a tile.
  await page.locator("#selection-title").hover();
  await expect(detail).toHaveText(idleText(left));

  // Income makes a Sentinel affordable again: its tile is enabled, it
  // leaves the blocked list, and it takes keyboard focus normally.
  const income = DEFINITIONS.soldier.cost;
  await setCredits(page, income);
  await expect(page.locator("#produce-soldier")).toBeEnabled();
  await expect(detail).toHaveText(idleText(income));
  await page.locator("#produce-soldier").focus();
  await expect(page.locator("#produce-soldier")).toBeFocused();
  await expect(detail).toHaveText(describe("soldier"));
});

test("keyboard focus takes over from a parked pointer, and Enter queues", async ({
  page,
}) => {
  await start(page);
  await expandAllGroups(page);
  const detail = page.locator("#production-detail");
  const order = affordable(START_CREDITS);
  const [first, second, third] = order;
  expect(third).toBeDefined();
  // Walk the native tab order, including group headers and repeat toggles
  // for units whose Buy button is disabled.
  const tabOrder = HQ_GROUPS.flatMap(({ id, kinds }) => [
    `production-group-toggle-${id}`,
    ...kinds.flatMap((kind) => [
      ...(order.includes(kind) ? [`produce-${kind}`] : []),
      `repeat-${kind}`,
    ]),
  ]);
  const tabFromUnitToUnit = async (from: string, to: string) => {
    const start = tabOrder.indexOf(`produce-${from}`);
    const end = tabOrder.indexOf(`produce-${to}`);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    for (const id of tabOrder.slice(start + 1, end + 1)) {
      await page.keyboard.press("Tab");
      await expect(page.locator(`#${id}`)).toBeFocused();
    }
  };
  // The review's case: hover the first tile and leave the pointer there,
  // focus it, then press Tab. The newly focused tile is what is painted.
  await page.locator(`#produce-${first}`).hover();
  await expect(detail).toHaveText(describe(first!));
  await page.locator(`#produce-${first}`).focus();
  await tabFromUnitToUnit(first!, second!);
  await settled(page);
  await expect(detail).toHaveText(describe(second!));
  // Content scrolling or reflowing under the resting cursor makes the
  // browser send a pointer move at the same spot. It is not the player
  // moving the mouse, so the focused tile stays shown.
  const parked = (await page.locator(`#produce-${first}`).boundingBox())!;
  const at = {
    x: parked.x + parked.width / 2,
    y: parked.y + parked.height / 2,
  };
  await page.mouse.move(at.x, at.y);
  await page.locator(`#produce-${first}`).focus();
  await tabFromUnitToUnit(first!, second!);
  await page.evaluate(({ x, y }) => {
    const grid = document.getElementById("production-grid")!;
    grid.dispatchEvent(
      new PointerEvent("pointermove", {
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  }, at);
  await settled(page);
  await expect(detail).toHaveText(describe(second!));
  await page.waitForTimeout(300);
  await settled(page);
  await expect(detail).toHaveText(describe(second!));
  // A real pointer move takes the line back, here onto the first tile.
  await page.mouse.move(parked.x + 10, parked.y + 10);
  await expect(detail).toHaveText(describe(first!));
  // Tabbing onto the next affordable unit lets focus take over again.
  await tabFromUnitToUnit(second!, third!);
  await settled(page);
  await expect(detail).toHaveText(describe(third!));
  // Re-entering after leaving the grid follows the pointer again.
  const outside = (await page.locator("#selection-title").boundingBox())!;
  await page.mouse.move(outside.x + 5, outside.y + 5);
  await expect(detail).toHaveText(describe(third!));
  await page.mouse.move(parked.x + 10, parked.y + 10);
  await settled(page);
  await expect(detail).toHaveText(describe(first!));
  // Native Enter buys the focused unit.
  await page.locator(`#produce-${first}`).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#queue-count")).toHaveText("1 / 5");
  await expect(page.locator("#queue")).toContainText(name(first!));
});

test("with the headquarters selected and a full queue, the grid stays whole and a queued unit can be cancelled", async ({
  page,
}) => {
  await start(page);
  await expandAllGroups(page);
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#airstrike")).toBeVisible();
  const queued = UNIT_KINDS.slice(0, 5);
  await setCredits(
    page,
    queued.reduce((sum, k) => sum + DEFINITIONS[k].cost, 0) + 100,
  );
  await page.locator(`#produce-${queued[0]}`).click();
  await expect(page.locator("#queue-count")).toHaveText("1 / 5");
  await holdFrontOfQueue(page, 1);
  for (const kind of queued.slice(1))
    await page.locator(`#produce-${kind}`).click();
  await expect(page.locator("#queue-count")).toHaveText("5 / 5");
  await expect(page.locator("#queue .queue-item")).toHaveCount(5);
  // A full queue blocks every tile with the same reason, said once. The
  // pointer still rests on the last tile clicked, which shows that tile.
  await expect(page.locator("#production-detail")).toHaveText(
    `${describe(queued[4]!)}Production queue is full.`,
  );
  await page.locator("#selection-title").hover();
  await expect(page.locator("#production-detail")).toHaveText(
    `${PROMPT}Production queue is full.`,
  );
  // Every tile keeps its size; the queue and Cancel are reached by
  // scrolling the sidebar, and Cancel removes the last unit.
  // Ships are listed only at a port, so the headquarters shows the rest.
  const tiles = page.locator(".production-button:visible");
  await expect(tiles).toHaveCount(HQ_KINDS.length);
  const first = (await tiles.nth(0).boundingBox())!;
  for (let i = 1; i < HQ_KINDS.length; i++) {
    const box = (await tiles.nth(i).boundingBox())!;
    expect(box.height).toBeCloseTo(first.height, 0);
    expect(box.width).toBeCloseTo(first.width, 0);
  }
  // Each queued unit has its own Cancel (#162); the last row's is reached
  // by scrolling the sidebar and removes that unit, keeping the others.
  const last = page.locator("#queue .queue-item").nth(4);
  const cancel = last.locator(".queue-cancel");
  await cancel.scrollIntoViewIfNeeded();
  await expect(cancel).toBeInViewport();
  await expect(cancel).toHaveAttribute(
    "aria-label",
    new RegExp(`^Cancel ${name(queued[4]!)} · Refund \\d+ credits$`),
  );
  await cancel.click();
  await expect(page.locator("#queue-count")).toHaveText("4 / 5");
  await expect(page.locator("#queue .queue-item strong")).toHaveText(
    queued.slice(0, 4).map(name),
  );
});
