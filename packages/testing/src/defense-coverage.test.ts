import { expect, test, vi } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import { createGame, spawnEntity } from "@bac/simulation";
import { drawPlacementPreview } from "../../../apps/web/src/rendering/buildings";
import { WORLD_TO_SCREEN as scale } from "../../../apps/web/src/rendering/metrics";

test("the placement preview draws the ranges of living, completed friendly defenses", () => {
  const state = createGame();
  const turret = spawnEntity(state, "turret", 0, tileCenter(8, 10));
  const sniper = spawnEntity(state, "sniper-tower", 0, tileCenter(8, 17));
  sniper.construction = 1;
  spawnEntity(state, "turret", 1, tileCenter(27, 10));
  const destroyed = spawnEntity(state, "turret", 0, tileCenter(9, 9));
  destroyed.health = 0;

  const graphics = {
    lineStyle: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    arc: vi.fn(),
    strokePath: vi.fn(),
    fillStyle: vi.fn(),
    fillCircle: vi.fn(),
    strokeCircle: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
  };
  const preview = (hover?: { tileX: number; tileY: number }) => {
    graphics.arc.mockClear();
    graphics.strokePath.mockClear();
    drawPlacementPreview(
      graphics as unknown as Parameters<typeof drawPlacementPreview>[0],
      state,
      "turret",
      hover,
    );
    return [
      ...new Set(
        graphics.arc.mock.calls.map((args) => args.slice(0, 3).join(",")),
      ),
    ];
  };
  const ring = (entity: typeof turret) =>
    [
      entity.x * scale,
      entity.y * scale,
      DEFINITIONS[entity.kind].weapon!.range * scale,
    ].join(",");

  expect(preview()).toEqual([ring(turret)]);
  expect(graphics.strokePath).toHaveBeenCalledTimes(1);
  // Existing rings are muted blue dashes, not the proposed build/range cues.
  expect(graphics.lineStyle).toHaveBeenCalledWith(1.5, 0x87c9ef, 0.68);
  sniper.construction = 0;
  expect(preview({ tileX: 10, tileY: 13 })).toEqual([
    ring(turret),
    ring(sniper),
  ]);
  expect(graphics.strokePath).toHaveBeenCalledTimes(2);
  expect(graphics.strokeRect).toHaveBeenCalled();
  expect(graphics.strokeCircle).toHaveBeenLastCalledWith(
    10.5 * 1000 * scale,
    13.5 * 1000 * scale,
    DEFINITIONS.turret.weapon!.range * scale,
  );
  turret.health = 0;
  expect(preview()).toEqual([ring(sniper)]);
});
