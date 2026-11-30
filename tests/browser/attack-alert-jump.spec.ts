import { expect, test, type Page } from "@playwright/test";
import type { view as gameView } from "../../apps/web/src/game/session";

// #752: the attack alert named the incident by raw tile numbers and could not
// be acted on. Clicking it now centres the camera there, B returns, and the
// text says where it is from headquarters.

const HINT = "Press B to return to your previous view.";
const LOCATED =
  /^Harvester under attack · (near HQ|(north|south|east|west|north-east|north-west|south-east|south-west) of HQ)$/;

type Screen = { x: number; y: number };

const screenPoint = (page: Page, id: number): Promise<Screen> =>
  page.evaluate((id) => window.__BAC__!.screenPoint(id)!, id);
const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);
const orders = (page: Page) =>
  page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => e.order.type),
  );
const drawn = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.viewDrawn());

async function onBattlefield(page: Page, point: Screen): Promise<boolean> {
  const field = (await page.locator("#game canvas").boundingBox())!;
  return (
    point.x >= field.x &&
    point.x < field.x + field.width &&
    point.y >= field.y &&
    point.y < field.y + field.height
  );
}

/**
 * Starts a skirmish, zooms in on headquarters and stages a long off-screen
 * raid: a Harvester with a very large health pool under normal enemy fire, so
 * the alert keeps coming back while the test acts on it. No alert is injected.
 */
async function raid(page: Page): Promise<{ victim: number; errors: string[] }> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  const canvas = page.locator("#game canvas");
  await canvas.hover();
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.waitForFunction(async () => {
    const rendererPath = "/src/game/create-renderer.ts";
    const { battle } = await import(/* @vite-ignore */ rendererPath);
    return battle.cameras.main.zoom >= 1.5;
  });
  await page.locator("#home").click();
  await drawn(page);
  const victim = await page.evaluate(async () => {
    const modulePath = "/src/game/session.ts";
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ modulePath
    );
    const state = view.state;
    const victim = state.entities.find(
      (e) => e.kind === "harvester" && e.owner === 0,
    )!;
    const shooter = state.entities.find(
      (e) => e.kind === "soldier" && e.owner === 1,
    )!;
    for (let ty = 3; ty < 9; ty++)
      for (let tx = 34; tx < 38; tx++) {
        if (
          [tx - 2, tx - 1, tx, tx + 1].some(
            (x) => state.map.terrain[ty * state.map.width + x] !== 0,
          )
        )
          continue;
        victim.x = tx * 1000 + 500;
        victim.y = ty * 1000 + 500;
        victim.health = victim.maxHealth = 1_000_000;
        victim.order = { type: "idle" };
        victim.movement!.path = [];
        shooter.x = victim.x + 1500;
        shooter.y = victim.y;
        shooter.health = shooter.maxHealth = 1_000_000;
        shooter.order = { type: "attack", targetId: victim.id };
        shooter.movement!.path = [];
        shooter.weapon!.nextAttack = state.tick;
        window.__BAC__!.advance(1);
        return victim.id;
      }
    throw new Error("Missing open raid site");
  });
  expect(await onBattlefield(page, await screenPoint(page, victim))).toBe(
    false,
  );
  return { victim, errors };
}

test("clicking the attack alert jumps to the incident and B returns (#752)", async ({
  page,
}) => {
  test.setTimeout(150000);
  const { victim, errors } = await raid(page);
  const alert = page.locator("#attack-alert");
  // Where it happened, in words rather than tile numbers.
  await expect(alert).toHaveText(LOCATED);
  const home = await screenPoint(page, 1);
  const before = { selected: await selected(page), orders: await orders(page) };

  await alert.getByRole("button").click();
  await drawn(page);
  expect(await onBattlefield(page, await screenPoint(page, victim))).toBe(true);
  await expect(page.locator("#message")).toHaveText(HINT);
  expect(await selected(page)).toEqual(before.selected);
  expect(await orders(page)).toEqual(before.orders);
  // A pointer click leaves no focus behind, so Space still pauses (#483).
  expect(
    await page.evaluate(() =>
      document.activeElement?.closest("#attack-alert") ? "alert" : "free",
    ),
  ).toBe("free");

  await page.keyboard.press("b");
  await drawn(page);
  expect(await screenPoint(page, 1)).toEqual(home);

  // Keyboard activation does the same, and keeps focus on the control.
  const button = alert.getByRole("button");
  await button.focus();
  await page.keyboard.press("Enter");
  await drawn(page);
  expect(await onBattlefield(page, await screenPoint(page, victim))).toBe(true);
  expect(errors).toEqual([]);
});

