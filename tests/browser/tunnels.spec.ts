import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

// Fixture setup only. All orders still pass through the real simulation boundary.
const engineUrl = `/@fs/${fileURLToPath(new URL("../../packages/simulation/src/index.ts", import.meta.url)).replaceAll("\\", "/")}`;
const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot());
const drawn = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()))
    .toBe(true);
const rings = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/rendering/range-rings.ts";
    const { drawnRangeRings } = (await import(
      /* @vite-ignore */ path
    )) as typeof import("../../apps/web/src/rendering/range-rings");
    return drawnRangeRings();
  });

async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([x, y]) => {
      const game = window.__BAC__!,
        s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!,
        b = s.entities.find((e) => e.id === 6)!;
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(6)!;
      const scale = (pb.x - pa.x) / (b.x - a.x);
      return {
        x: pa.x + ((x! + 0.5) * 1000 - a.x) * scale,
        y: pa.y + ((y! + 0.5) * 1000 - a.y) * scale,
      };
    },
    [tileX, tileY],
  );
}

async function clickEntity(page: Page, id: number, shift = false) {
  await drawn(page);
  const p = await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, id);
  if (shift) await page.keyboard.down("Shift");
  try {
    await page.mouse.click(p.x, p.y);
  } finally {
    if (shift) await page.keyboard.up("Shift");
  }
}

async function build(page: Page, long = false, finish = true) {
  const blocks = long ? 10 : 5;
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await clickEntity(page, 1);
  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-tunnel").click();
  const start = await tilePoint(page, 8, 33),
    end = await tilePoint(page, 14, long ? 38 : 33);
  await page.mouse.click(start.x, start.y);
  await page.mouse.move(end.x, end.y);
  await expect(page.locator("#tunnel-quote")).toHaveText(
    `${blocks} blocks × 20 = ${blocks * 20} credits · ${blocks * 2}s build`,
  );
  const before = (await snapshot(page)).state.players[0];
  await page.mouse.click(end.x, end.y);
  await expect
    .poll(async () => (await snapshot(page)).state.tunnels.length)
    .toBe(1);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const after = (await snapshot(page)).state.players[0];
  expect(
    before.credits - before.gathered - (after.credits - after.gathered),
  ).toBe(blocks * 20);
  const t = (await snapshot(page)).state.tunnels[0]!;
  expect(t.cost).toBe(blocks * 20);
  expect(t.buildTicks).toBe(blocks * 40);
  expect(t.route).toHaveLength(blocks + 2);
  if (!finish) return t;
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    t.buildTicks + 20,
  );
  await expect(page.locator("#tunnel-panel")).toContainText(
    "Open · shared access",
  );
  await expect(page.locator("#tunnel-panel")).toContainText("(8,33) ↔ (14,33)");
  await expect(page.locator("#tunnel-panel")).toContainText(
    "~4.5s underground",
  );
  return t;
}

