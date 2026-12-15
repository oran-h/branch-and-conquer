import { describe, expect, it } from "vitest";
import { NAVAL_BATTLEFIELD, openingCredits, tileCenter } from "@bac/content";
import type { GameState, PlayerId } from "@bac/shared";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  createGame,
  createSandbox,
  hashState,
  headquarters,
  restore,
  SANDBOX_CREDITS,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";
import { exploreAll } from "./explore";

const settings = (
  state: GameState,
  fields: Record<string, unknown>,
  playerId: PlayerId = 0,
) =>
  submitCommand(state, {
    type: "sandbox-settings",
    playerId,
    tick: state.tick,
    ...fields,
  } as never);

const red = (state: GameState) =>
  state.entities.filter((entity) => entity.owner === 1);

/** A clear field where a blue Sentinel stands in range of a red one. */
function duel(opponent: "passive" | "off" | "normal" = "passive") {
  const state = exploreAll(createSandbox({ opponent }));
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  const blue = spawnEntity(state, "soldier", 0, tileCenter(30, 20));
  const target = spawnEntity(state, "soldier", 1, tileCenter(32, 20));
  return { state, blue, target };
}

describe("Sandbox setup (#725)", () => {
  it("starts Passive on a ground battlefield with full banks and holding red units", () => {
    const state = createSandbox();
    expect(state.mode).toBe("sandbox");
    expect(state.sandbox).toEqual({
      opponent: "passive",
      unlimitedCredits: true,
      mapRevealed: false,
    });
    expect(headquarters(state, 1)).toBeDefined();
    for (const player of state.players)
      expect(player.credits).toBe(SANDBOX_CREDITS);
    const combat = red(state).filter((e) => e.kind === "soldier");
    expect(combat.length).toBeGreaterThan(0);
    for (const unit of combat) expect(unit.order.type).toBe("hold-position");
  });

  it("removes red's base and units when Off", () => {
    const state = createSandbox({ opponent: "off" });
    expect(red(state)).toHaveLength(0);
    expect(headquarters(state, 0)).toBeDefined();
  });

  it.each(["normal", "hard"] as const)(
    "runs the ordinary %s opponent when chosen",
    (difficulty) => {
      const state = createSandbox({ opponent: difficulty });
      expect(state.sandbox!.opponent).toBe("active");
      expect(state.difficulty).toBe(difficulty);
      expect(red(state).every((e) => e.order.type !== "hold-position")).toBe(
        true,
      );
    },
  );

  it("rejects the naval battlefield and unknown opponents", () => {
    expect(() => createSandbox({ battlefield: NAVAL_BATTLEFIELD })).toThrow();
    expect(() => createSandbox({ opponent: "brutal" as never })).toThrow();
  });
});

