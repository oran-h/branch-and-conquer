import { expect, test } from "@playwright/test";
import { resolve } from "node:path";

test("Dig trench gets the click where the floating Stim button was", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const sentinel = await page.evaluate(() => {
    const game = window.__BAC__!;
    const unit = game
      .snapshot()
      .state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!;
    return { id: unit.id, point: game.screenPoint(unit.id)! };
  });
  await page.mouse.click(sentinel.point.x, sentinel.point.y);
  const dig = page.locator("#dig-trench");
  await expect(dig).toBeEnabled();
  // One tile east and north, inside the chip's horizontal span and 38–64 px
  // above the Sentinel. Offset north of the tile center to hit the chip.
  const target = {
    x: sentinel.point.x + 40,
    y: sentinel.point.y - 52,
  };
  const credits = Number(await page.locator("#credits").textContent());
  await dig.click();
  await expect(dig).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(target.x, target.y);
  await expect(page.locator("#message")).toHaveText("Trench dug.");
  await expect(dig).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#credits")).toHaveText(String(credits - 60));
  const state = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(state.trenches).toHaveLength(1);
  expect(state.entities.find((e) => e.id === sentinel.id)?.stimUntil).toBe(
    undefined,
  );

  await page.keyboard.press("k");
  await expect(page.locator("#credits")).toHaveText(String(credits - 60 - 30));
  const boosted = await page.evaluate(
    (id) =>
      window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)
        ?.stimUntil,
    sentinel.id,
  );
  expect(boosted).toBeDefined();
});

test("a box-selection drag starting on the Stim button does not buy Stim", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const sentinel = await page.evaluate(() => {
    const game = window.__BAC__!;
    const { state } = game.snapshot();
    const unit = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    return {
      id: unit.id,
      point: game.screenPoint(unit.id)!,
      credits: state.players[0].credits,
    };
  });
  const { x, y } = sentinel.point;
  await page.mouse.click(x, y);
  await expect(page.locator("#dig-trench")).toBeVisible();

  // Start inside the chip and drag a selection box to the right of the unit.
  await page.mouse.move(x + 40, y - 52);
  await page.mouse.down();
  await page.mouse.move(x + 155, y + 55, { steps: 6 });
  await page.mouse.up();

  const after = await page.evaluate((id) => {
    const game = window.__BAC__!;
    game.advance(2);
    const { state, selected } = game.snapshot();
    return {
      credits: state.players[0].credits,
      boosted: state.entities.find((e) => e.id === id)?.stimUntil !== undefined,
      selected: selected.includes(id),
    };
  }, sentinel.id);
  expect(after).toEqual({
    credits: sentinel.credits,
    boosted: false,
    selected: false,
  });
});

// Combat Stim (#349): the button above a selected squad, its click, and K.
test("Combat Stim: the button above the squad boosts it once, and K explains a fully boosted squad", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const sim = "/@fs/" + resolve("packages/simulation/src/index.ts");
  const ids: number[] = await page.evaluate(async (path) => {
    const { view } = await import(
      /* @vite-ignore */ "/src/game/session.ts" as string
    );
    const { battle } = await import(
      /* @vite-ignore */ "/src/game/create-renderer.ts" as string
    );
    const { spawnEntity } = await import(/* @vite-ignore */ path);
    const s = view.state;
    s.players[0].credits = 2000;
    const hq = s.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 0 && e.kind === "headquarters",
    );
    const bx = Math.floor(hq.x / 1000) + 5,
      by = Math.floor(hq.y / 1000);
    const made = ["soldier", "soldier", "soldier", "tank"].map((k, i) => {
      const e = spawnEntity(s, k, 0, {
        x: (bx + (i % 2) * 2) * 1000 + 500,
        y: (by + Math.floor(i / 2) * 2) * 1000 + 500,
      });
      e.order = { type: "idle" };
      return e.id;
    });
    view.selected = made;
    battle.cameras.main.setZoom(1.3);
    battle.cameras.main.centerOn((bx + 1) * 40 + 20, (by + 1) * 40);
    return made;
  }, sim);
  await page.evaluate(() => window.__BAC__!.advance(1));
  await page.waitForTimeout(400);
  await page
    .locator("#game")
    .screenshot({ path: info.outputPath("stim-button.png") });
  // Click the button: find it via the module's rect.
  const rect = await page.evaluate(async () => {
    const { battle } = await import(
      /* @vite-ignore */ "/src/game/create-renderer.ts" as string
    );
    const m = await import(
      /* @vite-ignore */ "/src/input/combat-stim.ts" as string
    );
    // Find the drawn button through its own hit test.
    const cam = battle.cameras.main;
    const canvas = document
      .querySelector("#game canvas")!
      .getBoundingClientRect();
    for (let sy = 0; sy < canvas.height; sy += 4)
      for (let sx = 0; sx < canvas.width; sx += 4) {
        const w = cam.getWorldPoint(sx, sy);
        if (m.stimButtonHit(w.x, w.y))
          return { x: canvas.left + sx + 6, y: canvas.top + sy + 6 };
      }
    return null;
  });
  expect(rect, "button drawn").not.toBeNull();
  const credits = await page.evaluate(
    () => window.__BAC__!.snapshot().state.players[0].credits,
  );
  await page.mouse.click(rect!.x, rect!.y);
  await page.evaluate(() => window.__BAC__!.advance(2));
  const after = await page.evaluate((ids) => {
    const s = window.__BAC__!.snapshot().state;
    return {
      credits: s.players[0].credits,
      stim: ids.map(
        (id) => s.entities.find((e) => e.id === id)?.stimUntil ?? null,
      ),
      selected: window.__BAC__!.snapshot().selected,
    };
  }, ids);
  expect(credits - after.credits).toBe(3 * 30 + 100);
  for (const until of after.stim) expect(until).not.toBeNull();
  await page.waitForTimeout(100);
  await page
    .locator("#game")
    .screenshot({ path: info.outputPath("stim-burst.png") });
  await page.evaluate(() => window.__BAC__!.advance(30));
  await page.waitForTimeout(300);
  await page
    .locator("#game")
    .screenshot({ path: info.outputPath("stim-boosted.png") });
  // K on a fully boosted squad says why.
  await page.keyboard.press("k");
  await expect(page.locator("#message")).toContainText(
    "No selected unit can be boosted now.",
  );
});