test("the clickable alert keeps armed orders and battlefield drags (#752)", async ({
  page,
}) => {
  test.setTimeout(150000);
  const { errors } = await raid(page);
  const button = page.locator("#attack-alert").getByRole("button");
  await expect(button).toBeVisible();

  // Attack-move stays armed, with its instruction, through a jump.
  await page.locator("#select-army").click();
  await page.keyboard.press("e");
  const message = page.locator("#message");
  await expect(message).toHaveText(/^Attack move: click a destination/);
  const instruction = (await message.textContent())!;
  await button.click();
  await drawn(page);
  await expect(message).toHaveText(instruction);
  expect(
    await page.evaluate(async () => {
      const path = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ path);
      return view.attackMode as boolean;
    }),
  ).toBe(true);
  await page.keyboard.press("Escape");

  // A right-click on the alert orders nothing and opens no browser menu.
  const before = await orders(page);
  const menu = page.evaluate(
    () =>
      new Promise<boolean>((resolve) =>
        window.addEventListener(
          "contextmenu",
          (e) => resolve(e.defaultPrevented),
          { once: true },
        ),
      ),
  );
  await button.click({ button: "right" });
  expect(await menu).toBe(true);
  expect(await orders(page)).toEqual(before);

  // A selection drag that ends on the alert still completes.
  await page.locator("#home").click();
  await drawn(page);
  await page.locator("#game canvas").click({ position: { x: 5, y: 200 } });
  await expect(button).toBeVisible();
  const field = (await page.locator("#game canvas").boundingBox())!;
  const end = (await button.boundingBox())!;
  // Start clear of the overlays along the battlefield's upper left.
  const from = {
    x: field.x + field.width * 0.3,
    y: field.y + field.height * 0.25,
  };
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
      from,
    ),
  ).toBe("CANVAS");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
    steps: 8,
  });
  await expect(button).toHaveCSS("pointer-events", "none");
  await page.mouse.up();
  await expect
    .poll(async () => (await selected(page)).length)
    .toBeGreaterThan(0);

  // So does a right-drag: its order is not lost over the alert.
  await expect(button).toBeVisible();
  const over = (await button.boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2, {
    steps: 8,
  });
  await expect(button).toHaveCSS("pointer-events", "none");
  await page.mouse.up({ button: "right" });
  await expect.poll(() => orders(page)).toContain("move");
  // Released, the alert takes the pointer again.
  await expect(button).toHaveCSS("pointer-events", "auto");
  expect(errors).toEqual([]);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a finished touch leaves the alert usable (#752)", async ({ page }) => {
    test.setTimeout(150000);
    const { victim, errors } = await raid(page);
    const button = page.locator("#attack-alert").getByRole("button");
    await expect(button).toBeVisible();
    const field = (await page.locator("#game canvas").boundingBox())!;
    const from = {
      x: field.x + field.width * 0.3,
      y: field.y + field.height * 0.25,
    };
    expect(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
        from,
      ),
    ).toBe("CANVAS");

    // Phaser cancels a canvas touch, so no mouse events follow this tap.
    await page.touchscreen.tap(from.x, from.y);
    await expect(button).toHaveCSS("pointer-events", "auto");
    await expect.poll(() => selected(page)).toEqual([]);

    // A touch stays with the element it started on, so a drag released over
    // the alert reaches the battlefield without the alert stepping aside.
    const over = (await button.boundingBox())!;
    const to = { x: over.x + over.width / 2, y: over.y + over.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [from],
    });
    for (let step = 1; step <= 8; step++)
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: from.x + ((to.x - from.x) * step) / 8,
            y: from.y + ((to.y - from.y) * step) / 8,
          },
        ],
      });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect
      .poll(async () => (await selected(page)).length)
      .toBeGreaterThan(0);

    expect(await onBattlefield(page, await screenPoint(page, victim))).toBe(
      false,
    );
    await button.tap();
    await drawn(page);
    expect(await onBattlefield(page, await screenPoint(page, victim))).toBe(
      true,
    );
    expect(errors).toEqual([]);
  });
});

