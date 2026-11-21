import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { restartFromPause } from "./match-controls";

type Entity = { id: number; kind: string; owner: number; x: number; y: number };

const entities = (page: Page) =>
  page.evaluate(
    () => window.__BAC__!.snapshot().state.entities as unknown as Entity[],
  );
const smoke = (page: Page) => page.evaluate(() => window.__BAC__!.smoke());
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
/** Waits for two rendered frames, so the renderer has seen the new state. */
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );

/** Test staging through the development session module, as other specs do. */
async function stage(page: Page, change: string, arg: unknown = null) {
  await page.evaluate(
    async ([change, arg]) => {
      const path = "/src/game/session.ts";
      const session = await import(/* @vite-ignore */ path);
      new Function("session", "arg", change)(session, arg);
    },
    [change, arg] as const,
  );
}

/** Captures the battlefield; the pause banner is hidden for the capture only. */
async function capture(page: Page, info: TestInfo, name: string) {
  const style = await page.addStyleTag({
    content: "#paused-banner { visibility: hidden; }",
  });
  await frames(page);
  await page.locator("#game").screenshot({ path: info.outputPath(name) });
  await style.evaluate((node) => (node as Element).remove());
}

test("a destroyed Tank and airstrike impacts leave smoke that outlasts their events", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // Produce a real Tank through the headquarters' production panel.
  await stage(page, "session.view.state.players[0].credits = 5000;");
  const hq = (await entities(page)).find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  const at = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    hq.id,
  );
  await page.mouse.click(at.x, at.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-tank").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 400);
  const tank = (await entities(page)).find(
    (e) => e.owner === 0 && e.kind === "tank",
  )!;
  expect(tank, "the Tank was produced").toBeTruthy();
  const sentinel = (await entities(page)).find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!;
  await frames(page);
  expect(await smoke(page)).toEqual([]);

  // Destroy the Tank (staged, as combat would) in open ground above the
  // base, clear of the pause banner, and put a Sentinel on that spot.
  const wreck = { x: hq.x + 5000, y: hq.y - 5000 };
  await stage(
    page,
    `const s = session.view.state;
     Object.assign(s.entities.find((e) => e.id === arg.tank),
       { x: arg.x, y: arg.y, health: 0 });
     Object.assign(s.entities.find((e) => e.id === arg.sentinel),
       { x: arg.x, y: arg.y + 300, path: [], order: { type: "idle" } });`,
    { tank: tank.id, sentinel: sentinel.id, ...wreck },
  );
  await advance(page, 1);
  const destroyedAt = await page.evaluate(
    () => window.__BAC__!.snapshot().state.tick - 1,
  );
  await frames(page);
  await advance(page, 11);
  await frames(page);
  expect(await smoke(page)).toMatchObject([
    { kind: "plume", ...wreck, rising: true },
  ]);
  await capture(page, info, "smoke-tank.png");

  // Zoomed out, as the maintainer asked.
  const center = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    sentinel.id,
  );
  await page.mouse.move(center.x, center.y);
  for (let step = 0; step < 5; step++) await page.mouse.wheel(0, 200);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await capture(page, info, "smoke-tank-zoomed-out.png");

  // A Sentinel standing in the smoke is still selected by a native click.
  // Clicks are ignored while paused, so resume for the click only.
  await page.getByRole("button", { name: /^Resume/ }).click();
  // The pause banner covers the middle of the battlefield until the next
  // frame; a click sent before it is gone would hit the banner.
  await expect(page.locator("#paused-banner")).toBeHidden();
  const unit = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    sentinel.id,
  );
  expect((await smoke(page)).length, "smoke at the click").toBe(1);
  await page.mouse.click(unit.x, unit.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([sentinel.id]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const paused = await page.evaluate(
    () => window.__BAC__!.snapshot().state.tick,
  );

  // 45 ticks after the destruction, the simulation has dropped the event
  // (it keeps 40 ticks), but the smoke is still drawn; by 50 it is gone.
  const age = paused - destroyedAt;
  expect(age).toBeLessThan(45);
  await advance(page, 45 - age);
  await frames(page);
  const events = await page.evaluate(
    () => window.__BAC__!.snapshot().state.events,
  );
  expect(events.some((e) => e.type === "destroyed")).toBe(false);
  expect(await smoke(page)).toMatchObject([{ kind: "plume", age: 45 }]);
  await advance(page, 5);
  await frames(page);
  expect(await smoke(page)).toEqual([]);

  // Airstrike impacts leave shorter puffs where each missile hits.
  await stage(
    page,
    `session.view.paused = false;
     session.issue({ type: "airstrike", headquartersId: arg, tileX: 14, tileY: 9 });
     session.view.paused = true;`,
    hq.id,
  );
  let puffs: Awaited<ReturnType<typeof smoke>> = [];
  for (let tick = 0; tick < 300 && puffs.length < 2; tick++) {
    await advance(page, 1);
    await frames(page);
    puffs = (await smoke(page)).filter((s) => s.kind === "puff");
  }
  expect(puffs.length).toBeGreaterThanOrEqual(2);
  await advance(page, 6);
  await capture(page, info, "smoke-airstrike.png");

  // With reduced motion the smoke is a still haze, without rising puffs.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await frames(page);
  const still = await smoke(page);
  expect(still.length).toBeGreaterThan(0);
  expect(still.every((s) => !s.rising)).toBe(true);
  await capture(page, info, "smoke-reduced-motion.png");

  // Restarting the match clears all smoke.
  await restartFromPause(page);
  await frames(page);
  expect(await smoke(page)).toEqual([]);
  expect(errors).toEqual([]);
});
