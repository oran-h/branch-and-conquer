import { describe, expect, it, vi } from "vitest";
import { UPGRADES } from "../../packages/content/src";
import {
  createGame,
  headquarters,
  observe,
  researchComplete,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "../../packages/simulation/src";
import { visualUpgradeFor } from "../../apps/web/src/rendering/upgrade-look";
import { sheetTexture } from "../../apps/web/src/art/units3d";
import { EntityRenderer } from "../../apps/web/src/rendering/EntityRenderer";

function createMockScene() {
  const sprites: Array<{
    texture: { key: string };
    frame: { name: number; width: number; height: number };
    originX: number;
    originY: number;
    destroyed: boolean;
    setTexture: ReturnType<typeof vi.fn>;
    setOrigin: ReturnType<typeof vi.fn>;
    setFrame: ReturnType<typeof vi.fn>;
    setPosition: ReturnType<typeof vi.fn>;
    setDisplaySize: ReturnType<typeof vi.fn>;
    setDepth: ReturnType<typeof vi.fn>;
    setVisible: ReturnType<typeof vi.fn>;
    setAlpha: ReturnType<typeof vi.fn>;
    setCrop: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  }> = [];

  const scene = {
    cameras: {
      main: { zoom: 1, worldView: { x: 0, y: 0, width: 1000, height: 1000 } },
    },
    textures: {
      exists: () => true,
    },
    add: {
      image: (_x: number, _y: number, key: string) => {
        const sprite: (typeof sprites)[number] = {
          texture: { key },
          frame: { name: 0, width: 96, height: 96 },
          originX: 0.5,
          originY: 0.5,
          destroyed: false,
          setTexture: vi.fn((nextKey: string, nextFrame?: number) => {
            sprite.texture = { key: nextKey };
            if (nextFrame !== undefined) sprite.frame.name = nextFrame;
            return sprite;
          }),
          setOrigin: vi.fn((ox: number, oy: number) => {
            sprite.originX = ox;
            sprite.originY = oy;
            return sprite;
          }),
          setFrame: vi.fn((f: number) => {
            sprite.frame.name = f;
            return sprite;
          }),
          setPosition: vi.fn(() => sprite),
          setDisplaySize: vi.fn(() => sprite),
          setDepth: vi.fn(() => sprite),
          setVisible: vi.fn(() => sprite),
          setAlpha: vi.fn(() => sprite),
          setCrop: vi.fn(() => sprite),
          destroy: vi.fn(() => {
            sprite.destroyed = true;
          }),
        };
        sprites.push(sprite);
        return sprite;
      },
      graphics: () => ({
        clear: vi.fn(),
        setDepth: vi.fn(),
        fillStyle: vi.fn(),
        fillRect: vi.fn(),
        fillCircle: vi.fn(),
        fillEllipse: vi.fn(),
        lineStyle: vi.fn(),
        lineBetween: vi.fn(),
        strokeEllipse: vi.fn(),
        strokeCircle: vi.fn(),
        destroy: vi.fn(),
      }),
    },
  };
  return { scene, sprites };
}

describe("visualUpgradeFor & live Sentinel upgrade rendering", () => {
  it("activates only at exact research completion tick (matching researchComplete), never at purchase", () => {
    const state = createGame(42);
    state.players[0].credits = 5000;

    expect(visualUpgradeFor(state, "soldier", 0)).toBeNull();
    expect(visualUpgradeFor(state, "shielded-sentinel", 0)).toBeNull();

    const hq = headquarters(state, 0)!;
    const accepted = submitCommand(state, {
      type: "research",
      playerId: 0,
      tick: state.tick,
      headquartersId: hq.id,
      upgrade: "sentinel-weapons",
    });
    expect(accepted.ok).toBe(true);
    step(state);

    const completedAt = state.players[0].upgrades["sentinel-weapons"]!;
    expect(completedAt).toBe(
      state.tick - 1 + UPGRADES["sentinel-weapons"].researchTicks,
    );

    // Still in progress: neither researchComplete nor visualUpgradeFor is active
    expect(researchComplete(state, 0, "sentinel-weapons")).toBe(false);
    expect(visualUpgradeFor(state, "soldier", 0)).toBeNull();
    expect(visualUpgradeFor(state, "shielded-sentinel", 0)).toBeNull();

    // Advance to 1 tick before completion
    while (state.tick < completedAt - 1) step(state);
    expect(visualUpgradeFor(state, "soldier", 0)).toBeNull();

    // Advance to exact completion tick
    step(state);
    expect(state.tick).toBe(completedAt);
    expect(researchComplete(state, 0, "sentinel-weapons")).toBe(true);
    expect(visualUpgradeFor(state, "soldier", 0)?.label).toBe("Upgraded (+3)");
    expect(visualUpgradeFor(state, "shielded-sentinel", 0)?.label).toBe(
      "Upgraded (+3)",
    );
    // Non-Sentinel units remain unaffected
    expect(visualUpgradeFor(state, "tank", 0)).toBeNull();
    expect(visualUpgradeFor(state, "medic", 0)).toBeNull();
  });

  it("evaluates shot VFX against event.tick so earlier shots do not retroactively upgrade", () => {
    const state = createGame(7);
    state.tick = 320;
    state.players[0].upgrades["sentinel-weapons"] = 300;

    expect(visualUpgradeFor(state, "soldier", 0, 299)).toBeNull();
    expect(visualUpgradeFor(state, "soldier", 0, 300)?.label).toBe(
      "Upgraded (+3)",
    );
    expect(visualUpgradeFor(state, "shielded-sentinel", 0, 315)?.label).toBe(
      "Upgraded (+3)",
    );
  });

  it("preserves exact in-progress and completed upgrade visibility across save/load", () => {
    const duration = UPGRADES["sentinel-weapons"].researchTicks;
    const inProgress = createGame(11);
    inProgress.tick = 100;
    inProgress.players[0].upgrades["sentinel-weapons"] = 50 + duration;
    const loadedInProgress = restore(serialize(inProgress));
    expect(visualUpgradeFor(loadedInProgress, "soldier", 0)).toBeNull();

    const completed = createGame(11);
    completed.tick = duration + 60;
    completed.players[0].upgrades["sentinel-weapons"] = duration + 10;
    const loadedCompleted = restore(serialize(completed));
    expect(visualUpgradeFor(loadedCompleted, "soldier", 0)?.label).toBe(
      "Upgraded (+3)",
    );
    expect(
      visualUpgradeFor(loadedCompleted, "shielded-sentinel", 0)?.label,
    ).toBe("Upgraded (+3)");
  });

  it("never leaks private enemy upgrades during active play or active replay, and reveals after match end", () => {
    const state = createGame(99);
    state.tick = 400;
    state.players[1].upgrades["sentinel-weapons"] = 200;

    const activeObserved = observe(state, 0);
    expect(visualUpgradeFor(activeObserved, "soldier", 1)).toBeNull();
    expect(visualUpgradeFor(activeObserved, "shielded-sentinel", 1)).toBeNull();

    state.outcome = "blue";
    const postMatchObserved = observe(state, 0);
    expect(visualUpgradeFor(postMatchObserved, "soldier", 1)?.label).toBe(
      "Upgraded (+3)",
    );
    expect(
      visualUpgradeFor(postMatchObserved, "shielded-sentinel", 1)?.label,
    ).toBe("Upgraded (+3)");
  });

  it("swaps pre-existing Sentinel sprites in place without recreating them or losing frame/origin", () => {
    const state = createGame(5);
    const soldier = spawnEntity(state, "soldier", 0, { x: 8000, y: 8000 });
    const shielded = spawnEntity(state, "shielded-sentinel", 0, {
      x: 9000,
      y: 8000,
    });
    state.tick = 100;
    state.players[0].upgrades["sentinel-weapons"] = 120;

    const { scene } = createMockScene();
    const renderer = new EntityRenderer(scene as never);
    const g = scene.add.graphics() as never;
    const prev = new Map();

    // Render before completion: base textures
    renderer.render(observe(state, 0), [], prev, 1, g, g, true);
    const soldierSprite = renderer.spriteFor(soldier.id) as unknown as {
      texture: { key: string };
      originY: number;
      destroyed: boolean;
      setTexture: ReturnType<typeof vi.fn>;
    };
    const shieldedSprite = renderer.spriteFor(shielded.id) as unknown as {
      texture: { key: string };
      originY: number;
      destroyed: boolean;
      setTexture: ReturnType<typeof vi.fn>;
    };

    expect(soldierSprite.texture.key).toBe(sheetTexture("soldier", 0, false));
    expect(shieldedSprite.texture.key).toBe(
      sheetTexture("shielded-sentinel", 0, false),
    );
    const origSoldierY = soldierSprite.originY;
    const origShieldedY = shieldedSprite.originY;

    // Advance to exact completion tick: live in-place swap, same sprite instances
    state.tick = 120;
    renderer.render(observe(state, 0), [], prev, 1, g, g, true);

    expect(renderer.spriteFor(soldier.id)).toBe(soldierSprite);
    expect(renderer.spriteFor(shielded.id)).toBe(shieldedSprite);
    expect(soldierSprite.destroyed).toBe(false);
    expect(shieldedSprite.destroyed).toBe(false);
    expect(soldierSprite.texture.key).toBe(sheetTexture("soldier", 0, true));
    expect(shieldedSprite.texture.key).toBe(
      sheetTexture("shielded-sentinel", 0, true),
    );
    expect(soldierSprite.originY).toBe(origSoldierY);
    expect(shieldedSprite.originY).toBe(origShieldedY);
  });
});
