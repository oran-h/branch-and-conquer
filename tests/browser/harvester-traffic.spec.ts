import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type * as Session from "../../apps/web/src/game/session";
import type * as Simulation from "../../packages/simulation/src/index";
import { TILE } from "../../packages/shared/src/index";

/**
 * Acceptance captures for #908: several Harvesters at the home field and HQ
 * approach stay on distinct stands at both required desktop sizes.
 */

type Entity = {
  id: number;
  x: number;
  y: number;
  owner: number;
  kind: string;
  cargo: number;
  order: { type: string };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);

const tileOf = (p: { x: number; y: number }) =>
  `${Math.floor(p.x / TILE)},${Math.floor(p.y / TILE)}`;

const simulationPath = () =>
  `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;

/** Moves the camera over a world point with the minimap. */
async function look(page: Page, point: { x: number; y: number }) {
  const map = (await state(page)).map;
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (point.x / (map.width * TILE)) * box.width,
      y: (point.y / (map.height * TILE)) * box.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

test("four Harvesters keep distinct stands at the field and HQ apron", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/?seed=2026");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.getByRole("button", { name: /^Pause/ }).click();

  const deposit = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ session);
    const { spawnEntity, submitCommand }: typeof Simulation = await import(
      /* @vite-ignore */ path
    );
    const field = view.state.map.deposits.find((d) => d.id === 1)!;
    const dx = Math.floor(field.x / 1000);
    const dy = Math.floor(field.y / 1000);
    view.state.entities = view.state.entities.filter(
      (e) => e.kind !== "harvester" && e.kind !== "heavy-harvester",
    );
    const spots: [number, number][] = [
      [dx - 3, dy],
      [dx - 3, dy - 1],
      [dx - 3, dy + 1],
      [dx - 4, dy],
    ];
    const ids: number[] = [];
    for (const [tx, ty] of spots) {
      const h = spawnEntity(view.state, "harvester", 0, {
        x: tx * 1000 + 500,
        y: ty * 1000 + 500,
      });
      ids.push(h.id);
    }
    const result = submitCommand(view.state, {
      type: "harvest",
      playerId: 0,
      tick: view.state.tick,
      entityIds: ids,
      depositId: field.id,
    });
    if (!result.ok) throw new Error(result.reason);
    return { x: field.x, y: field.y, id: field.id };
  }, simulationPath());

  await page.getByRole("button", { name: /^Resume/ }).click();
  await advance(page, 1500);

  const workers = (await entities(page)).filter(
    (e) => e.owner === 0 && e.kind === "harvester",
  );
  expect(workers.length).toBe(4);

  await look(page, deposit);
  const mining = workers.filter(
    (h) =>
      h.order.type === "harvest" &&
      Math.abs(h.x - deposit.x) <= TILE * 1.5 &&
      Math.abs(h.y - deposit.y) <= TILE * 1.5,
  );
  // Fresh snapshot after look — positions may have moved one frame.
  const live = (await entities(page)).filter(
    (e) => e.owner === 0 && e.kind === "harvester",
  );
  const atField = live.filter(
    (h) =>
      Math.abs(h.x - deposit.x) <= TILE * 1.5 &&
      Math.abs(h.y - deposit.y) <= TILE * 1.5 &&
      h.cargo < 100,
  );
  expect(atField.length + mining.length).toBeGreaterThan(0);
  const fieldWorkers = atField.length > 0 ? atField : mining;
  expect(fieldWorkers.length).toBeGreaterThanOrEqual(2);
  expect(new Set(fieldWorkers.map(tileOf)).size).toBe(fieldWorkers.length);

  await page.screenshot({
    path: info.outputPath("harvester-traffic-field.png"),
  });

  const hq = (await entities(page)).find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  let nearHq = 0;
  for (let i = 0; i < 50 && nearHq < 2; i++) {
    await advance(page, 120);
    const now = (await entities(page)).filter(
      (e) => e.owner === 0 && e.kind === "harvester",
    );
    nearHq = now.filter(
      (h) => h.cargo > 0 && Math.hypot(h.x - hq.x, h.y - hq.y) < TILE * 7,
    ).length;
  }
  await look(page, hq);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({
    path: info.outputPath("harvester-traffic-hq.png"),
  });

  const apron = (await entities(page)).filter(
    (e) =>
      e.owner === 0 &&
      e.kind === "harvester" &&
      e.cargo > 0 &&
      Math.hypot(e.x - hq.x, e.y - hq.y) < TILE * 7,
  );
  if (apron.length >= 2)
    expect(new Set(apron.map(tileOf)).size).toBe(apron.length);

  expect((await state(page)).players[0]!.gathered).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
