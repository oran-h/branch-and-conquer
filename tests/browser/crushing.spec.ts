import { expect, test } from "@playwright/test";
import { clickCanvasAt } from "./canvas-input";

test("a native Tank move crushes a shielded Sentinel and explains the loss", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  // Fixture only: isolate ordinary movement from gunfire and opponent choices.
  const fixture = await page.evaluate(
    async (enginePath) => {
      const { createGame, spawnEntity } = await import(
        /* @vite-ignore */ enginePath
      );
      const rendererPath = "/src/game/create-renderer.ts";
      const { battle } = await import(/* @vite-ignore */ rendererPath);
      const state = createGame(42);
      state.entities = state.entities.filter(
        (e: { kind: string }) => e.kind === "headquarters",
      );
      for (let y = 17; y <= 23; y++)
        for (let x = 17; x <= 28; x++) {
          state.map.terrain[y * state.map.width + x] = 0;
          state.map.elevation[y * state.map.width + x] = 1;
        }
      const tank = spawnEntity(state, "tank", 0, { x: 20500, y: 20500 });
      const victim = spawnEntity(state, "shielded-sentinel", 1, {
        x: 22000,
        y: 20500,
      });
      for (const e of [tank, victim]) {
        e.order = { type: "hold-position" };
        e.weapon.nextAttack = 10000;
      }
      state.explored[0].fill(1);
      await battle.ready;
      battle.loadSaved(state);
      document.querySelector<HTMLElement>("#start-screen")!.hidden = true;
      return {
        tank: tank.id,
        victim: victim.id,
        width: state.map.width,
        height: state.map.height,
      };
    },
    encodeURI(
      `/@fs/${process.cwd().replaceAll("\\", "/")}/packages/simulation/src/index.ts`,
    ),
  );
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (22000 / (fixture.width * 1000)) * box.width,
      y: (20500 / (fixture.height * 1000)) * box.height,
    },
  });
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const tankAt = (await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    fixture.tank,
  ))!;
  const victimAt = (await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    fixture.victim,
  ))!;
  await clickCanvasAt(page, tankAt);
  await expect(page.locator("#selection-title")).toHaveText("Tank");
  // Ground beyond the victim, so this issues Move rather than Attack.
  await clickCanvasAt(
    page,
    { x: tankAt.x + (victimAt.x - tankAt.x) * 3, y: tankAt.y },
    { button: "right" },
  );
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)
            ?.order.type,
        fixture.tank,
      ),
    )
    .toBe("move");
  // Freeze promptly after the event to inspect its short cue in a screenshot.
  await page.waitForFunction(
    (id) =>
      window
        .__BAC__!.snapshot()
        .state.events.some((e) => e.type === "crushed" && e.entityId === id),
    fixture.victim,
  );
  await page.evaluate(async () => {
    const sessionPath = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ sessionPath);
    view.paused = true;
  });
  await expect(page.locator("#event-feed-list")).toContainText(
    "crushed by a Tank",
  );
  expect(
    await page.evaluate(
      (id) =>
        window.__BAC__!.snapshot().state.entities.some((e) => e.id === id),
      fixture.victim,
    ),
  ).toBe(false);
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.players[1].lost),
  ).toBe(1);
  // Screenshot staging only; all canvas input above used uncovered native clicks.
  await page.locator("#paused-banner").evaluate((element: HTMLElement) => {
    element.style.visibility = "hidden";
  });
  await page.screenshot({ path: info.outputPath("tank-crushing.png") });
  expect(errors).toEqual([]);
});
