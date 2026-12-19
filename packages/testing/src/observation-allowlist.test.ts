import { describe, expect, it } from "vitest";
import {
  createGame,
  headquarters,
  observe,
  other,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { PlayerId } from "@bac/shared";

const PUBLIC_ENEMY_KEYS = new Set([
  "id",
  "owner",
  "kind",
  "x",
  "y",
  "health",
  "maxHealth",
  "shield",
  "maxShield",
  "order",
  "facing",
  "cargo",
  "harvestProgress",
  "queue",
  "rally",
  "construction",
  "repair",
  "nextRepairTick",
  "nextHealTick",
  "camouflagedUntil",
  "camouflageProgress",
  "lastAttackerId",
  "lastAttackedTick",
  "clearProgress",
  "sniperTargetPriority",
  "fortificationApplied",
  "tunnel",
  "ironCurtain",
  "movement",
  "weapon",
  "movedAt",
  "hullFacing",
  "cargoValue",
  "charge",
  "uav",
  "pinnedUntil",
  "frozenUntil",
  "freezeImmuneUntil",
  "burn",
  "pinImmuneUntil",
  "extractsDepositId",
  "stimUntil",
  "upgradeReadyTick",
]);

describe("enemy observation allow-list contract", () => {
  for (const actor of [0, 1] as const satisfies readonly PlayerId[]) {
    const watcher = other(actor);

    it(`hides private plans and queues of player ${actor} from player ${watcher}`, () => {
      const state = createGame(2026, "verdant-divide");
      const hq = headquarters(state, actor)!;
      const unit = spawnEntity(state, "soldier", actor, {
        x: hq.x + (actor === 0 ? 2000 : -2000),
        y: hq.y,
      });
      // Place an enemy observer next to both HQ and unit so both are visible.
      spawnEntity(state, "scout", watcher, { x: hq.x + 1000, y: hq.y });
      step(state);

      // Give actor private plans: production queue, repeat, rally, rallyOverrides,
      // attack-move with waypoints, path, guardPost, retaliationPost, crowdStall.
      expect(
        submitCommand(state, {
          type: "produce",
          playerId: actor,
          tick: state.tick,
          headquartersId: hq.id,
          kind: "soldier",
        }).ok,
      ).toBe(true);
      expect(
        submitCommand(state, {
          type: "set-repeat",
          playerId: actor,
          tick: state.tick,
          headquartersId: hq.id,
          kind: "soldier",
        }).ok,
      ).toBe(true);
      const customRally = {
        x: hq.x + (actor === 0 ? 3000 : -3000),
        y: hq.y + (actor === 0 ? -1000 : 1000),
      };
      expect(
        submitCommand(state, {
          type: "set-rally",
          playerId: actor,
          tick: state.tick,
          headquartersId: hq.id,
          destination: customRally,
        }).ok,
      ).toBe(true);
      expect(
        submitCommand(state, {
          type: "attack-move",
          playerId: actor,
          tick: state.tick,
          entityIds: [unit.id],
          destination: { x: 35500, y: 24500 },
        }).ok,
      ).toBe(true);
      expect(
        submitCommand(state, {
          type: "attack-move",
          playerId: actor,
          tick: state.tick,
          entityIds: [unit.id],
          destination: { x: 40500, y: 24500 },
          queued: true,
        }).ok,
      ).toBe(true);
      step(state);

      // Attach guard/retaliation/stall metadata directly to verify allow-list strips them too.
      unit.guardPost = { x: unit.x, y: unit.y };
      unit.retaliationPost = { x: unit.x, y: unit.y, returnTicks: 2 };
      unit.crowdStall = { replans: 1, closest: 1500 };

      // Own observation preserves all private planner fields.
      const ownView = observe(state, actor);
      const ownHq = ownView.entities.find((e) => e.id === hq.id)!;
      const ownUnit = ownView.entities.find((e) => e.id === unit.id)!;
      expect(ownHq.queue.length).toBeGreaterThan(0);
      expect(ownHq.repeat).toBe("soldier");
      expect(ownHq.rally).toEqual(customRally);
      expect(ownUnit.order.type).toBe("attack-move");
      expect(ownUnit.waypoints?.length).toBeGreaterThan(0);

      // Watcher's observation strips all private planner fields.
      const enemyView = observe(state, watcher);
      const seenHq = enemyView.entities.find((e) => e.id === hq.id)!;
      const seenUnit = enemyView.entities.find((e) => e.id === unit.id)!;
      expect(seenHq).toBeDefined();
      expect(seenUnit).toBeDefined();

      expect(seenHq.queue).toEqual([]);
      expect(seenHq.repeat).toBeUndefined();
      expect(seenHq.rally).toEqual({ x: seenHq.x, y: seenHq.y });
      expect(seenHq.rallyOverrides).toBeUndefined();

      expect(seenUnit.order).toEqual({ type: "idle" });
      expect(seenUnit.waypoints).toBeUndefined();
      expect(seenUnit.movement).toEqual({
        path: [],
        pathGoal: "",
        blockedTicks: 0,
      });
      expect(seenUnit.guardPost).toBeUndefined();
      expect(seenUnit.retaliationPost).toBeUndefined();
      expect(seenUnit.crowdStall).toBeUndefined();

      for (const seen of [seenHq, seenUnit]) {
        for (const key of Object.keys(seen)) {
          expect(PUBLIC_ENEMY_KEYS.has(key)).toBe(true);
        }
      }
    });
  }
});
