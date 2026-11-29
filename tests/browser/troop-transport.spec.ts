import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import { TERRAIN_RAMP } from "../../packages/shared/src/index";

// The Troop Transport (#392) through the real interface at both sizes: bought
// from the Vehicles & Siege group, a Sentinel sent aboard by a right click on
// it, the Unload button shown with who is aboard, and the Sentinel put back
// on the field by a click on Unload.

const JEEP = DEFINITIONS["troop-transport"];

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const drawn = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()))
    .toBe(true);
const pause = (page: Page) =>
  page.getByRole("button", { name: /^Pause/ }).click();
const resume = async (page: Page) => {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
};
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);
const point = (page: Page, id: number) =>
  page.evaluate((i) => window.__BAC__!.screenPoint(i)!, id);

/** Centres the view on a world point with a native minimap click. */
async function focus(page: Page, at: { x: number; y: number }) {
  const map = (await snapshot(page)).map;
  const minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (at.x / (map.width * 1000)) * box.width,
      y: (at.y / (map.height * 1000)) * box.height,
    },
  });
  await drawn(page);
}

test("buys a Troop Transport, boards a Sentinel with a right click and unloads it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await pause(page);
  await resume(page);
  await drawn(page);

  // Bank enough for it, then buy it natively from the headquarters.
  await pause(page);
  await advance(page, 600);
  await resume(page);
  await page.locator("#home").click();
  const group = page.locator("#production-group-toggle-vehicles");
  if ((await group.getAttribute("aria-expanded")) !== "true")
    await group.click();
  const produce = page.locator("#produce-troop-transport");
  await expect(produce).toContainText(`◆ ${JEEP.cost}`);
  await produce.click();
  await pause(page);
  await advance(page, JEEP.buildTicks + 60);
  const state = await snapshot(page);
  const jeep = state.entities.find(
    (e) => e.kind === "troop-transport" && e.owner === 0,
  )!;
  expect(jeep).toBeDefined();
  const crew = state.entities
    .filter((e) => e.kind === "soldier" && e.owner === 0)
    .sort(
      (a, b) =>
        Math.hypot(a.x - jeep.x, a.y - jeep.y) -
        Math.hypot(b.x - jeep.x, b.y - jeep.y),
    )[0]!;
  await focus(page, jeep);
  await resume(page);
  const population = (await page.locator("#population").textContent())!;

  // Select the nearest Sentinel by a click, then right click the transport.
  const soldierAt = await point(page, crew.id);
  await page.mouse.click(soldierAt.x, soldierAt.y);
  await expect(page.locator("#selection-title")).toHaveText("Sentinel");
  const jeepAt = await point(page, jeep.id);
  await page.mouse.click(jeepAt.x, jeepAt.y, { button: "right" });
  await expect
    .poll(async () => {
      const s = await snapshot(page);
      return s.entities.find((e) => e.id === jeep.id)?.passengers?.length ?? 0;
    })
    .toBe(1);
  await pause(page);
  const aboard = await snapshot(page);
  await resume(page);
  // Riding frees no population slot: the counter keeps counting the squad.
  await expect(page.locator("#population")).toHaveText(population);
  await pause(page);
  expect(aboard.entities.some((e) => e.id === crew.id)).toBe(false);
  expect(
    aboard.entities.find((e) => e.id === jeep.id)!.passengers![0]!.id,
  ).toBe(crew.id);

  // Select the transport: its panel says who is aboard and Unload is enabled.
  await resume(page);
  const again = await point(page, jeep.id);
  await page.mouse.click(again.x, again.y);
  await expect(page.locator("#selection-title")).toHaveText("Troop Transport");
  await expect(page.locator("#selection-description")).toContainText(
    `Sentinels aboard 1/${JEEP.transport!.capacity}`,
  );
  const unload = page.locator("#unload");
  await expect(unload).toBeEnabled();
  await expect(page.locator("#unload-detail")).toHaveText("1 aboard");
  await unload.click();
  await pause(page);
  await advance(page, 2);
  await resume(page);
  await expect(page.locator("#population")).toHaveText(population);
  await pause(page);
  const after = await snapshot(page);
  const out = after.entities.find((e) => e.id === crew.id)!;
  expect(out).toBeDefined();
  expect(out.owner).toBe(0);
  expect(out.order.type).toBe("idle");
  expect(
    after.entities.find((e) => e.id === jeep.id)!.passengers,
  ).toBeUndefined();
  expect(errors).toEqual([]);
});

