import { describe, expect, it } from "vitest";
import {
  DEFENSE_RADIUS,
  HARVESTER_GUARD_RADIUS,
  SkirmishOpponent,
} from "@bac/computer-ai";
import {
  DEFINITIONS,
  DRONE_HEALTH,
  VEHICLE_KINDS,
  isInfantry,
  tileCenter,
} from "@bac/content";
import {
  TILE,
  type Entity,
  type EntityKind,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  canTarget,
  createGame,
  distance,
  hashState,
  headquarters,
  other,
  restore,
  revealVision,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  targetLayerRefusal,
} from "@bac/simulation";
import { advance } from "./index";
import { exploreAll } from "./explore";

function emptyField(): GameState {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

const idle = (entity: Entity): Entity => {
  entity.order = { type: "idle" };
  return entity;
};

const attack = (state: GameState, attacker: Entity, target: Entity) =>
  submitCommand(state, {
    type: "attack",
    playerId: attacker.owner,
    tick: state.tick,
    entityIds: [attacker.id],
    targetId: target.id,
  });

const move = (state: GameState, unit: Entity, tileX: number, tileY: number) =>
  submitCommand(state, {
    type: "move",
    playerId: unit.owner,
    tick: state.tick,
    entityIds: [unit.id],
    destination: tileCenter(tileX, tileY),
  });

describe("land/air targeting rebalance (#429)", () => {
  it("gives general ground units explicit ground-only targeting, keeps Turret dual-target, and makes Flak Truck air-only", () => {
    for (const kind of [
      "soldier",
      "shielded-sentinel",
      "tank",
      "medic",
    ] as const) {
      expect(DEFINITIONS[kind].targets, kind).toEqual(["ground"]);
    }
    expect(DEFINITIONS.turret.targets).toEqual(["ground", "air"]);
    expect(DEFINITIONS["flak-truck"].targets).toEqual(["air"]);
    expect(VEHICLE_KINDS.has("flak-truck")).toBe(true);
    expect(isInfantry("flak-truck")).toBe(false);
  });

  it.each([0, 1] as const)(
    "refuses air attack orders from ground-only units without mutating state or spending credits (owner %i)",
    (owner) => {
      const enemy = other(owner);
      for (const attackerKind of [
        "soldier",
        "shielded-sentinel",
        "tank",
        "medic",
      ] as const) {
        for (const airKind of ["aircraft", "anti-tank-drone"] as const) {
          const state = emptyField();
          const unit = idle(
            spawnEntity(state, attackerKind, owner, tileCenter(20, 16)),
          );
          const flyer = idle(
            spawnEntity(state, airKind, enemy, tileCenter(22, 16)),
          );
          // Silence the flyer so only the ground unit's firing is observed.
          if (flyer.weapon) flyer.weapon.nextAttack = 1_000_000;
          const creditsBefore = state.players[owner].credits;
          const hashBefore = hashState(state);

          const res = attack(state, unit, flyer);
          expect(res, `${attackerKind} vs ${airKind}`).toEqual({
            ok: false,
            reason: targetLayerRefusal([unit], flyer),
          });
          expect(res.ok ? "" : res.reason).toBe(
            "Selected units cannot attack air targets.",
          );
          expect(state.players[owner].credits).toBe(creditsBefore);
          expect(hashState(state)).toBe(hashBefore);

          // Auto-targeting also ignores air targets.
          advance(state, 60);
          expect(flyer.health, `${attackerKind} auto vs ${airKind}`).toBe(
            flyer.maxHealth,
          );
        }
      }
    },
  );

  it.each([0, 1] as const)(
    "lets Medics keep passively healing wounded allies while raided by Aircraft (owner %i)",
    (owner) => {
      const state = emptyField();
      const medic = idle(
        spawnEntity(state, "medic", owner, tileCenter(20, 16)),
      );
      const sentinel = idle(
        spawnEntity(state, "soldier", owner, tileCenter(21, 16)),
      );
      sentinel.health = 50;
      const raider = idle(
        spawnEntity(state, "aircraft", other(owner), tileCenter(22, 16)),
      );
      raider.weapon!.nextAttack = 1_000_000;
      advance(state, 30);
      expect(raider.health).toBe(raider.maxHealth);
      expect(sentinel.health).toBeGreaterThan(50);
      expect(medic.health).toBe(medic.maxHealth);
    },
  );

  it.each([0, 1] as const)(
    "enforces air-only targeting and HQ production parity for Flak Truck (owner %i)",
    (owner) => {
      const state = emptyField();
      const enemy = other(owner);
      const hq = headquarters(state, owner)!;
      state.players[owner].credits = DEFINITIONS["flak-truck"].cost;

      const produce = submitCommand(state, {
        type: "produce",
        playerId: owner,
        tick: state.tick,
        headquartersId: hq.id,
        kind: "flak-truck",
      });
      expect(produce.ok).toBe(true);
      advance(state, DEFINITIONS["flak-truck"].buildTicks + 2);
      const flak = state.entities.find(
        (e) => e.owner === owner && e.kind === "flak-truck",
      );
      expect(flak).toBeDefined();
      expect(state.players[owner].credits).toBe(0);

      // Refuses ground targets cleanly without mutating state.
      const groundTargets: EntityKind[] = ["soldier", "tank", "turret"];
      for (const targetKind of groundTargets) {
        const s = emptyField();
        const aa = idle(
          spawnEntity(s, "flak-truck", owner, tileCenter(20, 16)),
        );
        const ground = idle(
          spawnEntity(s, targetKind, enemy, tileCenter(23, 16)),
        );
        ground.weapon!.nextAttack = 1_000_000;
        const hashBefore = hashState(s);
        const res = attack(s, aa, ground);
        expect(res, `flak vs ${targetKind}`).toEqual({
          ok: false,
          reason: "Selected units can only attack air targets.",
        });
        expect(hashState(s)).toBe(hashBefore);
        advance(s, 40);
        expect(ground.health).toBe(ground.maxHealth);
      }
    },
  );

  it("keeps Turret AA stats unchanged while Flak Truck outranges and out-damages Turret against Aircraft", () => {
    const turret = DEFINITIONS.turret;
    const flak = DEFINITIONS["flak-truck"];
    expect(turret.weapon!.damage).toBe(12);
    expect(turret.weapon!.cooldown).toBe(10);
    expect(turret.weapon!.range).toBe(4000);
    expect(flak.weapon!.range).toBeGreaterThan(turret.weapon!.range);
    expect(flak.weapon!.damage / flak.weapon!.cooldown).toBeGreaterThan(
      turret.weapon!.damage / turret.weapon!.cooldown,
    );

    const timeToKill = (defenderKind: "turret" | "flak-truck") => {
      const state = emptyField();
      idle(spawnEntity(state, defenderKind, 0, tileCenter(20, 16)));
      const plane = idle(spawnEntity(state, "aircraft", 1, tileCenter(23, 16)));
      plane.weapon!.nextAttack = 1_000_000;
      for (let t = 0; t < 400; t++) {
        step(state);
        if (!state.entities.some((e) => e.id === plane.id)) return t;
      }
      return Infinity;
    };

    const turretTtk = timeToKill("turret");
    const flakTtk = timeToKill("flak-truck");
    expect(turretTtk).toBeLessThan(350);
    expect(flakTtk).toBeLessThan(turretTtk);
  });
});

describe("equal-budget raid, escort, disengage, and escort-removal trials (#429)", () => {
  it.each([0, 1] as const)(
    "unescorted ground loses to equal-budget Aircraft; Flak Truck escort repels the raid; removing the escort re-opens the raid (owner %i defending)",
    (defender) => {
      const raider = other(defender);

      // 1. Unescorted ground force (2 Tanks = 600 cr) vs. 1 Attack Helicopter (550 cr):
      // ground units cannot shoot back and lose completely.
      const unescorted = emptyField();
      idle(spawnEntity(unescorted, "tank", defender, tileCenter(20, 15)));
      idle(spawnEntity(unescorted, "tank", defender, tileCenter(20, 17)));
      const planes1 = [
        idle(spawnEntity(unescorted, "aircraft", raider, tileCenter(27, 16))),
      ];
      submitCommand(unescorted, {
        type: "attack-move",
        playerId: raider,
        tick: unescorted.tick,
        entityIds: planes1.map((p) => p.id),
        destination: tileCenter(20, 16),
      });
      advance(unescorted, 1400);
      expect(
        unescorted.entities.filter(
          (e) => e.owner === defender && e.kind === "tank",
        ),
      ).toHaveLength(0);
      expect(
        unescorted.entities.filter(
          (e) => e.owner === raider && e.kind === "aircraft",
        ),
      ).toHaveLength(1);

      // 2. Equal-budget escorted force (1 Tank + 2 Flak Trucks = 620 cr) vs.
      // 1 Attack Helicopter (550 cr) committing into the AA umbrella: the escort
      // shuts down the raid and the Tank survives.
      const escorted = emptyField();
      const escortedTank = idle(
        spawnEntity(escorted, "tank", defender, tileCenter(20, 16)),
      );
      idle(spawnEntity(escorted, "flak-truck", defender, tileCenter(20, 14)));
      idle(spawnEntity(escorted, "flak-truck", defender, tileCenter(20, 18)));
      const planes2 = [
        idle(spawnEntity(escorted, "aircraft", raider, tileCenter(28, 16))),
      ];
      submitCommand(escorted, {
        type: "attack-move",
        playerId: raider,
        tick: escorted.tick,
        entityIds: planes2.map((p) => p.id),
        destination: tileCenter(20, 16),
      });
      advance(escorted, 400);
      expect(escorted.entities.some((e) => e.id === escortedTank.id)).toBe(
        true,
      );
      expect(
        escorted.entities.filter(
          (e) => e.owner === raider && e.kind === "aircraft",
        ),
      ).toHaveLength(0);

      // 3. Disengage window: an Aircraft entering a single Flak Truck's AA
      // umbrella takes fire but can retreat alive if pulled back promptly.
      const skirmish = emptyField();
      idle(spawnEntity(skirmish, "flak-truck", defender, tileCenter(20, 16)));
      const scoutPlane = idle(
        spawnEntity(skirmish, "aircraft", raider, tileCenter(24, 16)),
      );
      advance(skirmish, 15);
      expect(scoutPlane.health).toBeLessThan(scoutPlane.maxHealth);
      expect(scoutPlane.health).toBeGreaterThan(0);
      expect(move(skirmish, scoutPlane, 32, 16).ok).toBe(true);
      advance(skirmish, 80);
      expect(skirmish.entities.some((e) => e.id === scoutPlane.id)).toBe(true);
      expect(scoutPlane.health).toBeGreaterThan(0);
      expect(scoutPlane.health).toBeLessThan(scoutPlane.maxHealth);

      // 4. Escort-removal loop: ground attackers (2 RPG Soldiers = 300 cr)
      // destroy the Flak Truck escort (160 cr), reopening the surviving Tank
      // to an uncontested Aircraft raid.
      const breach = emptyField();
      const exposedTank = idle(
        spawnEntity(breach, "tank", defender, tileCenter(18, 16)),
      );
      const escort = idle(
        spawnEntity(breach, "flak-truck", defender, tileCenter(21, 16)),
      );
      const rpgs = [15, 17].map((y) =>
        idle(spawnEntity(breach, "rpg-soldier", raider, tileCenter(24, y))),
      );
      for (const rpg of rpgs) expect(attack(breach, rpg, escort).ok).toBe(true);
      advance(breach, 120);
      expect(breach.entities.some((e) => e.id === escort.id)).toBe(false);
      // Now commit an Aircraft against the surviving Tank.
      const followUp = idle(
        spawnEntity(breach, "aircraft", raider, tileCenter(25, 16)),
      );
      expect(attack(breach, followUp, exposedTank).ok).toBe(true);
      advance(breach, 1200);
      expect(breach.entities.some((e) => e.id === exposedTank.id)).toBe(false);
      expect(breach.entities.some((e) => e.id === followUp.id)).toBe(true);
    },
  );
});

describe("drone participation rules (#429)", () => {
  it("Anti-Tank Drones cannot target Flak Trucks, while Flak Trucks shoot them down", () => {
    const state = emptyField();
    const drone = idle(
      spawnEntity(state, "anti-tank-drone", 0, tileCenter(20, 16)),
    );
    const flak = idle(spawnEntity(state, "flak-truck", 1, tileCenter(23, 16)));
    expect(canTarget(drone, flak)).toBe(false);
    expect(attack(state, drone, flak).ok).toBe(false);
    expect(canTarget(flak, drone)).toBe(true);
    advance(state, 80);
    expect(state.entities.some((e) => e.id === drone.id)).toBe(false);
    expect(flak.health).toBe(flak.maxHealth);
  });

  it("a single Flak Truck intercepts an incoming low-flying Strike Drone", () => {
    const state = emptyField();
    const hq0 = headquarters(state, 0)!;
    const targetTile = { x: 24, y: 24 };
    const tank = idle(
      spawnEntity(state, "tank", 1, tileCenter(targetTile.x, targetTile.y)),
    );
    // Position a Flak Truck near the target so the Strike Drone flies through its 5-tile AA screen.
    idle(
      spawnEntity(
        state,
        "flak-truck",
        1,
        tileCenter(targetTile.x - 2, targetTile.y + 1),
      ),
    );
    expect(
      submitCommand(state, {
        type: "launch-drone",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq0.id,
        tileX: targetTile.x,
        tileY: targetTile.y,
      }).ok,
    ).toBe(true);
    expect(DRONE_HEALTH).toBe(50);
    let intercepted = false;
    let downed = false;
    for (let i = 0; i < 200; i++) {
      step(state);
      if (state.events.some((e) => e.type === "intercept")) intercepted = true;
      if (state.events.some((e) => e.type === "drone-down")) {
        downed = true;
        break;
      }
    }
    expect(intercepted).toBe(true);
    expect(downed).toBe(true);
    expect(tank.health).toBe(tank.maxHealth);
  });
});

describe("SkirmishOpponent anti-air parity and fog-of-war fairness (#429)", () => {
  it.each(["normal", "hard"] as const)(
    "never builds Flak Trucks for an unseen enemy Aircraft hidden under fog of war (%s)",
    (difficulty) => {
      const state = createGame(2026, "verdant-divide", "skirmish", difficulty);
      const ai = new SkirmishOpponent();
      const blueHq = headquarters(state, 0)!;
      // Spawn two Blue Aircraft parked safely inside Blue's base (unexplored by Red).
      idle(
        spawnEntity(state, "aircraft", 0, {
          x: blueHq.x + 2 * TILE,
          y: blueHq.y,
        }),
      );
      idle(
        spawnEntity(state, "aircraft", 0, {
          x: blueHq.x + 2 * TILE,
          y: blueHq.y - TILE,
        }),
      );
      state.players[1].credits = 2000;
      const producedKinds: string[] = [];
      for (let i = 0; i < 60; i++) {
        for (const cmd of ai.commands(state, 1)) {
          expect(submitCommand(state, cmd).ok, cmd.type).toBe(true);
          if (cmd.type === "produce") producedKinds.push(cmd.kind);
        }
        step(state);
      }
      expect(producedKinds).not.toContain("flak-truck");
    },
  );

  it.each(["normal", "hard"] as const)(
    "produces Flak Trucks and intercepts observed enemy Aircraft legally (%s)",
    (difficulty) => {
      const state = createGame(2026, "verdant-divide", "skirmish", difficulty);
      const ai = new SkirmishOpponent();
      const redHq = headquarters(state, 1)!;
      state.players[1].credits = 1000;
      // Blue sends an Aircraft right over Red's base (legitimately visible to Red).
      const raider = idle(
        spawnEntity(state, "aircraft", 0, {
          x: redHq.x - 4 * TILE,
          y: redHq.y,
        }),
      );
      revealVision(state);
      expect(attack(state, raider, redHq).ok).toBe(true);

      let queuedFlak = false;
      for (let i = 0; i < 700 && state.outcome === "playing"; i++) {
        for (const cmd of ai.commands(state, 1)) {
          const res = submitCommand(state, cmd);
          expect(
            res.ok,
            `${difficulty} ${cmd.type}: ${res.ok ? "" : res.reason}`,
          ).toBe(true);
          if (cmd.type === "produce" && cmd.kind === "flak-truck")
            queuedFlak = true;
        }
        step(state);
      }
      expect(queuedFlak).toBe(true);
      expect(state.entities.some((e) => e.id === raider.id)).toBe(false);
    },
  );

  it("Hard AI never issues illegal ground attack orders when Flak Trucks join a Harvester raid", () => {
    const state = exploreAll(
      createGame(2026, "verdant-divide", "skirmish", "hard"),
    );
    const ai = new SkirmishOpponent();
    const redHq = headquarters(state, 1)!;
    const blueHq = headquarters(state, 0)!;
    // Give Blue two unguarded Harvesters so Hard triggers its surgical raid path.
    idle(
      spawnEntity(state, "harvester", 0, {
        x: blueHq.x + 6 * TILE,
        y: blueHq.y,
      }),
    );
    // Give Red a mixed home force including Flak Trucks.
    for (let i = 0; i < 4; i++)
      idle(
        spawnEntity(state, "soldier", 1, {
          x: redHq.x - 3 * TILE,
          y: redHq.y + (i - 1) * TILE,
        }),
      );
    for (let i = 0; i < 2; i++)
      idle(
        spawnEntity(state, "flak-truck", 1, {
          x: redHq.x - 4 * TILE,
          y: redHq.y + i * TILE,
        }),
      );
    for (let i = 0; i < 120; i++) {
      for (const cmd of ai.commands(state, 1)) {
        const res = submitCommand(state, cmd);
        expect(res.ok, `${cmd.type}: ${res.ok ? "" : res.reason}`).toBe(true);
      }
      step(state);
    }
  });
});

describe("Flak Truck determinism and snapshot continuation (#429)", () => {
  it("continues identically across serialize/restore while training and fighting Aircraft", () => {
    const setup = () => {
      const state = emptyField();
      const hq0 = headquarters(state, 0)!;
      state.players[0].credits = DEFINITIONS["flak-truck"].cost;
      expect(
        submitCommand(state, {
          type: "produce",
          playerId: 0,
          tick: state.tick,
          headquartersId: hq0.id,
          kind: "flak-truck",
        }).ok,
      ).toBe(true);
      idle(spawnEntity(state, "flak-truck", 0, tileCenter(20, 16)));
      const plane = idle(spawnEntity(state, "aircraft", 1, tileCenter(24, 16)));
      expect(attack(state, plane, hq0).ok).toBe(true);
      return state;
    };

    const continuous = setup();
    advance(continuous, 200);

    const split = setup();
    advance(split, 50);
    const restored = restore(serialize(split));
    advance(restored, 150);

    expect(hashState(restored)).toBe(hashState(continuous));
  });

  it.each([0, 1] as const)(
    "Normal AI air guard for owner %i stays near HQ when a raiding helicopter retreats across explored terrain",
    (owner: PlayerId) => {
      const state = exploreAll(
        createGame(2026, "verdant-divide", "skirmish", "normal"),
      );
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const hq = headquarters(state, owner)!;
      const enemyOwner = other(owner);
      const dir = owner === 0 ? 1 : -1;

      const flak = idle(
        spawnEntity(state, "flak-truck", owner, {
          x: hq.x + dir * 4 * TILE,
          y: hq.y,
        }),
      );
      const raider = idle(
        spawnEntity(state, "aircraft", enemyOwner, {
          x: hq.x + dir * 6 * TILE,
          y: hq.y,
        }),
      );

      const ai = new SkirmishOpponent();
      // Tick 0: Normal AI scrambles the Flak Truck against the HQ air threat.
      const initial = ai.commands(state, owner);
      for (const command of initial) {
        expect(submitCommand(state, command)).toEqual({ ok: true });
      }
      expect(
        initial.some(
          (c) => c.type === "attack" && c.entityIds.includes(flak.id),
        ),
      ).toBe(false);
      step(state);

      // Helicopter retreats 26 tiles away across already-explored terrain.
      expect(
        submitCommand(state, {
          type: "move",
          playerId: enemyOwner,
          tick: state.tick,
          entityIds: [raider.id],
          destination: { x: hq.x + dir * 26 * TILE, y: hq.y },
        }),
      ).toEqual({ ok: true });

      for (let t = 0; t < 260; t++) {
        for (const command of ai.commands(state, owner)) {
          expect(submitCommand(state, command)).toEqual({ ok: true });
        }
        step(state);
      }

      expect(flak.order.type).not.toBe("attack");
      expect(distance(flak, hq)).toBeLessThanOrEqual(
        DEFENSE_RADIUS + 1.5 * TILE,
      );
    },
  );

  it.each([0, 1] as const)(
    "Normal AI air guard for owner %i stays with a threatened Harvester when a raiding helicopter retreats",
    (owner: PlayerId) => {
      const state = exploreAll(
        createGame(2026, "verdant-divide", "skirmish", "normal"),
      );
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const hq = headquarters(state, owner)!;
      const enemyOwner = other(owner);
      const dir = owner === 0 ? 1 : -1;

      // Place Harvester outside HQ DEFENSE_RADIUS so the Harvester guard radius is exercised.
      const harvester = idle(
        spawnEntity(state, "harvester", owner, {
          x: hq.x + dir * 10 * TILE,
          y: hq.y,
        }),
      );
      const flak = idle(
        spawnEntity(state, "flak-truck", owner, {
          x: harvester.x - dir * 2 * TILE,
          y: harvester.y,
        }),
      );
      const raider = idle(
        spawnEntity(state, "aircraft", enemyOwner, {
          x: harvester.x + dir * 5 * TILE,
          y: harvester.y,
        }),
      );

      const ai = new SkirmishOpponent();
      const initial = ai.commands(state, owner);
      for (const command of initial) {
        expect(submitCommand(state, command)).toEqual({ ok: true });
      }
      expect(
        initial.some(
          (c) =>
            c.type === "escort" &&
            c.targetId === harvester.id &&
            c.entityIds.includes(flak.id),
        ),
      ).toBe(true);
      step(state);

      // Helicopter retreats well beyond Harvester guard radius.
      expect(
        submitCommand(state, {
          type: "move",
          playerId: enemyOwner,
          tick: state.tick,
          entityIds: [raider.id],
          destination: { x: hq.x + dir * 32 * TILE, y: hq.y },
        }),
      ).toEqual({ ok: true });

      for (let t = 0; t < 200; t++) {
        for (const command of ai.commands(state, owner)) {
          expect(submitCommand(state, command)).toEqual({ ok: true });
        }
        step(state);
      }

      expect(flak.order.type).not.toBe("attack");
      expect(distance(flak, harvester)).toBeLessThanOrEqual(
        HARVESTER_GUARD_RADIUS,
      );
    },
  );

  it.each([0, 1] as const)(
    "Normal AI does not overwrite an air-defense Flak Truck order with a supply-crate dispatch for owner %i",
    (owner: PlayerId) => {
      const state = exploreAll(
        createGame(2026, "verdant-divide", "skirmish", "normal"),
      );
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      // Advance to the naturally announced first supply crate (tick 320).
      advance(state, 320);
      expect(state.supplyDrop).toBeDefined();

      const hq = headquarters(state, owner)!;
      const enemyOwner = other(owner);
      const dir = owner === 0 ? 1 : -1;
      const crateSite = tileCenter(
        state.supplyDrop!.tileX,
        state.supplyDrop!.tileY,
      );

      const flak = idle(
        spawnEntity(state, "flak-truck", owner, {
          x: hq.x + dir * 4 * TILE,
          y: hq.y,
        }),
      );
      // Place raiding helicopter on the side of HQ opposite the crate.
      idle(
        spawnEntity(state, "aircraft", enemyOwner, {
          x: hq.x - dir * 5 * TILE,
          y: hq.y,
        }),
      );

      const ai = new SkirmishOpponent();
      const commands = ai.commands(state, owner);
      for (const command of commands) {
        expect(submitCommand(state, command)).toEqual({ ok: true });
      }
      step(state);

      // Flak Truck must NOT have been sent to the supply crate.
      const crateOrder = commands.find(
        (c) =>
          c.type === "attack-move" &&
          c.entityIds.includes(flak.id) &&
          distance(c.destination, crateSite) <= TILE,
      );
      expect(crateOrder).toBeUndefined();
      expect(flak.order.type).toBe("attack-move");
      if (flak.order.type === "attack-move") {
        expect(distance(flak.order.destination, hq)).toBeLessThanOrEqual(
          DEFENSE_RADIUS,
        );
        expect(distance(flak.order.destination, crateSite)).toBeGreaterThan(
          2 * TILE,
        );
      }
    },
  );
});
