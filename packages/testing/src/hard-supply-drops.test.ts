import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_PROFILES,
  firstPressureTick,
  SkirmishOpponent,
} from "@bac/computer-ai";
import { SUPPLY_DROP, tileCenter } from "@bac/content";
import type { GameCommand, PlayerId, Point } from "@bac/shared";
import {
  createGame,
  distance,
  headquarters,
  other,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  supplyDropSite,
} from "@bac/simulation";

function field(owner: PlayerId, count = 3) {
  const state = createGame(2026, "verdant-divide", "skirmish", "hard");
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.players[0].credits = state.players[1].credits = 0;
  const hq = headquarters(state, owner)!;
  const side = owner === 0 ? 1 : -1;
  const fighters = Array.from({ length: count }, (_, i) =>
    spawnEntity(state, "soldier", owner, {
      x: hq.x + side * 2000,
      y: hq.y + (i - 1) * 800,
    }),
  );
  state.tick = SUPPLY_DROP.firstLandTick - SUPPLY_DROP.noticeTicks;
  const tile = supplyDropSite(state.seed, 0);
  state.supplyDrop = {
    ...tile,
    landTick: SUPPLY_DROP.firstLandTick,
    holder: null,
    progress: 0,
  };
  const site = tileCenter(tile.tileX, tile.tileY);
  return { state, hq, fighters, site, ai: new SkirmishOpponent() };
}

function toSite(commands: GameCommand[], site: Point) {
  return commands
    .filter(
      (c) =>
        c.type === "attack-move" &&
        c.destination.x === site.x &&
        c.destination.y === site.y,
    )
    .flatMap((c) => ("entityIds" in c ? c.entityIds : []));
}

const ordered = (commands: GameCommand[], id: number) =>
  commands.filter(
    (c) =>
      ("entityIds" in c && c.entityIds.includes(id)) ||
      (c.type === "place-mine" && c.sentinelId === id),
  );