test("cliff-blocked unloading stays disabled until a legal ramp connects the exit (#735)", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  const fixture = await page.evaluate(
    async (enginePath) => {
      const { createGame, spawnEntity, submitCommand, step } = await import(
        /* @vite-ignore */ enginePath
      );
      const rendererPath = "/src/game/create-renderer.ts";
      const { battle } = await import(/* @vite-ignore */ rendererPath);
      const state = createGame(42);
      state.entities = state.entities.filter(
        (e: { kind: string }) => e.kind === "headquarters",
      );
      const jeep = spawnEntity(state, "troop-transport", 0, {
        x: 19500,
        y: 19500,
      });
      const crew = spawnEntity(state, "soldier", 0, { x: 19500, y: 18500 });
      crew.health = 50;
      submitCommand(state, {
        type: "board",
        playerId: 0,
        tick: state.tick,
        entityIds: [crew.id],
        transportId: jeep.id,
      });
      for (let i = 0; i < 200 && !jeep.passengers?.length; i++) step(state);
      if (!jeep.passengers?.length) throw new Error("Fixture failed to board");
      for (let y = 17; y <= 21; y++)
        for (let x = 17; x <= 21; x++) {
          state.map.terrain[y * state.map.width + x] = 1;
          state.map.elevation[y * state.map.width + x] = 0;
        }
      state.map.terrain[19 * state.map.width + 19] = 0;
      state.map.terrain[19 * state.map.width + 20] = 0;
      state.map.elevation[19 * state.map.width + 20] = 1;
      await battle.ready;
      battle.loadSaved(state);
      document.querySelector<HTMLElement>("#start-screen")!.hidden = true;
      return { jeep: jeep.id, crew: crew.id };
    },
    encodeURI(
      `/@fs/${process.cwd().replaceAll("\\", "/")}/packages/simulation/src/index.ts`,
    ),
  );

  await focus(page, { x: 19500, y: 19500 });
  await resume(page);
  const at = await point(page, fixture.jeep);
  await page.mouse.click(at.x, at.y);
  const unload = page.locator("#unload");
  await expect(page.locator("#selection-title")).toHaveText("Troop Transport");
  await expect(unload).toBeDisabled();
  // Capture the actual blocked reason while running, rather than "Match
  // paused" behind the pause menu. Scroll only the bounded action list.
  await unload.scrollIntoViewIfNeeded();
  await expect(unload).toBeInViewport();
  await page.screenshot({ path: info.outputPath("cliff-unload-blocked.png") });
  await pause(page);
  const blocked = await snapshot(page);
  expect(
    blocked.entities.find((e) => e.id === fixture.jeep)!.passengers![0]!.id,
  ).toBe(fixture.crew);
  await page.evaluate(async (ramp) => {
    const sessionPath = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ sessionPath);
    // The fixture's only exit now uses the ordinary ramp terrain code.
    view.state.map.terrain[19 * view.state.map.width + 20] = ramp;
  }, TERRAIN_RAMP);
  await resume(page);
  await expect(unload).toBeEnabled();
  await unload.scrollIntoViewIfNeeded();
  await expect(unload).toBeInViewport();
  await page.screenshot({ path: info.outputPath("ramp-unload-available.png") });
  await unload.click();
  await pause(page);
  await advance(page, 2);
  const after = await snapshot(page);
  const out = after.entities.find((e) => e.id === fixture.crew)!;
  expect({ x: out.x, y: out.y, health: out.health }).toEqual({
    x: 20500,
    y: 19500,
    health: 50,
  });
  expect(
    after.entities.find((e) => e.id === fixture.jeep)!.passengers,
  ).toBeUndefined();
  expect(errors).toEqual([]);
});
