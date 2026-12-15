import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  AIRSTRIKE_COST,
  AIRSTRIKE_DAMAGE,
  airstrikeDuration,
  DEFINITIONS,
  UPGRADES,
  tileCenter,
  tunnelLength,
  tunnelPoint,
} from "@bac/content";
import {
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  siteCheck,
} from "@bac/simulation";
import { advance } from "./index";
import { entrant, tunnelGame } from "./tunnel-fixtures";

describe("tunnel travel and encounters", () => {
  it("surface movement and building sites ignore underground occupants but still respect surface units", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0),
      b = entrant(g, 1, 1);
    submitCommand(g.s, a.command);
    submitCommand(g.s, b.command);
    step(g.s);
    a.unit.tunnel!.progress = 3000;
    Object.assign(a.unit, tunnelPoint(g.t.route, 3000));
    expect(siteCheck(g.s, 0, "turret", 12, 16).ok).toBe(true);
    const walker = spawnEntity(g.s, "soldier", 0, tileCenter(12, 17));
    expect(
      submitCommand(g.s, {
        type: "move",
        playerId: 0,
        tick: g.s.tick,
        entityIds: [walker.id],
        destination: tileCenter(12, 16),
      }).ok,
    ).toBe(true);
    advance(g.s, 14);
    expect(a.unit.tunnel?.progress).toBe(3000);
    expect(Math.hypot(walker.x - 12500, walker.y - 16500)).toBeLessThan(160);
    expect(siteCheck(g.s, 0, "turret", 12, 16).ok).toBe(false);
  });

  it("surface infantry cannot explicitly target a traveler, including an attack queued before entry", () => {
    const g = tunnelGame(),
      target = entrant(g, 1, 0);
    const attacker = spawnEntity(g.s, "soldier", 0, tileCenter(11, 17));
    attacker.order = { type: "idle" };
    expect(
      submitCommand(g.s, {
        type: "attack",
        playerId: 0,
        tick: g.s.tick + 2,
        entityIds: [attacker.id],
        targetId: target.unit.id,
      }).ok,
    ).toBe(true);
    expect(submitCommand(g.s, target.command).ok).toBe(true);
    advance(g.s, 3);
    expect(target.unit.tunnel).toBeDefined();
    expect(attacker.order.type).toBe("idle");
    const before = hashState(g.s);
    const result = submitCommand(g.s, {
      type: "attack",
      playerId: 0,
      tick: g.s.tick,
      entityIds: [attacker.id],
      targetId: target.unit.id,
    });
    expect(result).toEqual({
      ok: false,
      reason: "Choose an enemy target.",
    });
    expect(hashState(g.s)).toBe(before);
    const health = target.unit.health;
    advance(g.s, 10);
    expect(target.unit.health).toBe(health);
  });
  it.each([0, 1] as const)(
    "both sides may use owner %i's tunnel in either direction and exit automatically",
    (owner) => {
      for (const entry of [0, 1] as const)
        for (const playerId of [0, 1] as const) {
          const g = tunnelGame(owner),
            { unit, command } = entrant(g, playerId, entry);
          const credits = g.s.players.map((p) => p.credits);
          expect(submitCommand(g.s, command).ok).toBe(true);
          step(g.s);
          expect(unit.tunnel?.entry).toBe(entry);
          const initial = unit.tunnel!.progress;
          step(g.s);
          expect(Math.abs(unit.tunnel!.progress - initial)).toBe(68);
          expect(68).toBe(DEFINITIONS.soldier.movement!.speed * 0.8);
          advance(g.s, 120);
          expect(unit.tunnel).toBeUndefined();
          expect(unit.order.type).toBe("idle");
          const exit = entry === 0 ? g.end : g.start;
          expect(
            Math.abs(unit.x - tileCenter(exit.tileX, exit.tileY).x) +
              Math.abs(unit.y - tileCenter(exit.tileX, exit.tileY).y),
          ).toBe(1000);
          expect(g.s.players.map((p) => p.credits)).toEqual(credits);
        }
    },
  );

  it.each(["tank", "harvester", "shielded-sentinel", "artillery"] as const)(
    "rejects %s, foreign units and mixed selections without changing orders",
    (kind) => {
      const g = tunnelGame(),
        a = entrant(g, 0, 0, kind),
        b = entrant(g, 0, 0, "medic");
      const before = hashState(g.s);
      expect(submitCommand(g.s, a.command).ok).toBe(false);
      expect(
        submitCommand(g.s, { ...b.command, entityIds: [a.unit.id, b.unit.id] })
          .ok,
      ).toBe(false);
      expect(submitCommand(g.s, { ...b.command, playerId: 1 }).ok).toBe(false);
      expect(hashState(g.s)).toBe(before);
    },
  );

  it("does not stack simultaneous arrivals into the same entrance", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0),
      b = entrant(g, 0, 0, "medic");
    b.unit.y += 1000;
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    expect(submitCommand(g.s, b.command).ok).toBe(true);
    step(g.s);
    expect([a.unit, b.unit].filter((e) => e.tunnel)).toHaveLength(1);
    advance(g.s, 15);
    expect(a.unit.tunnel).toBeDefined();
    expect(b.unit.tunnel).toBeDefined();
    expect(
      Math.abs(a.unit.tunnel!.progress - b.unit.tunnel!.progress),
    ).toBeGreaterThanOrEqual(370);
  });

  it("fights an opposing Sentinel underground and the survivor resumes toward the original exit", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0),
      b = entrant(g, 1, 1);
    // Equal full-health Sentinels now kill each other simultaneously (#343),
    // so give a an HP edge to verify the wounded survivor finishes the trip.
    b.unit.health = 80;
    expect(submitCommand(g.s, a.command).ok).toBe(true);
    expect(submitCommand(g.s, b.command).ok).toBe(true);
    advance(g.s, 55);
    expect(a.unit.tunnel).toBeDefined();
    expect(b.unit.tunnel).toBeDefined();
    expect(a.unit.health).toBeLessThan(a.unit.maxHealth);
    expect(b.unit.health).toBeLessThan(80);
    expect(
      g.s.events.some((e) => e.type === "shot" && e.tunnelId === g.t.id),
    ).toBe(true);
    advance(g.s, 300);
    const survivors = g.s.entities.filter(
      (e) => e.id === a.unit.id || e.id === b.unit.id,
    );
    expect(survivors).toHaveLength(1);
    expect(survivors[0]!.tunnel).toBeUndefined();
    expect(survivors[0]!.order.type).toBe("idle");
  });

  it.each([false, true])(
    "resolves an equal-health underground Sentinel duel as a simultaneous mutual kill (reversed=%s, #343)",
    (reverseEntities) => {
      const g = tunnelGame(),
        a = entrant(g, 0, 0),
        b = entrant(g, 1, 1);
      expect(submitCommand(g.s, a.command).ok).toBe(true);
      expect(submitCommand(g.s, b.command).ok).toBe(true);
      step(g.s);
      if (reverseEntities) g.s.entities.reverse();
      advance(g.s, 150);
      expect(
        g.s.entities.filter((e) => e.id === a.unit.id || e.id === b.unit.id),
      ).toHaveLength(0);
    },
  );

  it.each([0, 1] as const)(
    "owner %i's researched Sentinel retains its weapon bonus underground across restore",
    (owner) => {
      const g = tunnelGame(owner);
      const hq = g.s.entities.find(
        (e) => e.owner === owner && e.kind === "headquarters",
      )!;
      expect(
        submitCommand(g.s, {
          type: "research",
          playerId: owner,
          tick: g.s.tick,
          headquartersId: hq.id,
          upgrade: "sentinel-weapons",
        }).ok,
      ).toBe(true);
      advance(g.s, UPGRADES["sentinel-weapons"].researchTicks + 1);
      const attacker = entrant(g, owner, 0),
        target = entrant(g, owner === 0 ? 1 : 0, 1);
      target.unit.weapon!.nextAttack = 100000;
      expect(
        submitCommand(g.s, { ...attacker.command, tick: g.s.tick }).ok,
      ).toBe(true);
      expect(submitCommand(g.s, { ...target.command, tick: g.s.tick }).ok).toBe(
        true,
      );
      step(g.s);
      expect(attacker.unit.tunnel).toBeDefined();
      expect(target.unit.tunnel).toBeDefined();
      const copy = restore(serialize(g.s));
      for (
        let i = 0;
        i < 50 && target.unit.health === target.unit.maxHealth;
        i++
      ) {
        step(g.s);
        step(copy);
      }
      expect(target.unit.health).toBe(target.unit.maxHealth - 16);
      expect(attacker.unit.health).toBe(attacker.unit.maxHealth);
      expect(
        g.s.events.some(
          (e) =>
            e.type === "shot" &&
            e.entityId === attacker.unit.id &&
            e.tunnelId === g.t.id,
        ),
      ).toBe(true);
      expect(hashState(copy)).toBe(hashState(g.s));
    },
  );

  it("retains Medic healing underground without healing a surface unit at the same coordinates", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0),
      medic = entrant(g, 0, 0, "medic");
    submitCommand(g.s, a.command);
    advance(g.s, 10);
    submitCommand(g.s, { ...medic.command, tick: g.s.tick });
    advance(g.s, 10);
    expect(medic.unit.tunnel).toBeDefined();
    a.unit.health = 40;
    const surface = spawnEntity(g.s, "soldier", 0, {
      x: a.unit.x,
      y: a.unit.y,
    });
    surface.order = { type: "idle" };
    surface.health = 40;
    medic.unit.weapon!.nextAttack = 0;
    step(g.s);
    expect(a.unit.health).toBeGreaterThan(40);
    expect(surface.health).toBe(40);
  });

  it("surface gunfire, mines and mine placement cannot affect underground troops", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    submitCommand(g.s, a.command);
    step(g.s);
    const point = tunnelPoint(g.t.route, 3000);
    a.unit.tunnel!.progress = 3000;
    Object.assign(a.unit, point);
    const ground = spawnEntity(g.s, "soldier", 0, point);
    ground.order = { type: "idle" };
    const turret = spawnEntity(g.s, "turret", 1, {
      x: point.x + 2000,
      y: point.y,
    });
    turret.order = { type: "idle" };
    g.s.mines.push({ owner: 1, tileX: 12, tileY: 16 });
    expect(
      submitCommand(g.s, {
        type: "attack",
        playerId: 1,
        tick: g.s.tick,
        entityIds: [turret.id],
        targetId: a.unit.id,
      }).ok,
    ).toBe(false);
    expect(
      submitCommand(g.s, {
        type: "place-mine",
        playerId: 0,
        tick: g.s.tick,
        sentinelId: a.unit.id,
      }).ok,
    ).toBe(false);
    a.unit.weapon!.nextAttack = 100000;
    advance(g.s, 12);
    expect(a.unit.health).toBe(a.unit.maxHealth);
    expect(ground.health).toBeLessThan(ground.maxHealth);
    expect(g.s.mines).toHaveLength(0);
  });

  it("an actual airstrike damages a co-located surface control while an underground arrival waits unharmed", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    submitCommand(g.s, a.command);
    step(g.s);
    a.unit.tunnel!.progress = tunnelLength(g.t.route);
    Object.assign(a.unit, tunnelPoint(g.t.route, a.unit.tunnel!.progress));
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]) {
      const b = spawnEntity(
        g.s,
        "harvester",
        0,
        tileCenter(g.end.tileX + dx!, g.end.tileY + dy!),
      );
      b.order = { type: "idle" };
    }
    const control = spawnEntity(g.s, "harvester", 0, {
      x: a.unit.x,
      y: a.unit.y,
    });
    control.order = { type: "idle" };
    g.s.players[1].credits = AIRSTRIKE_COST;
    expect(
      submitCommand(g.s, {
        type: "airstrike",
        playerId: 1,
        tick: g.s.tick,
        headquartersId: 6,
        tileX: 15,
        tileY: 16,
      }).ok,
    ).toBe(true);
    advance(g.s, airstrikeDuration(g.s.map.width) + 5);
    expect(control.health).toBe(control.maxHealth - AIRSTRIKE_DAMAGE);
    expect(a.unit.health).toBe(a.unit.maxHealth);
    expect(a.unit.tunnel).toBeDefined();
    expect(g.s.airstrikes).toHaveLength(0);
  });

  it("two real connections crossing the same underground position remain separate combat spaces", () => {
    const g = tunnelGame();
    g.s.players[1].credits = 2000;
    expect(
      submitCommand(g.s, {
        type: "build-tunnel",
        playerId: 1,
        tick: g.s.tick,
        start: { tileX: 30, tileY: 11 },
        end: { tileX: 11, tileY: 16 },
      }).ok,
    ).toBe(true);
    step(g.s);
    const other = g.s.tunnels[1]!;
    advance(g.s, other.buildTicks - 1);
    const a = entrant(g, 0, 0);
    submitCommand(g.s, a.command);
    step(g.s);
    a.unit.tunnel!.progress = 2000;
    Object.assign(a.unit, tunnelPoint(g.t.route, 2000));
    const b = spawnEntity(g.s, "soldier", 1, tileCenter(11, 17));
    b.order = { type: "idle" };
    expect(
      submitCommand(g.s, {
        type: "enter-tunnel",
        playerId: 1,
        tick: g.s.tick,
        entityIds: [b.id],
        entranceId: other.entrances[1],
      }).ok,
    ).toBe(true);
    step(g.s);
    expect(b.tunnel?.id).toBe(other.id);
    step(g.s);
    expect(a.unit.health).toBe(a.unit.maxHealth);
    expect(b.health).toBe(b.maxHealth);
  });

  it("rejects an entry whose entrance was destroyed after the order was queued", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    expect(submitCommand(g.s, { ...a.command, tick: g.s.tick + 2 }).ok).toBe(
      true,
    );
    g.s.entities.find((e) => e.id === g.t.entrances[0])!.health = 0;
    advance(g.s, 4);
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.order.type).toBe("idle");
  });

  it("collapse recovery waits for a legal origin exit and continues identically from a snapshot", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    submitCommand(g.s, a.command);
    step(g.s);
    const blockers = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ].map(([dx, dy]) => {
      const b = spawnEntity(
        g.s,
        "harvester",
        0,
        tileCenter(g.start.tileX + dx!, g.start.tileY + dy!),
      );
      b.order = { type: "idle" };
      return b;
    });
    g.s.entities.find((e) => e.id === g.t.entrances[0])!.health = 0;
    step(g.s);
    expect(a.unit.tunnel).toBeDefined();
    expect(g.s.tunnels[0]!.collapsed).toBe(true);
    const copy = restore(serialize(g.s));
    advance(g.s, 5);
    advance(copy, 5);
    expect(hashState(copy)).toBe(hashState(g.s));
    g.s.entities = g.s.entities.filter((e) => e.id !== blockers[0]!.id);
    step(g.s);
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.health).toBe(a.unit.maxHealth);
    expect(g.s.tunnels).toHaveLength(0);
  });

  it("does not allow an earlier queued surface order to replace automatic underground travel", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    expect(
      submitCommand(g.s, {
        type: "stop",
        playerId: 0,
        tick: g.s.tick + 2,
        entityIds: [a.unit.id],
      }).ok,
    ).toBe(true);
    submitCommand(g.s, a.command);
    advance(g.s, 3);
    expect(a.unit.tunnel).toBeDefined();
    expect(a.unit.order.type).toBe("enter-tunnel");
    const before = hashState(g.s);
    expect(
      submitCommand(g.s, {
        type: "move",
        playerId: 0,
        tick: g.s.tick,
        entityIds: [a.unit.id],
        destination: tileCenter(10, 17),
      }).ok,
    ).toBe(false);
    expect(
      submitCommand(g.s, {
        type: "sell",
        playerId: 0,
        tick: g.s.tick,
        entityIds: [a.unit.id],
      }).ok,
    ).toBe(false);
    expect(hashState(g.s)).toBe(before);
  });

  it("waits at an occupied exit, survives a snapshot, then leaves without another command", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0);
    submitCommand(g.s, a.command);
    step(g.s);
    const blockers = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ].map(([dx, dy]) => {
      const b = spawnEntity(
        g.s,
        "harvester",
        0,
        tileCenter(g.end.tileX + dx!, g.end.tileY + dy!),
      );
      b.order = { type: "idle" };
      return b;
    });
    advance(g.s, 120);
    expect(a.unit.tunnel?.progress).toBe(tunnelLength(g.t.route));
    const copy = restore(serialize(g.s));
    advance(g.s, 10);
    advance(copy, 10);
    expect(hashState(g.s)).toBe(hashState(copy));
    g.s.entities = g.s.entities.filter((e) => e.id !== blockers[0]!.id);
    step(g.s);
    expect(a.unit.tunnel).toBeUndefined();
    expect(a.unit.order.type).toBe("idle");
  });

  it("closes both entrances on collapse and returns survivors to their original side", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0),
      b = entrant(g, 1, 1);
    submitCommand(g.s, a.command);
    submitCommand(g.s, b.command);
    advance(g.s, 5);
    g.s.entities.find((e) => e.id === g.t.entrances[0])!.health = 0;
    step(g.s);
    expect(a.unit.tunnel).toBeUndefined();
    expect(b.unit.tunnel).toBeUndefined();
    expect(g.s.tunnels).toHaveLength(0);
    expect(g.s.entities.some((e) => g.t.entrances.includes(e.id))).toBe(false);
    expect(a.unit.x).toBeLessThan(b.unit.x);
  });

  it("continues identically from a snapshot during an underground fight", () => {
    const g = tunnelGame(),
      a = entrant(g, 0, 0),
      b = entrant(g, 1, 1);
    submitCommand(g.s, a.command);
    submitCommand(g.s, b.command);
    advance(g.s, 50);
    const copy = restore(serialize(g.s));
    advance(g.s, 300);
    advance(copy, 300);
    expect(hashState(copy)).toBe(hashState(g.s));
    const malformed = JSON.parse(serialize(copy));
    malformed.tunnels = [{ id: 1 }];
    expect(() => restore(JSON.stringify(malformed))).toThrow(/tunnel/i);
  });

  it("the opponent legally uses an enemy-built tunnel when it shortens the attack route", () => {
    const g = tunnelGame();
    for (let y = 2; y < g.s.map.height; y++)
      g.s.map.terrain[y * g.s.map.width + 12] = 1;
    for (let i = 0; i < 4; i++) {
      const u = spawnEntity(g.s, "soldier", 1, tileCenter(15 + i, 18));
      u.order = { type: "idle" };
    }
    g.s.tick = 1800;
    g.s.players[1].credits = 0;
    const commands = new SkirmishOpponent().commands(g.s, 1);
    const entry = commands.find((c) => c.type === "enter-tunnel");
    expect(entry).toBeDefined();
    expect(submitCommand(g.s, entry).ok).toBe(true);
    if (entry?.type === "enter-tunnel") {
      expect(entry.entranceId).toBe(g.t.entrances[1]);
      expect(entry.entityIds).toHaveLength(4);
    }
  });
});
