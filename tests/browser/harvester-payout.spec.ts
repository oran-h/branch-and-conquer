import { expect, test, type Page } from "@playwright/test";
import type { GameView } from "../../apps/web/src/game/session";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";

async function readPayouts(page: Page) {
  return page.evaluate(async () => {
    const renderer = "/src/game/create-renderer.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ renderer
    );
    return battle.children.list
      .filter(
        (child) =>
          child.type === "Text" &&
          "text" in child &&
          /^\+\d+$/.test(String(child.text)),
      )
      .map((child) => {
        const label = child as unknown as {
          text: string;
          x: number;
          y: number;
        };
        return { text: label.text, x: label.x, y: label.y };
      });
  });
}

test("a simultaneous partial drop and full drop each show their credited amount once", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();

  const before = await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: GameView } = await import(
      /* @vite-ignore */ session
    );
    const state = view.state;
    for (const deposit of state.map.deposits) deposit.amount = 0;
    const truck = state.entities.find(
      (e) => e.kind === "harvester" && e.owner === 0,
    )!;
    const hq = state.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 0,
    )!;
    truck.x = hq.x + 2000;
    truck.y = hq.y;
    truck.cargo = 37;
    truck.order = { type: "harvest", depositId: null };
    const second = structuredClone(truck);
    second.id = state.nextId++;
    second.cargo = 100;
    state.entities.push(second);
    return state.players[0].credits;
  });
  expect(await readPayouts(page)).toEqual([]);
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect
    .poll(async () => (await readPayouts(page)).map((l) => l.text))
    .toEqual(["+37", "+100"]);
  const labels = await readPayouts(page);
  expect(labels[0]!.y - labels[1]!.y).toBeGreaterThanOrEqual(19);
  const paid = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(paid.players[0].credits).toBe(before + 137);
  expect(
    paid.entities
      .filter((e) => e.kind === "harvester" && e.owner === 0)
      .map((e) => e.cargo),
  ).toEqual([0, 0]);
  await page.evaluate(() => window.__BAC__!.advance(4));
  expect(await readPayouts(page)).toEqual(labels);
  await page.evaluate(() => window.__BAC__!.advance(30));
  await expect.poll(() => readPayouts(page)).toEqual([]);
});