describe("Passive and Off opponents (#725)", () => {
  it.each(["passive", "off"] as const)(
    "%s red units defend in place: they fire back but never move",
    (opponent) => {
      const { state, blue, target } = duel(opponent);
      const start = { x: target.x, y: target.y };
      const blueHealth = blue.health;
      advance(state, 60);
      expect(target.order.type).toBe("hold-position");
      expect({ x: target.x, y: target.y }).toEqual(start);
      expect(blue.health).toBeLessThan(blueHealth);
    },
  );

  it("never chases an attacker that outranges it", () => {
    const state = exploreAll(createSandbox());
    state.map.terrain.fill(0);
    state.map.elevation!.fill(0);
    const origin = tileCenter(30, 20);
    const gunner = spawnEntity(state, "machine-gunner", 0, origin);
    const target = spawnEntity(state, "soldier", 1, {
      x: origin.x + 3300,
      y: origin.y,
    });
    const start = { x: target.x, y: target.y };
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [gunner.id],
        targetId: target.id,
      }).ok,
    ).toBe(true);
    advance(state, 40);
    expect(target.health).toBeLessThan(target.maxHealth);
    expect({ x: target.x, y: target.y }).toEqual(start);
  });

  it("stops an active red mid-order: pending orders are dropped and units hold", () => {
    const { state, target } = duel("normal");
    const destination = tileCenter(40, 20);
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 1,
        tick: state.tick,
        entityIds: [target.id],
        destination,
      }).ok,
    ).toBe(true);
    step(state);
    expect(target.order.type).toBe("move");
    expect(
      submitCommand(state, {
        type: "move",
        playerId: 1,
        tick: state.tick + 20,
        entityIds: [target.id],
        destination: tileCenter(10, 10),
      }).ok,
    ).toBe(true);
    expect(settings(state, { opponent: "passive" })).toEqual({ ok: true });
    step(state);
    expect(state.commands.some((c) => c.playerId === 1)).toBe(false);
    expect(target.order.type).toBe("hold-position");
    const held = { x: target.x, y: target.y };
    advance(state, 30);
    expect({ x: target.x, y: target.y }).toEqual(held);
  });

  it("lets the ordinary opponent plan again after switching back to Normal or Hard", () => {
    const state = createSandbox();
    const ai = new SkirmishOpponent();
    let planned = 0;
    expect(settings(state, { opponent: "hard" })).toEqual({ ok: true });
    step(state);
    expect(state.sandbox!.opponent).toBe("active");
    expect(state.difficulty).toBe("hard");
    for (let tick = 0; tick < 120; tick++) {
      for (const command of ai.commands(state, 1)) {
        planned++;
        submitCommand(state, command);
      }
      step(state);
    }
    expect(planned).toBeGreaterThan(0);
  });

  it("keeps an active opponent valid without a headquarters", () => {
    const state = createSandbox({ opponent: "normal" });
    headquarters(state, 1)!.health = 0;
    step(state);
    expect(headquarters(state, 1)).toBeUndefined();
    expect(() => advance(state, 60, [1])).not.toThrow();
    expect(state.outcome).toBe("playing");
  });
});

describe("Stopping red on the tick of its orders (#725)", () => {
  /** A Hard Sandbox with a real bank, so red purchases are visible. */
  function hardSandbox() {
    const state = createSandbox({ opponent: "hard" });
    expect(settings(state, { unlimitedCredits: false })).toEqual({ ok: true });
    step(state);
    const hq = headquarters(state, 1)!;
    return { state, hq };
  }
  const redProduce = (state: GameState, hqId: number) =>
    submitCommand(state, {
      type: "produce",
      playerId: 1,
      tick: state.tick,
      headquartersId: hqId,
      kind: "soldier",
    });
  const redDrone = (state: GameState, hqId: number) => {
    const hq = state.entities.find((e) => e.id === hqId)!;
    return submitCommand(state, {
      type: "launch-drone",
      playerId: 1,
      tick: state.tick,
      headquartersId: hqId,
      tileX: Math.floor(hq.x / 1000) - 3,
      tileY: Math.floor(hq.y / 1000),
    });
  };

  it.each(["passive", "off"] as const)(
    "drops a red purchase and launch due on the same tick after switching to %s",
    (opponent) => {
      const { state, hq } = hardSandbox();
      const credits = state.players[1].credits;
      const drones = state.players[1].drones;
      expect(settings(state, { opponent })).toEqual({ ok: true });
      expect(redProduce(state, hq.id)).toEqual({ ok: true });
      expect(redDrone(state, hq.id)).toEqual({ ok: true });
      step(state);
      expect(state.sandbox!.opponent).toBe(opponent);
      expect(hq.queue).toHaveLength(0);
      expect(state.players[1].credits).toBe(credits);
      expect(state.players[1].drones).toBe(drones);
      expect(state.drones.some((drone) => drone.owner === 1)).toBe(false);
      expect(state.commands.some((c) => c.playerId === 1)).toBe(false);
      // While red does not plan, a new red order is refused outright.
      expect(redProduce(state, hq.id).ok).toBe(false);
    },
  );

  it("keeps red orders applied before the switch on the same tick", () => {
    const { state, hq } = hardSandbox();
    const credits = state.players[1].credits;
    expect(redProduce(state, hq.id)).toEqual({ ok: true });
    expect(settings(state, { opponent: "passive" })).toEqual({ ok: true });
    step(state);
    expect(state.sandbox!.opponent).toBe("passive");
    expect(hq.queue).toHaveLength(1);
    expect(state.players[1].credits).toBe(credits - 90);
  });

  it("applies red orders while the opponent stays active", () => {
    const { state, hq } = hardSandbox();
    const drones = state.players[1].drones;
    expect(redProduce(state, hq.id)).toEqual({ ok: true });
    expect(redDrone(state, hq.id)).toEqual({ ok: true });
    step(state);
    expect(hq.queue).toHaveLength(1);
    expect(state.players[1].drones).toBe(drones - 1);
  });
});

