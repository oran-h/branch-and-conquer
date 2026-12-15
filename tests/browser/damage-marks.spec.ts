import { expect, test, type Page, type TestInfo } from "@playwright/test";

type Entity = {
  id: number;
  kind: string;
  owner: number;
  x: number;
  y: number;
  maxHealth: number;
  construction: number;
};

const entities = (page: Page) =>
  page.evaluate(
    () => window.__BAC__!.snapshot().state.entities as unknown as Entity[],
  );
const drawnDamage = (page: Page) =>
  page.evaluate(() => window.__BAC__!.damaged());
const damaged = async (page: Page) =>
  (await drawnDamage(page)).map((d) => d.id).sort((a, b) => a - b);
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
function stage(page: Page, change: string, arg: unknown = null) {
  return page.evaluate(
    async ([change, arg]) => {
      const path = "/src/game/session.ts";
      const session = await import(/* @vite-ignore */ path);
      return new Function("session", "arg", change)(session, arg);
    },
    [change, arg] as const,
  );
}

/** Sets an entity's health (staged, as combat or a repair would). */
const setHealth = (page: Page, id: number, health: number) =>
  stage(
    page,
    "session.view.state.entities.find((e) => e.id === arg.id).health = arg.health;",
    { id, health },
  );

/** Captures the battlefield; the pause banner is hidden for the capture only. */
async function capture(page: Page, info: TestInfo, name: string) {
  const style = await page.addStyleTag({
    content: "#paused-banner { visibility: hidden; }",
  });
  await frames(page);
  await page.locator("#game").screenshot({ path: info.outputPath(name) });
  await style.evaluate((node) => (node as Element).remove());
}

test("vehicles and buildings show battle damage at one third of their health", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // A real Tank from the headquarters' production panel, and a Turret.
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
  // Vehicles sit in a collapsed production category (added on main).
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-tank").click();
  const site = {
    tileX: Math.floor(hq.x / 1000) + 3,
    tileY: Math.floor(hq.y / 1000) - 4,
  };
  expect(
    await stage(
      page,
      `return session.issue({ type: "build", buildingKind: "turret", ...arg });`,
      site,
    ),
    "the Turret site is accepted",
  ).toBe(true);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 400);
  const all = await entities(page),
    tank = all.find((e) => e.owner === 0 && e.kind === "tank")!,
    turret = all.find((e) => e.owner === 0 && e.kind === "turret")!,
    sentinel = all.find((e) => e.owner === 0 && e.kind === "soldier")!,
    harvester = all.find((e) => e.owner === 0 && e.kind === "harvester")!;
  expect(turret.construction, "the Turret is finished").toBe(0);

  // Above one third nothing is marked.
  await setHealth(page, tank.id, Math.floor(tank.maxHealth / 3) + 1);
  await frames(page);
  expect(await damaged(page)).toEqual([]);

  // Move the Tank into open ground above the base, clear of the pause banner.
  await stage(
    page,
    `Object.assign(session.view.state.entities.find((e) => e.id === arg.id),
       { x: arg.x, y: arg.y, movement: { path: [], pathGoal: "", blockedTicks: 0 }, order: { type: "idle" } });`,
    { id: tank.id, x: hq.x + 7000, y: hq.y - 5000 },
  );
  // At one third and below: the Tank, the Turret and a Harvester, not a
  // Sentinel.
  await setHealth(page, tank.id, Math.floor(tank.maxHealth / 4));
  await setHealth(page, turret.id, Math.floor(turret.maxHealth / 3));
  await setHealth(page, sentinel.id, 1);
  await setHealth(page, harvester.id, Math.floor(harvester.maxHealth / 5));
  await frames(page);
  expect(await damaged(page)).toEqual(
    [tank.id, turret.id, harvester.id].sort((a, b) => a - b),
  );
  // Each fire is drawn just above its own sprite, not on one layer above
  // every sprite, so a sprite in front of it still hides it; with three
  // damaged entities all of them burn.
  for (const drawn of await drawnDamage(page)) {
    expect(drawn.full).toBe(true);
    expect(drawn.depth).toBeGreaterThan(drawn.spriteDepth);
    expect(drawn.depth).toBeLessThan(drawn.spriteDepth + 1);
  }
  await capture(page, info, "damage-marks.png");

  // A damaged Tank is still selected with a native click (resume for it).
  await page.getByRole("button", { name: /^Resume/ }).click();
  // The pause banner covers the middle of the battlefield until the next
  // frame; a click sent before it is hidden would hit the banner.
  await expect(page.locator("#paused-banner")).toBeHidden();
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    tank.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([tank.id]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await setHealth(page, tank.id, Math.floor(tank.maxHealth / 4));
  await setHealth(page, turret.id, Math.floor(turret.maxHealth / 3));

  // Zoomed out, as for #195.
  await page.mouse.move(point.x, point.y);
  for (let step = 0; step < 5; step++) await page.mouse.wheel(0, 200);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await capture(page, info, "damage-marks-zoomed-out.png");

  // Reduced motion keeps the still marks.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await frames(page);
  expect(await damaged(page)).toEqual(
    [tank.id, turret.id, harvester.id].sort((a, b) => a - b),
  );
  await capture(page, info, "damage-marks-reduced-motion.png");

  // A repair above one third removes the Turret's marks.
  await setHealth(page, turret.id, Math.ceil((turret.maxHealth * 2) / 3));
  await frames(page);
  expect(await damaged(page)).toEqual(
    [tank.id, harvester.id].sort((a, b) => a - b),
  );
  expect(errors).toEqual([]);
});
