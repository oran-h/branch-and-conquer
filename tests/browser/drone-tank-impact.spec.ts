import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { view as View } from "../../apps/web/src/game/session";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";

test("a selected drone shows no repeating shot damage and intercepts the marked Tank once", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const { drone, tank, maxHealth } = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
      /* @vite-ignore */ path
    );
    const home = view.state.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 0,
    )!;
    const drone = spawnEntity(view.state, "anti-tank-drone", 0, {
      x: home.x + 2000,
      y: home.y - 3000,
    });
    const tank = spawnEntity(view.state, "tank", 1, {
      x: home.x + 5000,
      y: home.y - 3000,
    });
    for (const entity of view.state.entities)
      if (entity.weapon) entity.weapon.nextAttack = view.state.tick + 5000;
    return { drone: drone.id, tank: tank.id, maxHealth: tank.maxHealth };
  }, simulation);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const point = (id: number) =>
    page.evaluate((id) => window.__BAC__!.screenPoint(id)!, id);
  const from = await point(drone);
  await page.mouse.click(from.x, from.y);
  await expect(page.locator("#selection-title")).toHaveText("Anti-Tank Drone");
  await expect(page.locator("#selection-damage")).toBeHidden();
  await expect(page.locator("#selection-ability")).toHaveText(
    "Impact damage: 50% of Tank max health",
  );
  const target = await point(tank);
  await page.mouse.click(target.x, target.y, { button: "right" });
  await expect
    .poll(() =>
      page.evaluate(
        ({ drone, tank }) => {
          window.__BAC__!.advance(30);
          const { entities } = window.__BAC__!.snapshot().state;
          return [
            entities.some((e) => e.id === drone),
            entities.find((e) => e.id === tank)?.health,
          ];
        },
        { drone, tank },
      ),
    )
    .toEqual([false, maxHealth - Math.ceil(maxHealth / 2)]);
});
