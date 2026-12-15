import { expect, test, type Page } from "@playwright/test";
import { RECON_COST } from "../../packages/content/src/index";

// Recon drones (#370) through the real interface: the headquarters button,
// route planning with Backspace, Escape and right-click, a keyboard launch
// that spends the credits and blocks a second one, and enemies that appear
// through the fog only while the drone sees them.

async function startWithHeadquarters(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-abilities").click();
}

/** Screen points east of the blue Sentinels, on open ground. */
async function eastOfBase(page: Page, pixels: number) {
  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  return { x: soldier.x + pixels, y: soldier.y };
}

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

test("plans a route with clicks and Backspace, and Escape or right click cancel for free", async ({
  page,
}) => {
  await startWithHeadquarters(page);
  const button = page.locator("#recon-drone");
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(button).toContainText(`◆ ${RECON_COST}`);
  const credits = (await snapshot(page)).players[0]!.credits;

  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#message")).toContainText(
    "Click waypoint 1 of the recon route",
  );
  const first = await eastOfBase(page, 120);
  await page.mouse.click(first.x, first.y);
  await expect(page.locator("#message")).toContainText(
    "Click waypoint 2 of the recon route",
  );
  // One waypoint is not a route: Enter asks for another.
  await page.keyboard.press("Enter");
  await expect(page.locator("#message")).toContainText("Click waypoint 2");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#message")).toContainText("Click waypoint 1");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#message")).toHaveText("Recon drone cancelled.");
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");

  await button.click();
  await page.mouse.click(first.x, first.y, { button: "right" });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const after = await snapshot(page);
  expect(after.recons).toEqual([]);
  expect(after.players[0]!.credits).toBeGreaterThanOrEqual(credits);
});

test("an Enter launch spends the credits, blocks a second drone, and shows hidden enemies only while it sees them", async ({
  page,
}) => {
  await startWithHeadquarters(page);
  const button = page.locator("#recon-drone");
  const credits = (await snapshot(page)).players[0]!.credits;
  await button.click();
  for (const pixels of [120, 260]) {
    const at = await eastOfBase(page, pixels);
    await page.mouse.click(at.x, at.y);
  }
  await page.keyboard.press("Enter");
  await expect(page.locator("#message")).toHaveText("Recon drone launched.");
  await page.evaluate(() => window.__BAC__!.advance(1));
  const launched = await snapshot(page);
  expect(launched.recons).toHaveLength(1);
  expect(launched.recons[0]!.route).toHaveLength(2);
  expect(launched.players[0]!.credits).toBeLessThanOrEqual(
    credits - RECON_COST + 100,
  );
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute(
    "aria-description",
    "A recon drone is already flying.",
  );

  // A red Tank on unexplored ground two tiles past the route's end,
  // standing still, so only the drone can reveal it.
  const tankId = await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const state = view.state;
    const end = state.recons[0].route.at(-1);
    const red = state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "harvester",
    );
    const tank = structuredClone(red);
    tank.id = state.nextId++;
    tank.kind = "tank";
    tank.cargo = 0;
    tank.health = tank.maxHealth = 450;
    tank.x = (end.tileX + 2) * 1000 + 500;
    tank.y = end.tileY * 1000 + 500;
    tank.order = { type: "idle" };
    state.entities.push(tank);
    return tank.id as number;
  });
  const seesTank = () =>
    page.evaluate(async (id) => {
      const session = "/src/game/session.ts";
      const { observed } = await import(/* @vite-ignore */ session);
      return observed().entities.some((e: { id: number }) => e.id === id);
    }, tankId);
  const unexplored = await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const state = view.state;
    const tank = state.entities.find((e: { id: number }) => e.id === id);
    const tile =
      Math.floor(tank.y / 1000) * state.map.width + Math.floor(tank.x / 1000);
    return state.explored[0][tile] === 0;
  }, tankId);
  expect(unexplored).toBe(true);

  // Fly the pass: the Tank is seen at some point, and hidden once it ends.
  let seen = false;
  for (let i = 0; i < 40 && (await snapshot(page)).recons.length; i++) {
    await page.evaluate(() => window.__BAC__!.advance(10));
    seen ||= await seesTank();
  }
  expect(seen).toBe(true);
  expect((await snapshot(page)).recons).toEqual([]);
  expect(await seesTank()).toBe(false);
});
