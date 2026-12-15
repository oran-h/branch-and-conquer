import { describe, expect, it, test } from "vitest";
import {
  DEFINITIONS,
  REPAIR_TICKS,
  SMOKE_SCREEN_COOLDOWN_TICKS,
  isHarvester,
  tileCenter,
} from "../../packages/content/src/index";
import { TICKS_PER_SECOND } from "../../packages/shared/src/index";
import { createGame, spawnEntity } from "../../packages/simulation/src/index";
import { resolveRepairs } from "../../packages/simulation/src/buildings/repair";
import { exploreAll } from "../../packages/testing/src/explore";
import { pinLabel } from "../../apps/web/src/rendering/pins";
import { almanacEntry } from "../../apps/web/src/ui/almanac-data";
import {
  armorText,
  weaponEffect,
  weaponNote,
} from "../../apps/web/src/ui/damage-class-text";
import { crippledNote, describeOrder } from "../../apps/web/src/ui/labels";
import { smokeStatus } from "../../apps/web/src/ui/smoke-status";

describe("unit, building, and status labels", () => {
  test("the selection panel names each side's armor for a Tank only (#633)", () => {
    expect(armorText(DEFINITIONS.tank)).toBe(
      "Heavy armor (front 75% · sides 100% · rear 150%)",
    );
    expect(armorText(DEFINITIONS.soldier)).toBe("Light armor");
  });

  it("lists only the armor classes a weapon does not hit for full damage (#146)", () => {
    expect(weaponEffect("rifle")).toBe("50% vs heavy");
    expect(weaponEffect("cannon")).toBe("125% vs heavy");
  });

  it("describes the Grenadier's grenades as explosives (#393)", () => {
    expect(weaponEffect("explosive")).toBe("50% vs heavy");
    expect(weaponNote("explosive")).toBe(
      "Damage per shot is before armor: explosives deal 50% against heavy armor.",
    );
    expect(almanacEntry("grenadier").details).toContainEqual({
      label: "Weapon",
      value: "Explosive",
    });
  });

  it.each(["tank", "harvester", "heavy-harvester"] as const)(
    "labels the headline cost of %s (#278)",
    (kind) => {
      const { headline } = almanacEntry(kind);
      const label = isHarvester(kind) ? "Base cost" : "Cost";
      const other = isHarvester(kind) ? "Cost" : "Base cost";
      expect(headline).toContainEqual({
        label,
        value: `◆ ${DEFINITIONS[kind].cost}`,
      });
      expect(headline.map((stat) => stat.label)).not.toContain(other);
    },
  );

  test("an Observation Tower says how far it reveals once built (#351)", () => {
    const state = createGame();
    const tower = spawnEntity(state, "observation-tower", 0, {
      x: 15500,
      y: 30500,
    });
    expect(describeOrder(tower, state)).toBe(
      "Watching · reveals 14 tiles around it",
    );
    tower.construction = 100;
    expect(describeOrder(tower, state)).toMatch(/^Under construction · /);
  });

  test("an Engineer under a capture order says what it is waiting for (#142)", () => {
    const state = createGame();
    const engineer = spawnEntity(state, "engineer", 0, tileCenter(20, 20));
    engineer.order = { type: "capture", buildingId: 1 };
    expect(describeOrder(engineer, state)).toBe(
      "Capturing · takes the building once it is below half health",
    );
  });

  test("the selection panel explains a crippled vehicle's slowdown (#829)", () => {
    const state = createGame();
    const tank = spawnEntity(state, "tank", 0, tileCenter(20, 20));
    tank.health = Math.floor(tank.maxHealth * 0.2);
    expect(crippledNote(tank)).toBe(" · Crippled (90% speed until repaired)");
    tank.health = tank.maxHealth;
    expect(crippledNote(tank)).toBe("");
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(22, 20));
    harvester.health = 1;
    expect(crippledNote(harvester)).toBe("");
  });

  test("the Smoke Screen tile shows its recharge time, then Cover (#630)", () => {
    const state = createGame();
    expect(smokeStatus(state, 0)).toBe("Cover");
    state.smokeScreens.push({ owner: 0, tileX: 10, tileY: 10, startTick: 0 });
    expect(smokeStatus(state, 0)).toBe("0:45");
    expect(smokeStatus(state, 1)).toBe("Cover");
    state.tick = SMOKE_SCREEN_COOLDOWN_TICKS - TICKS_PER_SECOND;
    expect(smokeStatus(state, 0)).toBe("0:01");
    state.tick = SMOKE_SCREEN_COOLDOWN_TICKS;
    expect(smokeStatus(state, 0)).toBe("Cover");
  });

  test("a pinned unit says so with whole seconds left, then returns to its order (#423)", () => {
    const state = createGame();
    const soldier = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!;
    const ordinary = describeOrder(soldier, state);
    soldier.pinnedUntil = state.tick + 41;
    expect(describeOrder(soldier, state)).toBe(
      "Pinned by an Attack Dog · 3s · cannot move, still fires",
    );
    soldier.pinnedUntil = state.tick;
    expect(describeOrder(soldier, state)).toBe(ordinary);
    expect([60, 41, 20, 1].map(pinLabel)).toEqual([
      "PINNED 3s",
      "PINNED 3s",
      "PINNED 1s",
      "PINNED 1s",
    ]);
  });

  it("says why an Artillery with an attack order is holding fire", () => {
    const state = exploreAll(createGame());
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const gun = spawnEntity(state, "artillery", 0, tileCenter(8, 13));
    const tank = spawnEntity(state, "tank", 1, tileCenter(25, 13));
    gun.order = { type: "attack", targetId: tank.id };
    expect(describeOrder(gun, state)).toBe("Holding fire · needs a spotter");
    spawnEntity(state, "soldier", 0, tileCenter(21, 13));
    expect(describeOrder(gun, state)).toBe("Engaging enemy");
    expect(describeOrder(gun)).toBe("Engaging enemy");
  });

  test("a Crystal Extractor says how many crystals are left, or that its field is empty (#350)", () => {
    const state = createGame();
    const field = state.map.deposits.find((d) => !d.salvage)!;
    const extractor = spawnEntity(state, "crystal-extractor", 0, {
      x: field.x + 1000,
      y: field.y,
    });
    extractor.extractsDepositId = field.id;
    field.amount = 1240;
    expect(describeOrder(extractor, state)).toBe(
      "Extracting · 1,240 crystals left",
    );
    state.explored[0]!.fill(1);
    const tile =
      Math.floor(field.y / 1000) * state.map.width + Math.floor(field.x / 1000);
    const holder = state.territory!.owner[tile];
    state.territory!.owner[tile] = 1;
    expect(describeOrder(extractor, state)).toBe(
      "Paused · its crystal field is in enemy territory",
    );
    state.territory!.owner[tile] = holder!;
    field.amount = 0;
    expect(describeOrder(extractor, state)).toBe(
      "Depleted · its crystal field is empty",
    );
    extractor.construction = 150;
    expect(describeOrder(extractor, state)).toMatch(/^Under construction · /);
  });

  test("shows remaining repair time through damage and returns to the normal status on completion", () => {
    const state = createGame();
    const turret = spawnEntity(state, "turret", 0, {
      x: 15500,
      y: 30500,
    });
    const normalStatus = "Guarding · fires at enemies in range";

    expect(describeOrder(turret, state)).toBe(normalStatus);
    turret.health = turret.maxHealth - 100;
    turret.repair = { remaining: REPAIR_TICKS, amount: 100 };
    expect(describeOrder(turret, state)).toBe("Repairing · 10s remaining");

    for (let tick = 0; tick < TICKS_PER_SECOND; tick++) resolveRepairs(state);
    expect(describeOrder(turret, state)).toBe("Repairing · 9s remaining");

    turret.health -= 100;
    expect(describeOrder(turret, state)).toBe("Repairing · 9s remaining");

    turret.repair.remaining = 1;
    expect(describeOrder(turret, state)).toBe("Repairing · 1s remaining");
    resolveRepairs(state);

    expect(turret.repair).toBeNull();
    expect(turret.health).toBeLessThan(turret.maxHealth);
    expect(describeOrder(turret, state)).toBe(normalStatus);
  });
});
