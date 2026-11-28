import { describe, expect, it } from "vitest";
import {
  CAMOUFLAGE_GATHER_TICKS,
  CAMOUFLAGE_TICKS,
  TERRITORY,
  tileCenter,
} from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  headquarters,
  isCamouflaged,
  isOwnable,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  territoryOwner,
  updateTerritory,
} from "@bac/simulation";
import { updateCamouflage } from "../../simulation/src/systems/camouflage";
import { retaliationTarget } from "../../simulation/src/systems/combat";
import { advance } from "./index";
import { entrant, tunnelGame } from "./tunnel-fixtures";

// #321 review: a hidden Sentinel is found only by an enemy in the same space
// (the surface, or one tunnel), and snapshots hold only camouflage values the
// ability can produce.

const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/** No one fires, so only proximity can reveal the hidden unit. */
function holdFire(...units: Entity[]): void {
  for (const unit of units)
    if (unit.weapon) unit.weapon.nextAttack = Number.MAX_SAFE_INTEGER;
}

function hide(state: GameState, unit: Entity): void {
  unit.camouflagedUntil = state.tick + 10_000;
}

/** Steps `ticks` ticks; the closest map (x, y) distance the two came to. */
function watch(state: GameState, a: Entity, b: Entity, ticks: number): number {
  let closest = Infinity;
  for (let t = 0; t < ticks; t++) {
    step(state);
    closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y));
  }
  return closest;
}

