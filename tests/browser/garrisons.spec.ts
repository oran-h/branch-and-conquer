import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type * as Session from "../../apps/web/src/game/session";
import type * as Simulation from "../../packages/simulation/src";

const simulationPath =
  "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");

async function point(page: Page, x: number, y: number) {
  return page.evaluate(
    ({ x, y }) => {
      const game = window.__BAC__!,
        hqs = game
          .snapshot()
          .state.entities.filter((unit) => unit.kind === "headquarters");
      const a = hqs[0]!,
        b = hqs[1]!,
        pa = game.screenPoint(a.id)!,
        pb = game.screenPoint(b.id)!;
      const scale = (pb.x - pa.x) / (b.x - a.x);
      return { x: pa.x + (x - a.x) * scale, y: pa.y + (y - a.y) * scale };
    },
    { x, y },
  );
}

async function selectUnits(page: Page, ids: number[]) {
  await page.waitForFunction(
    (ids) => ids.every((id) => window.__BAC__?.screenPoint(id)),
    ids,
  );
  for (const [index, id] of ids.entries()) {
    const at = await page.evaluate(
      (id) => window.__BAC__!.screenPoint(id)!,
      id,
    );
    if (index) await page.keyboard.down("Shift");
    await page.mouse.click(at.x, at.y);
    if (index) await page.keyboard.up("Shift");
    await expect
      .poll(() =>
        page.evaluate(
          (id) => window.__BAC__!.snapshot().selected.includes(id),
          id,
        ),
      )
      .toBe(true);
  }
}

async function shell(page: Page) {
  const at = await point(page, 30500, 7500);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Strongpoint");
}

async function stage(page: Page, enemy = false) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const ids = await page.evaluate(
    async ({ path, enemy }) => {
      const sessionPath = "/src/game/session.ts";
      const { view }: typeof Session = await import(
        /* @vite-ignore */ sessionPath
      );
      const simulation: typeof Simulation = await import(
        /* @vite-ignore */ path
      );
      const s = view.state;
      s.entities = s.entities.filter((unit) => unit.kind === "headquarters");
      s.explored[0].fill(1);
      s.explored[1].fill(1);
      const troops = [29, 30, 31].map((x) =>
        simulation.spawnEntity(s, "soldier", enemy ? 1 : 0, {
          x: x * 1000 + 500,
          y: 5500,
        }),
      );
      if (enemy) {
        simulation.submitCommand(s, {
          type: "enter-garrison",
          playerId: 1,
          tick: s.tick,
          garrisonId: 1,
          entityIds: troops.map((unit) => unit.id),
        });
        simulation.step(s);
        const tank = simulation.spawnEntity(s, "tank", 0, {
          x: 30500,
          y: 1500,
        });
        return [tank.id];
      }
      return troops.map((unit) => unit.id);
    },
    { path: simulationPath, enemy },
  );
  const minimap = (await page.locator("#minimap").boundingBox())!;
  await page.mouse.click(
    minimap.x + (minimap.width * 30.5) / 72,
    minimap.y + (minimap.height * 7.5) / 48,
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.waitForFunction((ids) => {
    const rect = document.getElementById("game")!.getBoundingClientRect();
    return (
      ids.every((id) => {
        const p = window.__BAC__!.screenPoint(id);
        return (
          p &&
          p.x > rect.left &&
          p.x < rect.right &&
          p.y > rect.top &&
          p.y < rect.bottom
        );
      }) && window.__BAC__!.viewDrawn()
    );
  }, ids);
  return ids;
}

test("native garrison entry, blocked exit, evacuation and collapse explain the risk", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const ids = await stage(page);
  await selectUnits(page, ids);
  await shell(page);
  await expect(page.locator("#garrison-risk")).toContainText(
    "Collapse kills everyone inside",
  );
  await page
    .getByRole("button", { name: "Garrison selected Sentinels" })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__BAC__!.snapshot().state.garrisons![0]!.occupants.length,
      ),
    )
    .toBe(3);
  await expect(page.locator("#selection-count")).toHaveText("3/3");
  await page.screenshot({ path: info.outputPath("garrison-occupied.png") });
  const tiles = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ path);
    const s = view.state,
      saved: [number, number][] = [];
    for (let y = 5; y <= 9; y++)
      for (let x = 28; x <= 32; x++)
        if (x === 28 || x === 32 || y === 5 || y === 9) {
          const index = y * s.map.width + x;
          saved.push([index, s.map.terrain[index]!]);
          s.map.terrain[index] = 1;
        }
    return saved;
  });
  await page.getByRole("button", { name: "Evacuate Sentinels" }).click();
  await expect(page.locator("#garrison-status")).toContainText("Exit blocked");
  await page.screenshot({ path: info.outputPath("garrison-blocked.png") });
  await page.evaluate(async (tiles) => {
    const path = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ path);
    for (const [index, value] of tiles) view.state.map.terrain[index!] = value!;
  }, tiles);
  await page.getByRole("button", { name: "Evacuate Sentinels" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__BAC__!.snapshot().state.garrisons![0]!.occupants.length,
      ),
    )
    .toBe(0);
  await selectUnits(page, ids);
  await shell(page);
  await page
    .getByRole("button", { name: "Garrison selected Sentinels" })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__BAC__!.snapshot().state.garrisons![0]!.occupants.length,
      ),
    )
    .toBe(3);
  const lost = await page.evaluate(async (path) => {
    const sessionPath = "/src/game/session.ts";
    const { view }: typeof Session = await import(
      /* @vite-ignore */ sessionPath
    );
    const sim: typeof Simulation = await import(/* @vite-ignore */ path);
    const s = view.state;
    s.garrisons![0]!.health = 40;
    const lost = s.players[0].lost;
    const tank = sim.spawnEntity(s, "tank", 1, { x: 30500, y: 2500 });
    sim.submitCommand(s, {
      type: "attack-garrison",
      playerId: 1,
      tick: s.tick,
      entityIds: [tank.id],
      garrisonId: 1,
    });
    window.__BAC__!.advance(100);
    return lost;
  }, simulationPath);
  await expect(page.locator("#selection-title")).toHaveText(
    "Ruined strongpoint",
  );
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.players[0].lost),
  ).toBe(lost + 3);
  await page.screenshot({ path: info.outputPath("garrison-collapsed.png") });
  expect(errors).toEqual([]);
});

test("enemy occupancy stays private and a native attack damages only the shell", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const ids = await stage(page, true);
  await selectUnits(page, ids);
  await shell(page);
  await expect(page.locator("#selection-description")).toContainText(
    "occupants concealed",
  );
  await expect(page.locator("#selection-count")).toHaveText("—");
  await page
    .getByRole("button", { name: "Attack strongpoint", exact: true })
    .click();
  await page.evaluate(() => window.__BAC__!.advance(100));
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__BAC__!.snapshot().state.garrisons![0]!.health,
      ),
    )
    .toBeLessThan(600);
  await page.screenshot({ path: info.outputPath("garrison-enemy.png") });
  expect(
    await page.evaluate(() =>
      window
        .__BAC__!.snapshot()
        .state.garrisons![0]!.occupants.every(
          (unit) => unit.health === unit.maxHealth,
        ),
    ),
  ).toBe(true);
});
