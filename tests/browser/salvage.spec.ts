import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";

/**
 * Salvage piles (#136). Staged: loaded Harvesters are destroyed directly and
 * the match advances by the normal tick path, which leaves the piles. Blue's
 * pile is on explored ground and Red's beside the unexplored red base.
 */
test("a pile shows its crystals on the field and the minimap, stays hidden under the shroud, and takes a right-click harvest order", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;

  const staged = await page.evaluate(
    async ({ simulation, scale }) => {
      const renderer = "/src/game/create-renderer.ts",
        session = "/src/game/session.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ renderer
      );
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const { spawnEntity, nearestWalkable } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const drawn = () =>
        new Promise<void>((r) => battle.sys.game.events.once("postrender", r));
      const state = view.state;
      const hq = (owner: 0 | 1) =>
        state.entities.find(
          (e) => e.owner === owner && e.kind === "headquarters",
        )!;
      const towardCentre = (owner: 0 | 1) => {
        const base = hq(owner),
          sign = Math.sign((state.map.width * 1000) / 2 - base.x);
        return nearestWalkable(state, { x: base.x + sign * 6000, y: base.y })!;
      };
      const wreck = (owner: 0 | 1, cargo: number) => {
        const unit = spawnEntity(
          state,
          "harvester",
          owner,
          towardCentre(owner),
        );
        unit.cargo = cargo;
        unit.order = { type: "idle" };
        return unit;
      };
      const blue = wreck(0, 35),
        red = wreck(1, 60);
      await drawn();
      blue.health = 0;
      red.health = 0;
      window.__BAC__!.advance(1);
      const piles = state.map.deposits.filter((d) => d.salvage);
      const bluePile = piles.find(
        (d) => Math.abs(d.x - blue.x) < 2 && Math.abs(d.y - blue.y) < 2,
      )!;
      const redPile = piles.find(
        (d) => Math.abs(d.x - red.x) < 2 && Math.abs(d.y - red.y) < 2,
      )!;

      battle.cameras.main.centerOn(bluePile.x * scale, bluePile.y * scale);
      await drawn();
      await drawn();
      const label = (id: number) => {
        const text = battle.children.getByName(
          `salvage-${id}`,
        ) as Phaser.GameObjects.BitmapText | null;
        return text?.visible ? text.text : null;
      };

      // A collector a few tiles from the pile, selected for a native
      // right-click, far enough that the order is seen before it arrives.
      const collector = spawnEntity(state, "harvester", 0, {
        x: bluePile.x - 4000,
        y: bluePile.y,
      });
      collector.order = { type: "idle" };
      view.selected = [collector.id];
      await drawn();
      const camera = battle.cameras.main,
        rect = battle.sys.game.canvas.getBoundingClientRect();
      return {
        bluePile: { id: bluePile.id, x: bluePile.x, y: bluePile.y },
        redPile: { id: redPile.id, x: redPile.x, y: redPile.y },
        amounts: [bluePile.amount, redPile.amount],
        blueLabel: label(bluePile.id),
        redLabel: label(redPile.id),
        collector: collector.id,
        click: {
          x:
            rect.left + (bluePile.x * scale - camera.worldView.x) * camera.zoom,
          y: rect.top + (bluePile.y * scale - camera.worldView.y) * camera.zoom,
        },
      };
    },
    { simulation, scale: WORLD_TO_SCREEN },
  );

  expect(staged.amounts).toEqual([35, 60]);
  expect(staged.blueLabel).toBe("35");
  // Red's pile lies on ground Blue has not explored, so it is not drawn.
  expect(staged.redLabel).toBeNull();

  // The minimap marks Blue's pile with an amber square, and not Red's.
  const minimapAmber = (pile: { x: number; y: number }) =>
    page.evaluate(
      ([x, y]) => {
        const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
        const perWorld =
          canvas.width / (window.__BAC__!.snapshot().state.map.width * 1000);
        const [r, g, b] = canvas
          .getContext("2d")!
          .getImageData(x! * perWorld, y! * perWorld, 1, 1).data;
        // #d9a441, the minimap's salvage square.
        return (
          Math.abs(r! - 0xd9) < 12 &&
          Math.abs(g! - 0xa4) < 12 &&
          Math.abs(b! - 0x41) < 12
        );
      },
      [pile.x, pile.y] as const,
    );
  await expect.poll(() => minimapAmber(staged.bluePile)).toBe(true);
  expect(await minimapAmber(staged.redPile)).toBe(false);

  // Orders are taken only while the match runs. The pause banner covers the
  // battlefield centre, where the pile is, until the next frame hides it.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.mouse.click(staged.click.x, staged.click.y, { button: "right" });
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!
            .order,
        staged.collector,
      ),
    )
    .toEqual({ type: "harvest", depositId: staged.bluePile.id });
});