test("a longer tunnel shows its build time and stays protected until the whole pair finishes", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const t = await build(page, true, false);
  // Controlled enemy fixture in a paused ordinary match. The attack still uses
  // the real command boundary, and automatic gunfire uses the normal unit loop.
  const result = await page.evaluate(
    async ({ engine, entranceId }) => {
      const sessionPath = "/src/game/session.ts";
      const { view } = (await import(
        /* @vite-ignore */ sessionPath
      )) as typeof import("../../apps/web/src/game/session");
      const sim = (await import(
        /* @vite-ignore */ engine
      )) as typeof import("../../packages/simulation/src/index");
      const s = view.state;
      const site = s.entities.find((e) => e.id === entranceId)!;
      // Keep this idle attacker clear of the ordinary starting defenders, so
      // it survives to measure the pair's exact completion-tick vulnerability.
      const enemy = sim.spawnEntity(s, "soldier", 1, {
        x: site.x - 2000,
        y: site.y - 1000,
      });
      enemy.order = { type: "idle" };
      sim.revealVision(s);
      return {
        enemyId: enemy.id,
        ...sim.submitCommand(s, {
          type: "attack",
          playerId: 1,
          tick: s.tick,
          entityIds: [enemy.id],
          targetId: site.id,
        }),
      };
    },
    { engine: engineUrl, entranceId: t.entrances[0] },
  );
  expect(result).toMatchObject({ ok: false });
  await expect(page.locator("#tunnel-panel")).toContainText(
    "protected from enemy attacks",
  );
  await page.evaluate(() => window.__BAC__!.advance(100));
  let s = (await snapshot(page)).state;
  expect(
    t.entrances.map((id) => s.entities.find((e) => e.id === id)!.health),
  ).toEqual([350, 350]);
  await page.screenshot({ path: info.outputPath("long-tunnel-protected.png") });
  const remaining = Math.max(
    ...t.entrances.map(
      (id) => s.entities.find((e) => e.id === id)!.construction,
    ),
  );
  await page.evaluate((ticks) => window.__BAC__!.advance(ticks), remaining - 1);
  s = (await snapshot(page)).state;
  expect(
    t.entrances.map((id) => s.entities.find((e) => e.id === id)!.construction),
  ).toEqual([1, 1]);
  expect(
    t.entrances.map((id) => s.entities.find((e) => e.id === id)!.health),
  ).toEqual([350, 350]);
  // The live opponent can redirect this seeded rifle or spend its shot on a
  // surface target. Isolate a ready rifle with a recorded attack at the boundary, without
  // altering the entrances, protection rule, damage or construction clock.
  await page.evaluate(
    async ({ enemyId, entranceId }) => {
      const sessionPath = "/src/game/session.ts";
      const { view } = (await import(
        /* @vite-ignore */ sessionPath
      )) as typeof import("../../apps/web/src/game/session");
      const enemy = view.state.entities.find((e) => e.id === enemyId)!;
      const site = view.state.entities.find((e) => e.id === entranceId)!;
      enemy.order = { type: "attack", targetId: site.id };
      enemy.x = site.x - 2000;
      enemy.y = site.y - 1000;
      enemy.weapon!.nextAttack = view.state.tick;
      window.__BAC__!.advance(1);
    },
    { enemyId: result.enemyId, entranceId: t.entrances[0] },
  );
  s = (await snapshot(page)).state;
  expect(
    t.entrances.map((id) => s.entities.find((e) => e.id === id)!.construction),
  ).toEqual([0, 0]);
  expect(s.entities.find((e) => e.id === t.entrances[0])!.health).toBe(337);
  await expect(page.locator("#tunnel-panel")).toContainText(
    "Open · shared access",
  );
  await expect(page.locator("#tunnel-panel")).not.toContainText(
    "protected from enemy attacks",
  );
  await page.screenshot({
    path: info.outputPath("completed-tunnel-vulnerable.png"),
  });
  expect(errors).toEqual([]);
});

test("native tunnel quote, construction and automatic Sentinel travel to the other exit", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const t = await build(page);
  await page.screenshot({ path: info.outputPath("shared-tunnel-built.png") });
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await clickEntity(page, 3);
  await expect
    .poll(async () => (await rings(page)).map((r) => r.range))
    .toEqual([3000]);
  await page.screenshot({
    path: info.outputPath("surface-range-before-entry.png"),
  });
  const entrance = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    t.entrances[0],
  );
  await page.mouse.click(entrance.x, entrance.y, { button: "right" });
  await expect
    .poll(async () => {
      const u = (await snapshot(page)).state.entities.find((e) => e.id === 3)!;
      return u.order.type === "enter-tunnel" || !!u.tunnel;
    })
    .toBe(true);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => {
    const g = window.__BAC__!;
    for (
      let i = 0;
      i < 150 && !g.snapshot().state.entities.find((e) => e.id === 3)!.tunnel;
      i++
    )
      g.advance(1);
  });
  expect(
    (await snapshot(page)).state.entities.find((e) => e.id === 3)!.tunnel?.id,
  ).toBe(t.id);
  await expect(page.locator("#selection-description")).toContainText(
    "Underground",
  );
  await expect(page.locator("#tunnel-panel")).toContainText("1 inside");
  expect((await snapshot(page)).selected).toEqual([3]);
  await expect.poll(() => rings(page)).toEqual([]);
  await page.locator("#tunnel-panel").scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("underground-travel.png") });
  // Native Shift-selection retains the traveller while adding a surface unit.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await clickEntity(page, 4, true);
  await expect
    .poll(async () => (await snapshot(page)).selected)
    .toEqual([3, 4]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const mixed = (await snapshot(page)).state;
  expect(mixed.entities.find((e) => e.id === 3)!.tunnel?.id).toBe(t.id);
  const surface = mixed.entities.find((e) => e.id === 4)!;
  await expect
    .poll(() => rings(page))
    .toEqual([{ range: 3000, x: surface.x, y: surface.y }]);
  await page.screenshot({
    path: info.outputPath("mixed-surface-underground-selection.png"),
  });
  await page.evaluate(() => window.__BAC__!.advance(180));
  const unit = (await snapshot(page)).state.entities.find((e) => e.id === 3)!;
  expect(unit.tunnel).toBeUndefined();
  expect(unit.order.type).toBe("idle");
  expect(Math.abs(unit.x - 14500) + Math.abs(unit.y - 33500)).toBe(1000);
  await expect(page.locator("#tunnel-panel")).toContainText("0 inside");
  const expectedRings = [surface, unit]
    .map((e) => ({ range: 3000, x: e.x, y: e.y }))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  await expect.poll(() => rings(page)).toEqual(expectedRings);
  await page.screenshot({ path: info.outputPath("automatic-exit.png") });
  expect(errors).toEqual([]);
});