/** Presses the alert and releases on the battlefield, or only clicks it. */
async function pressAndSlideOff(page: Page, button: "left" | "right") {
  const alert = (await page
    .locator("#attack-alert")
    .getByRole("button")
    .boundingBox())!;
  await page.mouse.move(alert.x + alert.width / 2, alert.y + alert.height / 2);
  await page.mouse.down({ button });
  await page.mouse.move(alert.x - 200, alert.y - 120, { steps: 5 });
  await page.mouse.up({ button });
}

test("alert clicks never reach placement or orders (#752)", async ({
  page,
}) => {
  test.setTimeout(150000);
  const { errors } = await raid(page);
  const button = page.locator("#attack-alert").getByRole("button");
  await expect(button).toBeVisible();

  // The visible alert is exactly what takes the pointer.
  expect(
    await button.evaluate((node) => {
      const b = node.getBoundingClientRect();
      const wrapper = node.parentElement!.getBoundingClientRect();
      const hits = [
        [b.left + 1, b.top + 1],
        [b.right - 1, b.top + 1],
        [b.left + 1, b.bottom - 1],
        [b.right - 1, b.bottom - 1],
      ].every(([x, y]) => document.elementFromPoint(x!, y!) === node);
      const same = (["left", "top", "right", "bottom"] as const).every(
        (edge) => Math.abs(b[edge] - wrapper[edge]) < 1,
      );
      return { hits, same };
    }),
  ).toEqual({ hits: true, same: true });

  const world = () =>
    page.evaluate(() => {
      const { state, selected } = window.__BAC__!.snapshot();
      return {
        selected,
        buildings: state.entities.filter((e) => e.owner === 0).length,
        orders: state.entities
          .filter((e) => e.owner === 0 && e.kind === "soldier")
          .map((e) => e.order.type),
      };
    });
  const placing = () =>
    page.evaluate(async () => {
      const path = "/src/input/building.ts";
      const { placingBuilding } = await import(/* @vite-ignore */ path);
      return (placingBuilding() as string | undefined) ?? null;
    });

  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-turret").click();
  expect(await placing()).toBe("turret");
  const instruction = (await page.locator("#message").textContent())!;
  const before = await world();
  await button.click({ button: "right" });
  await pressAndSlideOff(page, "left");
  await pressAndSlideOff(page, "right");
  await button.click();
  await drawn(page);
  expect(await placing()).toBe("turret");
  await expect(page.locator("#message")).toHaveText(instruction);
  expect(await world()).toEqual(before);
  expect(errors).toEqual([]);
});

test("a newer incident takes over without redirecting a click, and an empty alert is click-through (#752)", async ({
  page,
}) => {
  test.setTimeout(150000);
  const { errors } = await raid(page);
  const alert = page.locator("#attack-alert");
  const button = alert.getByRole("button");
  await expect(button).toHaveText(LOCATED);
  const home = await screenPoint(page, 1);
  const box = (await button.boundingBox())!;
  const spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  // A second incident arrives while the first alert is held down.
  const target = { x: 20_500, y: 20_500 };
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await page.evaluate(async (target) => {
    const alerts = "/src/game/attack-alerts.ts",
      session = "/src/game/session.ts";
    const { attackAlerts } = await import(/* @vite-ignore */ alerts);
    const { view } = await import(/* @vite-ignore */ session);
    attackAlerts.record(
      { kind: "tank", ...target, health: 0 },
      view.state.tick,
    );
  }, target);
  await expect(alert).toContainText("Tank lost");
  await page.mouse.up();
  await drawn(page);
  expect(await screenPoint(page, 1)).toEqual(home);

  // Clicking what is now shown goes to that incident.
  await button.click();
  await drawn(page);
  const centre = await page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = await import(/* @vite-ignore */ path);
    const seen = battle.cameras.main.worldView;
    return { x: seen.centerX as number, y: seen.centerY as number };
  });
  expect(Math.abs(centre.x - target.x * 0.04)).toBeLessThan(40);
  expect(Math.abs(centre.y - target.y * 0.04)).toBeLessThan(40);

  // Once the raid stops, the empty alert leaves the battlefield clickable.
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ path
    );
    for (const e of view.state.entities)
      if (e.owner === 1 && e.maxHealth === 1_000_000) {
        e.order = { type: "idle" };
        e.x = 70_500;
        e.y = 2_500;
      }
    window.__BAC__!.advance(100);
  });
  await expect(alert).toBeEmpty();
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.tagName,
      spot,
    ),
  ).toBe("CANVAS");
  expect(errors).toEqual([]);
});
