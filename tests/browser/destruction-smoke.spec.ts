import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { airstrikeDrops } from "../../packages/content/src";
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

/** Captures a bounded smoke detail, not an expensive full battlefield image. */
async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  at: { x: number; y: number },
) {
  const framed = await page.evaluate(async (at) => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/game/create-renderer");
    const camera = battle.cameras.main;
    const restore = { x: camera.scrollX, y: camera.scrollY };
    const rect = document.getElementById("game")!.getBoundingClientRect();
    const width = Math.min(360, rect.width);
    const height = Math.min(260, rect.height);
    const project = () => ({
      x: rect.left + (at.x * 0.04 - camera.worldView.x) * camera.zoom,
      y: rect.top + (at.y * 0.04 - camera.worldView.y) * camera.zoom,
    });
    const point = project();
    if (
      point.x < rect.left + width / 2 ||
      point.x > rect.right - width / 2 ||
      point.y < rect.top + height / 2 ||
      point.y > rect.bottom - height / 2
    ) {
      // Camera framing is presentation-only; do not change the simulation.
      camera.centerOn(at.x * 0.04, at.y * 0.04);
    }
    await new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    );
    const drawn = project();
    return {
      clip: {
        x: Math.max(
          rect.left,
          Math.min(drawn.x - width / 2, rect.right - width),
        ),
        y: Math.max(
          rect.top,
          Math.min(drawn.y - height / 2, rect.bottom - height),
        ),
        width,
        height,
      },
      restore,
    };
  }, at);
  try {
    await page.screenshot({
      path: info.outputPath(name),
      clip: framed.clip,
      style: "#paused-banner { visibility: hidden; }",
    });
  } finally {
    // Framing a photo must not put the next native wheel/click under an overlay.
    await page.evaluate(async (scroll) => {
      const path = "/src/game/create-renderer.ts";
      const { battle } = (await import(
        /* @vite-ignore */ path
      )) as typeof import("../../apps/web/src/game/create-renderer");
      battle.cameras.main.setScroll(scroll.x, scroll.y);
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
    }, framed.restore);
  }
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
       { x: arg.x, y: arg.y + 300, movement: { path: [], pathGoal: "", blockedTicks: 0 }, order: { type: "idle" } });`,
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
  await capture(page, info, "smoke-tank.png", wreck);

  // Zoomed out, as the maintainer asked. Screen distance between two fixed
  // world entities measures scale independently of camera translation.
  const screenSpan = () =>
    page.evaluate(
      ([first, second]) => {
        const game = window.__BAC__!;
        const a = game.screenPoint(first)!;
        const b = game.screenPoint(second)!;
        return Math.hypot(a.x - b.x, a.y - b.y);
      },
      [hq.id, sentinel.id] as const,
    );
  const beforeZoom = await screenSpan();
  expect(beforeZoom).toBeGreaterThan(0);
  const center = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    sentinel.id,
  );
  await page.mouse.move(center.x, center.y);
  for (let step = 0; step < 5; step++) await page.mouse.wheel(0, 200);
  await expect.poll(screenSpan).toBeLessThan(beforeZoom);
  const afterZoom = await screenSpan();
  await info.attach("smoke-native-zoom", {
    body: JSON.stringify({
      beforeZoom,
      afterZoom,
      ratio: afterZoom / beforeZoom,
    }),
    contentType: "application/json",
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await capture(page, info, "smoke-tank-zoomed-out.png", wreck);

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
  // Flight rules have separate tests. Run all engine ticks normally, but
  // render the smoke lifecycle from just before the first planned impact.
  const queuedAt = await page.evaluate(
    () => window.__BAC__!.snapshot().state.tick,
  );
  expect((await advance(page, 1)).advanced).toBe(1);
  const active = await page.evaluate(() => window.__BAC__!.snapshot().state);
  const flight = active.airstrikes.find(
    (flight) => flight.owner === 0 && flight.headquartersId === hq.id,
  );
  expect(flight, "the airstrike command was applied").toBeTruthy();
  const firstImpact = Math.min(
    ...airstrikeDrops(flight!, active.map.width).map((drop) => drop.impactAge),
  );
  const beforeImpact = flight!.startTick + firstImpact - 1;
  const toAdvance = beforeImpact - active.tick;
  const leadingTicks = beforeImpact - queuedAt;
  expect(toAdvance).toBeGreaterThanOrEqual(0);
  expect(leadingTicks).toBeLessThan(300);
  if (toAdvance > 0) {
    expect((await advance(page, toAdvance)).advanced).toBe(toAdvance);
  }
  await frames(page);
  expect((await smoke(page)).filter((s) => s.kind === "puff")).toEqual([]);

  // Keep each normal tick and its two rendered frames in the browser, rather
  // than making three protocol round trips for every tick of the flight.
  const puffs = await page.evaluate(async (remainingTicks) => {
    const game = window.__BAC__!;
    let puffs: ReturnType<typeof game.smoke> = [];
    for (let tick = 0; tick < remainingTicks && puffs.length < 2; tick++) {
      game.advance(1);
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      puffs = game.smoke().filter((s) => s.kind === "puff");
    }
    return puffs;
  }, 300 - leadingTicks);
  expect(puffs.length).toBeGreaterThanOrEqual(2);
  await advance(page, 6);
  await capture(page, info, "smoke-airstrike.png", puffs[0]!);

  // With reduced motion the smoke is a still haze, without rising puffs.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await frames(page);
  const still = await smoke(page);
  expect(still.length).toBeGreaterThan(0);
  expect(still.every((s) => !s.rising)).toBe(true);
  await capture(page, info, "smoke-reduced-motion.png", puffs[0]!);

  // Restarting the match clears all smoke.
  await restartFromPause(page);
  await frames(page);
  expect(await smoke(page)).toEqual([]);
  expect(errors).toEqual([]);
});
