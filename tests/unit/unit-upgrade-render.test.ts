import { describe, expect, it, vi } from "vitest";
import {
  createGame,
  spawnEntity,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import { tileCenter } from "../../packages/content/src/index";
import { EntityRenderer } from "../../apps/web/src/rendering/EntityRenderer";
import { UPGRADED_TINT } from "../../apps/web/src/rendering/upgrade-look";

const GOLD = 0xf2c230;
type Layer = Parameters<EntityRenderer["render"]>[4];

/** A sprite that remembers its tint between frames, as a Phaser image does. */
function makeSprite() {
  const sprite = {
    tint: 0xffffff,
    get isTinted() {
      return sprite.tint !== 0xffffff;
    },
    setTint(value: number) {
      sprite.tint = value;
      return sprite;
    },
    clearTint() {
      sprite.tint = 0xffffff;
      return sprite;
    },
    setOrigin: () => sprite,
    setVisible: () => sprite,
    setPosition: () => sprite,
    setDisplaySize: () => sprite,
    setDepth: () => sprite,
    setFrame: () => sprite,
    setRotation: () => sprite,
    setAlpha: () => sprite,
    destroy: () => {},
  };
  return sprite;
}

/** Records the line colors of the ellipses stroked on one graphics layer. */
function makeLayer() {
  const rings: number[] = [];
  let color = 0;
  const calls: Record<string, (...args: number[]) => void> = {
    lineStyle: (_width, next) => {
      color = next!;
    },
    strokeEllipse: () => {
      rings.push(color);
    },
  };
  const g = new Proxy(calls, {
    get: (target, name: string) => target[name] ?? (() => {}),
  }) as unknown as Layer;
  return { g, rings };
}

/** One Tank with its upgrade bought and, if `complete`, in effect. */
function upgradedTank(complete: boolean) {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const tank = spawnEntity(state, "tank", 0, tileCenter(10, 10));
  const bought = submitCommand(state, {
    type: "upgrade-unit",
    playerId: 0,
    tick: state.tick,
    upgrade: "tank-cannon",
    entityIds: [tank.id],
  });
  expect(bought.ok).toBe(true);
  for (let i = 0; i < (complete ? 201 : 1); i++) step(state);
  state.entities = [tank];
  const sprite = makeSprite();
  const renderer = new EntityRenderer({
    add: { image: vi.fn(() => sprite) },
    textures: { exists: () => true },
  } as unknown as ConstructorParameters<typeof EntityRenderer>[0]);
  const overlay = makeLayer();
  const ground = makeLayer();
  const draw = () =>
    renderer.render(state, [], new Map(), 1, overlay.g, ground.g);
  return { sprite, overlay, ground, draw };
}

/** Hue in degrees of a 0xRRGGBB color. */
function hue(color: number): number {
  const [r, g, b] = [16, 8, 0].map((shift) => (color >> shift) & 0xff);
  const max = Math.max(r!, g!, b!);
  const span = max - Math.min(r!, g!, b!);
  const sector =
    max === r
      ? (g! - b!) / span
      : max === g
        ? (b! - r!) / span + 2
        : (r! - g!) / span + 4;
  return (sector * 60 + 360) % 360;
}

/** What a multiply tint makes of a color. */
function tinted(color: number, tint: number): number {
  return [16, 8, 0].reduce((out, shift) => {
    const channel = ((color >> shift) & 0xff) * ((tint >> shift) & 0xff);
    return out | (Math.round(channel / 0xff) << shift);
  }, 0);
}

describe("an upgraded unit on the battlefield", () => {
  // The team paint on the baked sprites (tools/sprite-baker/sheets.js).
  it.each([
    ["blue", 0x2f8fdc],
    ["red", 0xdc4a34],
  ])("keeps the %s team color's hue under the gold tint", (_team, paint) => {
    expect(UPGRADED_TINT).not.toBe(0xffffff);
    const shift = Math.abs(hue(tinted(paint, UPGRADED_TINT)) - hue(paint));
    expect(Math.min(shift, 360 - shift)).toBeLessThan(5);
  });

  it("keeps its gold tint on every frame, not only the first", () => {
    const { sprite, draw } = upgradedTank(true);
    for (let frame = 0; frame < 3; frame++) {
      draw();
      expect(sprite.tint).toBe(UPGRADED_TINT);
    }
  });

  it("has no tint while the upgrade is still installing", () => {
    const { sprite, draw } = upgradedTank(false);
    draw();
    draw();
    expect(sprite.isTinted).toBe(false);
  });

  it("draws its gold ring over the sprite, where large art cannot hide it", () => {
    const { overlay, ground, draw } = upgradedTank(true);
    draw();
    expect(overlay.rings).toContain(GOLD);
    expect(ground.rings).not.toContain(GOLD);
  });
});
