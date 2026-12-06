import { describe, expect, it } from "vitest";
import {
  BASE_BLAST_CHARGE_TICKS,
  BASE_BLAST_DAMAGE,
  BASE_BLAST_HEALTH_SHARE,
  DEFINITIONS,
  tileCenter,
  tunnelPoint,
} from "@bac/content";
import type { Entity, PlayerId } from "@bac/shared";
import {
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  baseBlastRetreat,
  REACTION_TICKS,
  regroupAfterBlast,
  siegeBlast,
  SkirmishOpponent,
} from "@bac/computer-ai";
import { advance } from "./index";
import { createTunnelTestGame, entrant, tunnelGame } from "./tunnel-fixtures";

function holdInside(
  g: ReturnType<typeof tunnelGame>,
  unit: Entity,
  progress: number,
) {
  unit.tunnel = { id: g.t.id, entry: 0, progress };
  Object.assign(unit, tunnelPoint(g.t.route, progress));
  unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
}

function startBlast(g: ReturnType<typeof tunnelGame>, owner: PlayerId) {
  const hq = headquarters(g.s, owner)!;
  expect(
    submitCommand(g.s, {
      type: "base-blast",
      playerId: owner,
      tick: g.s.tick,
      headquartersId: hq.id,
    }).ok,
  ).toBe(true);
  return hq;
}