describe.each([0, 1] as const)("Hard crate contesting, owner %i", (owner) => {
  it("counts pending crate orders once without reordering their fighters", () => {
    const { state, fighters, site, ai } = field(owner, 6);
    const committed = fighters.slice(0, 3).map((e) => e.id);
    const queue = (ids: number[], tick: number) => {
      expect(
        submitCommand(state, {
          type: "attack-move",
          playerId: owner,
          tick,
          entityIds: ids,
          destination: site,
        }),
      ).toEqual({ ok: true });
    };
    queue(committed, state.tick + 1);
    const cancelled = structuredClone(state);
    expect(
      submitCommand(cancelled, {
        type: "stop",
        playerId: owner,
        tick: state.tick + 1,
        entityIds: committed,
      }),
    ).toEqual({ ok: true });
    expect(toSite(ai.commands(cancelled, owner), site)).toEqual([]);
    step(cancelled);
    step(cancelled);
    cancelled.tick += DIFFICULTY_PROFILES.hard.decisionInterval - 2;
    expect(toSite(ai.commands(cancelled, owner), site)).toHaveLength(3);
    const commands = ai.commands(state, owner);
    expect(toSite(commands, site)).toEqual([]);
    for (const id of committed) expect(ordered(commands, id)).toEqual([]);
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    step(state);
    const headingToCrate = () =>
      fighters
        .filter(
          (e) =>
            e.order.type === "attack-move" &&
            distance(e.order.destination, site) < 1000,
        )
        .map((e) => e.id)
        .sort((a, b) => a - b);
    expect(headingToCrate()).toEqual(committed);

    // A fighter already walking there and repeated pending orders for that
    // same fighter consume one slot, leaving two available for recruitment.
    const repeated = field(owner, 6);
    repeated.state.tick += DIFFICULTY_PROFILES.hard.decisionInterval;
    const first = repeated.fighters[0]!;
    first.order = { type: "attack-move", destination: repeated.site };
    for (let i = 1; i <= 2; i++)
      expect(
        submitCommand(repeated.state, {
          type: "attack-move",
          playerId: owner,
          tick: repeated.state.tick + i,
          entityIds: [first.id, first.id],
          destination: repeated.site,
        }),
      ).toEqual({ ok: true });
    const recruitment = toSite(
      ai.commands(repeated.state, owner),
      repeated.site,
    );
    expect(recruitment).toHaveLength(2);
    expect(recruitment).not.toContain(first.id);
    expect(ai.commands(restore(serialize(repeated.state)), owner)).toEqual(
      ai.commands(repeated.state, owner),
    );

    // A scheduled queued movement becomes an entity waypoint after execution;
    // that transition must not free its slot while the route still leads here.
    const waypoints = field(owner, 6);
    for (const unit of waypoints.fighters.slice(0, 3)) {
      unit.order = { type: "move", destination: waypoints.hq.rally };
      expect(
        submitCommand(waypoints.state, {
          type: "attack-move",
          queued: true,
          playerId: owner,
          tick: waypoints.state.tick + 1,
          entityIds: [unit.id],
          destination: waypoints.site,
        }),
      ).toEqual({ ok: true });
    }
    step(waypoints.state);
    step(waypoints.state);
    waypoints.state.tick += DIFFICULTY_PROFILES.hard.decisionInterval - 2;
    expect(
      waypoints.fighters.slice(0, 3).every((e) => e.waypoints?.length === 1),
    ).toBe(true);
    expect(toSite(ai.commands(waypoints.state, owner), waypoints.site)).toEqual(
      [],
    );
    for (const unit of waypoints.fighters.slice(0, 3))
      expect(ordered(ai.commands(waypoints.state, owner), unit.id)).toEqual([]);

    // An opponent's own pending orders at the public site consume none of
    // this owner's budget; orders to some other point consume none either.
    const unrelated = field(owner, 6);
    const enemy = spawnEntity(
      unrelated.state,
      "soldier",
      other(owner),
      tileCenter(35, 23),
    );
    expect(
      submitCommand(unrelated.state, {
        type: "attack-move",
        playerId: other(owner),
        tick: unrelated.state.tick + 1,
        entityIds: [enemy.id],
        destination: unrelated.site,
      }),
    ).toEqual({ ok: true });
    expect(
      submitCommand(unrelated.state, {
        type: "move",
        playerId: owner,
        tick: unrelated.state.tick + 1,
        entityIds: unrelated.fighters.slice(0, 3).map((e) => e.id),
        destination: unrelated.hq.rally,
      }),
    ).toEqual({ ok: true });
    expect(
      toSite(ai.commands(unrelated.state, owner), unrelated.site),
    ).toHaveLength(3);

    // Future orders must also survive an attack decision, not just a quiet
    // recruitment tick. A real live second crate keeps the fixture valid.
    const wave = field(owner, 12);
    const tile = supplyDropSite(wave.state.seed, 1);
    wave.site = tileCenter(tile.tileX, tile.tileY);
    wave.state.supplyDrop = {
      ...tile,
      landTick: 2400,
      holder: null,
      progress: 0,
    };
    wave.state.tick = firstPressureTick(
      wave.state,
      owner,
      DIFFICULTY_PROFILES.hard.firstAttackTick,
    );
    while (wave.state.tick < 2400)
      wave.state.tick += DIFFICULTY_PROFILES.hard.attackIntervalTicks;
    const queuedIds = wave.fighters.slice(0, 3).map((e) => e.id);
    expect(
      submitCommand(wave.state, {
        type: "attack-move",
        playerId: owner,
        tick: wave.state.tick + 1,
        entityIds: queuedIds,
        destination: wave.site,
      }),
    ).toEqual({ ok: true });
    const waveCommands = ai.commands(wave.state, owner);
    for (const id of queuedIds) expect(ordered(waveCommands, id)).toEqual([]);
    expect(
      waveCommands.some(
        (c) =>
          c.type === "attack-move" &&
          c.entityIds.length >= DIFFICULTY_PROFILES.hard.minAttackForce,
      ),
    ).toBe(true);
  });

  it("retains only three at a live crate and leaves excess fighters available to combat", () => {
    const { state, fighters, ai } = field(owner, 10);
    // The second crate is live at both owners' next attack tick (2500/2700).
    const landTick = SUPPLY_DROP.firstLandTick + SUPPLY_DROP.intervalTicks;
    const tile = supplyDropSite(state.seed, 1);
    const site = tileCenter(tile.tileX, tile.tileY);
    state.supplyDrop = { ...tile, landTick, holder: null, progress: 0 };
    const profile = DIFFICULTY_PROFILES.hard;
    state.tick = firstPressureTick(state, owner, profile.firstAttackTick);
    while (state.tick < landTick) state.tick += profile.attackIntervalTicks;
    expect(state.tick).toBeLessThan(landTick + SUPPLY_DROP.lifetimeTicks);
    fighters.forEach((unit, i) => {
      unit.x = site.x + (i + 1) * 100;
      unit.y = site.y;
      unit.order = { type: "idle" };
    });
    // Existing objective orders outrank closer incidental holders. The two
    // nearest idle holders tie on distance, so only the lower ID is retained.
    fighters[0]!.x = site.x + 1200;
    fighters[1]!.x = site.x - 1200;
    fighters[0]!.order = { type: "attack-move", destination: site };
    fighters[1]!.order = { type: "attack-move", destination: site };
    fighters[3]!.x = fighters[2]!.x;
    const retained = (commands: GameCommand[]) =>
      fighters
        .filter((unit) => ordered(commands, unit.id).length === 0)
        .map((unit) => unit.id);
    const commands = ai.commands(state, owner);
    expect(retained(commands)).toEqual(fighters.slice(0, 3).map((e) => e.id));
    const excess = fighters.slice(3).map((e) => e.id);
    expect(
      commands
        .filter((c) => c.type === "attack-move")
        .flatMap((c) => ("entityIds" in c ? c.entityIds : [])),
    ).toEqual(expect.arrayContaining(excess));
    // Selection survives restoration and reversed storage without changing
    // the ordinary combat planners' own squad-size thresholds.
    const restored = restore(serialize(state));
    restored.entities.reverse();
    expect(retained(ai.commands(restored, owner))).toEqual(retained(commands));
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    for (const unit of fighters.slice(3)) {
      expect(unit.order.type).toBe("attack-move");
      if (unit.order.type === "attack-move")
        expect(distance(unit.order.destination, site)).toBeGreaterThan(1000);
    }
  });

  it("reserves a legal squad before scouting and retains it through landing and restore", () => {
    const { state, fighters, site, ai } = field(owner);
    const commands = ai.commands(state, owner);
    expect(toSite(commands, site)).toEqual(
      expect.arrayContaining(fighters.map((e) => e.id)),
    );
    expect(toSite(commands, site)).toHaveLength(3);
    for (const unit of fighters)
      expect(ordered(commands, unit.id)).toHaveLength(1);
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    state.tick += DIFFICULTY_PROFILES.hard.decisionInterval - 1;
    for (const unit of fighters)
      expect(ordered(ai.commands(state, owner), unit.id)).toEqual([]);

    // Idle units actually holding the crate must not become field raiders.
    state.tick = SUPPLY_DROP.firstLandTick + 20;
    fighters.forEach((unit, i) => {
      Object.assign(unit, { x: site.x + (i - 1) * 400, y: site.y });
      unit.order = { type: "idle" };
    });
    const restored = restore(serialize(state));
    expect(ai.commands(restored, owner)).toEqual(ai.commands(state, owner));
    for (const unit of fighters)
      expect(ordered(ai.commands(state, owner), unit.id)).toEqual([]);
    // Once the crate disappears, ordinary field orders resume.
    state.supplyDrop = null;
    expect(
      fighters.some(
        (unit) => ordered(ai.commands(state, owner), unit.id).length > 0,
      ),
    ).toBe(true);
  });

  it("keeps urgent ground/air defense and already committed orders ahead of a new crate squad", () => {
    const { state, hq, fighters, site, ai } = field(owner);
    for (const kind of ["soldier", "aircraft"] as const) {
      const threatened = structuredClone(state);
      spawnEntity(threatened, kind, other(owner), { x: hq.x + 2000, y: hq.y });
      const without = structuredClone(threatened);
      without.supplyDrop = null;
      expect(ai.commands(threatened, owner)).toEqual(
        ai.commands(without, owner),
      );
      expect(toSite(ai.commands(threatened, owner), site)).toEqual([]);
    }
    fighters[0]!.order = { type: "move", destination: hq.rally };
    fighters[1]!.order = {
      type: "attack-move",
      destination: { x: hq.x + 4000, y: hq.y },
    };
    expect(toSite(ai.commands(state, owner), site)).toEqual([fighters[2]!.id]);
    fighters[2]!.order = { type: "move", destination: hq.rally };
    expect(toSite(ai.commands(state, owner), site)).toEqual([]);

    const pending = field(owner);
    expect(
      submitCommand(pending.state, {
        type: "move",
        playerId: owner,
        tick: pending.state.tick,
        entityIds: [pending.fighters[0]!.id],
        destination: pending.hq.rally,
      }),
    ).toEqual({ ok: true });
    const pendingSquad = toSite(
      ai.commands(pending.state, owner),
      pending.site,
    );
    expect(pendingSquad).toHaveLength(2);
    expect(pendingSquad).not.toContain(pending.fighters[0]!.id);

    // An assault issued in this decision also wins over crate recruitment.
    const wave = field(owner, 10);
    const profile = DIFFICULTY_PROFILES.hard;
    wave.state.tick = firstPressureTick(
      wave.state,
      owner,
      profile.firstAttackTick,
    );
    wave.state.supplyDrop = null;
    const baseline = wave.ai.commands(wave.state, owner);
    expect(
      baseline.some(
        (c) =>
          c.type === "attack-move" &&
          c.entityIds.length >= profile.minAttackForce,
      ),
    ).toBe(true);
    wave.state.supplyDrop = state.supplyDrop;
    expect(wave.ai.commands(wave.state, owner)).toEqual(baseline);
  });

  it("caps the squad and excludes its IDs from mine and camouflage gathering without changing spending", () => {
    const { state, fighters, site, ai } = field(owner, 10);
    state.players[owner].credits = 1000;
    // Other fighters count toward the support planners' thresholds but have
    // standing orders, leaving the same three candidates for crate/support duty.
    for (const unit of fighters.slice(3))
      unit.order = { type: "hold-position" };
    const without = structuredClone(state);
    without.supplyDrop = null;
    const commands = ai.commands(state, owner);
    const squad = toSite(commands, site);
    expect(squad).toHaveLength(3);
    expect(
      ai
        .commands(without, owner)
        .some((c) => c.type === "move" || c.type === "place-mine"),
    ).toBe(true);
    for (const id of squad) expect(ordered(commands, id)).toHaveLength(1);
    const spending = (list: GameCommand[]) =>
      list.filter((c) => !("entityIds" in c) && c.type !== "place-mine");
    expect(spending(commands)).toEqual(spending(ai.commands(without, owner)));
    for (const command of commands)
      expect(submitCommand(state, command)).toEqual({ ok: true });
    step(state);
    for (const id of squad) {
      const order = fighters.find((e) => e.id === id)!.order;
      expect(order.type).toBe("attack-move");
      if (order.type === "attack-move")
        expect(distance(order.destination, site)).toBeLessThan(1000);
    }

    // The final strongpoint planner also leaves the objective squad alone.
    const garrison = field(owner, 9);
    garrison.state.tick = 1200;
    garrison.state.explored[owner].fill(1);
    Object.assign(garrison.state.garrisons![0]!, {
      x: garrison.hq.x + (owner === 0 ? 2000 : -2000),
      y: garrison.hq.y,
    });
    const plan = ai.commands(garrison.state, owner);
    const protectedIds = toSite(plan, garrison.site);
    expect(protectedIds).toHaveLength(3);
    expect(plan.some((c) => c.type === "enter-garrison")).toBe(true);
    for (const id of protectedIds) expect(ordered(plan, id)).toHaveLength(1);
  });
});
