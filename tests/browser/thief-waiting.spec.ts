import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { view as View } from "../../apps/web/src/game/session";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";

// A Thief that has arrived beside an enemy Refinery says it is waiting
// (#867), the text fits the selection panel at both sizes, and it goes away
// with the Thief once the victim has credits to take.

const WAITING =
  "Waiting beside the enemy Refinery · steals as soon as there are credits to take";

test("a waiting Thief says so in the selection panel", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();

  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  // Half a tile from the Refinery's edge: inside the Thief's one-tile reach.
  const gap = DEFINITIONS.refinery.radius + 500;
  const thiefId = await page.evaluate(
    async ([path, gap]) => {
      const session = "/src/game/session.ts";
      const { view }: { view: typeof View } = await import(
        /* @vite-ignore */ session
      );
      const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
        /* @vite-ignore */ path
      );
      const hq = view.state.entities.find(
        (e) => e.owner === 0 && e.kind === "headquarters",
      )!;
      // A completed red Refinery a few tiles from the blue base, and a blue
      // Thief already beside it under an infiltrate order. Red has nothing.
      const refinery = spawnEntity(view.state, "refinery", 1, {
        x: hq.x + 5500,
        y: hq.y,
      });
      refinery.construction = 0;
      const thief = spawnEntity(view.state, "thief", 0, {
        x: refinery.x - gap,
        y: refinery.y,
      });
      thief.order = { type: "infiltrate", refineryId: refinery.id };
      // No red income either, so the Thief keeps waiting while the match runs.
      view.state.entities = view.state.entities.filter(
        (e) => !(e.owner === 1 && e.kind === "harvester"),
      );
      view.state.players[1].credits = 0;
      return thief.id;
    },
    [simulation, gap] as const,
  );

  // The pause banner covers the battlefield, so resume before clicking.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();

  const at = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    thiefId,
  );
  await page.mouse.click(at.x, at.y);
  const description = page.locator("#selection-description");
  await expect(description).toHaveText(WAITING);

  // Fits the panel: no horizontal overflow, inside the sidebar.
  const fit = await description.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const sidebar = document.querySelector(".sidebar")!.getBoundingClientRect();
    return {
      overflow: el.scrollWidth > el.clientWidth + 1,
      inside: box.left >= sidebar.left && box.right <= sidebar.right + 1,
    };
  });
  expect(fit).toEqual({ overflow: false, inside: true });

  // Once red has credits, the Thief steals and is used up.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    view.state.players[1].credits = 750;
    window.__BAC__!.advance(2);
  });
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          window.__BAC__!.snapshot().state.entities.some((e) => e.id === id),
        thiefId,
      ),
    )
    .toBe(false);
  await expect(description).not.toHaveText(WAITING);
});
