import { describe, expect, it } from "vitest";
import { tileCenter } from "../../packages/content/src/index";
import type {
  BattleEvent,
  EntityKind,
  GameCommand,
  GameState,
} from "../../packages/shared/src/index";
import {
  createGame,
  observe,
  spawnEntity,
  step,
  submitCommand,
  validateCommand,
  type DamageObserver,
} from "../../packages/simulation/src/index";
import { EventFeed } from "../../apps/web/src/game/event-feed";
import type { VoiceLine } from "../../apps/web/src/voice/announcer";
import {
  CREDIT_SHORTFALL,
  VoiceCues,
  cueForFeedLine,
  cueForRejection,
} from "../../apps/web/src/voice/voice-cues";
import { exploreAll } from "../../packages/testing/src/explore";

/**
 * The browser's per-tick path (MatchLoop): step with the damage observer of
 * player 0, then hand `observe(state, 0)` to the feed and the voice cues.
 * Returns every cue heard, including the feed's construction lines.
 */
function harness(state: GameState) {
  const cues = new VoiceCues();
  const feed = new EventFeed();
  const heard: { tick: number; line: VoiceLine }[] = [];
  feed.subscribe((line) => {
    const cue = cueForFeedLine(line);
    if (cue) heard.push({ tick: state.tick - 1, line: cue });
  });
  const observer: DamageObserver = { owner: 0, hit: (v) => cues.hit(v) };
  const tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      step(state, observer);
      const seen = observe(state, 0);
      feed.record(seen);
      for (const line of cues.record(seen))
        heard.push({ tick: state.tick - 1, line });
    }
  };
  tick();
  return { heard, tick, lines: () => heard.map((h) => h.line) };
}