test("controlled opposing squads fight underground after native entry and a Tank is refused", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const t = await build(page);
  // Explicit fixture: relocate neither controls nor camera, seed units in the
  // paused ordinary match, then submit the enemy's legal command. The app has
  // no second human UI; this is not opponent-production/economy evidence.
  const ids = await page.evaluate(async (engine) => {
    const sessionPath = "/src/game/session.ts";
    const { view } = (await import(
      /* @vite-ignore */ sessionPath
    )) as typeof import("../../apps/web/src/game/session");
    const sim = (await import(
      /* @vite-ignore */ engine
    )) as typeof import("../../packages/simulation/src/index");
    const s = view.state;
    s.entities = s.entities.filter(
      (e) => e.kind === "headquarters" || e.kind === "tunnel-entrance",
    );
    view.selected = [];
    const blue = sim.spawnEntity(s, "soldier", 0, { x: 8500, y: 34500 });
    const medic = sim.spawnEntity(s, "medic", 0, { x: 8500, y: 35500 });
    const tank = sim.spawnEntity(s, "tank", 0, { x: 10500, y: 35500 });
    const red = sim.spawnEntity(s, "soldier", 1, { x: 14500, y: 34500 });
    const redMedic = sim.spawnEntity(s, "medic", 1, { x: 14500, y: 35500 });
    for (const u of [blue, medic, tank, red, redMedic])
      u.order = { type: "idle" };
    sim.revealVision(s);
    const result = sim.submitCommand(s, {
      type: "enter-tunnel",
      playerId: 1,
      tick: s.tick,
      entityIds: [red.id, redMedic.id],
      entranceId: s.tunnels[0]!.entrances[1],
    });
    if (!result.ok) throw new Error(result.reason);
    return {
      blue: blue.id,
      medic: medic.id,
      tank: tank.id,
      red: red.id,
      redMedic: redMedic.id,
    };
  }, engineUrl);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await clickEntity(page, ids.tank);
  let entrance = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    t.entrances[0],
  );
  await page.mouse.click(entrance.x, entrance.y, { button: "right" });
  await expect(page.locator("#message")).toHaveText(
    "Only your surface Sentinels and Medics can enter tunnels.",
  );
  expect(
    (await snapshot(page)).state.entities.find((e) => e.id === ids.tank)!.order
      .type,
  ).toBe("idle");
  await clickEntity(page, ids.blue);
  await clickEntity(page, ids.medic, true);
  await expect.poll(async () => (await snapshot(page)).selected.length).toBe(2);
  entrance = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    t.entrances[0],
  );
  await page.mouse.click(entrance.x, entrance.y, { button: "right" });
  await expect
    .poll(
      async () =>
        (await snapshot(page)).state.entities.find((e) => e.id === ids.blue)!
          .order.type,
    )
    .toBe("enter-tunnel");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(60));
  const s = (await snapshot(page)).state;
  expect(s.events.some((e) => e.type === "shot" && e.tunnelId === t.id)).toBe(
    true,
  );
  expect(s.events.some((e) => e.type === "heal" && e.tunnelId === t.id)).toBe(
    true,
  );
  expect(
    s.entities.some((e) => e.tunnel?.id === t.id && e.health < e.maxHealth),
  ).toBe(true);
  await expect(page.locator("#tunnel-panel")).toContainText(
    "Fighting underground",
  );
  await page.evaluate(() => {
    const game = window.__BAC__!;
    for (let i = 0; i < 20; i++) {
      game.advance(1);
      const s = game.snapshot().state;
      if (
        s.events.some(
          (e) =>
            e.type === "shot" &&
            e.tunnelId !== undefined &&
            e.tick === s.tick - 1,
        )
      )
        break;
    }
  });
  await page.locator("#tunnel-panel").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath("controlled-underground-encounter.png"),
  });
  await page.evaluate(() => window.__BAC__!.advance(800));
  expect(
    (await snapshot(page)).state.entities.some((e) => e.tunnel?.id === t.id),
  ).toBe(false);
  expect(errors).toEqual([]);
});

