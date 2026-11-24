import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  headquarters,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { DEFINITIONS, HEALERS, tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { advance } from "./index";
import { exploreAll } from "./explore";

const HEAL = HEALERS.medic!;

/** A flat open battlefield with only the two headquarters. */
function emptyField(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  // Duels measure combat, not scouting.
  return exploreAll(state);
}

/** An unarmed enemy target that stands still, so the Medic keeps firing. */
function dummy(state: GameState, x: number, y: number): Entity {
  const target = spawnEntity(state, "harvester", 1, tileCenter(x, y));
  target.order = { type: "idle" };
  target.health = 100_000;
  target.maxHealth = 100_000;
  return target;
}

function attack(state: GameState, units: Entity[], target: Entity): void {
  expect(
    submitCommand(state, {
      type: "attack",
      playerId: units[0]!.owner,
      tick: state.tick,
      entityIds: units.map((e) => e.id),
      targetId: target.id,
    }).ok,
  ).toBe(true);
}

/** Steps until the given entity fires its next shot. */
function untilShot(state: GameState, shooter: Entity): void {
  for (let i = 0; i < 200; i++) {
    step(state);
    if (
      state.events.some(
        (e) =>
          e.type === "shot" &&
          e.entityId === shooter.id &&
          e.tick === state.tick - 1,
      )
    )
      return;
  }
  throw new Error("The shooter never fired");
}

function wounded(
  state: GameState,
  kind: "soldier" | "medic",
  owner: PlayerId,
  x: number,
  y: number,
  missing: number,
): Entity {
  const unit = spawnEntity(state, kind, owner, tileCenter(x, y));
  unit.health -= missing;
  return unit;
}

describe("Medic healing", () => {
  it("heals wounded allies around itself each time it fires", () => {
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    const ally = wounded(state, "soldier", 0, 10, 11, 50);
    const target = dummy(state, 12, 10);
    attack(state, [medic], target);
    untilShot(state, medic);
    expect(ally.health).toBe(ally.maxHealth - 50 + HEAL.amount);
    expect(
      state.events.filter((e) => e.type === "heal" && e.entityId === medic.id),
    ).toHaveLength(1);
    // The next shot heals again once the lockout has passed.
    untilShot(state, medic);
    expect(ally.health).toBe(ally.maxHealth - 50 + 2 * HEAL.amount);
  });

  it("never heals past maximum health, enemies, buildings, or units out of range", () => {
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    const nearlyFull = wounded(state, "soldier", 0, 10, 11, 2);
    const far = wounded(state, "soldier", 0, 10, 14, 50);
    const enemy = wounded(state, "soldier", 1, 9, 10, 50);
    enemy.order = { type: "move", destination: { x: enemy.x, y: enemy.y } };
    const hq = headquarters(state, 0)!;
    hq.health -= 100;
    const hqHealth = hq.health;
    const target = dummy(state, 12, 10);
    attack(state, [medic], target);
    untilShot(state, medic);
    expect(nearlyFull.health).toBe(nearlyFull.maxHealth);
    expect(far.health).toBe(far.maxHealth - 50);
    expect(hq.health).toBe(hqHealth);
    // Only the nearly full ally received a pulse; the enemy (which the
    // ally may shoot) never did.
    const healed = state.events.filter((e) => e.type === "heal");
    expect(healed).toHaveLength(1);
    expect(healed[0]!.to).not.toEqual({ x: enemy.x, y: enemy.y });
  });

  it("heals at most its target limit per shot, most wounded first", () => {
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    // One more wounded ally than the limit; the least wounded (10) is skipped.
    const missing = [10, 40, 20, 50, 30, 60, 70, 80].slice(
      0,
      HEAL.maxTargets + 1,
    );
    const allies = missing.map((amount, i) =>
      wounded(state, "soldier", 0, 9 + (i % 3), 11 + Math.floor(i / 3), amount),
    );
    attack(state, [medic], dummy(state, 12, 10));
    untilShot(state, medic);
    const healedBy = allies.map(
      (a, i) => a.health - (a.maxHealth - missing[i]!),
    );
    expect(healedBy).toEqual(
      missing.map((amount) => (amount === 10 ? 0 : HEAL.amount)),
    );
  });

  it("does not stack the pulses of several Medics on one unit", () => {
    const state = emptyField();
    const medics = [
      spawnEntity(state, "medic", 0, tileCenter(10, 10)),
      spawnEntity(state, "medic", 0, tileCenter(10, 12)),
    ];
    const ally = wounded(state, "soldier", 0, 10, 11, 60);
    const target = dummy(state, 12, 11);
    attack(state, medics, target);
    // Both Medics fire on the same tick; the ally is healed only once.
    untilShot(state, medics[0]!);
    expect(ally.health).toBe(ally.maxHealth - 60 + HEAL.amount);
    advance(state, 4 * DEFINITIONS.medic.cooldown);
    const shots = Math.floor((state.tick - 1) / HEAL.lockoutTicks);
    expect(ally.health).toBeLessThanOrEqual(
      ally.maxHealth - 60 + (shots + 1) * HEAL.amount,
    );
  });

  it("heals itself only beside another wounded friendly unit", () => {
    const selfHeal = (companion: "none" | "full" | "wounded") => {
      const state = emptyField();
      const medic = wounded(state, "medic", 0, 10, 10, 40);
      if (companion === "full")
        spawnEntity(state, "soldier", 0, tileCenter(10, 11));
      if (companion === "wounded") wounded(state, "soldier", 0, 10, 11, 30);
      attack(state, [medic], dummy(state, 12, 10));
      untilShot(state, medic);
      return medic.health - (medic.maxHealth - 40);
    };
    expect(selfHeal("none")).toBe(0);
    expect(selfHeal("full")).toBe(0);
    expect(selfHeal("wounded")).toBe(HEAL.amount);
  });

  it("cannot sustain itself in a duel beside a full-health Harvester", () => {
    // Peer-review fixture: a passive, full-health Harvester next to the Medic
    // used to enable self-healing that let a Medic outlast a Sentinel.
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(9, 10));
    harvester.order = { type: "idle" };
    const sentinel = spawnEntity(state, "soldier", 1, tileCenter(13, 10));
    attack(state, [medic], sentinel);
    submitCommand(state, {
      type: "attack",
      playerId: 1,
      tick: state.tick,
      entityIds: [sentinel.id],
      targetId: medic.id,
    });
    advance(state, 600);
    expect(state.entities.some((e) => e.id === medic.id)).toBe(false);
    expect(state.entities.some((e) => e.id === sentinel.id)).toBe(true);
    expect(
      state.events.some((e) => e.type === "heal" && e.entityId === medic.id),
    ).toBe(false);
  });

  it("treats wounded allies between fights on its firing rhythm", () => {
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    const ally = wounded(state, "soldier", 0, 10, 11, 80);
    const pulses = () =>
      state.events.filter(
        (e) => e.type === "heal-pulse" && e.entityId === medic.id,
      ).length;
    step(state);
    expect(ally.health).toBe(ally.maxHealth - 80 + HEAL.amount);
    expect(pulses()).toBe(1);
    advance(state, DEFINITIONS.medic.cooldown);
    expect(ally.health).toBe(ally.maxHealth - 80 + 2 * HEAL.amount);
    advance(state, 10 * DEFINITIONS.medic.cooldown);
    expect(ally.health).toBe(ally.maxHealth);
    // Nobody needs healing any more, so no further pulses go out.
    let later = 0;
    for (let i = 0; i < 3 * DEFINITIONS.medic.cooldown; i++) {
      step(state);
      later += state.events.filter(
        (e) => e.type === "heal-pulse" && e.tick === state.tick - 1,
      ).length;
    }
    expect(later).toBe(0);
  });

  it("flashes a pulse on every shot, even when nobody needs healing", () => {
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    attack(state, [medic], dummy(state, 12, 10));
    untilShot(state, medic);
    expect(
      state.events.some(
        (e) =>
          e.type === "heal-pulse" &&
          e.entityId === medic.id &&
          e.tick === state.tick - 1,
      ),
    ).toBe(true);
  });

  it("keeps one cadence when orders switch between fighting and treating", () => {
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    const ally = wounded(state, "soldier", 0, 10, 11, 100);
    const target = dummy(state, 12, 10);
    // Fixture positions for the enemy dummy: in range for combat phases, far
    // out of range (and out of attack-move acquisition) for treatment phases.
    const inRange = tileCenter(12, 10),
      outOfRange = tileCenter(28, 20);
    const pulses: number[] = [];
    let shots = 0,
      heals = 0;
    const run = (ticks: number) => {
      shots = heals = 0;
      for (let i = 0; i < ticks; i++) {
        step(state);
        for (const e of state.events) {
          if (e.entityId !== medic.id || e.tick !== state.tick - 1) continue;
          if (e.type === "heal-pulse") pulses.push(e.tick);
          if (e.type === "shot") shots++;
          if (e.type === "heal") heals++;
        }
      }
    };
    const fight = () => {
      Object.assign(target, inRange);
      attack(state, [medic], target);
      run(25);
      expect(shots).toBeGreaterThan(0);
    };
    const treat = () => {
      // Only the dummy moves; the Medic's weapon timer and the ally's heal
      // lockout carry over from the combat phase untouched.
      Object.assign(target, outOfRange);
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [medic.id],
      });
      run(25);
      expect(shots).toBe(0);
      expect(heals).toBeGreaterThan(0);
    };
    fight();
    treat();
    fight();
    treat();
    expect(ally.health).toBeLessThan(ally.maxHealth);
    const gaps = pulses.slice(1).map((tick, i) => tick - pulses[i]!);
    expect(pulses.length).toBeGreaterThanOrEqual(4);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(
      DEFINITIONS.medic.cooldown,
    );
  });

  it("treats wounded allies while moving, without shooting on the way", () => {
    // Intended rule: a move order suppresses automatic shooting, not healing,
    // so a Medic following its squad keeps the wounded topped up.
    const state = emptyField();
    const medic = spawnEntity(state, "medic", 0, tileCenter(10, 10));
    const ally = wounded(state, "soldier", 0, 10, 11, 80);
    // An enemy in range that a moving Medic must ignore.
    dummy(state, 12, 10);
    submitCommand(state, {
      type: "move",
      playerId: 0,
      tick: state.tick,
      entityIds: [medic.id],
      destination: tileCenter(10, 5),
    });
    let shots = 0,
      pulses = 0;
    const start = { x: medic.x, y: medic.y };
    for (let i = 0; i < 40; i++) {
      step(state);
      for (const e of state.events) {
        if (e.entityId !== medic.id || e.tick !== state.tick - 1) continue;
        if (e.type === "shot") shots++;
        if (e.type === "heal-pulse") pulses++;
      }
    }
    expect(shots).toBe(0);
    expect(pulses).toBeGreaterThan(0);
    expect(ally.health).toBeGreaterThan(ally.maxHealth - 80);
    // It really travelled while treating.
    expect(medic.x !== start.x || medic.y !== start.y).toBe(true);
  });

  it("heals wounded Medics too, without two Medics doubling up", () => {
    const state = emptyField();
    const first = wounded(state, "medic", 0, 10, 10, 60);
    const second = wounded(state, "medic", 0, 10, 11, 60);
    advance(state, 4 * DEFINITIONS.medic.cooldown);
    // Both Medics recover, one pulse per lockout: the first Medic (lower ID)
    // acts first each time the lockout ends and heals both, so the second
    // finds nobody healable and releases no pulse of its own.
    const rounds = 4;
    for (const medic of [first, second])
      expect(medic.health).toBe(medic.maxHealth - 60 + rounds * HEAL.amount);
    const heals = state.events.filter((e) => e.type === "heal");
    expect(new Set(heals.map((e) => e.entityId))).toEqual(new Set([first.id]));
  });

  it("can be produced at the headquarters and joins the rally like Sentinels", () => {
    const state = createGame();
    const hq = headquarters(state, 0)!;
    expect(
      submitCommand(state, {
        type: "produce",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "medic",
      }).ok,
    ).toBe(true);
    advance(state, DEFINITIONS.medic.buildTicks + 2);
    const medic = state.entities.find(
      (e) => e.kind === "medic" && e.owner === 0,
    );
    expect(medic).toBeDefined();
    expect(medic!.order.type).toBe("attack-move");
  });

  it("restores snapshots made before healers existed", () => {
    const state = emptyField();
    spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    const old = JSON.parse(serialize(state)) as GameState;
    for (const entity of old.entities)
      delete (entity as Partial<Entity>).nextHealTick;
    const restored = restore(JSON.stringify(old));
    expect(restored.entities.every((e) => e.nextHealTick === 0)).toBe(true);
  });

  it("keeps valid heal timers through a snapshot round trip", () => {
    const state = emptyField();
    const idle = spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    const locked = spawnEntity(state, "soldier", 0, tileCenter(10, 11));
    locked.nextHealTick = state.tick + HEAL.lockoutTicks;
    const restored = restore(serialize(state));
    const timer = (id: number) =>
      restored.entities.find((e) => e.id === id)!.nextHealTick;
    expect([timer(idle.id), timer(locked.id)]).toEqual([
      0,
      state.tick + HEAL.lockoutTicks,
    ]);
  });

  it.each([
    ["null", null],
    ["a string", "50"],
    ["negative", -1],
    ["fractional", 1.5],
    ["a boolean", true],
    ["an array", []],
    ["an object", {}],
  ])("rejects a snapshot whose heal timer is %s", (_label, value) => {
    const state = emptyField();
    spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    const snapshot = JSON.parse(serialize(state)) as {
      entities: Record<string, unknown>[];
    };
    snapshot.entities.at(-1)!.nextHealTick = value;
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Unsupported or invalid snapshot",
    );
  });

  it("continues mid-lockout with several Medics without an extra pulse", () => {
    const state = emptyField();
    const medics = [
      spawnEntity(state, "medic", 0, tileCenter(10, 10)),
      spawnEntity(state, "medic", 0, tileCenter(10, 12)),
    ];
    const allies = [11, 12, 13].map((y) =>
      wounded(state, "soldier", 0, 9, y, 90),
    );
    attack(state, medics, dummy(state, 13, 11));
    untilShot(state, medics[0]!);
    // Part-way through the lockout: healed units are not healable yet.
    advance(state, HEAL.lockoutTicks / 2);
    expect(allies.some((a) => a.nextHealTick > state.tick)).toBe(true);
    const copy = restore(serialize(state));
    expect(hashState(copy)).toBe(hashState(state));
    for (let i = 0; i < 3 * HEAL.lockoutTicks; i++) {
      step(state);
      step(copy);
      expect(hashState(copy)).toBe(hashState(state));
    }
    const view = (s: GameState) =>
      s.entities
        .filter((e) => e.owner === 0 && e.kind !== "headquarters")
        .map((e) => [e.id, e.health, e.nextHealTick]);
    expect(view(copy)).toEqual(view(state));
  });

  /**
   * Red fights at a slight disadvantage here (blue's lower IDs act first in a
   * tick), so a red win shows a clear edge. The Medic costs more than a
   * Sentinel and should be worth clearly more than one in a real squad, but
   * less than two, and should not carry a tiny squad.
   */
  function fight(blue: Kind[], red: Kind[]): { blue: number; red: number } {
    const state = emptyField();
    // Keep the four north-flank rocks from the 40x28 map where these squad
    // ratios were calibrated (without them, 4 Sentinels split fire across 3
    // healed targets in 4 vs 3+Medic on flat open ground).
    for (const [rx, ry] of [
      [17, 11],
      [18, 11],
      [17, 12],
      [18, 12],
    ] as const)
      state.map.terrain[ry * state.map.width + rx] = 1;
    const army = (kinds: Kind[], owner: PlayerId) =>
      kinds.map((kind, i) =>
        spawnEntity(
          state,
          kind,
          owner,
          tileCenter(
            owner === 0
              ? 15 - Number(kind === "medic")
              : 19 + Number(kind === "medic"),
            12 + i,
          ),
        ),
      );
    for (const [units, x] of [
      [army(blue, 0), 19],
      [army(red, 1), 15],
    ] as const)
      submitCommand(state, {
        type: "attack-move",
        playerId: units[0]!.owner,
        tick: state.tick,
        entityIds: units.map((e) => e.id),
        destination: tileCenter(x, 14),
      });
    advance(state, 2000);
    const alive = (owner: PlayerId) =>
      state.entities.filter(
        (e) => e.owner === owner && e.kind !== "headquarters",
      ).length;
    return { blue: alive(0), red: alive(1) };
  }
  type Kind = "soldier" | "medic";
  const sentinels = (n: number): Kind[] => Array<Kind>(n).fill("soldier");

  it("lets 5 Sentinels and a Medic beat 6 Sentinels", () => {
    expect(fight(sentinels(6), [...sentinels(5), "medic"])).toMatchObject({
      blue: 0,
    });
    expect(fight(sentinels(5), sentinels(6))).toMatchObject({ blue: 0 });
  });

  it("lets 4 Sentinels and a Medic beat 5 Sentinels with most of the squad alive", () => {
    const result = fight(sentinels(5), [...sentinels(4), "medic"]);
    expect(result.blue).toBe(0);
    // Three of five, with diagonal approaches (#221); four before.
    expect(result.red).toBeGreaterThanOrEqual(3);
  });

  it("is worth less than two extra Sentinels", () => {
    expect(fight(sentinels(6), [...sentinels(4), "medic"])).toMatchObject({
      red: 0,
    });
  });

  /**
   * Counterplay control: 5 Sentinels (◆450) focus the Medic of 4 Sentinels
   * plus a Medic (◆480) first, then attack-move. Focus kills the Medic within
   * a few seconds; in this staged layout the Medic's side still wins, so the
   * measured value of focusing is a faster kill, not a reversed result.
   */
  it("can be focused down quickly by an attacker", () => {
    const state = emptyField();
    const attackers = sentinels(5).map((kind, i) =>
      spawnEntity(state, kind, 0, tileCenter(15, 12 + i)),
    );
    const squad = [...sentinels(4), "medic" as Kind].map((kind, i) =>
      spawnEntity(
        state,
        kind,
        1,
        tileCenter(kind === "medic" ? 20 : 19, 12 + i),
      ),
    );
    const medic = squad.at(-1)!;
    submitCommand(state, {
      type: "attack-move",
      playerId: 1,
      tick: state.tick,
      entityIds: squad.map((e) => e.id),
      destination: tileCenter(15, 14),
    });
    attack(state, attackers, medic);
    let ticks = 0;
    while (state.entities.some((e) => e.id === medic.id) && ticks < 400) {
      step(state);
      ticks++;
    }
    expect(ticks).toBeLessThan(5 * 20);
  });

  it("lets a Medic swing a fight that 3 Sentinels alone lose to 4", () => {
    // This fixture mirrors the squads left to right, not by the maps' half
    // turn, so a unit's "step left" on one side is "step right" on the
    // other, and blue gets the better sidesteps (#343): 4 against 4 ends
    // 4-0 for blue. The smaller squad therefore takes blue's side in both
    // fights. Without a Medic, 4 Sentinels still beat 3; with one, the 3 win.
    // Before #221 the 4 won either way (see #221's discussion).
    expect(fight(sentinels(3), sentinels(4))).toMatchObject({ blue: 0 });
    expect(fight([...sentinels(3), "medic"], sentinels(4))).toMatchObject({
      red: 0,
    });
  });
});
