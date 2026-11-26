import { expect, test, type Page } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";
import { exploreBattlefield } from "./fog";

/** Runs `change` against the live session (development builds only). */
async function stage(page: Page, change: string) {
  await page.evaluate(async (change) => {
    const path = "/src/game/session.ts";
    const session = await import(/* @vite-ignore */ path);
    new Function("session", change)(session);
  }, change);
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

test("counts down to a crystal bloom, announces it and draws the new fields", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(page.locator("#bloom-time")).toHaveText(/^0[23]:[0-5]\d$/);

  // Jump close to the first bloom without fighting a three-minute match:
  // remove the armies so the opponent has nothing to attack with.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stage(
    page,
    `const s = session.view.state;
     s.entities = s.entities.filter((e) => e.kind === "headquarters");
     s.tick = 3590;`,
  );
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(page.locator("#bloom-time")).toHaveText("00:00");
  const fields = (await state(page)).map.deposits.length;
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect
    .poll(async () => (await state(page)).map.deposits.length, {
      timeout: 15000,
    })
    .toBe(fields + 2);
  await expect(page.locator("#message")).toHaveText(
    "Crystal bloom! New fields have grown mid-map.",
  );
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Fit map" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({ path: info.outputPath("crystal-bloom.png") });
  const blooms = (await state(page)).map.deposits.filter((d) => d.bloom);
  expect(blooms).toHaveLength(2);
  expect(blooms.every((d) => d.amount === d.capacity)).toBe(true);
  await expect(page.locator("#bloom-time")).toHaveText(/^0[12]:[0-5]\d$/);
  expect(errors).toEqual([]);
});

/** Visible crystal sprites drawn within a field's spread of `point` (world units). */
const crystalsAt = (page: Page, point: { x: number; y: number }) =>
  page.evaluate(
    async ({ point, scale }) => {
      // The crystal art in use, from the module the game itself draws with.
      const art = "/src/art/units3d/index.ts";
      const { CRYSTAL_SHEET: sheet } = await import(/* @vite-ignore */ art);
      const renderer = "/src/game/create-renderer.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ renderer
      );
      await new Promise<void>((resolve) =>
        battle.sys.game.events.once("postrender", resolve),
      );
      return (battle.children.list as Phaser.GameObjects.Image[]).filter(
        (o) =>
          o.visible &&
          o.texture?.key === sheet.texture &&
          Math.abs(o.originY - sheet.origin.y) < 0.01 &&
          Math.abs(o.x - point.x * scale) <= 40 &&
          Math.abs(o.y - point.y * scale) <= 28,
      ).length;
    },
    { point, scale: WORLD_TO_SCREEN },
  );

test("draws a replacement bloom at its own site and leaves the spent site empty", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Fixed seed: the two blooms land on different sites.
  await page.goto("/?seed=7");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  await exploreBattlefield(page);
  await stage(
    page,
    `const s = session.view.state;
     s.entities = s.entities.filter((e) => e.kind === "headquarters");
     s.tick = 3599;`,
  );
  await page.evaluate(() => window.__BAC__!.advance(2));
  const first = (await state(page)).map.deposits.filter((d) => d.bloom);
  expect(first).toHaveLength(2);
  for (const field of first)
    expect(await crystalsAt(page, field)).toBeGreaterThan(0);

  // The pair runs dry and leaves the map; the next bloom is due 2:00 later.
  await stage(
    page,
    `const s = session.view.state;
     for (const d of s.map.deposits) if (d.bloom) d.amount = 0;`,
  );
  await page.evaluate(() => window.__BAC__!.advance(1));
  await stage(page, `session.view.state.tick = 5999;`);
  await page.evaluate(() => window.__BAC__!.advance(2));
  const next = (await state(page)).map.deposits.filter((d) => d.bloom);
  expect(next).toHaveLength(2);
  const ids = new Set(first.map((d) => d.id));
  expect(next.some((d) => ids.has(d.id))).toBe(false);
  const tile = (p: { x: number; y: number }) =>
    `${Math.floor(p.x / 1000)},${Math.floor(p.y / 1000)}`;
  expect(next.map(tile).sort()).not.toEqual(first.map(tile).sort());

  for (const field of next)
    expect(await crystalsAt(page, field)).toBeGreaterThan(0);
  for (const field of first) expect(await crystalsAt(page, field)).toBe(0);
  expect(errors).toEqual([]);
});