test("native Base Blast spares a controlled underground encounter while hitting surface and airborne troops", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const t = await build(page);
  // Explicit fixture: legal entry commands, a stalled underground encounter,
  // and friendly surface/air controls in the same blast zone. This does not
  // represent earned production or opponent balance.
  const ids = await page.evaluate(async (engine) => {
    const sessionPath = "/src/game/session.ts";
    const { view } = (await import(
      /* @vite-ignore */ sessionPath
    )) as typeof import("../../apps/web/src/game/session");
    const sim = (await import(
      /* @vite-ignore */ engine
    )) as typeof import("../../packages/simulation/src/index");
    const s = view.state;
    s.entities = s.entities.filter(
      (e) => e.kind === "headquarters" || e.kind === "tunnel-entrance",
    );
    const blue = sim.spawnEntity(s, "soldier", 0, { x: 8500, y: 34500 });
    const red = sim.spawnEntity(s, "soldier", 1, { x: 14500, y: 34500 });
    sim.revealVision(s);
    for (const [unit, entry] of [
      [blue, 0],
      [red, 1],
    ] as const) {
      unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      const result = sim.submitCommand(s, {
        type: "enter-tunnel",
        playerId: unit.owner,
        tick: s.tick,
        entityIds: [unit.id],
        entranceId: s.tunnels[0]!.entrances[entry],
      });
      if (!result.ok) throw new Error(result.reason);
    }
    window.__BAC__!.advance(1);
    if (!blue.tunnel || !red.tunnel)
      throw new Error(
        "The fixture must enter through the real command boundary.",
      );
    red.tunnel.progress = 1000;
    red.x = blue.x + 1000;
    red.y = blue.y;
    const tank = sim.spawnEntity(s, "tank", 0, { x: blue.x + 2000, y: blue.y });
    const flyer = sim.spawnEntity(s, "aircraft", 0, {
      x: blue.x + 2000,
      y: blue.y + 1000,
    });
    tank.weapon!.nextAttack = flyer.weapon!.nextAttack =
      Number.MAX_SAFE_INTEGER;
    view.selected = [];
    return {
      blue: blue.id,
      red: red.id,
      tank: tank.id,
      flyer: flyer.id,
      tankHealth: tank.health,
    };
  }, engineUrl);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await clickEntity(page, 1);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#production-group-toggle-abilities").click();
  const button = page.locator("#base-blast");
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(button).toHaveAttribute(
    "aria-description",
    /every unit above ground/,
  );
  await button.click();
  await expect(button).toContainText("Confirm Base Blast");
  // The real confirmation guard deliberately refuses a double click for 500 ms.
  await page.waitForTimeout(600);
  await button.click();
  await expect
    .poll(async () => (await snapshot(page)).state.baseBlasts.length)
    .toBe(1);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#base-blast-alert")).toContainText(
    "units above ground",
  );
  await expect(page.locator("#tunnel-panel")).toContainText("2 inside");
  await page.screenshot({
    path: info.outputPath("base-blast-underground-charging.png"),
  });
  const charging = (await snapshot(page)).state;
  const remaining = charging.baseBlasts[0]!.startTick + 80 - charging.tick;
  expect(remaining).toBeGreaterThan(0);
  if (remaining > 1)
    await page.evaluate(
      (ticks) => window.__BAC__!.advance(ticks),
      remaining - 1,
    );
  let s = (await snapshot(page)).state;
  expect(s.entities.find((e) => e.id === ids.tank)!.health).toBe(
    ids.tankHealth,
  );
  expect(s.entities.some((e) => e.id === ids.flyer)).toBe(true);
  await page.evaluate(() => window.__BAC__!.advance(1));
  s = (await snapshot(page)).state;
  for (const id of [ids.blue, ids.red]) {
    const unit = s.entities.find((e) => e.id === id)!;
    expect(unit.tunnel?.id).toBe(t.id);
    expect(unit.health).toBe(unit.maxHealth);
  }
  expect(s.entities.find((e) => e.id === ids.tank)!.health).toBe(
    ids.tankHealth - 200,
  );
  // The Attack Helicopter (#328) has more health than one blast: it takes the
  // same 200 damage as the Tank and survives with the rest.
  const flyer = s.entities.find((e) => e.id === ids.flyer);
  expect(flyer).toBeDefined();
  expect(flyer!.health).toBe(flyer!.maxHealth - 200);
  expect(
    t.entrances.map((id) => s.entities.find((e) => e.id === id)!.health),
  ).toEqual([350, 350]);
  expect(s.events.some((e) => e.type === "base-blast")).toBe(true);
  await expect(page.locator("#base-blast-alert")).toBeEmpty();
  await page.evaluate(() => window.__BAC__!.advance(10));
  await page.screenshot({
    path: info.outputPath("base-blast-underground-spared.png"),
  });
  expect(errors).toEqual([]);
});