describe("Sandbox economy, outcome and map (#725)", () => {
  it.each([0, 1] as const)(
    "refills player %i every tick, and turning it off resets both to the opening bank",
    (owner) => {
      const state = createSandbox({ opponent: "off" });
      state.players[owner].credits -= 5000;
      step(state);
      expect(state.players[owner].credits).toBe(SANDBOX_CREDITS);
      expect(settings(state, { unlimitedCredits: false })).toEqual({
        ok: true,
      });
      step(state);
      for (const player of state.players)
        expect(player.credits).toBe(openingCredits("standard"));
      state.players[owner].credits -= 50;
      step(state);
      expect(state.players[owner].credits).toBe(
        openingCredits("standard") - 50,
      );
      expect(settings(state, { unlimitedCredits: true })).toEqual({ ok: true });
      step(state);
      expect(state.players[owner].credits).toBe(SANDBOX_CREDITS);
    },
  );

  it.each([0, 1] as const)(
    "does not end when player %i's headquarters is destroyed",
    (owner) => {
      const state = createSandbox();
      headquarters(state, owner)!.health = 0;
      step(state);
      expect(state.outcome).toBe("playing");
      expect(headquarters(state, owner)).toBeUndefined();
    },
  );

  it("reveals the whole map to blue once, and it stays explored", () => {
    const state = createSandbox();
    expect(state.explored[0].some((tile) => tile === 0)).toBe(true);
    expect(settings(state, { revealMap: true })).toEqual({ ok: true });
    advance(state, 5);
    expect(state.sandbox!.mapRevealed).toBe(true);
    expect(state.explored[0].every((tile) => tile === 1)).toBe(true);
    expect(state.explored[1].some((tile) => tile === 0)).toBe(true);
  });
});

describe("Sandbox commands and snapshots (#725)", () => {
  it("rejects Sandbox settings in other modes, from red, empty or malformed", () => {
    const skirmish = createGame();
    expect(settings(skirmish, { opponent: "off" }).ok).toBe(false);
    const state = createSandbox();
    expect(settings(state, { opponent: "off" }, 1).ok).toBe(false);
    expect(settings(state, {}).ok).toBe(false);
    expect(settings(state, { opponent: "brutal" }).ok).toBe(false);
    expect(settings(state, { unlimitedCredits: "yes" }).ok).toBe(false);
    expect(settings(state, { revealMap: false }).ok).toBe(false);
    expect(settings(state, { opponent: "off", extra: 1 }).ok).toBe(false);
    expect(state.commands).toHaveLength(0);
  });

  it("continues identically after serialize/restore through setting changes", () => {
    const state = createSandbox({ seed: 7, opponent: "normal" });
    const ai = new SkirmishOpponent();
    const play = (game: GameState, ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        for (const command of ai.commands(game, 1))
          submitCommand(game, command);
        step(game);
      }
    };
    play(state, 200);
    settings(state, { opponent: "passive", revealMap: true });
    step(state);
    const copy = restore(serialize(state));
    expect(hashState(copy)).toBe(hashState(state));
    for (const game of [state, copy]) {
      settings(game, { unlimitedCredits: false, opponent: "hard" });
      play(game, 200);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("rejects invalid Sandbox snapshots", () => {
    const valid = JSON.parse(serialize(createSandbox()));
    const reject = (change: (raw: Record<string, unknown>) => void) => {
      const raw = structuredClone(valid);
      change(raw);
      expect(() => restore(JSON.stringify(raw))).toThrow();
    };
    reject((raw) => delete raw.sandbox);
    reject(
      (raw) => ((raw.sandbox as Record<string, unknown>).opponent = "hard"),
    );
    reject((raw) => ((raw.sandbox as Record<string, unknown>).extra = true));
    reject(
      (raw) => ((raw.sandbox as Record<string, unknown>).mapRevealed = true),
    );
    reject((raw) => {
      delete raw.mode;
    });
    const skirmish = JSON.parse(serialize(createGame()));
    skirmish.sandbox = valid.sandbox;
    expect(() => restore(JSON.stringify(skirmish))).toThrow();
  });
});
