import { expect, test } from "@playwright/test";
import type * as Simulation from "../../packages/simulation/src/index";
import type { view as View } from "../../apps/web/src/game/session";

test("Fall back moves the selected ground fighters to distinct positions toward home", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?seed=42");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const fallBack = page.getByRole("button", { name: "Fall back", exact: true });
  await page.locator("#select-army").click();
  await expect(fallBack).toBeEnabled();
  await expect
    .poll(() =>
      page.locator(".selection-panel > .order-actions").evaluate((actions) => {
        const area = actions.getBoundingClientRect();
        return ["attack-move", "patrol", "fall-back"].filter((id) => {
          const button = actions.querySelector(`#${id}`)!;
          const rect = button.getBoundingClientRect();
          const hit = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return (
            actions.scrollTop === 0 &&
            rect.top >= area.top &&
            rect.bottom <= area.top + actions.clientHeight &&
            button.contains(hit)
          );
        });
      }),
    )
    .toEqual(["attack-move", "patrol", "fall-back"]);
  await page.screenshot({ path: info.outputPath("fall-back-initial.png") });

  const fixture = await page.evaluate(async (engine) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const { createGame, spawnEntity, headquarters }: typeof Simulation =
      await import(/* @vite-ignore */ engine);
    const state = createGame(42);
    state.entities = state.entities.filter(
      (unit) => unit.kind === "headquarters",
    );
    state.map.terrain.fill(0);
    state.map.elevation!.fill(0);
    state.map.deposits = [];
    state.garrisons = [];
    state.explored.forEach((tiles) => tiles.fill(1));
    state.players[1].credits = 0;
    const home = headquarters(state, 0)!;
    const ground = (["soldier", "tank"] as const).map((kind, i) =>
      spawnEntity(state, kind, 0, {
        x: home.x + 12_000,
        y: home.y + (i - 1) * 1000,
      }),
    );
    const aircraft = spawnEntity(state, "aircraft", 0, {
      x: home.x + 12_000,
      y: home.y + 1500,
    });
    view.state = state;
    view.selected = [];
    return {
      ids: ground.map((unit) => unit.id),
      aircraft: aircraft.id,
      home: { x: home.x, y: home.y },
      startX: ground[0]!.x,
      width: state.map.width,
      height: state.map.height,
    };
  }, `/@fs${process.cwd()}/packages/simulation/src/index.ts`);

  await page.locator("#home").click();
  await expect(fallBack).toBeHidden();
  await page.locator("#select-army").click();
  await expect(fallBack).toBeEnabled();
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: ((fixture.startX - 3000) / (fixture.width * 1000)) * box.width,
      y: (fixture.home.y / (fixture.height * 1000)) * box.height,
    },
  });
  await fallBack.click();
  await expect(page.locator("#message")).toHaveText("Fall back ordered.");
  await expect
    .poll(async () =>
      page.evaluate(({ ids, aircraft }) => {
        const units = window.__BAC__!.snapshot().state.entities;
        return {
          ground: ids.map(
            (id) => units.find((unit) => unit.id === id)!.order.type,
          ),
          air: units.find((unit) => unit.id === aircraft)!.order.type,
        };
      }, fixture),
    )
    .toEqual({ ground: ["move", "move"], air: "idle" });

  const destinations = await page.evaluate(
    (ids) =>
      window
        .__BAC__!.snapshot()
        .state.entities.flatMap((unit) =>
          ids.includes(unit.id) && unit.order.type === "move"
            ? [unit.order.destination]
            : [],
        ),
    fixture.ids,
  );
  expect(destinations).toHaveLength(2);
  expect(destinations[0]).not.toEqual(destinations[1]);
  expect(
    destinations.every(
      (point) => point.x < fixture.startX && point.x > fixture.home.x,
    ),
  ).toBe(true);
  expect(
    await page
      .locator(".sidebar")
      .evaluate((sidebar) => sidebar.scrollHeight <= sidebar.clientHeight),
  ).toBe(true);
  await page.screenshot({ path: info.outputPath("fall-back-orders.png") });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#fall-back")).toBeDisabled();
  await expect(page.locator("#fall-back")).toHaveAttribute(
    "title",
    "Resume the match to fall back.",
  );
  expect(errors).toEqual([]);
});