describe("tunnels and Base Blast", () => {
  it.each([0, 1] as const)(
    "owner %i's blast spares both sides underground, hits ground and air, and continues after restore",
    (owner) => {
      const g = tunnelGame(owner),
        a = entrant(g, 0, 0),
        b = entrant(g, 1, 1);
      // An explicitly controlled encounter holds both travellers inside the zone.
      holdInside(g, a.unit, 0);
      holdInside(g, b.unit, 1000);
      const controls = [0, 1].map((player) => {
        const unit = spawnEntity(g.s, "tank", player as PlayerId, {
          x: a.unit.x,
          y: a.unit.y,
        });
        unit.order = { type: "idle" };
        unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
        return unit;
      });
      const flyer = spawnEntity(g.s, "aircraft", owner, {
        x: a.unit.x,
        y: a.unit.y,
      });
      flyer.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      const hq = startBlast(g, owner),
        initialHealth = hq.health;
      advance(g.s, BASE_BLAST_CHARGE_TICKS / 2);
      expect(hq.health).toBe(
        initialHealth - Math.floor(initialHealth * BASE_BLAST_HEALTH_SHARE),
      );
      const copy = restore(serialize(g.s));
      advance(g.s, BASE_BLAST_CHARGE_TICKS / 2);
      advance(copy, BASE_BLAST_CHARGE_TICKS / 2);
      expect(hashState(copy)).toBe(hashState(g.s));
      expect([a.unit.health, b.unit.health]).toEqual([
        a.unit.maxHealth,
        b.unit.maxHealth,
      ]);
      expect([a.unit.tunnel?.id, b.unit.tunnel?.id]).toEqual([g.t.id, g.t.id]);
      for (const control of controls)
        expect(control.health).toBe(control.maxHealth - BASE_BLAST_DAMAGE);
      // The Attack Helicopter (#328) has more health than one blast: it takes
      // the full damage like the ground units and survives with the rest.
      expect(flyer.health).toBe(
        DEFINITIONS.aircraft.health - BASE_BLAST_DAMAGE,
      );
      expect(
        g.t.entrances.map(
          (id) => g.s.entities.find((e) => e.id === id)!.health,
        ),
      ).toEqual([350, 350]);
      expect(g.s.events.filter((e) => e.type === "base-blast")).toHaveLength(1);
      advance(g.s, 10);
      for (const control of controls)
        expect(control.health).toBe(control.maxHealth - BASE_BLAST_DAMAGE);
      expect(g.s.baseBlasts).toHaveLength(1);
      expect(startAgain(g, owner)).toBe(false);
    },
  );

  it("leaves unfinished entrances unharmed without changing their construction clock", () => {
    const g = tunnelGame(0, false);
    const before = g.s.entities.find(
      (e) => e.id === g.t.entrances[0],
    )!.construction;
    startBlast(g, 0);
    advance(g.s, BASE_BLAST_CHARGE_TICKS);
    for (const id of g.t.entrances) {
      const site = g.s.entities.find((e) => e.id === id)!;
      expect(site.health).toBe(site.maxHealth);
      expect(site.construction).toBe(before - BASE_BLAST_CHARGE_TICKS);
    }
  });

  it("protects a unit that enters before detonation in the same tick", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    const control = spawnEntity(g.s, "tank", 0, { x: a.unit.x, y: a.unit.y });
    control.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    startBlast(g, 0);
    advance(g.s, BASE_BLAST_CHARGE_TICKS - 1);
    expect(submitCommand(g.s, { ...a.command, tick: g.s.tick }).ok).toBe(true);
    step(g.s);
    expect(a.unit.tunnel?.id).toBe(g.t.id);
    expect(a.unit.health).toBe(a.unit.maxHealth);
    expect(control.health).toBe(control.maxHealth - BASE_BLAST_DAMAGE);
  });

  it("hits an arrival that exits on the detonation tick, but spares one still waiting underground", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 1);
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    step(g.s);
    a.unit.tunnel!.progress = 0;
    Object.assign(a.unit, g.t.route[0]!);
    const blockers = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ].map(([dx, dy]) => {
      const unit = spawnEntity(
        g.s,
        "harvester",
        0,
        tileCenter(g.start.tileX + dx!, g.start.tileY + dy!),
      );
      unit.order = { type: "idle" };
      // Survive the blast so the waiting control cannot leave in its tick.
      unit.health = unit.maxHealth = 1000;
      return unit;
    });
    startBlast(g, 0);
    advance(g.s, BASE_BLAST_CHARGE_TICKS - 1);
    expect(a.unit.tunnel).toBeDefined();
    const copy = restore(serialize(g.s));
    g.s.entities = g.s.entities.filter((e) => e.id !== blockers[0]!.id);
    step(g.s);
    step(copy);
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.health).toBeLessThanOrEqual(0);
    expect(g.s.entities.some((e) => e.id === a.unit.id)).toBe(false);
    const waiting = copy.entities.find((e) => e.id === a.unit.id)!;
    expect(waiting.tunnel?.id).toBe(g.t.id);
    expect(waiting.health).toBe(waiting.maxHealth);
    copy.entities = copy.entities.filter((e) => e.id !== blockers[0]!.id);
    step(copy);
    expect(waiting.tunnel).toBeUndefined();
    expect(waiting.health).toBe(waiting.maxHealth);
  });

  it("applies the blast to a survivor returned to the surface by collapse earlier in that tick", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    step(g.s);
    startBlast(g, 0);
    advance(g.s, BASE_BLAST_CHARGE_TICKS - 1);
    expect(a.unit.tunnel).toBeDefined();
    g.s.entities.find((e) => e.id === g.t.entrances[0])!.health = 0;
    step(g.s);
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.health).toBeLessThanOrEqual(0);
    expect(g.s.tunnels).toEqual([]);
    expect(g.s.events.some((e) => e.type === "base-blast")).toBe(true);
  });

  it.each(["normal", "hard"] as const)(
    "%s retreats and regroups surface troops without ordering underground travellers",
    (difficulty) => {
      const g = tunnelGame(),
        a = entrant(g, 1, 0);
      g.s.difficulty = difficulty;
      expect(submitCommand(g.s, a.command).ok).toBe(true);
      step(g.s);
      const control = spawnEntity(g.s, "tank", 1, g.t.route[0]!);
      control.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      startBlast(g, 0);
      advance(g.s, REACTION_TICKS);
      const retreat = baseBlastRetreat(observe(g.s, 1), 1)!;
      expect(
        retreat.some(
          (c) => c.type === "move" && c.entityIds.includes(control.id),
        ),
      ).toBe(true);
      for (const command of new SkirmishOpponent().commands(g.s, 1)) {
        expect(
          "entityIds" in command && command.entityIds.includes(a.unit.id),
        ).toBe(false);
        expect(submitCommand(g.s, command).ok).toBe(true);
      }
      advance(g.s, BASE_BLAST_CHARGE_TICKS - REACTION_TICKS);
      expect(a.unit.tunnel).toBeDefined();
      for (const command of regroupAfterBlast(observe(g.s, 1), 1)) {
        expect(
          "entityIds" in command && command.entityIds.includes(a.unit.id),
        ).toBe(false);
        expect(submitCommand(g.s, command).ok).toBe(true);
      }
    },
  );

  it("does not spend a Base Blast on underground besiegers, but still fires against surface ones", () => {
    const g = tunnelGame(1);
    const red = entrant(g, 1, 0, "medic");
    holdInside(g, red.unit, 2000);
    for (const progress of [0, 500, 1000]) {
      const blue = entrant(g, 0, 0);
      holdInside(g, blue.unit, progress);
    }
    const hq = headquarters(g.s, 1)!;
    hq.health = Math.floor(hq.maxHealth * 0.8);
    expect(
      observe(g.s, 1).entities.filter((e) => e.owner === 0 && e.tunnel),
    ).toHaveLength(3);
    expect(siegeBlast(observe(g.s, 1), 1)).toBeUndefined();
    for (let i = 0; i < 3; i++) {
      const unit = spawnEntity(g.s, "soldier", 0, {
        x: hq.x - 3000,
        y: hq.y + i * 500,
      });
      unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    }
    const command = siegeBlast(observe(g.s, 1), 1);
    expect(command?.type).toBe("base-blast");
    expect(submitCommand(g.s, command).ok).toBe(true);
  });

  it("migrates a legacy snapshot missing both independent systems", () => {
    const s = createTunnelTestGame();
    const legacy = JSON.parse(serialize(s));
    delete legacy.tunnels;
    delete legacy.baseBlasts;
    const copy = restore(JSON.stringify(legacy));
    expect(copy.tunnels).toEqual([]);
    expect(copy.baseBlasts).toEqual([]);
    expect(copy).toEqual(s);
    advance(copy, 10);
    advance(s, 10);
    expect(copy).toEqual(s);
  });
});

function startAgain(g: ReturnType<typeof tunnelGame>, owner: PlayerId) {
  return submitCommand(g.s, {
    type: "base-blast",
    playerId: owner,
    tick: g.s.tick,
    headquartersId: headquarters(g.s, owner)!.id,
  }).ok;
}
