import { expect, test, type Page } from "@playwright/test";
import { exploreBattlefield } from "./fog";
import { restartFromPause, resumeMatch } from "./match-controls";
import {
  HARVEST_AMOUNT,
  HARVEST_CAPACITY,
  HARVEST_TICKS,
} from "../../packages/content/src/index";

const PLAYER_HQ = 1;
const ENEMY_HQ = 6;
/** The normal ten-second deadline for readiness waits (docs/testing.md). */
const WAIT = { timeout: 10000 };
const HINT = "Press B to return to your previous view.";

type View = { x: number; y: number; halfW: number; halfH: number };

/**
 * The world point at the centre of the battlefield, derived independently of
 * the camera code from where both headquarters are drawn (as in
 * view-bookmark.spec.ts).
 */
async function currentView(page: Page): Promise<View> {
  return page.evaluate(
    ([a, b]: [number, number]) => {
      const bac = window.__BAC__!;
      const entities = bac.snapshot().state.entities;
      const wa = entities.find((e) => e.id === a)!,
        wb = entities.find((e) => e.id === b)!;
      const sa = bac.screenPoint(a)!,
        sb = bac.screenPoint(b)!;
      const scale =
        Math.hypot(sb.x - sa.x, sb.y - sa.y) /
        Math.hypot(wb.x - wa.x, wb.y - wa.y);
      const r = document.getElementById("game")!.getBoundingClientRect();
      return {
        x: wa.x + (r.left + r.width / 2 - sa.x) / scale,
        y: wa.y + (r.top + r.height / 2 - sa.y) / scale,
        halfW: r.width / 2 / scale,
        halfH: r.height / 2 / scale,
      };
    },
    [PLAYER_HQ, ENEMY_HQ] as [number, number],
  );
}

const drawn = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.viewDrawn(), null, WAIT);

async function start(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(
    (id) => !!window.__BAC__?.screenPoint(id),
    PLAYER_HQ,
  );
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  return errors;
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const feed = (page: Page) => page.evaluate(() => window.__BAC__!.eventFeed());
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);

/** Staged: kills an enemy Sentinel through the real per-tick pipeline. */
async function killEnemySentinel(page: Page, id: number): Promise<void> {
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { state: { entities: { id: number; health: number }[] } };
    };
    view.state.entities.find((e) => e.id === id)!.health = 0;
  }, id);
}

test("the live Events feed keeps its choice until a new match starts", async ({
  page,
}, info) => {
  await start(page);
  const train = async (kind: string, ticks: number) => {
    await page.locator(`#produce-${kind}`).click();
    await page.getByRole("button", { name: /^Pause/ }).click();
    await advance(page, ticks);
  };
  await train("soldier", 120);

  const summary = page.locator("#event-feed-heading");
  const list = page.locator("#event-feed-list");
  const events = list.locator('button[data-kind="unit-produced"]');
  const sentinel = events.getByText("Sentinel produced", { exact: true });
  await expect(sentinel).toBeVisible();
  await summary.click();
  await expect(summary).toBeVisible();
  await expect(list).toBeHidden();
  await page.screenshot({ path: info.outputPath("events-collapsed.png") });

  await resumeMatch(page);
  await train("shielded-sentinel", 180);
  const shielded = events.getByText("Shielded Sentinel produced", {
    exact: true,
  });
  await expect(shielded).toHaveCount(1);
  await expect(shielded).toBeHidden();
  await summary.press("Space");
  await expect(shielded).toBeVisible();
  await expect(page.getByRole("button", { name: /^Resume/ })).toBeVisible();

  await summary.click();
  await restartFromPause(page);
  await expect(page.locator("#paused-banner")).toBeHidden();
  await train("soldier", 120);
  await expect(shielded).toHaveCount(0);
  await expect(sentinel).toBeVisible();
  await page.screenshot({
    path: info.outputPath("events-expanded-after-restart.png"),
  });
  const before = await currentView(page);
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: box.width * 0.85, y: box.height * 0.4 },
  });
  await expect
    .poll(async () => (await currentView(page)).x, WAIT)
    .toBeGreaterThan(before.x + 1000);
  const away = await currentView(page);
  await sentinel.click();
  await expect(page.locator("#message")).toHaveText(HINT);
  await expect
    .poll(async () => (await currentView(page)).x, WAIT)
    .toBeLessThan(away.x - 1000);
});

