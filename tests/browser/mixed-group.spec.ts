import { expect, test, type Page } from "@playwright/test";
import { TILE, type Point } from "../../packages/shared/src";
import {
  crossing,
  destination,
  mixedGroupFixture,
  redirect,
} from "./mixed-group-fixture";

async function battlefieldPoint(page: Page, point: Point) {
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  return page.evaluate(({ x, y }) => {
    const game = window.__BAC__!;
    const [west, east] = game
      .snapshot()
      .state.entities.filter((unit) => unit.kind === "headquarters");
    const left = game.screenPoint(west!.id)!;
    const right = game.screenPoint(east!.id)!;
    const pixelsPerUnit = (right.x - left.x) / (east!.x - west!.x);
    return {
      x: left.x + (x - west!.x) * pixelsPerUnit,
      y: left.y + (y - west!.y) * pixelsPerUnit,
    };
  }, point);
}

async function moveTo(page: Page, point: Point) {
  const { x, y } = await battlefieldPoint(page, point);
  await page.mouse.click(x, y, { button: "right" });
}

async function units(page: Page, ids: number[]) {
  return page.evaluate(
    (selectedIds) =>
      window
        .__BAC__!.snapshot()
        .state.entities.filter((unit) => selectedIds.includes(unit.id)),
    ids,
  );
}

async function startGroup(page: Page, startsInPassage = false) {
  const { state, ids } = mixedGroupFixture(startsInPassage);
  await page.route(
    (url) => url.pathname === "/src/game/session.ts",
    async (route) => {
      const response = await route.fetch();
      const source = await response.text();
      // Set the fixture in the actual game session, before Phaser creates its
      // terrain. Match both ordinary and cache-busted Vite module requests.
      await route.fulfill({
        response,
        body: source + `\nview.state = ${JSON.stringify(state)};`,
      });
    },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: "Fit map" }).click();
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual(ids);
  await moveTo(page, destination);
  return ids;
}

for (const [title, startsInPassage] of [
  ["a mixed group crosses a one-tile gap and settles on the far side", false],
  ["a mixed group regroups when its first unit starts inside the gap", true],
] as const) {
  test(title, async ({ page }) => {
    const ids = await startGroup(page, startsInPassage);
    const waitedForTanks = await page.evaluate(
      ({ selected, exit, regroupLimit }) => {
        const game = window.__BAC__!;
        for (let tick = 0; tick < 900; tick++) {
          game.advance(1);
          const group = game
            .snapshot()
            .state.entities.filter((unit) => selected.includes(unit.id));
          const tanksAreThrough = group.every(
            (unit) => unit.kind !== "tank" || unit.x >= exit,
          );
          const sentinelLeftTheCrossing = group.some(
            (unit) => unit.kind === "soldier" && unit.x >= regroupLimit,
          );
          if (sentinelLeftTheCrossing && !tanksAreThrough) return false;
          if (group.every((unit) => unit.order.type === "idle")) return true;
        }
        return false;
      },
      {
        selected: ids,
        exit: (crossing.x + 1) * TILE,
        regroupLimit: (crossing.x + 4) * TILE,
      },
    );
    expect(waitedForTanks).toBe(true);
    const group = await units(page, ids);
    expect(
      group.every(
        (unit) =>
          unit.order.type === "idle" &&
          unit.x >= (crossing.x + 1) * TILE &&
          Math.hypot(unit.x - destination.x, unit.y - destination.y) <=
            2 * TILE,
      ),
    ).toBe(true);
    expect(new Set(group.map((unit) => `${unit.x},${unit.y}`)).size).toBe(
      ids.length,
    );
  });
}

test("a new move redirects a mixed group while it is crossing", async ({
  page,
}) => {
  const ids = await startGroup(page);
  const next = await battlefieldPoint(page, redirect);
  // Advance deterministic ticks to the first arrival at the gap in one browser
  // task. The two right-clicks and the selection still use native controls.
  await page.evaluate(
    ({ x, ids }) => {
      const game = window.__BAC__!;
      for (let tick = 0; tick < 200; tick++) {
        const group = game
          .snapshot()
          .state.entities.filter((unit) => ids.includes(unit.id));
        if (group.some((unit) => unit.x >= x)) return;
        game.advance(1);
      }
      throw new Error("The leading unit did not reach the gap");
    },
    { x: crossing.x * TILE, ids },
  );
  await page.mouse.click(next.x, next.y, { button: "right" });
  await expect
    .poll(async () => {
      const group = await units(page, ids);
      return group.every(
        (unit) =>
          unit.order.type === "move" &&
          unit.order.destination.x < crossing.x * TILE,
      );
    })
    .toBe(true);
});
