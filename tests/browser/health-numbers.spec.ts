import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type { GameView } from "../../apps/web/src/game/session";
import type Phaser from "phaser";

test("compact health numbers follow damage and healing only for both headquarters", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  const result = await page.evaluate(async (simulation) => {
    const scenePath = "/src/game/create-renderer.ts",
      viewPath = "/src/game/session.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ scenePath
    );
    const { view }: { view: GameView } = await import(
      /* @vite-ignore */ viewPath
    );
    const drawn = () =>
      new Promise<void>((r) => battle.sys.game.events.once("postrender", r));
    const { spawnEntity } = (await import(
      /* @vite-ignore */ simulation
    )) as typeof import("../../packages/simulation/src");
    const bases = view.state.entities.filter((e) => e.kind === "headquarters");
    const player = bases.find((e) => e.owner === 0)!;
    const foe = bases.find((e) => e.owner === 1)!;
    foe.x = player.x + 100;
    foe.y = player.y;
    const soldier = view.state.entities.find(
      (e) => e.kind === "soldier" && e.owner === 0,
    )!;
    const tank = spawnEntity(view.state, "tank", 0, {
      x: player.x + 3000,
      y: player.y,
    });
    const turret = spawnEntity(view.state, "turret", 0, {
      x: player.x + 4000,
      y: player.y,
    });
    view.selected = [];
    // Snap both lookup positions to the displayed state without advancing combat.
    await drawn();
    const label = (id: number) =>
      battle.children.getByName(
        `health-${id}`,
      ) as Phaser.GameObjects.BitmapText | null;
    const a = label(player.id)!,
      b = label(foe.id)!;
    const full = [a.text, b.text, a.visible, b.visible];
    const noNumbers = () =>
      [soldier, tank, turret].every((entity) => !label(entity.id));
    const fullNonBaseClear = noNumbers();
    const zoom = battle.cameras.main.zoom;
    const size = { width: a.width * zoom, height: a.height * zoom };
    const bounds = a.getBounds(),
      other = b.getBounds();
    const overlap =
      bounds.x < other.right &&
      bounds.right > other.x &&
      bounds.y < other.bottom &&
      bounds.bottom > other.y;
    const camera = battle.cameras.main;
    camera.setZoom(zoom * 0.85);
    await drawn();
    const zoomedSize = {
      width: a.width * camera.zoom,
      height: a.height * camera.zoom,
    };
    camera.setZoom(zoom);
    player.health -= 275;
    foe.health -= 50;
    soldier.health--;
    tank.health--;
    turret.health--;
    view.selected = [soldier.id, tank.id, turret.id];
    await drawn();
    const hurt = [a.text, b.text];
    const hurtNonBaseClear = noNumbers();
    player.health += 100;
    view.state.entities = view.state.entities.filter((e) => e.id !== foe.id);
    await drawn();
    return {
      full,
      max: player.maxHealth,
      hurt,
      healed: a.text,
      removed: !label(foe.id),
      overlap,
      fullNonBaseClear,
      hurtNonBaseClear,
      size,
      zoomedSize,
    };
  }, simulation);
  expect(result.full).toEqual([
    `${result.max}/${result.max}`,
    `${result.max}/${result.max}`,
    true,
    true,
  ]);
  expect(result.hurt).toEqual([
    `${result.max - 275}/${result.max}`,
    `${result.max - 50}/${result.max}`,
  ]);
  expect(result.healed).toBe(`${result.max - 175}/${result.max}`);
  expect(result.removed).toBe(true);
  expect(result.overlap).toBe(false);
  expect(result.fullNonBaseClear).toBe(true);
  expect(result.hurtNonBaseClear).toBe(true);
  expect(result.size.width).toBeLessThanOrEqual(55);
  expect(result.size.height).toBeLessThanOrEqual(13);
  expect(result.zoomedSize.width).toBeCloseTo(result.size.width);
  expect(result.zoomedSize.height).toBeCloseTo(result.size.height);
});
