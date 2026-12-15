import { describe, expect, it } from "vitest";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { DEFINITIONS, STORM_WARNING_TICKS, tileCenter } from "@bac/content";
import { spawnEntity, submitCommand } from "@bac/simulation";
import { advance } from "./index";
import { tunnelGame } from "./tunnel-fixtures";

const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/** A charged, finished Storm Beacon for `owner`, away from the tunnel. */
function beacon(s: GameState, owner: PlayerId): Entity {
  const b = spawnEntity(
    s,
    "storm-beacon",
    owner,
    owner === 0 ? tileCenter(4, 24) : tileCenter(35, 3),
  );
  b.construction = 0;
  b.charge = 0;
  return b;
}

/** Calls `owner`'s storm on `site`'s tile and lets it land. */
function strike(s: GameState, owner: PlayerId, site: Entity): void {
  const caller = beacon(s, owner);
  const result = submitCommand(s, {
    type: "storm-strike",
    playerId: owner,
    tick: s.tick,
    beaconId: caller.id,
    tileX: Math.floor(site.x / 1000),
    tileY: Math.floor(site.y / 1000),
  });
  expect(result).toEqual({ ok: true });
  advance(s, STORM_WARNING_TICKS + 2);
}

const entrances = (s: GameState, ids: readonly number[]) =>
  ids.map((id) => s.entities.find((e) => e.id === id));

/** An unfinished ordinary building beside `site`: weapons may still hit it. */
function control(s: GameState, owner: PlayerId, site: Entity): Entity {
  const dx = Math.floor(site.x / 1000) >= 20 ? -1 : 1;
  const turret = spawnEntity(s, "turret", owner, {
    x: site.x + dx * 1000,
    y: site.y,
  });
  turret.construction = DEFINITIONS.turret.buildTicks;
  return turret;
}

describe("Storm Beacon and tunnel construction protection", () => {
  it.each([0, 1] as const)(
    "an enemy storm spares both entrances of owner %i's unfinished pair, the finished one too",
    (owner) => {
      for (const entry of [0, 1] as const) {
        const { s, t } = tunnelGame(owner, false, 10);
        const [site, far] = entrances(s, [
          t.entrances[entry],
          t.entrances[1 - entry]!,
        ]) as [Entity, Entity];
        // This end is finished; the other is still being built.
        site.construction = 0;
        const turret = control(s, owner, site);
        strike(s, other(owner), site);
        expect(far.construction).toBeGreaterThan(0);
        expect(site.health).toBe(site.maxHealth);
        expect(s.entities).toContain(site);
        // The same storm still hits an ordinary unfinished building.
        expect(turret.health).toBeLessThan(turret.maxHealth);
      }
    },
  );

  it.each([0, 1] as const)(
    "an enemy storm damages owner %i's completed pair",
    (owner) => {
      const { s, t } = tunnelGame(owner, true, 10);
      advance(s, 2);
      const [site] = entrances(s, [t.entrances[0]]) as [Entity];
      expect(site.construction).toBe(0);
      strike(s, other(owner), site);
      const after = s.entities.find((e) => e.id === site.id);
      expect(after === undefined || after.health < after.maxHealth).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "owner %i's own storm still hits its own unfinished tunnel (friendly fire)",
    (owner) => {
      const { s, t } = tunnelGame(owner, false, 10);
      const [site] = entrances(s, [t.entrances[0]]) as [Entity];
      expect(site.construction).toBeGreaterThan(0);
      strike(s, owner, site);
      const after = s.entities.find((e) => e.id === site.id);
      expect(after === undefined || after.health < after.maxHealth).toBe(true);
    },
  );
});
