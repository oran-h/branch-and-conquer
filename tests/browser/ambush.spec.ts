import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { openMoreOrders } from "./menu-helpers";

async function tilePoint(page: Page, x: number, y: number, reference: number) {
  return page.evaluate(
    ([x, y, reference]) => {
      const game = window.__BAC__!;
      const state = game.snapshot().state;
      const home = state.entities.find((unit) => unit.id === 1)!;
      const unit = state.entities.find((unit) => unit.id === reference)!;
      const a = game.screenPoint(home.id)!,
        b = game.screenPoint(unit.id)!;
      return {
        x:
          a.x +
          (((x! + 0.5) * 1000 - home.x) * (b.x - a.x)) / (unit.x - home.x),
        y:
          a.y +
          (((y! + 0.5) * 1000 - home.y) * (b.y - a.y)) / (unit.y - home.y),
      };
    },
    [x, y, reference],
  );
}

/** Loaded module URLs keep fixtures on the running game's exact HMR instances. */
async function sessionAction(
  page: Page,
  action: "fixture" | "save" | "restore" | "enemy-move",
) {
  return page.evaluate(async (action) => {
    const moduleUrl = (path: string) =>
      performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .reverse()
        .find((name) => new URL(name).pathname.endsWith(path))!;
    const session = await import(
      /* @vite-ignore */ moduleUrl("/src/game/session.ts")
    );
    const entities = await import(
      /* @vite-ignore */ moduleUrl("/packages/simulation/src/entities.ts")
    );
    const vision = await import(
      /* @vite-ignore */ moduleUrl("/packages/simulation/src/systems/vision.ts")
    );
    const commands = await import(
      /* @vite-ignore */ moduleUrl(
        "/packages/simulation/src/commands/validation.ts",
      )
    );
    const serialization = await import(
      /* @vite-ignore */ moduleUrl("/packages/simulation/src/serialization.ts")
    );
    const holder = window as typeof window & { ambushSave?: string };
    const state = session.view.state;
    if (action === "fixture") {
      state.entities = state.entities.filter(
        (unit: { kind: string }) => unit.kind === "headquarters",
      );
      const point = (x: number, y: number) => ({
        x: (x + 0.5) * 1000,
        y: (y + 0.5) * 1000,
      });
      const one = entities.spawnEntity(state, "soldier", 0, point(11, 35));
      const two = entities.spawnEntity(state, "soldier", 0, point(11, 37));
      const enemy = entities.spawnEntity(state, "tank", 1, point(12, 36));
      enemy.weapon.nextAttack = 1000000;
      vision.revealVision(state);
      session.view.selected = [];
      return { units: [one.id, two.id], enemy: enemy.id };
    }
    if (action === "save") holder.ambushSave = serialization.serialize(state);
    if (action === "restore")
      session.view.state = serialization.restore(holder.ambushSave!);
    if (action === "enemy-move") {
      const enemy = state.entities.find(
        (unit: { kind: string }) => unit.kind === "tank",
      )!;
      const result = commands.submitCommand(state, {
        type: "move",
        playerId: 1,
        tick: state.tick,
        entityIds: [enemy.id],
        destination: { x: 14500, y: 36500 },
      });
      if (!result.ok) throw new Error(result.reason);
    }
    return null;
  }, action);
}

const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const pause = (page: Page) =>
  page.getByRole("button", { name: /^Pause/ }).click();
const resume = (page: Page) =>
  page.getByRole("button", { name: /^Resume/ }).click();

/** Unmasked captures retain the native paused-state controls. */
async function capture(page: Page, info: TestInfo, name: string) {
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expect(page.locator("#pause")).toContainText("Resume");
  await page.screenshot({ path: info.outputPath(name) });
}

test("native squad ambush targeting, hold, cancel, movement, saved trigger and restart", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await pause(page);
  const setup = (await sessionAction(page, "fixture"))!;
  await resume(page);
  await page.locator("#select-army").click();
  await expect(page.locator("#selection-title")).toHaveText("2 units selected");
  const set = page.locator("#set-ambush");
  await expect(set).toBeEnabled();
  // Native keyboard activation enters the same targeting mode as clicking.
  await set.focus();
  await page.keyboard.press("Enter");
  await expect(set).toHaveAttribute("aria-pressed", "true");
  const center = await tilePoint(page, 15, 36, setup.units[0]!);
  await page.mouse.move(center.x, center.y);
  await page.screenshot({ path: info.outputPath("ambush-preview.png") });
  await page.mouse.click(center.x, center.y);
  await pause(page);
  await advance(page, 1);
  await expect(page.locator("#ambush-status")).toContainText("2 / 2 armed");
  const armed = await snapshot(page);
  const enemyHealth = armed.entities.find(
    (unit) => unit.id === setup.enemy,
  )!.health;
  await advance(page, 45);
  expect(
    (await snapshot(page)).entities.find((unit) => unit.id === setup.enemy)!
      .health,
  ).toBe(enemyHealth);
  await capture(page, info, "ambush-armed.png");
  const saved = await snapshot(page);
  await page.getByRole("button", { name: "Save and leave" }).click();
  await page.getByRole("button", { name: /Continue saved match/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await snapshot(page)).toEqual(saved);
  await resume(page);
  await page.locator("#select-army").click();
  await pause(page);
  await expect(page.locator("#ambush-status")).toContainText("2 / 2 armed");
  await capture(page, info, "ambush-continued.png");
  await sessionAction(page, "save");
  await resume(page);
  await openMoreOrders(page);
  await page.locator("#cancel-ambush").click();
  await pause(page);
  await advance(page, 1);
  expect(
    (await snapshot(page)).entities
      .filter((unit) => setup.units.includes(unit.id))
      .every((unit) => !unit.ambush),
  ).toBe(true);
  await sessionAction(page, "restore");
  await resume(page);
  await set.click();
  await page.keyboard.press("Escape");
  await expect(set).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#ambush-status")).toContainText("2 / 2 armed");
  await set.click();
  await page.mouse.click(center.x, center.y, { button: "right" });
  await expect(set).toHaveAttribute("aria-pressed", "false");
  // An ordinary new order releases the previously armed squad.
  const destination = await tilePoint(page, 12, 40, setup.units[0]!);
  await page.mouse.click(destination.x, destination.y, { button: "right" });
  await pause(page);
  await advance(page, 1);
  expect(
    (await snapshot(page)).entities
      .filter((unit) => setup.units.includes(unit.id))
      .every((unit) => !unit.ambush),
  ).toBe(true);
  await sessionAction(page, "restore");
  await expect(page.locator("#ambush-status")).toContainText("2 / 2 armed");
  await sessionAction(page, "enemy-move");
  await advance(page, 50);
  const released = await snapshot(page);
  expect(
    released.entities
      .filter((unit) => setup.units.includes(unit.id))
      .every((unit) => !unit.ambush),
  ).toBe(true);
  expect(
    released.entities.find((unit) => unit.id === setup.enemy)!.health,
  ).toBeLessThan(enemyHealth);
  await expect(page.locator("#ambush-status")).toContainText(
    "Ambush triggered",
  );
  await capture(page, info, "ambush-triggered.png");
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  await page.locator("#select-army").click();
  await expect(set).toHaveAttribute("aria-pressed", "false");
  expect((await snapshot(page)).entities.some((unit) => unit.ambush)).toBe(
    false,
  );
  await expect(page.locator("#ambush-status")).toBeHidden();
  expect(errors).toEqual([]);
});