test("a research line appears on the exact tick, and clicking it jumps the camera to the headquarters", async ({
  page,
}) => {
  // The match clock follows wall time, so a slow machine lets game time pass
  // between native clicks; the exact-tick steps below pause first.
  test.setTimeout(180000);
  const errors = await start(page);
  const list = page.locator("#event-feed-list");
  // One feed on the page: a second copy would share the id the panel reads.
  await expect(page.locator("#event-feed")).toHaveCount(1);
  await expect(page.locator("#event-feed-list")).toHaveCount(1);
  // Control: a fresh match lists no loss, building, research or kill line.
  // Harvester deliveries are left out: the first can land within seconds.
  const notDelivery = async () =>
    (await feed(page)).filter((l) => l.kind !== "delivery");
  expect(await notDelivery()).toEqual([]);
  await expect(list.locator('button:not([data-kind="delivery"])')).toHaveCount(
    0,
  );

  const hqPoint = (await page.evaluate(() => window.__BAC__!.screenPoint(1)))!;
  await page.mouse.click(hqPoint.x, hqPoint.y);
  await page.getByRole("button", { name: /Sentinel Weapons/ }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  if ((await state(page)).players[0].upgrades["sentinel-weapons"] === undefined)
    await advance(page, 1);
  const started = await state(page);
  const ready = started.players[0].upgrades["sentinel-weapons"]!;

  // One tick short of completion there is no line; one more tick adds it.
  await advance(page, ready - started.tick - 1);
  expect((await state(page)).tick).toBe(ready - 1);
  const research = async () =>
    (await feed(page)).filter((l) => l.kind === "research");
  expect(await research()).toEqual([]);
  await advance(page, 1);
  const hq = started.entities.find((e) => e.id === PLAYER_HQ)!;
  expect(await research()).toMatchObject([
    {
      kind: "research",
      text: "Sentinel Weapons researched",
      tick: ready - 1,
      at: { x: hq.x, y: hq.y },
    },
  ]);
  // The Harvesters delivered meanwhile; research is the newest line.
  expect((await feed(page))[0]!.kind).toBe("research");
  const line = list.locator('button[data-kind="research"]');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("Sentinel Weapons researched");

  // Move the camera toward the enemy, the way a player would.
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  const before = await currentView(page);
  await minimap.click({
    position: { x: box.width * 0.85, y: box.height * 0.4 },
  });
  await expect
    .poll(async () => {
      const v = await currentView(page);
      return Math.hypot(v.x - before.x, v.y - before.y) > 1000;
    }, WAIT)
    .toBe(true);
  await drawn(page);
  const away = await currentView(page);
  const distance = (v: View) => Math.hypot(v.x - hq.x, v.y - hq.y);

  await line.click();
  await expect
    .poll(async () => distance(await currentView(page)), WAIT)
    .toBeLessThan(distance(away) - 1000);
  await drawn(page);
  const after = await currentView(page);
  // The headquarters is on screen. The camera bounds can stop the centre short.
  expect(Math.abs(after.x - hq.x)).toBeLessThan(after.halfW);
  expect(Math.abs(after.y - hq.y)).toBeLessThan(after.halfH);
  await expect(page.locator("#message")).toHaveText(HINT);
  expect(errors).toEqual([]);
});

test("a kill in the shroud is not listed, the same kind of kill on explored ground is", async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors = await start(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 1);
  // Only kill lines matter here; a Harvester delivery may also be listed.
  const kills = async () =>
    (await feed(page)).filter((l) => l.kind === "enemy-destroyed");
  const killButtons = page.locator(
    '#event-feed-list button[data-kind="enemy-destroyed"]',
  );
  const enemies = (await state(page)).entities.filter(
    (e) => e.owner === 1 && e.kind === "soldier",
  );
  expect(enemies.length).toBeGreaterThanOrEqual(2);
  const [hidden, seen] = enemies;
  const unexplored = await page.evaluate((e) => {
    const s = window.__BAC__!.snapshot().state;
    const tile = Math.floor(e.y / 1000) * s.map.width + Math.floor(e.x / 1000);
    return s.explored[0][tile] === 0;
  }, hidden!);
  expect(unexplored).toBe(true);

  // The kill is real: the enemy's loss counter moves and it leaves the state.
  const lostBefore = (await state(page)).players[1].lost;
  await killEnemySentinel(page, hidden!.id);
  await advance(page, 1);
  const afterHidden = await state(page);
  expect(afterHidden.players[1].lost).toBe(lostBefore + 1);
  expect(afterHidden.entities.some((e) => e.id === hidden!.id)).toBe(false);
  expect(await kills()).toEqual([]);
  await expect(killButtons).toHaveCount(0);

  // Control: with the ground explored, the same pipeline lists the kill, and
  // exploring later did not make the earlier hidden kill appear.
  await exploreBattlefield(page);
  await advance(page, 1);
  expect(await kills()).toEqual([]);
  await killEnemySentinel(page, seen!.id);
  await advance(page, 1);
  expect(await kills()).toMatchObject([
    { kind: "enemy-destroyed", text: "Enemy Sentinel destroyed" },
  ]);
  await expect(killButtons).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("event history retains expired events and filters them", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 500);
  await page.locator("#event-history summary").focus();
  await page.keyboard.press("Enter");
  const history = page.locator("#event-history-list");
  await expect(history.locator('[data-kind="delivery"]').first()).toBeVisible();
  await page.locator("#event-history-filter").selectOption("combat");
  await expect(page.locator("#event-history-empty")).toBeVisible();
  await page.locator("#event-history-filter").selectOption("economy");
  await expect(history.locator('[data-kind="delivery"]').first()).toBeVisible();
  await advance(page, 700);
  await expect(history.locator('[data-kind="delivery"]').first()).toBeVisible();
  await history.locator('[data-kind="delivery"]').first().click();
  await expect(page.locator("#message")).toContainText("previous view");
  await page.getByRole("button", { name: "Save and leave" }).click();
  await page.getByRole("button", { name: /Continue saved match/ }).click();
  await page.locator("#event-history summary").click();
  await expect(history.locator("button")).toHaveCount(0);
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  await expect(history.locator("button")).toHaveCount(0);
});

