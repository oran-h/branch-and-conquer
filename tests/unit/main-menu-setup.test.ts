import { describe, expect, it, vi } from "vitest";
import {
  BATTLEFIELD_CATALOG,
  compatibleBattlefields,
  getBattlefieldMeta,
  isFixedBattlefieldMode,
} from "../../apps/web/src/ui/map-catalog";
import { GameSetupState } from "../../apps/web/src/ui/setup-state";
import { drawRandomMapPreview } from "../../apps/web/src/ui/random-map-preview";

describe("Battlefield catalog & mode compatibility", () => {
  it("lists all 5 current battlefields with real previews or procedural flag", () => {
    expect(BATTLEFIELD_CATALOG.map((m) => m.id)).toEqual([
      "verdant-divide",
      "copper-spring",
      "alpine-spring",
      "random",
      "tidal-reach",
    ]);
    for (const map of BATTLEFIELD_CATALOG) {
      expect(map.name.length).toBeGreaterThan(0);
      expect(map.feature.length).toBeGreaterThan(0);
      expect(map.summary.length).toBeGreaterThan(0);
      expect(Boolean(map.previewImage) || Boolean(map.procedural)).toBe(true);
    }
  });

  it("filters compatible battlefields per mode and locks Naval Warfare to Tidal Reach", () => {
    expect(compatibleBattlefields("skirmish").map((m) => m.id)).toEqual([
      "verdant-divide",
      "copper-spring",
      "alpine-spring",
      "random",
    ]);
    expect(compatibleBattlefields("survival").map((m) => m.id)).toEqual([
      "verdant-divide",
      "copper-spring",
      "alpine-spring",
      "random",
    ]);
    expect(compatibleBattlefields("naval").map((m) => m.id)).toEqual([
      "tidal-reach",
    ]);
    expect(isFixedBattlefieldMode("naval")).toBe(true);
    expect(isFixedBattlefieldMode("skirmish")).toBe(false);
    expect(isFixedBattlefieldMode("survival")).toBe(false);
  });
});

describe("GameSetupState mode-map memory & difficulty rules", () => {
  it("switches to Tidal Reach in Naval Warfare and restores previous land map on return", () => {
    const setup = new GameSetupState("normal", 123456);
    expect(setup.mode).toBe("skirmish");
    expect(setup.battlefield).toBe("verdant-divide");
    expect(setup.startButtonLabel()).toBe("Start skirmish");

    expect(setup.selectBattlefield("alpine-spring")).toBe(true);
    expect(setup.battlefield).toBe("alpine-spring");
    expect(setup.selectBattlefield("tidal-reach")).toBe(false);

    setup.selectMode("naval");
    expect(setup.battlefield).toBe("tidal-reach");
    expect(setup.isFixedMap()).toBe(true);
    expect(setup.startButtonLabel()).toBe("Start naval warfare");
    expect(setup.selectBattlefield("verdant-divide")).toBe(false);

    setup.selectMode("skirmish");
    expect(setup.battlefield).toBe("alpine-spring");
    expect(setup.isFixedMap()).toBe(false);
  });

  it("disables difficulty in Survival with accurate explanation while preserving chosen difficulty", () => {
    const setup = new GameSetupState("hard", 654321);
    expect(setup.difficultyApplies()).toBe(true);
    expect(setup.difficultyDescription()).toContain("2× faster AI");

    setup.selectMode("survival");
    expect(setup.difficultyApplies()).toBe(false);
    expect(setup.difficultyDescription()).toContain("Fixed 3-wave schedule");
    expect(setup.summaryText()).toContain("3 Waves");
    expect(setup.startButtonLabel()).toBe("Start survival");

    // Switching back to Skirmish keeps Hard preserved
    setup.selectMode("skirmish");
    expect(setup.difficultyApplies()).toBe(true);
    expect(setup.difficulty).toBe("hard");
    expect(setup.summaryText()).toBe("Skirmish · Verdant Divide · Hard");
  });

  it("hides the Skirmish opening and fog-of-war choices only in Sandbox (#725)", () => {
    const setup = new GameSetupState("normal", 654321);
    expect(setup.openingApplies()).toBe(true);
    expect(setup.sightApplies()).toBe(true);
    setup.selectMode("sandbox");
    expect(setup.openingApplies()).toBe(false);
    expect(setup.sightApplies()).toBe(false);
    setup.selectMode("survival");
    expect(setup.sightApplies()).toBe(true);
    setup.selectMode("skirmish");
    expect(setup.openingApplies()).toBe(true);
    expect(setup.sightApplies()).toBe(true);
  });

  it("formats Random Map seed in summary and renders deterministic procedural canvas", () => {
    const setup = new GameSetupState("normal", 424242);
    setup.selectBattlefield("random");
    expect(setup.summaryText()).toBe("Skirmish · Random #424242 · Normal");
    expect(getBattlefieldMeta("random").procedural).toBe(true);

    const fillRect = vi.fn();
    const arc = vi.fn();
    const moveTo = vi.fn();
    const lineTo = vi.fn();
    const ctx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      fillRect,
      beginPath: vi.fn(),
      arc,
      fill: vi.fn(),
      moveTo,
      lineTo,
      stroke: vi.fn(),
    };
    const fakeCanvas = {
      width: 320,
      height: 180,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;

    drawRandomMapPreview(fakeCanvas, 424242);
    expect(fillRect.mock.calls.length).toBeGreaterThan(100);
    expect(arc.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});
