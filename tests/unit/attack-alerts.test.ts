import { describe, expect, it, vi } from "vitest";
import { airstrikeDrops, tileCenter } from "../../packages/content/src/index";
import type { EntityKind } from "../../packages/shared/src/index";
import {
  createGame,
  serialize,
  spawnEntity,
  step,
  type DamageObserver,
} from "../../packages/simulation/src/index";
import {
  ALERT_TICKS,
  AttackAlerts,
} from "../../apps/web/src/game/attack-alerts";
import { exploreAll } from "../../packages/testing/src/explore";

function battlefield() {
  // Alerts are about damage, not scouting: both sides see the whole field.
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const alerts = new AttackAlerts();
  const observer: DamageObserver = {
    owner: 0,
    hit: vi.fn((victim) => alerts.record(victim, state.tick)),
  };
  function add(kind: EntityKind, owner: 0 | 1, x: number, y: number) {
    const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
    entity.order = { type: "idle" };
    return entity;
  }
  return { state, alerts, observer, add };
}

describe("attack alerts", () => {
  it("reports just the friendly victim of a Sentinel shot and exposes no attacker data", () => {
    const { state, alerts, observer, add } = battlefield();
    const victim = add("harvester", 0, 15, 12);
    add("soldier", 1, 17, 12);
    step(state, observer);
    expect(victim.health).toBeLessThan(victim.maxHealth);
    expect(observer.hit).toHaveBeenCalledWith({
      kind: "harvester",
      x: victim.x,
      y: victim.y,
      health: victim.health,
    });
    expect(alerts.active(state.tick)).toEqual([
      { kind: "harvester", x: victim.x, y: victim.y, lost: false, tick: 0 },
    ]);
  });
  it("ignores damage to enemies, including shots from the player's defensive tower", () => {
    const { state, alerts, observer, add } = battlefield();
    add("turret", 0, 15, 12);
    const enemy = add("harvester", 1, 17, 12);
    step(state, observer);
    expect(enemy.health).toBeLessThan(enemy.maxHealth);
    expect(observer.hit).not.toHaveBeenCalled();
    expect(alerts.active(state.tick)).toHaveLength(0);
  });
  it("notices a mine absorbed entirely by a friendly shield", () => {
    const { state, alerts, observer, add } = battlefield();
    const unit = add("shielded-sentinel", 0, 15, 12);
    state.mines.push({ owner: 1, tileX: 15, tileY: 12 });
    step(state, observer);
    expect(unit.health).toBe(unit.maxHealth);
    expect(unit.shield).toBeLessThan(unit.maxShield);
    expect(alerts.active(state.tick)).toHaveLength(1);
  });
  it("alerts on a friendly victim of an airstrike regardless of who launched it", () => {
    const { state, alerts, observer, add } = battlefield();
    const target = add("harvester", 0, 15, 12);
    const strike = {
      owner: 0 as const,
      headquartersId: 1,
      tileX: 15,
      tileY: 12,
      startTick: 0,
    };
    state.airstrikes.push(strike);
    state.tick =
      airstrikeDrops(strike, state.map.width).find((d) => d.tileX === 15)!
        .impactAge - 1;
    step(state, observer);
    expect(target.health).toBeLessThan(target.maxHealth);
    expect(alerts.active(state.tick)[0]).toMatchObject({
      kind: "harvester",
      x: target.x,
      y: target.y,
    });
  });
  it("merges nearby hits but immediately reports another raid and expires each on its own clock", () => {
    const { alerts, add } = battlefield();
    const left = add("harvester", 0, 11, 12),
      near = add("soldier", 0, 13, 12),
      far = add("harvester", 0, 24, 12);
    alerts.record(left, 0);
    alerts.record(near, 10);
    alerts.record(far, 20);
    expect(alerts.active(40).map((a) => a.x)).toEqual([left.x, far.x]);
    expect(alerts.active(ALERT_TICKS).map((a) => a.x)).toEqual([far.x]);
    alerts.record(near, ALERT_TICKS);
    expect(alerts.active(ALERT_TICKS).map((a) => a.x)).toEqual([far.x, near.x]);
  });
  it("escalates a fatal hit during cooldown once and clears all cues on restart", () => {
    const { state, alerts, observer, add } = battlefield();
    const target = add("harvester", 0, 15, 12);
    add("soldier", 1, 17, 12);
    step(state, observer);
    expect(alerts.active(1)[0]?.lost).toBe(false);
    target.health = 1;
    state.mines.push({ owner: 1, tileX: 15, tileY: 12 });
    step(state, observer);
    expect(state.entities).not.toContain(target);
    expect(alerts.active(2)).toEqual([
      { kind: "harvester", x: target.x, y: target.y, lost: true, tick: 1 },
    ]);
    alerts.record(target, 2);
    expect(alerts.active(3)[0]?.tick).toBe(1);
    alerts.reset();
    expect(alerts.active(0)).toHaveLength(0);
  });
  it("a loss at two overlapping fronts is only announced once", () => {
    const { alerts, add } = battlefield();
    const left = add("soldier", 0, 10, 10),
      right = add("soldier", 0, 15, 10);
    alerts.record(left, 0);
    alerts.record(right, 1);
    const loss = { ...left, x: (left.x + right.x) / 2, health: 0 };
    alerts.record(loss, 2);
    alerts.record(loss, 3);
    expect(
      alerts
        .active(4)
        .filter((a) => a.lost)
        .map((a) => a.tick),
    ).toEqual([2]);
  });
  it("preserves the exact serialized game state with an observer installed", () => {
    const { state, observer, add } = battlefield();
    add("harvester", 0, 15, 12);
    add("turret", 1, 17, 12);
    const copy = structuredClone(state);
    for (let tick = 0; tick < 120; tick++) {
      step(state, observer);
      step(copy);
    }
    expect(observer.hit).toHaveBeenCalled();
    expect(serialize(state)).toBe(serialize(copy));
  });
});
