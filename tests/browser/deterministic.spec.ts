import { expect, test, type Page } from "@playwright/test";

/**
 * Deterministic scenarios using the development-only `__BAC__.advance(ticks)`
 * hook. They run alongside the real-time checks in skirmish.spec.ts and
 * full-match.spec.ts, which remain the release evidence for the frame loop.
 */

/** Real-time waits only need coarse polling; each poll clones the whole state. */
const POLL = { polling: 1000 } as const;

async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  return errors;
}

async function start(page: Page) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
}

async function pause(page: Page) {
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.getByText("MATCH PAUSED", { exact: false })).toBeVisible();
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);

test(
  "synthetic stepping reaches the same state as real-time play",
  { tag: "@single-viewport" },
  async ({ browser }) => {
    test.setTimeout(120000);
    // Without player input a match depends only on its tick count, so a
    // real-time run and a stepped run must agree tick for tick.
    const realtime = await browser.newPage();
    const realtimeErrors = await open(realtime);
    await start(realtime);
    // Long enough to include opponent decisions (every 20 ticks) and harvesting.
    await realtime.waitForFunction(
      () => window.__BAC__!.snapshot().state.tick >= 100,
      undefined,
      { ...POLL, timeout: 60000 },
    );
    await pause(realtime);
    const reference = await state(realtime);
    expect(realtimeErrors).toEqual([]);
    // Close before opening the stepped page so the two never compete for CPU.
    await realtime.close();

    const stepped = await browser.newPage();
    const steppedErrors = await open(stepped);
    await start(stepped);
    await pause(stepped);
    const before = (await state(stepped)).tick;
    expect(before).toBeLessThan(reference.tick);
    const result = await advance(stepped, reference.tick - before);
    expect(result).toEqual({
      advanced: reference.tick - before,
      tick: reference.tick,
      outcome: "playing",
    });

    expect(JSON.stringify(await state(stepped))).toBe(
      JSON.stringify(reference),
    );
    expect(steppedErrors).toEqual([]);
    await stepped.close();
  },
);

test("produces a Sentinel to the rally point and harvests credits in exact ticks", async ({
  page,
}) => {
  const errors = await open(page);
  await start(page);
  await page.waitForFunction(
    () => window.__BAC__!.snapshot().state.tick > 2,
    undefined,
    { polling: 100 },
  );

  // Real interface orders: select headquarters, set a rally, queue a Sentinel.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.mouse.click(hq.x + 120, hq.y + 80, { button: "right" });
  await page.getByRole("button", { name: /Sentinel Basic combat/ }).click();
  await pause(page);

  const before = await state(page);
  const defaultRally = { x: 9500, y: 14500 };
  // Pending commands apply on the next tick, even when stepped while paused.
  await advance(page, 1);
  const queued = await state(page);
  const rally = queued.entities.find((e) => e.id === 1)!.rally!;
  expect(rally).not.toEqual(defaultRally);
  expect(queued.entities.find((e) => e.id === 1)!.queue).toHaveLength(1);

  // Five seconds of production (100 ticks) plus room to find an exit.
  await advance(page, 120);
  const after = await state(page);
  expect(after.players[0].produced).toBe(before.players[0].produced + 1);
  const ids = new Set(before.entities.map((e) => e.id));
  const sentinel = after.entities.find((e) => !ids.has(e.id) && e.owner === 0)!;
  expect(sentinel.kind).toBe("soldier");
  expect(sentinel.order).toMatchObject({
    type: "attack-move",
    destination: rally,
  });

  // The starting harvester keeps delivering crystals.
  await advance(page, 400);
  expect((await state(page)).players[0].gathered).toBeGreaterThan(
    before.players[0].gathered,
  );
  expect(errors).toEqual([]);
});

test("the stepping hook validates input and respects start, pause and match end", async ({
  page,
}) => {
  const errors = await open(page);

  // Before the match starts nothing advances.
  expect(await advance(page, 10)).toEqual({
    advanced: 0,
    tick: 0,
    outcome: "playing",
  });

  await start(page);
  await pause(page);
  const paused = (await state(page)).tick;

  // Invalid tick counts throw and leave the state unchanged.
  for (const ticks of [0, -1, 1.5, 12001, Number.NaN, "10"]) {
    const error = await page.evaluate((ticks) => {
      try {
        window.__BAC__!.advance(ticks as number);
        return "no error";
      } catch (e) {
        return (e as Error).name;
      }
    }, ticks);
    expect(error, `advance(${String(ticks)})`).toBe("RangeError");
  }
  expect((await state(page)).tick).toBe(paused);

  // Stepping works while paused, and pause still stops the real-time clock.
  expect(await advance(page, 25)).toMatchObject({
    advanced: 25,
    tick: paused + 25,
  });
  await page.waitForTimeout(500);
  expect((await state(page)).tick).toBe(paused + 25);

  // Without player input the opponent wins; stepping stops at that tick.
  const end = await advance(page, 12000);
  expect(end.outcome).toBe("red");
  expect(end.advanced).toBeLessThan(12000);
  expect(end.tick).toBe(paused + 25 + end.advanced);
  expect(await advance(page, 10)).toEqual({
    advanced: 0,
    tick: end.tick,
    outcome: "red",
  });
  await expect(page.locator("#result-screen")).toBeVisible();
  expect(errors).toEqual([]);
});