test("a low crystal warning links to the patch and appears once in Economy history", async ({
  page,
}, info) => {
  const errors = await start(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 1);
  const point = await page.evaluate(
    async ({ amount, progress }) => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const deposit = view.state.map.deposits[0];
      const harvester = view.state.entities.find(
        (entity: { owner: number; kind: string }) =>
          entity.owner === 0 && entity.kind === "harvester",
      );
      deposit.amount = amount;
      harvester.x = deposit.x;
      harvester.y = deposit.y;
      harvester.cargo = 0;
      harvester.cargoValue = 0;
      harvester.harvestProgress = progress;
      harvester.order = { type: "harvest", depositId: deposit.id };
      return { x: deposit.x, y: deposit.y };
    },
    {
      amount: 2 * HARVEST_CAPACITY + HARVEST_AMOUNT,
      progress: HARVEST_TICKS - 1,
    },
  );
  await advance(page, 1);
  const warning = page.locator('#event-feed-list [data-kind="crystal-low"]');
  await expect(warning).toContainText("Crystal patch nearly depleted");
  expect(
    (await feed(page)).find((line) => line.kind === "crystal-low")?.at,
  ).toEqual(point);

  await advance(page, HARVEST_TICKS);
  await expect(warning).toHaveCount(1);
  await page.locator("#event-history summary").click();
  await page.locator("#event-history-filter").selectOption("economy");
  const historyWarning = page.locator(
    '#event-history-list [data-kind="crystal-low"]',
  );
  await expect(historyWarning).toHaveCount(1);
  await historyWarning.click();
  await expect(page.locator("#message")).toContainText("previous view");
  await page.screenshot({ path: info.outputPath("crystal-warning.png") });
  expect(errors).toEqual([]);
});
