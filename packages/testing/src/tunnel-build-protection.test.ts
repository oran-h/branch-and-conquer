import { describe, expect, it } from "vitest";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  AIRSTRIKE_DAMAGE,
  DEFINITIONS,
  tileCenter,
  tunnelBuildTicks,
  tunnelRoute,
} from "@bac/content";
import {
  constructionTotal,
  hashState,
  protectedTunnel,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tunnelQuote,
  tunnelRefund,
} from "@bac/simulation";
import { advance } from "./index";
import { tunnelGame } from "./tunnel-fixtures";

describe("length-based protected tunnel construction", () => {
  it.each([0, 1] as const)(
    "owner %i's longer route takes proportionally longer to finish",
    (owner) => {
      for (const blocks of [1, 5, 10]) {
        const { s, t } = tunnelGame(owner, false, blocks);
        expect(t.buildTicks).toBe(blocks * 40);
        const sites = t.entrances.map((id) =>
          s.entities.find((e) => e.id === id)!,
        );
        expect(constructionTotal(s, sites[0]!)).toBe(blocks * 40);
        advance(s, t.buildTicks - 2);
        expect(sites.map((e) => e.construction)).toEqual([1, 1]);
        expect(sites.every((e) => protectedTunnel(s, e))).toBe(true);
        step(s);
        expect(sites.map((e) => e.construction)).toEqual([0, 0]);
        expect(sites.some((e) => protectedTunnel(s, e))).toBe(false);
      }
    },
  );

  it("quotes the same tile count for both price and build time", () => {
    const { s } = tunnelGame();
    s.tunnels = [];
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    s.players[0].nextBuildTick = 0;
    const start = { tileX: 9, tileY: 16 },
      end = { tileX: 15, tileY: 21 };
    const quote = tunnelQuote(s, 0, start, end);
    expect(quote).toMatchObject({
      ok: true,
      tiles: 10,
      cost: 200,
      buildTicks: 400,
    });
    expect(tunnelBuildTicks(tunnelRoute(start, end))).toBe(400);
  });

  it("uses the bought total for partial refunds and mid-build snapshot continuation", () => {
    const { s, t } = tunnelGame(0, false, 10);
    advance(s, 99);
    expect(tunnelRefund(s, t.entrances[0])).toBe(150);
    const copy = restore(serialize(s));
    advance(s, 40);
    advance(copy, 40);
    expect(hashState(copy)).toBe(hashState(s));
    expect(
      submitCommand(s, {
        type: "cancel-build",
        playerId: 0,
        tick: s.tick,
        buildingId: t.entrances[0],
      }).ok,
    ).toBe(true);
    step(s);
    expect(s.players[0].credits).toBe(1930);
    expect(s.tunnels).toHaveLength(0);
  });

  it("migrates old fixed-duration tunnel snapshots without changing their refunds", () => {
    const { s, t } = tunnelGame(0, false, 10);
    for (const id of t.entrances)
      s.entities.find((e) => e.id === id)!.construction = 100;
    const legacy = JSON.parse(serialize(s));
    delete legacy.tunnels[0].buildTicks;
    const restored = restore(JSON.stringify(legacy));
    expect(restored.tunnels[0]!.buildTicks).toBe(200);
    expect(tunnelRefund(restored, t.entrances[0])).toBe(100);
    expect(
      submitCommand(restored, {
        type: "cancel-build",
        playerId: 0,
        tick: restored.tick,
        buildingId: t.entrances[0],
      }).ok,
    ).toBe(true);
    step(restored);
    expect(restored.players[0].credits).toBe(1900);
    for (const invalid of [0, -1, 1.5, NaN, 50]) {
      const bad = JSON.parse(serialize(s));
      bad.tunnels[0].buildTicks = invalid;
      expect(() => restore(JSON.stringify(bad))).toThrow(/tunnel/i);
    }
  });

  it.each([0, 1] as const)(
    "enemy weapons cannot hit owner %i's sites or let a protected site mask a legal target",
    (owner) => {
      const { s, t } = tunnelGame(owner, false),
        enemy = owner === 0 ? 1 : 0;
      const site = s.entities.find((e) => e.id === t.entrances[0])!;
      const attacker = spawnEntity(s, "soldier", enemy, {
        x: site.x + 1000,
        y: site.y + 1000,
      });
      attacker.order = { type: "idle" };
      const control = spawnEntity(s, "harvester", owner, {
        x: site.x + 3000,
        y: site.y + 1000,
      });
      control.order = { type: "idle" };
      const before = hashState(s);
      expect(
        submitCommand(s, {
          type: "attack",
          playerId: enemy,
          tick: s.tick,
          entityIds: [attacker.id],
          targetId: site.id,
        }).ok,
      ).toBe(false);
      expect(hashState(s)).toBe(before);
      step(s);
      expect(control.health).toBe(
        control.maxHealth - DEFINITIONS.soldier.weapon!.damage,
      );
      expect(
        t.entrances.every(
          (id) => s.entities.find((e) => e.id === id)!.health === 350,
        ),
      ).toBe(true);
      // A previously recorded attack order must also obey the runtime guard.
      attacker.order = { type: "attack", targetId: site.id };
      advance(s, 20);
      expect(site.health).toBe(site.maxHealth);
    },
  );

  it("keeps both endpoints protected until the last site completes, then accepts enemy fire", () => {
    const { s, t } = tunnelGame(0, false),
      a = s.entities.find((e) => e.id === t.entrances[0])!,
      b = s.entities.find((e) => e.id === t.entrances[1])!;
    a.construction = 0;
    b.construction = 2;
    const enemy = spawnEntity(s, "soldier", 1, {
      x: a.x + 1000,
      y: a.y + 1000,
    });
    enemy.order = { type: "idle" };
    step(s);
    expect(a.health).toBe(350);
    expect(protectedTunnel(s, a)).toBe(true);
    step(s);
    expect(protectedTunnel(s, a)).toBe(false);
    expect(a.health).toBe(350 - DEFINITIONS.soldier.weapon!.damage);
    expect(
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: s.tick,
        entityIds: [enemy.id],
        targetId: b.id,
      }).ok,
    ).toBe(true);
  });

  it.each([0, 1] as const)(
    "enemy airstrikes spare owner %i's unfinished pair while damaging an ordinary unfinished building",
    (owner) => {
      for (const entry of [0, 1] as const) {
        const { s, t } = tunnelGame(owner, false, 10),
          enemy = owner === 0 ? 1 : 0;
        const site = s.entities.find((e) => e.id === t.entrances[entry])!;
        const dx = Math.floor(site.x / 1000) === 20 ? -1 : 1;
        const control = spawnEntity(s, "turret", owner, {
          x: site.x + dx * 1000,
          y: site.y,
        });
        control.construction = DEFINITIONS.turret.buildTicks;
        s.players[enemy].credits = 500;
        expect(
          submitCommand(s, {
            type: "airstrike",
            playerId: enemy,
            tick: s.tick,
            headquartersId: s.entities.find(
              (e) => e.owner === enemy && e.kind === "headquarters",
            )!.id,
            tileX: Math.floor(site.x / 1000),
            tileY: Math.floor(site.y / 1000),
          }).ok,
        ).toBe(true);
        advance(s, 220);
        expect(control.construction).toBeGreaterThan(0);
        expect(control.health).toBe(control.maxHealth - AIRSTRIKE_DAMAGE);
        expect(
          t.entrances.every(
            (id) => s.entities.find((e) => e.id === id)!.health === 350,
          ),
        ).toBe(true);
        expect(site.construction).toBeGreaterThan(0);
      }
    },
  );

  it("an airstrike launched during construction can damage a tunnel if impact is after completion", () => {
    const { s, t } = tunnelGame(0, false);
    s.players[1].credits = 500;
    expect(
      submitCommand(s, {
        type: "airstrike",
        playerId: 1,
        tick: s.tick,
        headquartersId: 6,
        tileX: 9,
        tileY: 16,
      }).ok,
    ).toBe(true);
    advance(s, 220);
    const site = s.entities.find((e) => e.id === t.entrances[0])!;
    expect(site.construction).toBe(0);
    expect(site.health).toBe(site.maxHealth - AIRSTRIKE_DAMAGE);
  });

  it("ordinary unfinished buildings remain legal weapon targets", () => {
    const { s, t } = tunnelGame(0, false);
    const p = t.route[0]!;
    const ordinary = spawnEntity(s, "turret", 0, { x: p.x + 3000, y: p.y });
    ordinary.construction = 200;
    const attacker = spawnEntity(s, "soldier", 1, { x: p.x + 2000, y: p.y });
    attacker.order = { type: "idle" };
    expect(
      submitCommand(s, {
        type: "attack",
        playerId: 1,
        tick: s.tick,
        entityIds: [attacker.id],
        targetId: ordinary.id,
      }).ok,
    ).toBe(true);
    step(s);
    expect(ordinary.health).toBe(
      ordinary.maxHealth - DEFINITIONS.soldier.weapon!.damage,
    );
  });

  it("the opponent skips a protected construction site and issues a legal response to another threat", () => {
    const { s, t } = tunnelGame(0, false);
    // Place red's test headquarters within threat range without changing which site is first in entity order.
    const hq = s.entities.find(
      (e) => e.kind === "headquarters" && e.owner === 1,
    )!;
    Object.assign(hq, tileCenter(12, 18));
    hq.rally = tileCenter(12, 18);
    const guard = spawnEntity(s, "soldier", 1, tileCenter(12, 15));
    guard.order = { type: "idle" };
    const threat = spawnEntity(s, "soldier", 0, tileCenter(13, 18));
    threat.order = { type: "idle" };
    s.tick = 20;
    const defense = new SkirmishOpponent()
      .commands(s, 1)
      .find((c) => c.type === "move" && c.entityIds.includes(guard.id));
    expect(defense).toMatchObject({ type: "move", destination: hq.rally });
    expect(submitCommand(s, defense).ok).toBe(true);
    expect(threat.health).toBeGreaterThan(0);
    expect(
      t.entrances.every((id) =>
        protectedTunnel(
          s,
          s.entities.find((e) => e.id === id)!,
        ),
      ),
    ).toBe(true);
  });
});