/** Only the two headquarters, so nothing fights unless a test adds it. */
function quiet(explored = true): GameState {
  const state = createGame();
  if (explored) exploreAll(state);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function add(
  state: GameState,
  kind: EntityKind,
  owner: 0 | 1,
  x: number,
  y: number,
) {
  const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
  entity.order = { type: "idle" };
  return entity;
}

const hq = (state: GameState, owner: 0 | 1) =>
  state.entities.find((e) => e.kind === "headquarters" && e.owner === owner)!;

function command(state: GameState, input: Record<string, unknown>) {
  return { playerId: 0, tick: state.tick, ...input } as GameCommand;
}

describe("Unit ready", () => {
  it("is cued on the tick the player's unit leaves production", () => {
    const state = quiet();
    const { heard, tick } = harness(state);
    state.players[0].credits = 1000;
    expect(
      submitCommand(
        state,
        command(state, {
          type: "produce",
          headquartersId: hq(state, 0).id,
          kind: "soldier",
        }),
      ),
    ).toEqual({ ok: true });
    let producedAt = -1;
    for (let i = 0; i < 2000 && producedAt < 0; i++) {
      tick();
      if (state.events.some((e) => e.type === "produced" && e.owner === 0))
        producedAt = state.tick - 1;
    }
    expect(producedAt).toBeGreaterThan(0);
    expect(heard).toEqual([{ tick: producedAt, line: "unit-ready" }]);
    tick(200);
    expect(heard).toHaveLength(1);
  });

  it("is cued once for several units finishing on the same tick", () => {
    const cues = new VoiceCues();
    const state = createGame();
    state.tick = 101;
    const produced = (entityId: number): BattleEvent => ({
      tick: 100,
      type: "produced",
      owner: 0,
      entityId,
      from: { x: 5000, y: 5000 },
      to: { x: 5000, y: 5000 },
    });
    state.events = [produced(40), produced(41), produced(42)];
    expect(cues.record(state)).toEqual(["unit-ready"]);
  });

  it("is never cued for the enemy's production, even on explored ground", () => {
    const state = quiet();
    const { lines, tick } = harness(state);
    state.players[1].credits = 1000;
    submitCommand(state, {
      type: "produce",
      playerId: 1,
      tick: state.tick,
      headquartersId: hq(state, 1).id,
      kind: "soldier",
    });
    tick(2000);
    expect(state.players[1].produced).toBe(1);
    expect(lines()).toEqual([]);
  });
});

describe("Construction complete", () => {
  it("is cued once, when the player's building finishes construction", () => {
    const state = quiet();
    const { heard, tick } = harness(state);
    const site = add(state, "turret", 0, 15, 12);
    site.construction = 3;
    tick(2);
    expect(heard).toEqual([]);
    tick();
    expect(site.construction).toBe(0);
    expect(heard).toEqual([
      { tick: state.tick - 1, line: "construction-complete" },
    ]);
  });

  it("is not cued when a damaged building is repaired", () => {
    const state = quiet();
    const { lines, tick } = harness(state);
    const turret = add(state, "turret", 0, 15, 12);
    turret.construction = 0;
    tick();
    turret.health = Math.floor(turret.maxHealth / 2);
    state.players[0].credits = 1000;
    expect(
      submitCommand(
        state,
        command(state, { type: "repair", buildingId: turret.id }),
      ),
    ).toEqual({ ok: true });
    tick(600);
    expect(turret.health).toBe(turret.maxHealth);
    expect(lines()).toEqual([]);
  });

  it("is not cued for an enemy building finishing on explored ground", () => {
    const state = quiet();
    const { lines, tick } = harness(state);
    const site = add(state, "turret", 1, 55, 30);
    site.construction = 2;
    tick(5);
    expect(site.construction).toBe(0);
    expect(lines()).toEqual([]);
  });
});

describe("Our base is under attack!", () => {
  it("is cued when an enemy hits one of the player's buildings", () => {
    const state = quiet();
    const { heard, tick } = harness(state);
    const turret = add(state, "turret", 0, 15, 12);
    turret.construction = 0;
    turret.weapon!.nextAttack = Number.MAX_SAFE_INTEGER; // it does not shoot back
    const raider = add(state, "soldier", 1, 18, 12);
    raider.order = { type: "attack", targetId: turret.id };
    tick(200);
    expect(turret.health).toBeLessThan(turret.maxHealth);
    const first = heard.find((h) => h.line === "base-under-attack");
    expect(first).toBeDefined();
    // Every later hit cues again; the announcer's cooldown spaces them out.
    expect(heard.every((h) => h.line === "base-under-attack")).toBe(true);
  });

  it("is not cued for hits on the player's units, or on enemy buildings", () => {
    const state = quiet();
    const { lines, tick } = harness(state);
    const sentinel = add(state, "soldier", 0, 30, 20);
    const raider = add(state, "soldier", 1, 33, 20);
    raider.order = { type: "attack", targetId: sentinel.id };
    sentinel.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    const enemyTurret = add(state, "turret", 1, 50, 30);
    enemyTurret.construction = 0;
    enemyTurret.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    const ours = add(state, "soldier", 0, 47, 30);
    ours.order = { type: "attack", targetId: enemyTurret.id };
    tick(120);
    expect(sentinel.health).toBeLessThan(sentinel.maxHealth);
    expect(enemyTurret.health).toBeLessThan(enemyTurret.maxHealth);
    expect(lines()).toEqual([]);
  });

  it("is not cued when the player's own airstrike damages their building", () => {
    const state = quiet();
    const { lines, tick } = harness(state);
    const turret = add(state, "turret", 0, 15, 12);
    turret.construction = 0;
    state.players[0].credits = 1000;
    expect(
      submitCommand(
        state,
        command(state, {
          type: "airstrike",
          headquartersId: hq(state, 0).id,
          tileX: 15,
          tileY: 12,
        }),
      ),
    ).toEqual({ ok: true });
    tick(400);
    expect(turret.health).toBeLessThan(turret.maxHealth);
    expect(lines()).toEqual([]);
  });

  it("is cued when the enemy's airstrike damages the player's building", () => {
    const state = quiet();
    const { lines, tick } = harness(state);
    const turret = add(state, "turret", 0, 15, 12);
    turret.construction = 0;
    state.players[1].credits = 1000;
    expect(
      submitCommand(state, {
        type: "airstrike",
        playerId: 1,
        tick: state.tick,
        headquartersId: hq(state, 1).id,
        tileX: 15,
        tileY: 12,
      }),
    ).toEqual({ ok: true });
    tick(400);
    expect(turret.health).toBeLessThan(turret.maxHealth);
    expect(lines()).toContain("base-under-attack");
  });

  it.each([
    ["on the building's tile", 15],
    ["a tile beside it, inside the blast", 16],
  ])(
    "is not cued when the player's own strike drone lands %s",
    (_where, tileX) => {
      const state = quiet();
      const { lines, tick } = harness(state);
      const turret = add(state, "turret", 0, 15, 12);
      turret.construction = 0;
      state.players[0].drones = 1;
      expect(
        submitCommand(
          state,
          command(state, {
            type: "launch-drone",
            headquartersId: hq(state, 0).id,
            tileX,
            tileY: 12,
          }),
        ),
      ).toEqual({ ok: true });
      tick(600);
      expect(turret.health).toBeLessThan(turret.maxHealth);
      expect(lines()).toEqual([]);
    },
  );

  it("is cued when the enemy's strike drone lands beside the player's building", () => {
    const state = quiet();
    const { lines, tick } = harness(state);
    const turret = add(state, "turret", 0, 15, 12);
    turret.construction = 0;
    turret.weapon!.nextAttack = Number.MAX_SAFE_INTEGER; // it does not shoot it down
    state.players[1].drones = 1;
    expect(
      submitCommand(state, {
        type: "launch-drone",
        playerId: 1,
        tick: state.tick,
        headquartersId: hq(state, 1).id,
        tileX: 16,
        tileY: 12,
      }),
    ).toEqual({ ok: true });
    tick(600);
    expect(turret.health).toBeLessThan(turret.maxHealth);
    expect(lines()).toContain("base-under-attack");
  });

  it.each([0, 1] as const)(
    "a storm called by player %i beside the player's building is announced only for the enemy",
    (owner) => {
      const state = quiet();
      const { lines, tick } = harness(state);
      const turret = add(state, "turret", 0, 15, 12);
      turret.construction = 0;
      const beacon = add(state, "storm-beacon", owner, owner ? 50 : 20, 20);
      beacon.construction = 0;
      beacon.charge = 0;
      expect(
        submitCommand(state, {
          type: "storm-strike",
          playerId: owner,
          tick: state.tick,
          beaconId: beacon.id,
          tileX: 16, // one tile beside the Turret, inside the storm square
          tileY: 12,
        }),
      ).toEqual({ ok: true });
      tick(200);
      expect(turret.health).toBeLessThan(turret.maxHealth);
      expect(lines().includes("base-under-attack")).toBe(owner === 1);
    },
  );

  it("is not cued after the match has ended", () => {
    const cues = new VoiceCues();
    cues.hit({ kind: "headquarters", x: 5000, y: 5000 });
    const state = createGame();
    state.outcome = "red";
    expect(cues.record(state)).toEqual([]);
  });
});

describe("Insufficient funds", () => {
  it("is cued for every purchase the simulation refuses for lack of credits", () => {
    const state = createGame();
    const turret = add(state, "turret", 0, 15, 12);
    turret.construction = 0;
    turret.health = 1;
    const sentinel = state.entities.find(
      (e) => e.kind === "soldier" && e.owner === 0,
    )!;
    const headquartersId = hq(state, 0).id;
    state.players[0].credits = 0;
    const purchases = [
      { type: "produce", headquartersId, kind: "soldier" },
      { type: "build", buildingKind: "turret", tileX: 12, tileY: 8 },
      { type: "research", headquartersId, upgrade: "sentinel-weapons" },
      { type: "airstrike", headquartersId, tileX: 30, tileY: 20 },
      { type: "place-mine", sentinelId: sentinel.id },
      { type: "repair", buildingId: turret.id },
      { type: "dig-trench", sentinelId: sentinel.id, tileX: 12, tileY: 37 },
      {
        type: "build-tunnel",
        start: { tileX: 12, tileY: 37 },
        end: { tileX: 20, tileY: 37 },
      },
    ];
    for (const purchase of purchases) {
      const result = validateCommand(state, command(state, purchase));
      expect(result, purchase.type).toEqual({
        ok: false,
        reason: CREDIT_SHORTFALL,
      });
      if (!result.ok)
        expect(cueForRejection(result.reason)).toBe("insufficient-funds");
    }
  });

  it("is cued for the tunnel quote, which prefixes the price", () => {
    expect(
      cueForRejection(`Tunnel costs 120 credits. ${CREDIT_SHORTFALL}`),
    ).toBe("insufficient-funds");
  });

  it("is not cued for other refusals", () => {
    const state = createGame();
    const result = validateCommand(
      state,
      command(state, { type: "produce", headquartersId: 999, kind: "soldier" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(cueForRejection(result.reason)).toBeUndefined();
    expect(cueForRejection("Resume the match to produce units.")).toBe(
      undefined,
    );
  });
});

describe("event-feed lines", () => {
  it("only a finished building becomes a voice line", () => {
    expect(
      (
        [
          "unit-lost",
          "building-lost",
          "building-finished",
          "research",
          "delivery",
          "enemy-destroyed",
        ] as const
      ).map((kind) => cueForFeedLine({ kind })),
    ).toEqual([
      undefined,
      undefined,
      "construction-complete",
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("fog of war", () => {
  it("hears nothing from enemy activity on unexplored ground", () => {
    const state = quiet(false);
    const { lines, tick } = harness(state);
    state.players[1].credits = 1000;
    submitCommand(state, {
      type: "produce",
      playerId: 1,
      tick: state.tick,
      headquartersId: hq(state, 1).id,
      kind: "soldier",
    });
    const site = add(state, "turret", 1, 60, 36);
    site.construction = 2;
    tick(2000);
    expect(state.players[1].produced).toBe(1);
    expect(site.construction).toBe(0);
    expect(lines()).toEqual([]);
  });
});
