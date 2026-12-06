import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { view as gameView } from "../../apps/web/src/game/session";
import type * as simulationApi from "../../packages/simulation/src";
import type { EntityKind, PlayerId } from "../../packages/shared/src";

const simulationPath = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
const sessionPath = "/src/game/session.ts";
const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot());

test("damaged combat disclosure selects eligible units without changing game state", async ({
  page,
}) => {
  test.setTimeout(90000);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(
    () =>
      window.__BAC__?.viewDrawn() && window.__BAC__!.snapshot().state.tick > 2,
  );
  await page.locator("#pause").click();

  const fixture = await page.evaluate(
    async ({ path, sessionPath }) => {
      const simulation = (await import(
        /* @vite-ignore */ path
      )) as typeof simulationApi;
      const { view } = (await import(/* @vite-ignore */ sessionPath)) as {
        view: typeof gameView;
      };
      const state = view.state;
      state.entities = state.entities.filter(
        (entity) => entity.kind === "headquarters",
      );
      let position = 0;
      const spawn = (kind: EntityKind, owner: PlayerId = 0) =>
        simulation.spawnEntity(state, kind, owner, {
          x: 15_000 + position++ * 700,
          y: 20_000,
        });

      const mover = spawn("soldier");
      mover.health -= 1;
      mover.order = { type: "move", destination: { x: 30_000, y: 20_000 } };
      const attacker = spawn("tank");
      attacker.health -= 1;
      attacker.order = { type: "attack", targetId: 1 };
      const shieldOnly = spawn("shielded-sentinel");
      shieldOnly.shield = Math.max(0, shieldOnly.maxShield - 1);
      const dead = spawn("soldier");
      dead.health = 0;
      const enemy = spawn("soldier", 1);
      enemy.health -= 1;
      const harvester = spawn("harvester");
      harvester.health -= 1;
      const tunneled = spawn("soldier");
      tunneled.health -= 1;
      tunneled.tunnel = { id: 100, entry: 0, progress: 10 };

      const carrier = spawn("troop-transport");
      const passenger = spawn("soldier");
      passenger.health -= 1;
      carrier.passengers = [passenger];
      state.entities = state.entities.filter(
        (entity) => entity.id !== passenger.id,
      );

      const garrisonOccupant = spawn("soldier");
      garrisonOccupant.health -= 1;
      const garrison = state.garrisons?.[0];
      if (!garrison) throw new Error("Expected a garrison in the default game");
      garrison.occupants.push(garrisonOccupant);
      state.entities = state.entities.filter(
        (entity) => entity.id !== garrisonOccupant.id,
      );

      const returningUav = spawn("uav");
      returningUav.health -= 1;
      if (!returningUav.uav) throw new Error("Expected UAV state");
      returningUav.uav.returning = true;

      const headquarters = state.entities.find(
        (entity) => entity.kind === "headquarters" && entity.owner === 0,
      );
      if (!headquarters) throw new Error("Expected friendly headquarters");
      view.selected = [headquarters.id, enemy.id];

      return {
        expected: [mover.id, attacker.id, returningUav.id],
        resetHealth: [mover.id, attacker.id, returningUav.id],
      };
    },
    { path: simulationPath, sessionPath },
  );

  const menu = page.locator("#quick-select-options");
  const action = page.locator("#select-damaged-combat");
  const summary = menu.locator("summary");

  await page.locator("#pause-resume").click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await summary.focus();
  await expect
    .poll(() =>
      summary.evaluate(
        (element) => getComputedStyle(element, "::before").transform,
      ),
    )
    .toBe("none");
  await page.keyboard.press("Space");
  await expect(menu).toHaveAttribute("open", "");
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect
    .poll(() =>
      summary.evaluate(
        (element) => getComputedStyle(element, "::before").transform,
      ),
    )
    .not.toBe("none");
  await page.keyboard.press("Space");
  await expect(menu).not.toHaveAttribute("open");
  await expect(page.locator("#paused-banner")).toBeHidden();

  await page.locator("#pause").click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  const before = await snapshot(page);
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveAttribute("open", "");
  await expect(action).toBeEnabled();
  await expect(page.locator("#damaged-combat-count")).toHaveText("03");
  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(summary).toBeFocused();
  expect(
    await summary.evaluate((element) => element.matches(":focus-visible")),
  ).toBe(true);
  expect(
    await summary.evaluate((element) => getComputedStyle(element).outlineWidth),
  ).toBe("3px");
  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
  await page.keyboard.press("Enter");

  await expect
    .poll(() => snapshot(page).then(({ selected }) => selected))
    .toEqual(fixture.expected);
  await expect(menu).not.toHaveAttribute("open");
  await expect(summary).toBeFocused();
  const after = await snapshot(page);
  expect(after.state).toEqual(before.state);
  expect(after.selected).not.toEqual(before.selected);
  expect(errors).toEqual([]);

  await page.locator("#select-army").click();
  await expect
    .poll(() => snapshot(page).then(({ selected }) => selected))
    .toContain(fixture.expected[0]);

  await page.evaluate(
    async ({ ids, sessionPath }) => {
      const { view } = (await import(/* @vite-ignore */ sessionPath)) as {
        view: typeof gameView;
      };
      for (const id of ids) {
        const entity = view.state.entities.find(
          (candidate) => candidate.id === id,
        );
        if (!entity) throw new Error(`Missing expected unit ${id}`);
        entity.health = entity.maxHealth;
      }
    },
    { ids: fixture.resetHealth, sessionPath },
  );

  await expect(action).toBeDisabled();
});
