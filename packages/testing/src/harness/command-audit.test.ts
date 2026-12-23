import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  UNIT_KINDS,
  availableInMode,
  canAttack,
  canMove,
  domainOf,
  isDroneTarget,
  producerKindOf,
  tileCenter,
} from "@bac/content";
import {
  TILE,
  type Domain,
  type Entity,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  canHoldPosition,
  canTarget,
  createGame,
  hashState,
  headquarters,
  orderTargetCheck,
  productionRefund,
  resolvePontoonCrossing,
  revealVision,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";

function prepareOpenArena(mode: "skirmish" | "naval" = "skirmish"): GameState {
  const state = createGame(404, undefined, mode);
  state.players[0].credits = 20_000;
  state.players[1].credits = 20_000;
  return state;
}

function findStandableTile(
  state: GameState,
  domain: Domain,
  nearX: number,
  nearY: number,
): { tileX: number; tileY: number } {
  for (let r = 0; r <= 28; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = nearX + dx;
        const ty = nearY + dy;
        if (
          tx < 3 ||
          ty < 3 ||
          tx >= state.map.width - 3 ||
          ty >= state.map.height - 3
        )
          continue;
        const terrain = state.map.terrain[ty * state.map.width + tx];
        if (domain === "water" && terrain !== TERRAIN_WATER) continue;
        if (domain === "ground" && terrain !== TERRAIN_OPEN) continue;
        const center = tileCenter(tx, ty);
        const occupied = state.entities.some(
          (e) => Math.hypot(e.x - center.x, e.y - center.y) < TILE * 1.5,
        );
        if (!occupied) return { tileX: tx, tileY: ty };
      }
    }
  }
  throw new Error(`No standable ${domain} tile near (${nearX}, ${nearY})`);
}

function armRetaliationMemory(
  unit: Entity,
  attackerId: number,
  tick: number,
): void {
  unit.lastAttackerId = attackerId;
  unit.lastAttackedTick = tick;
}