describe("camouflage proximity stays within one space (#321)", () => {
  it.each([0, 1] as const)(
    "a hidden surface Sentinel is not found by an enemy passing underneath it, for owner %i",
    (owner) => {
      const g = tunnelGame();
      const hider = spawnEntity(g.s, "soldier", owner, tileCenter(12, 16));
      hider.order = { type: "idle" };
      const enemy = entrant(g, other(owner), 0);
      holdFire(hider, enemy.unit);
      expect(submitCommand(g.s, enemy.command).ok).toBe(true);
      hide(g.s, hider);
      // The enemy's route runs right under the hider.
      expect(watch(g.s, hider, enemy.unit, 80)).toBeLessThan(1000);
      expect(enemy.unit.tunnel).toBeDefined();
      expect(isCamouflaged(g.s, hider)).toBe(true);
      expect(hider.health).toBe(hider.maxHealth);
    },
  );

  it.each([0, 1] as const)(
    "a hidden Sentinel in a tunnel is not found by an enemy standing above it, for owner %i",
    (owner) => {
      const g = tunnelGame();
      const hider = entrant(g, owner, 0);
      const enemy = spawnEntity(
        g.s,
        "soldier",
        other(owner),
        tileCenter(12, 16),
      );
      enemy.order = { type: "idle" };
      holdFire(hider.unit, enemy);
      expect(submitCommand(g.s, hider.command).ok).toBe(true);
      hide(g.s, hider.unit);
      expect(watch(g.s, hider.unit, enemy, 80)).toBeLessThan(1000);
      expect(hider.unit.tunnel).toBeDefined();
      expect(isCamouflaged(g.s, hider.unit)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "two units in the same tunnel find each other within a tile of tunnel progress, and not further, for owner %i",
    (owner) => {
      const g = tunnelGame();
      const hider = entrant(g, owner, 0);
      const enemy = entrant(g, other(owner), 1);
      holdFire(hider.unit, enemy.unit);
      expect(submitCommand(g.s, hider.command).ok).toBe(true);
      expect(submitCommand(g.s, enemy.command).ok).toBe(true);
      // Underground, each stops once the other is in weapon range (about 3
      // tiles), so they are placed directly: 1.5 tiles apart, then 0.9.
      advance(g.s, 30);
      const a = hider.unit.tunnel!,
        b = enemy.unit.tunnel!;
      expect(a.id).toBe(b.id);
      hide(g.s, hider.unit);
      b.progress = a.progress + 1500;
      step(g.s);
      expect(isCamouflaged(g.s, hider.unit)).toBe(true);
      b.progress = a.progress + 900;
      step(g.s);
      expect(isCamouflaged(g.s, hider.unit)).toBe(false);
      expect(hider.unit.health).toBe(hider.unit.maxHealth);
    },
  );

  it.each([0, 1] as const)(
    "units in two separate tunnels never find each other, even at the same map position, for owner %i",
    (owner) => {
      // Each side has its own tunnel; a hider in one and an enemy in the other.
      const g = tunnelGame(owner);
      const theirs = other(owner);
      g.s.players[theirs].credits = 2000;
      const start =
        theirs === 0 ? { tileX: 9, tileY: 16 } : { tileX: 30, tileY: 11 };
      const end = {
        tileX: start.tileX + (theirs === 0 ? 6 : -6),
        tileY: start.tileY,
      };
      expect(
        submitCommand(g.s, {
          type: "build-tunnel",
          playerId: theirs,
          tick: g.s.tick,
          start,
          end,
        }).ok,
      ).toBe(true);
      step(g.s);
      const second = g.s.tunnels.find((t) => t.owner === theirs)!;
      advance(g.s, second.buildTicks);
      const hider = entrant(g, owner, 0);
      const enemyAt = tileCenter(start.tileX, start.tileY + 1);
      const enemy = spawnEntity(g.s, "soldier", theirs, enemyAt);
      enemy.order = { type: "idle" };
      holdFire(hider.unit, enemy);
      expect(submitCommand(g.s, hider.command).ok).toBe(true);
      expect(
        submitCommand(g.s, {
          type: "enter-tunnel",
          playerId: theirs,
          tick: g.s.tick,
          entityIds: [enemy.id],
          entranceId: second.entrances[0]!,
        }).ok,
      ).toBe(true);
      advance(g.s, 20);
      expect(hider.unit.tunnel?.id).toBe(g.t.id);
      expect(enemy.tunnel?.id).toBe(second.id);
      hide(g.s, hider.unit);
      // As if the two tunnels crossed: the same point on the map.
      enemy.x = hider.unit.x;
      enemy.y = hider.unit.y;
      updateCamouflage(g.s);
      expect(isCamouflaged(g.s, hider.unit)).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "on the surface an enemy within a tile still finds it, and one further away does not, for owner %i",
    (owner) => {
      const g = tunnelGame();
      const hider = spawnEntity(g.s, "soldier", owner, tileCenter(20, 20));
      hider.order = { type: "idle" };
      // An unarmed Harvester, so nothing fires.
      const enemy = spawnEntity(g.s, "harvester", other(owner), {
        x: hider.x + 1500,
        y: hider.y,
      });
      enemy.order = { type: "idle" };
      holdFire(hider);
      hide(g.s, hider);
      advance(g.s, 20);
      expect(isCamouflaged(g.s, hider)).toBe(true);
      enemy.x = hider.x + 900;
      step(g.s);
      expect(isCamouflaged(g.s, hider)).toBe(false);
    },
  );
});

describe("camouflage and retaliation (#321)", () => {
  it.each([0, 1] as const)(
    "a Sentinel hidden again after firing is neither answered nor named to the unit it hit, for owner %i",
    (owner) => {
      const g = tunnelGame();
      // The shooter fires once (revealing itself), then is hidden again.
      const shooter = spawnEntity(g.s, "soldier", owner, tileCenter(20, 20));
      shooter.order = { type: "idle" };
      const victim = spawnEntity(g.s, "soldier", other(owner), {
        x: shooter.x + 2500,
        y: shooter.y,
      });
      victim.order = { type: "idle" };
      holdFire(victim);
      for (let t = 0; t < 20 && victim.health === victim.maxHealth; t++)
        step(g.s);
      expect(victim.lastAttackerId).toBe(shooter.id);
      expect(retaliationTarget(g.s, victim)).toBe(shooter);
      holdFire(shooter);
      hide(g.s, shooter);
      expect(retaliationTarget(g.s, victim)).toBeUndefined();
      const seen = observe(g.s, other(owner)).entities.find(
        (e) => e.id === victim.id,
      )!;
      expect(seen.lastAttackerId).toBeNull();
    },
  );
});

describe("a heal on a camouflaged Sentinel (#321)", () => {
  /**
   * A wounded Sentinel beside a friendly Medic on ground both sides have
   * explored, an enemy far beyond reveal range, and nobody firing. Returns
   * once the Medic's heal on the Sentinel is in the event list.
   */
  function healScene(owner: PlayerId, hidden: boolean) {
    const g = tunnelGame();
    const sentinel = spawnEntity(g.s, "soldier", owner, tileCenter(20, 20));
    const medic = spawnEntity(g.s, "medic", owner, tileCenter(21, 20));
    const enemy = spawnEntity(g.s, "soldier", other(owner), tileCenter(34, 26));
    for (const unit of [sentinel, medic, enemy]) unit.order = { type: "idle" };
    holdFire(sentinel, enemy);
    sentinel.health = sentinel.maxHealth - 40;
    if (hidden) hide(g.s, sentinel);
    let heal: GameState["events"][number] | undefined;
    for (let t = 0; t < 60 && !heal; t++) {
      step(g.s);
      heal = g.s.events.find(
        (e) => e.type === "heal" && e.healedId === sentinel.id,
      );
    }
    expect(heal).toBeDefined();
    expect(sentinel.health).toBeGreaterThan(sentinel.maxHealth - 40);
    return { state: g.s, sentinel, heal: heal! };
  }
  const shows = (
    state: GameState,
    player: PlayerId,
    heal: GameState["events"][number],
  ) =>
    observe(state, player).events.some(
      (e) => e.type === "heal" && e.tick === heal.tick && e.to.x === heal.to.x,
    );

  it.each([0, 1] as const)(
    "stays hidden from the enemy after the Sentinel moves on, and stays with its owner, for owner %i",
    (owner) => {
      const { state, sentinel, heal } = healScene(owner, true);
      expect(shows(state, other(owner), heal)).toBe(false);
      expect(shows(state, owner, heal)).toBe(true);
      // Still hidden, it walks on while the heal is kept (40 ticks).
      expect(
        submitCommand(state, {
          type: "move",
          playerId: owner,
          tick: state.tick,
          entityIds: [sentinel.id],
          destination: tileCenter(20, 23),
        }).ok,
      ).toBe(true);
      advance(state, 10);
      expect(isCamouflaged(state, sentinel)).toBe(true);
      expect(sentinel.y).not.toBe(heal.to.y);
      expect(state.events).toContain(heal);
      expect(shows(state, other(owner), heal)).toBe(false);
      expect(shows(state, owner, heal)).toBe(true);
      // The enemy is never told the hidden unit's id through a heal.
      expect(
        observe(state, other(owner)).events.some(
          (e) => e.healedId === sentinel.id,
        ),
      ).toBe(false);
    },
  );

  it.each([0, 1] as const)(
    "shows an ordinary heal on explored ground to the enemy, for owner %i",
    (owner) => {
      const { state, heal } = healScene(owner, false);
      expect(shows(state, other(owner), heal)).toBe(true);
      expect(shows(state, owner, heal)).toBe(true);
    },
  );
});

describe("camouflage and territory (#321, #365)", () => {
  // Capture progress is part of the enemy's observation on explored ground,
  // so a hidden Sentinel that took ground would show where it stands.
  const FLAT = { ...TERRITORY, distanceStrength: 0 };
  const updates = FLAT.neutralThreshold / FLAT.baseRate;

  /** The neutral, ownable tile halfway between the headquarters. */
  function midline(state: GameState) {
    const [blue, red] = [headquarters(state, 0)!, headquarters(state, 1)!];
    let best = { x: 0, y: 0 },
      gap = Infinity;
    for (let y = 0; y < state.map.height; y++)
      for (let x = 0; x < state.map.width; x++) {
        if (!isOwnable(state, x, y)) continue;
        const c = tileCenter(x, y);
        const g = Math.abs(
          Math.hypot(c.x - blue.x, c.y - blue.y) -
            Math.hypot(c.x - red.x, c.y - red.y),
        );
        if (g < gap) [best, gap] = [{ x, y }, g];
      }
    return best;
  }
  function scene(owner: PlayerId) {
    const state = createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const { x, y } = midline(state);
    const sentinel = spawnEntity(state, "soldier", owner, tileCenter(x, y));
    sentinel.order = { type: "idle" };
    holdFire(sentinel);
    const progress = () => state.territory!.progress[y * state.map.width + x];
    return { state, sentinel, x, y, progress };
  }

  it.each([0, 1] as const)(
    "a hidden Sentinel takes no ground, and captures again once revealed, for owner %i",
    (owner) => {
      const { state, sentinel, x, y, progress } = scene(owner);
      expect(territoryOwner(state, x, y)).toBeNull();
      hide(state, sentinel);
      for (let i = 0; i < updates; i++) updateTerritory(state, FLAT);
      expect(territoryOwner(state, x, y)).toBeNull();
      expect(progress()).toBe(0);
      sentinel.camouflagedUntil = 0;
      for (let i = 0; i < updates; i++) updateTerritory(state, FLAT);
      expect(territoryOwner(state, x, y)).toBe(owner);
    },
  );

  it.each([0, 1] as const)(
    "a visible Sentinel on the same tile captures it, for owner %i",
    (owner) => {
      const { state, x, y } = scene(owner);
      for (let i = 0; i < updates; i++) updateTerritory(state, FLAT);
      expect(territoryOwner(state, x, y)).toBe(owner);
    },
  );
});

describe("camouflage values in a snapshot (#321)", () => {
  /** A snapshot with one hidden blue Sentinel and one red Tank. */
  function snapshot(): GameState {
    const g = tunnelGame();
    advance(g.s, 50);
    spawnEntity(g.s, "soldier", 0, tileCenter(20, 20)).order = {
      type: "idle",
    };
    spawnEntity(g.s, "tank", 1, tileCenter(24, 20)).order = { type: "idle" };
    return JSON.parse(serialize(g.s)) as GameState;
  }
  const sentinel = (s: GameState) =>
    s.entities.find((e) => e.owner === 0 && e.kind === "soldier")!;
  const tank = (s: GameState) =>
    s.entities.find((e) => e.owner === 1 && e.kind === "tank")!;
  const hq = (s: GameState) =>
    s.entities.find((e) => e.kind === "headquarters")!;
  const load = (s: GameState) => restore(JSON.stringify(s));

  it("accepts every state the ability produces", () => {
    for (const legal of [
      (s: GameState) =>
        (sentinel(s).camouflagedUntil = s.tick + CAMOUFLAGE_TICKS),
      (s: GameState) => (sentinel(s).camouflagedUntil = s.tick),
      (s: GameState) => (sentinel(s).camouflagedUntil = s.tick - 30),
      (s: GameState) => (sentinel(s).camouflagedUntil = 0),
      (s: GameState) =>
        (sentinel(s).camouflageProgress = CAMOUFLAGE_GATHER_TICKS - 1),
    ]) {
      const s = snapshot();
      legal(s);
      expect(() => load(s)).not.toThrow();
    }
  });

  it("continues a hidden Sentinel right up to its exact expiry", () => {
    const s = snapshot();
    sentinel(s).camouflagedUntil = s.tick + CAMOUFLAGE_TICKS;
    const state = load(s);
    const unit = sentinel(state);
    advance(state, CAMOUFLAGE_TICKS - 1);
    expect(isCamouflaged(state, unit)).toBe(true);
    step(state);
    expect(isCamouflaged(state, unit)).toBe(false);
  });

  it("refuses a longer cloak, gathering past the payout, and camouflage on other kinds", () => {
    for (const impossible of [
      (s: GameState) =>
        (sentinel(s).camouflagedUntil = s.tick + CAMOUFLAGE_TICKS + 1),
      (s: GameState) =>
        (sentinel(s).camouflagedUntil = Number.MAX_SAFE_INTEGER),
      (s: GameState) =>
        (sentinel(s).camouflageProgress = CAMOUFLAGE_GATHER_TICKS),
      (s: GameState) => (tank(s).camouflagedUntil = s.tick + 10),
      (s: GameState) => (tank(s).camouflageProgress = 1),
      (s: GameState) => (hq(s).camouflagedUntil = s.tick + 10),
    ]) {
      const s = snapshot();
      impossible(s);
      expect(() => load(s)).toThrow();
    }
  });
});
