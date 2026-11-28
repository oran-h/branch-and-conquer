import { describe, expect, it } from "vitest";
import {
  CAMOUFLAGE_REVEAL_DISTANCE,
  DEFINITIONS,
  tileCenter,
} from "@bac/content";
import {
  CAMOUFLAGE_APPROACH,
  DEFENSE_RADIUS,
  HARVESTER_GUARD_RADIUS,
  SkirmishOpponent,
  planCamouflageSpending,
} from "@bac/computer-ai";
import {
  createGame,
  distance,
  effectiveAttackRange,
  headquarters,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import { OWNERS, home, other, view } from "./opponent-camouflage-helpers";

// When the computer opponent spends camouflage (#600): on attackers just
// before they meet the enemy, so they may take an uncontested opening shot.

const RANGE = DEFINITIONS.soldier.weapon!.range;

const spend = (state: GameState, owner: PlayerId) => {
  const { seen, fighters, hq } = view(state, owner);
  return planCamouflageSpending(seen, owner, hq, fighters, undefined);
};

/**
 * Four of `owner`'s Sentinels attack-moving towards an enemy Harvester whose
 * edge is `gap` beyond their weapon range, with one camouflage in stock.
 */
function approach(owner: PlayerId, gap = CAMOUFLAGE_APPROACH / 2) {
  const { state, hq } = home(owner, 0);
  const enemy = other(owner);
  const side = owner === 0 ? 1 : -1;
  const origin = { x: hq.x + side * 6 * TILE, y: hq.y };
  const harvester = spawnEntity(state, "harvester", enemy, {
    x: origin.x + side * (RANGE + DEFINITIONS.harvester.radius + gap),
    y: origin.y,
  });
  harvester.order = { type: "idle" };
  const attackers = [0, 1, 2, 3].map((i) => {
    const unit = spawnEntity(state, "soldier", owner, {
      x: origin.x - side * i * 300,
      y: origin.y + (i % 2) * 300,
    });
    unit.order = {
      type: "attack-move",
      destination: { x: harvester.x, y: harvester.y },
    } as Entity["order"];
    return unit;
  });
  state.players[owner].camouflage = 1;
  return { state, harvester, attackers };
}

describe("when the opponent spends camouflage (#600)", () => {
  it.each(OWNERS)(
    "hides the three attackers nearest the enemy as they close in (owner %i)",
    (owner) => {
      const { state, harvester, attackers } = approach(owner);
      const commands = spend(state, owner);
      const nearest = [...attackers]
        .sort(
          (a, b) =>
            distance(a, harvester) - distance(b, harvester) || a.id - b.id,
        )
        .slice(0, 3)
        .map((e) => e.id);
      expect(commands).toEqual([
        {
          playerId: owner,
          tick: state.tick,
          type: "camouflage",
          entityIds: nearest,
        },
      ]);
      expect(submitCommand(state, commands[0]!)).toEqual({ ok: true });
      // The charge is queued: nothing more to spend this decision.
      expect(spend(state, owner)).toEqual([]);
      step(state);
      expect(state.players[owner].camouflage).toBe(0);
      for (const id of nearest)
        expect(
          state.entities.find((e) => e.id === id)!.camouflagedUntil,
        ).toBeGreaterThan(state.tick);
    },
  );

  it.each(OWNERS)(
    "keeps its charge before the approach, once in range, or when an enemy unit is close enough to reveal them (owner %i)",
    (owner) => {
      const far = approach(owner, CAMOUFLAGE_APPROACH + 200);
      expect(spend(far.state, owner)).toEqual([]);
      // Every attacker already in range: the first volley is gone.
      const near = approach(owner, -1500);
      expect(spend(near.state, owner)).toEqual([]);
      // Range reaches the target's edge, as in combat: in range although
      // the Harvester's centre is still beyond it.
      const edge = approach(owner, -DEFINITIONS.harvester.radius / 2);
      for (const unit of edge.attackers.slice(1)) unit.order = { type: "idle" };
      expect(distance(edge.attackers[0]!, edge.harvester)).toBeGreaterThan(
        RANGE,
      );
      expect(spend(edge.state, owner)).toEqual([]);
      const found = approach(owner);
      spawnEntity(found.state, "soldier", other(owner), {
        x: found.attackers[0]!.x,
        y: found.attackers[0]!.y + CAMOUFLAGE_REVEAL_DISTANCE - 100,
      });
      expect(spend(found.state, owner)).toEqual([]);
    },
  );

  it("spends nothing without stock, on defenders at home, or on Sentinels already hidden", () => {
    const owner = 1;
    const empty = approach(owner);
    empty.state.players[owner].camouflage = 0;
    expect(spend(empty.state, owner)).toEqual([]);
    const idle = approach(owner);
    for (const unit of idle.attackers) unit.order = { type: "idle" };
    expect(spend(idle.state, owner)).toEqual([]);
    const hidden = approach(owner);
    for (const unit of hidden.attackers)
      unit.camouflagedUntil = hidden.state.tick + 50;
    expect(spend(hidden.state, owner)).toEqual([]);
  });
});

/**
 * Three of `owner`'s Sentinels attack-move at an idle enemy Sentinel from
 * beyond the approach, the opponent's spending plan running every ten ticks.
 * Returns the tick each side first fires.
 */
function opening(owner: PlayerId, stock: number) {
  const { state, hq } = home(owner, 0);
  const side = owner === 0 ? 1 : -1;
  const origin = { x: hq.x + side * 6 * TILE, y: hq.y };
  const defender = spawnEntity(state, "soldier", other(owner), {
    x: origin.x + side * (RANGE + CAMOUFLAGE_APPROACH + 1500),
    y: origin.y,
  });
  defender.order = { type: "idle" };
  const attackers = [0, 1, 2].map((i) => {
    const unit = spawnEntity(state, "soldier", owner, {
      x: origin.x,
      y: origin.y + (i - 1) * 400,
    });
    unit.order = {
      type: "attack-move",
      destination: { x: defender.x, y: defender.y },
    } as Entity["order"];
    return unit;
  });
  state.players[owner].camouflage = stock;
  const fired = (units: Entity[]) =>
    units.some((e) => (e.weapon?.nextAttack ?? 0) > 0);
  let ours: number | undefined, theirs: number | undefined;
  for (
    let i = 0;
    i < 400 && (ours === undefined || theirs === undefined);
    i++
  ) {
    if (state.tick % 10 === 0)
      for (const command of spend(state, owner))
        expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    if (ours === undefined && fired(attackers)) ours = state.tick;
    if (theirs === undefined && fired([defender])) theirs = state.tick;
  }
  return { ours: ours!, theirs: theirs! };
}

describe("a concealed approach in a short controlled scenario (#600)", () => {
  it.each(OWNERS)(
    "lets the attackers shoot before the defender, who fires first or together without it (owner %i)",
    (owner) => {
      const hidden = opening(owner, 1);
      expect(hidden.ours).toBeDefined();
      expect(hidden.theirs).toBeDefined();
      expect(hidden.ours).toBeLessThan(hidden.theirs);
      const open = opening(owner, 0);
      expect(open.theirs).toBeLessThanOrEqual(open.ours);
    },
  );
});

describe("spending against the range combat really gives (#600)", () => {
  it.each(OWNERS)(
    "keeps its charge for a Sentinel already firing downhill beyond its base range (owner %i)",
    (owner) => {
      // The case from review on PR 680: on Verdant Divide a Sentinel at
      // (62, 2) attacking a Wall at (58, 1) reaches it from about 3,673
      // to its edge, beyond the base 3,000 but inside 4,000 downhill.
      const state = createGame(2026, "verdant-divide", "skirmish", "hard");
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.explored[owner]!.fill(1);
      const { width, height } = state.map;
      const at = (x: number, y: number) =>
        owner === 1
          ? tileCenter(x, y)
          : tileCenter(width - 1 - x, height - 1 - y);
      const wall = spawnEntity(state, "wall", other(owner), at(58, 1));
      const sentinel = spawnEntity(state, "soldier", owner, at(62, 2));
      sentinel.order = { type: "attack", targetId: wall.id } as Entity["order"];
      state.players[owner].camouflage = 5;
      const edge = distance(sentinel, wall) - DEFINITIONS.wall.radius;
      expect(edge).toBeGreaterThan(RANGE);
      expect(edge).toBeLessThanOrEqual(
        effectiveAttackRange(state, sentinel, wall, RANGE),
      );
      for (let i = 0; i < 10; i++) step(state);
      expect(wall.health).toBeLessThan(wall.maxHealth);
      expect(spend(state, owner)).toEqual([]);
      // Nor through the whole opponent, shot after shot.
      const opponent = new SkirmishOpponent();
      for (let i = 0; i < 60; i++) {
        const commands = opponent.commands(state, owner);
        expect(commands.filter((c) => c.type === "camouflage")).toEqual([]);
        step(state);
      }
    },
  );

  it("keeps its charge for a Sentinel still reloading from a shot", () => {
    const owner = 1;
    const { state, attackers } = approach(owner);
    for (const unit of attackers) unit.weapon!.nextAttack = state.tick + 5;
    expect(spend(state, owner)).toEqual([]);
  });
});

describe("home defense keeps its camouflage (#600)", () => {
  it.each(OWNERS)(
    "judges a Sentinel by the order planned for it earlier in the same decision (owner %i)",
    (owner) => {
      const { state, harvester, attackers } = approach(owner);
      const { seen, fighters, hq } = view(state, owner);
      const base = { playerId: owner, tick: state.tick };
      const ids = attackers.map((e) => e.id);
      // Sent home this decision: no longer attacking.
      expect(
        planCamouflageSpending(seen, owner, hq, fighters, undefined, [
          { ...base, type: "move", entityIds: ids, destination: hq },
        ]),
      ).toEqual([]);
      // Idle now, but sent at the enemy this decision: attacking.
      for (const unit of attackers) unit.order = { type: "idle" };
      const idle = view(state, owner);
      expect(
        planCamouflageSpending(
          idle.seen,
          owner,
          idle.hq,
          idle.fighters,
          undefined,
        ),
      ).toEqual([]);
      expect(
        planCamouflageSpending(
          idle.seen,
          owner,
          idle.hq,
          idle.fighters,
          undefined,
          [
            {
              ...base,
              type: "attack-move",
              entityIds: ids,
              destination: { x: harvester.x, y: harvester.y },
            },
          ],
        ),
      ).toHaveLength(1);
    },
  );

  it.each(OWNERS)(
    "spends nothing on Sentinels answering a threat far from home, such as a raider at a Harvester (owner %i)",
    (owner) => {
      const { state, harvester, attackers } = approach(owner);
      const { seen, fighters, hq } = view(state, owner);
      // The same approach is an attack with no threat at home.
      expect(
        planCamouflageSpending(seen, owner, hq, fighters, undefined),
      ).toHaveLength(1);
      // Aimed at the threat the defense answers, it is defense.
      const threat = seen.entities.find((e) => e.id === harvester.id)!;
      expect(planCamouflageSpending(seen, owner, hq, fighters, threat)).toEqual(
        [],
      );
      for (const unit of attackers)
        unit.order = {
          type: "attack",
          targetId: harvester.id,
        } as Entity["order"];
      // Pointing at home, even with no threat flagged, is defense too.
      const home = view(state, owner);
      for (const unit of attackers)
        unit.order = {
          type: "attack-move",
          destination: { x: home.hq.x, y: home.hq.y + 3 * TILE },
        } as Entity["order"];
      expect(spend(state, owner)).toEqual([]);
      for (const unit of attackers)
        unit.order = {
          type: "attack",
          targetId: harvester.id,
        } as Entity["order"];
      const again = view(state, owner);
      expect(
        planCamouflageSpending(
          again.seen,
          owner,
          again.hq,
          again.fighters,
          again.seen.entities.find((e) => e.id === harvester.id),
        ),
      ).toEqual([]);
    },
  );

  it.each(OWNERS)(
    "spends no charge on a Sentinel the defense sends at a raider near its headquarters (owner %i)",
    (owner) => {
      const state = createGame(2026, "verdant-divide", "skirmish", "hard");
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.explored[owner]!.fill(1);
      state.tick = 1000;
      const hq = headquarters(state, owner)!;
      const side = owner === 0 ? 1 : -1;
      // A raider six tiles out, inside the defense radius, standing still.
      const raider = spawnEntity(state, "soldier", other(owner), {
        x: hq.x + side * 6 * TILE,
        y: hq.y,
      });
      raider.order = { type: "idle" };
      // One idle defender beside the headquarters, well short of the band.
      const defender = spawnEntity(state, "soldier", owner, {
        x: hq.x - side * 2 * TILE,
        y: hq.y + 2 * TILE,
      });
      defender.order = { type: "idle" };
      state.players[owner].camouflage = 1;
      const opponent = new SkirmishOpponent();
      let ordered = false,
        inBand = false;
      for (
        let i = 0;
        i < 300 && (defender.weapon?.nextAttack ?? 0) === 0;
        i++
      ) {
        const commands = opponent.commands(state, owner);
        if (
          commands.some(
            (c) => "entityIds" in c && c.entityIds.includes(defender.id),
          )
        )
          ordered = true;
        const gap =
          distance(defender, raider) -
          DEFINITIONS.soldier.radius -
          effectiveAttackRange(state, defender, raider, RANGE);
        if (gap > 0 && gap <= CAMOUFLAGE_APPROACH) inBand = true;
        expect(commands.filter((c) => c.type === "camouflage")).toEqual([]);
        for (const command of commands) submitCommand(state, command);
        step(state);
      }
      // The defense did send it, through the approach band, to its first shot.
      expect(ordered).toBe(true);
      expect(inBand).toBe(true);
      expect(defender.weapon!.nextAttack).toBeGreaterThan(0);
      expect(state.players[owner].camouflage).toBe(1);
    },
  );

  it.each(OWNERS)(
    "spends no charge on a rallying Sentinel this decision turns into a home defender (owner %i)",
    (owner) => {
      const state = createGame(2026, "verdant-divide", "skirmish", "hard");
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.explored[owner]!.fill(1);
      state.tick = 1000;
      const hq = headquarters(state, owner)!;
      const side = owner === 0 ? 1 : -1;
      // A raider six tiles out: a home threat.
      const raider = spawnEntity(state, "soldier", other(owner), {
        x: hq.x + side * 6 * TILE,
        y: hq.y,
      });
      raider.order = { type: "idle" };
      raider.weapon!.nextAttack = 1_000_000;
      // A Sentinel on the line to it, inside the cloak's approach band.
      let along = 0;
      const gapAt = (d: number) => {
        const at = { x: hq.x + side * d, y: hq.y, owner };
        return (
          distance(at, raider) -
          DEFINITIONS.soldier.radius -
          effectiveAttackRange(state, at, raider, RANGE)
        );
      };
      for (let d = 1000; d < 6 * TILE; d += 50)
        if (gapAt(d) > 0 && gapAt(d) <= CAMOUFLAGE_APPROACH / 2) along = d;
      expect(along).toBeGreaterThan(0);
      const rallying = spawnEntity(state, "soldier", owner, {
        x: hq.x + side * along,
        y: hq.y,
      });
      // Its earlier rally point: eight tiles from home, away from the
      // raider, so the old order looks like an attack on its own.
      const up = hq.y > (state.map.height * TILE) / 2 ? -1 : 1;
      const rally = { x: hq.x, y: hq.y + up * 8 * TILE };
      rallying.order = { type: "attack-move", destination: rally };
      expect(distance(rally, hq)).toBeGreaterThanOrEqual(DEFENSE_RADIUS);
      expect(distance(rally, hq)).toBeLessThan(10 * TILE);
      expect(distance(rally, raider)).toBeGreaterThanOrEqual(
        HARVESTER_GUARD_RADIUS,
      );
      state.players[owner].camouflage = 1;
      const commands = new SkirmishOpponent().commands(state, owner);
      // The defense took it, and nothing spent the charge.
      expect(
        commands.some(
          (c) =>
            c.type === "attack-move" &&
            c.entityIds.includes(rallying.id) &&
            distance(c.destination, raider) < TILE,
        ),
      ).toBe(true);
      expect(commands.filter((c) => c.type === "camouflage")).toEqual([]);
      for (const command of commands) submitCommand(state, command);
      step(state);
      expect(state.players[owner].camouflage).toBe(1);
    },
  );
});