describe("Command acceptance, execution & mixed-selection bystander audit (#1044)", () => {
  it.each([0, 1] as PlayerId[])(
    "preserves bystander orders and retaliation memory across specialized mixed selections (owner %i)",
    (owner) => {
      const enemy = (1 - owner) as PlayerId;
      const state = prepareOpenArena("skirmish");
      const ownHq = headquarters(state, owner)!;
      const baseTileY = Math.floor(ownHq.y / TILE);

      // Carve a deterministic clear pocket with one rock obstacle and one 2-tile river crossing
      const pocketX = owner === 0 ? 18 : state.map.width - 28;
      const pocketY = Math.min(state.map.height - 16, Math.max(12, baseTileY));
      for (let y = pocketY - 4; y <= pocketY + 7; y++) {
        for (let x = pocketX - 3; x <= pocketX + 10; x++) {
          const idx = y * state.map.width + x;
          state.map.terrain[idx] = TERRAIN_OPEN;
          if (state.map.elevation) state.map.elevation[idx] = 0;
        }
      }
      state.entities = state.entities.filter(
        (e) =>
          e.kind === "headquarters" ||
          e.x < (pocketX - 3) * TILE ||
          e.x > (pocketX + 10) * TILE ||
          e.y < (pocketY - 4) * TILE ||
          e.y > (pocketY + 7) * TILE,
      );

      const rockTile = { tileX: pocketX + 3, tileY: pocketY };
      state.map.terrain[rockTile.tileY * state.map.width + rockTile.tileX] =
        TERRAIN_ROCK;

      // Vertical river channel (2 tiles wide horizontally across y = pocketY+1..pocketY+6)
      for (let y = pocketY + 1; y <= pocketY + 6; y++) {
        state.map.terrain[y * state.map.width + pocketX + 5] = TERRAIN_WATER;
        state.map.terrain[y * state.map.width + pocketX + 6] = TERRAIN_WATER;
      }
      const pontoonWater = { tileX: pocketX + 5, tileY: pocketY + 3 };

      const bridgelayer = spawnEntity(
        state,
        "pontoon-bridgelayer",
        owner,
        tileCenter(pocketX + 4, pocketY + 3),
      );
      const enemyAttacker = spawnEntity(
        state,
        "soldier",
        enemy,
        tileCenter(pocketX + 9, pocketY - 3),
      );
      const harvester = spawnEntity(
        state,
        "harvester",
        owner,
        tileCenter(pocketX, pocketY),
      );
      const bystanderTank = spawnEntity(
        state,
        "tank",
        owner,
        tileCenter(pocketX + 1, pocketY),
      );
      bystanderTank.order = { type: "hold-position" };
      revealVision(state);

      expect(
        resolvePontoonCrossing(
          state,
          owner,
          pontoonWater.tileX,
          pontoonWater.tileY,
        ).ok,
      ).toBe(true);

      // 1. Mixed `harvest` rejects cleanly at boundary with zero state or memory mutation
      armRetaliationMemory(bystanderTank, enemyAttacker.id, state.tick);
      const snapBeforeRejects = hashState(state);
      expect(
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          type: "harvest",
          entityIds: [harvester.id, bystanderTank.id],
          depositId: state.map.deposits[0]!.id,
        }).ok,
      ).toBe(false);
      expect(hashState(state)).toBe(snapBeforeRejects);
      expect(bystanderTank.lastAttackerId).toBe(enemyAttacker.id);

      // 2. Mixed `clear-obstacle`: [bulldozer, soldier] -> soldier keeps order AND lastAttackerId
      const bulldozer = spawnEntity(
        state,
        "bulldozer",
        owner,
        tileCenter(pocketX + 2, pocketY),
      );
      const bystanderSoldier = spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(pocketX, pocketY + 1),
      );
      bystanderSoldier.order = { type: "hold-position" };
      revealVision(state);
      armRetaliationMemory(bulldozer, enemyAttacker.id, state.tick);
      armRetaliationMemory(bystanderSoldier, enemyAttacker.id, state.tick);

      expect(
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          type: "clear-obstacle",
          entityIds: [bulldozer.id, bystanderSoldier.id],
          tileX: rockTile.tileX,
          tileY: rockTile.tileY,
        }).ok,
      ).toBe(true);
      step(state);
      expect(bulldozer.order.type).toBe("clear");
      expect(bulldozer.lastAttackerId).toBeNull();
      expect(bystanderSoldier.order.type).toBe("hold-position");
      expect(bystanderSoldier.lastAttackerId).toBe(enemyAttacker.id);

      // 3. Mixed `build-pontoon`: [pontoon-bridgelayer, tank] -> tank keeps order AND lastAttackerId
      armRetaliationMemory(bridgelayer, enemyAttacker.id, state.tick);
      armRetaliationMemory(bystanderTank, enemyAttacker.id, state.tick);
      expect(
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          type: "build-pontoon",
          entityIds: [bridgelayer.id, bystanderTank.id],
          tileX: pontoonWater.tileX,
          tileY: pontoonWater.tileY,
        }).ok,
      ).toBe(true);
      step(state);
      expect(bridgelayer.lastAttackerId).toBeNull();
      expect(bystanderTank.order.type).toBe("hold-position");
      expect(bystanderTank.lastAttackerId).toBe(enemyAttacker.id);

      // 4. Mixed `hold-position`: [soldier, harvester] -> harvester keeps order & lastAttackerId
      harvester.order = {
        type: "harvest",
        depositId: state.map.deposits[0]!.id,
      };
      armRetaliationMemory(bystanderSoldier, enemyAttacker.id, state.tick);
      armRetaliationMemory(harvester, enemyAttacker.id, state.tick);
      expect(
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          type: "hold-position",
          entityIds: [bystanderSoldier.id, harvester.id],
        }).ok,
      ).toBe(true);
      step(state);
      expect(bystanderSoldier.order.type).toBe("hold-position");
      expect(bystanderSoldier.lastAttackerId).toBeNull();
      expect(harvester.lastAttackerId).toBe(enemyAttacker.id);

      // 5. Mixed `patrol`: [soldier, harvester] -> non-combat harvester keeps harvest order & lastAttackerId
      armRetaliationMemory(bystanderSoldier, enemyAttacker.id, state.tick);
      armRetaliationMemory(harvester, enemyAttacker.id, state.tick);
      const prevHarvesterOrder = harvester.order.type;
      expect(
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          type: "patrol",
          entityIds: [bystanderSoldier.id, harvester.id],
          destination: tileCenter(pocketX + 2, pocketY + 2),
        }).ok,
      ).toBe(true);
      step(state);
      expect(bystanderSoldier.order.type).toBe("patrol");
      expect(bystanderSoldier.lastAttackerId).toBeNull();
      expect(harvester.order.type).toBe(prevHarvesterOrder);
      expect(harvester.lastAttackerId).toBe(enemyAttacker.id);

      // 6. Mixed `attack-move`: [soldier, anti-tank-drone] -> intercept drone keeps its order & lastAttackerId
      const drone = spawnEntity(
        state,
        "anti-tank-drone",
        owner,
        tileCenter(pocketX + 1, pocketY + 4),
      );
      armRetaliationMemory(bystanderSoldier, enemyAttacker.id, state.tick);
      armRetaliationMemory(drone, enemyAttacker.id, state.tick);
      expect(
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          type: "attack-move",
          entityIds: [bystanderSoldier.id, drone.id],
          destination: tileCenter(pocketX + 3, pocketY + 4),
        }).ok,
      ).toBe(true);
      step(state);
      expect(bystanderSoldier.order.type).toBe("attack-move");
      expect(bystanderSoldier.lastAttackerId).toBeNull();
      expect(drone.lastAttackerId).toBe(enemyAttacker.id);

      // 7. Mixed `scatter`: [soldier, tank] -> vehicle bystander keeps order & lastAttackerId
      bystanderTank.order = { type: "hold-position" };
      armRetaliationMemory(bystanderSoldier, enemyAttacker.id, state.tick);
      armRetaliationMemory(bystanderTank, enemyAttacker.id, state.tick);
      expect(
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          type: "scatter",
          entityIds: [bystanderSoldier.id, bystanderTank.id],
        }).ok,
      ).toBe(true);
      step(state);
      expect(bystanderSoldier.lastAttackerId).toBeNull();
      expect(bystanderTank.order.type).toBe("hold-position");
      expect(bystanderTank.lastAttackerId).toBe(enemyAttacker.id);

      // 8. Mixed `move` when no standable ground tile exists (`nearestWalkable === null`):
      // flyer accepts move and clears attacker memory, stranded ground bystander preserves order & lastAttackerId
      const waterOnlyState = prepareOpenArena("skirmish");
      waterOnlyState.map.terrain.fill(TERRAIN_ROCK);
      const flyer = spawnEntity(
        waterOnlyState,
        "aircraft",
        owner,
        tileCenter(10, 10),
      );
      const boxedSoldier = spawnEntity(
        waterOnlyState,
        "soldier",
        owner,
        tileCenter(11, 10),
      );
      boxedSoldier.order = { type: "hold-position" };
      armRetaliationMemory(flyer, enemyAttacker.id, waterOnlyState.tick);
      armRetaliationMemory(boxedSoldier, enemyAttacker.id, waterOnlyState.tick);
      expect(
        submitCommand(waterOnlyState, {
          playerId: owner,
          tick: waterOnlyState.tick,
          type: "move",
          entityIds: [flyer.id, boxedSoldier.id],
          destination: tileCenter(16, 16),
        }).ok,
      ).toBe(true);
      step(waterOnlyState);
      expect(flyer.order.type).toBe("move");
      expect(flyer.lastAttackerId).toBeNull();
      expect(boxedSoldier.order.type).toBe("hold-position");
      expect(boxedSoldier.lastAttackerId).toBe(enemyAttacker.id);
    },
  );

  it("audits accepted-to-executed parity and zero-mutation rejection across every UnitKind", () => {
    for (const mode of ["skirmish", "naval"] as const) {
      for (const kind of UNIT_KINDS) {
        if (!availableInMode(kind, mode) || !canMove(kind)) continue;
        const domain = domainOf(kind);
        if (mode === "skirmish" && domain === "water") continue;

        for (const owner of [0, 1] as PlayerId[]) {
          const enemy = (1 - owner) as PlayerId;
          const state = prepareOpenArena(mode);
          const ownHq = headquarters(state, owner)!;
          const hqTx = Math.floor(ownHq.x / TILE);
          const hqTy = Math.floor(ownHq.y / TILE);
          const startTile = findStandableTile(state, domain, hqTx, hqTy);
          const destTile = findStandableTile(
            state,
            domain,
            startTile.tileX + (owner === 0 ? 3 : -3),
            startTile.tileY,
          );
          const unit = spawnEntity(
            state,
            kind,
            owner,
            tileCenter(startTile.tileX, startTile.tileY),
          );
          revealVision(state);

          // 1. Negative control: opponent trying to command our unit MUST reject with zero state mutation
          const beforeRejectHash = hashState(state);
          const badOwnerRes = submitCommand(state, {
            playerId: enemy,
            tick: state.tick,
            type: "stop",
            entityIds: [unit.id],
          });
          expect(badOwnerRes.ok).toBe(false);
          expect(hashState(state)).toBe(beforeRejectHash);

          // 2. Move acceptance -> immediate execution on step()
          if (
            destTile.tileX !== startTile.tileX ||
            destTile.tileY !== startTile.tileY
          ) {
            const startX = unit.x;
            const startY = unit.y;
            const moveRes = submitCommand(state, {
              playerId: owner,
              tick: state.tick,
              type: "move",
              entityIds: [unit.id],
              destination: tileCenter(destTile.tileX, destTile.tileY),
            });
            expect(moveRes.ok, `move rejected for ${kind} in ${mode}`).toBe(
              true,
            );
            step(state);
            const movedOrOrdered =
              unit.order.type === "move" ||
              unit.x !== startX ||
              unit.y !== startY;
            expect(movedOrOrdered, `silent move drop on ${kind}`).toBe(true);
          }

          // 3. Hold-position eligibility parity
          const hpEligible = canHoldPosition(unit);
          const beforeHpHash = hashState(state);
          const hpRes = submitCommand(state, {
            playerId: owner,
            tick: state.tick,
            type: "hold-position",
            entityIds: [unit.id],
          });
          expect(hpRes.ok).toBe(hpEligible);
          if (hpEligible) {
            step(state);
            expect(unit.order.type).toBe("hold-position");
          } else {
            expect(hashState(state)).toBe(beforeHpHash);
          }

          // 4. Stop acceptance -> returns unit cleanly to idle and clears retaliation memory
          armRetaliationMemory(unit, 9999, state.tick);
          expect(
            submitCommand(state, {
              playerId: owner,
              tick: state.tick,
              type: "stop",
              entityIds: [unit.id],
            }).ok,
          ).toBe(true);
          step(state);
          expect(unit.order.type).toBe("idle");
          expect(unit.lastAttackerId).toBeNull();

          // 5. Attack target-layer parity (ground vs air target)
          if (canAttack(kind)) {
            const targetTile = findStandableTile(
              state,
              "ground",
              Math.floor(unit.x / TILE),
              Math.floor(unit.y / TILE),
            );
            const groundTarget = spawnEntity(
              state,
              "tank",
              enemy,
              tileCenter(targetTile.tileX, targetTile.tileY),
            );
            const airTarget = spawnEntity(
              state,
              "aircraft",
              enemy,
              tileCenter(targetTile.tileX, targetTile.tileY),
            );
            revealVision(state);
            const gExpected =
              orderTargetCheck(kind, "tank").ok &&
              (DEFINITIONS[kind].behavior !== "intercept" ||
                isDroneTarget("tank")) &&
              canTarget(unit, groundTarget);
            const aExpected =
              orderTargetCheck(kind, "aircraft").ok &&
              (DEFINITIONS[kind].behavior !== "intercept" ||
                isDroneTarget("aircraft")) &&
              canTarget(unit, airTarget);
            const atkGround = submitCommand(state, {
              playerId: owner,
              tick: state.tick,
              type: "attack",
              entityIds: [unit.id],
              targetId: groundTarget.id,
            });
            expect(atkGround.ok, `ground attack parity on ${kind}`).toBe(
              gExpected,
            );
            if (!aExpected) {
              const snap = hashState(state);
              const atkAir = submitCommand(state, {
                playerId: owner,
                tick: state.tick,
                type: "attack",
                entityIds: [unit.id],
                targetId: airTarget.id,
              });
              expect(atkAir.ok, `air rejection parity on ${kind}`).toBe(false);
              expect(hashState(state)).toBe(snap);
            }
          }

          // 6. Producer queue & exact cancel refund parity
          if (
            owner === 0 &&
            producerKindOf(kind) === "headquarters" &&
            DEFINITIONS[kind].cost > 0
          ) {
            const prodState = prepareOpenArena(mode);
            const hq0 = headquarters(prodState, 0)!;
            const creditsBefore = prodState.players[0].credits;
            const prodRes = submitCommand(prodState, {
              playerId: 0,
              tick: prodState.tick,
              type: "produce",
              headquartersId: hq0.id,
              kind,
            });
            if (prodRes.ok) {
              step(prodState);
              expect(hq0.queue.length).toBe(1);
              const creditsAfterStart = prodState.players[0].credits;
              expect(creditsAfterStart).toBeLessThan(creditsBefore);
              const expectedRefund = productionRefund(hq0.queue[0]!);
              expect(
                submitCommand(prodState, {
                  playerId: 0,
                  tick: prodState.tick,
                  type: "cancel",
                  headquartersId: hq0.id,
                  productionId: hq0.queue[0]!.id,
                }).ok,
              ).toBe(true);
              step(prodState);
              expect(hq0.queue.length).toBe(0);
              expect(prodState.players[0].credits).toBe(
                creditsAfterStart + expectedRefund,
              );
            }
          }
        }
      }
    }
  });
});
