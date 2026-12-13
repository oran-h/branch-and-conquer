import { smokeBlocksPoint } from "../systems/smoke";
import { DEFINITIONS, GARRISON } from "@bac/content";
import {
  TILE,
  type CommandResult,
  type Entity,
  type GameCommand,
  type GameState,
  type Garrison,
  type PlayerId,
  type Point,
} from "@bac/shared";
import type { DamageObserver } from "../entities";
import { pointVisible } from "../systems/sight-memory";
import { setOrder } from "../orders";
import { effectiveAttackRange } from "../topography";
import { fireShot, inRange, isSetUp, nearestEnemy } from "../systems/combat";
import { weaponCooldown } from "../systems/combat-stim";
import { moveIntoArea } from "../systems/movement";
import { splashShot } from "../systems/splash";
import { seesTile } from "../systems/vision";
import { reconSees } from "../systems/recon";
import { reveal } from "../systems/camouflage";
import { damageGarrison, garrisonShotDamage } from "./damage";
import { garrisonDistance, garrisonOccupants, garrisonOf } from "./state";
import {
  deferCombatEffect,
  markCombatHeld,
  type CombatPhase,
} from "../systems/combat-queue";

export function canAttackGarrison(unit: Entity): boolean {
  const def = DEFINITIONS[unit.kind];
  // Strongpoint attacks damage the shell, even when infantry occupy it.
  return (
    unit.kind !== "attack-jeep" &&
    unit.kind !== "cryo-trooper" &&
    unit.kind !== "flame-trooper" &&
    !unit.tunnel &&
    unit.weapon !== undefined &&
    def.weapon !== undefined &&
    (def.targets ?? ["ground", "air"]).includes("ground")
  );
}

export function validateGarrisonAttack(
  state: GameState,
  owner: PlayerId,
  ids: unknown,
  id: unknown,
): CommandResult {
  const building = garrisonOf(state, id);
  if (
    !building ||
    building.health <= 0 ||
    !pointVisible(state, owner, building)
  )
    return { ok: false, reason: "Choose an explored, intact strongpoint." };
  if (building.owner === owner)
    return { ok: false, reason: "Your Sentinels occupy this strongpoint." };
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 200 ||
    new Set(ids).size !== ids.length ||
    ids.some(
      (id) =>
        !Number.isSafeInteger(id) ||
        !state.entities.some(
          (unit) =>
            unit.id === id &&
            unit.owner === owner &&
            unit.health > 0 &&
            DEFINITIONS[unit.kind].behavior === "combat" &&
            canAttackGarrison(unit),
        ),
    )
  )
    return { ok: false, reason: "Select your armed ground-attack units." };
  return { ok: true };
}

export function applyGarrisonAttack(
  state: GameState,
  command: Extract<GameCommand, { type: "attack-garrison" }>,
): void {
  if (
    !validateGarrisonAttack(
      state,
      command.playerId,
      command.entityIds,
      command.garrisonId,
    ).ok
  )
    return;
  for (const id of command.entityIds)
    setOrder(
      state.entities.find((unit) => unit.id === id)!,
      { type: "attack-garrison", garrisonId: command.garrisonId },
    );
}

/** Artillery uses live friendly sight, including occupied windows and recon. */
export function shellSpotted(
  state: Readonly<GameState>,
  owner: PlayerId,
  building: Garrison,
): boolean {
  const x = Math.floor(building.x / TILE),
    y = Math.floor(building.y / TILE);
  for (let dy = -GARRISON.halfTiles; dy <= GARRISON.halfTiles; dy++)
    for (let dx = -GARRISON.halfTiles; dx <= GARRISON.halfTiles; dx++) {
      const point = { x: (x + dx + 0.5) * TILE, y: (y + dy + 0.5) * TILE };
      if (
        reconSees(state, owner, point) ||
        [...state.entities, ...garrisonOccupants(state)].some(
          (unit) =>
            unit.owner === owner &&
            unit.health > 0 &&
            seesTile(unit, x + dx, y + dy),
        )
      )
        return true;
    }
  return false;
}

export function nearestEnemyGarrison(
  state: GameState,
  unit: Entity,
  range: number,
): Garrison | undefined {
  if (!canAttackGarrison(unit)) return undefined;
  return (state.garrisons ?? [])
    .filter(
      (building) =>
        building.owner !== null &&
        building.owner !== unit.owner &&
        building.health > 0 &&
        pointVisible(state, unit.owner, building) &&
        garrisonDistance(building, unit) <=
          effectiveAttackRange(state, unit, building, range) &&
        // Smoke (#630): never across a cloud's edge, judged at its centre.
        !smokeBlocksPoint(state, unit, building) &&
        (!DEFINITIONS[unit.kind].needsSpotter ||
          shellSpotted(state, unit.owner, building)),
    )
    .sort(
      (a, b) =>
        garrisonDistance(a, unit) - garrisonDistance(b, unit) || a.id - b.id,
    )[0];
}

/** Returns false only when no legal shell is present; normal orders can resume. */
export function attackGarrison(
  state: GameState,
  unit: Entity,
  building: Garrison,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): boolean {
  const def = DEFINITIONS[unit.kind];
  const weapon = def.weapon;
  const reload = unit.weapon;
  if (
    !weapon ||
    !reload ||
    building.health <= 0 ||
    building.owner === unit.owner ||
    !canAttackGarrison(unit) ||
    !pointVisible(state, unit.owner, building)
  )
    return false;
  const range = effectiveAttackRange(state, unit, building, weapon.range);
  if (garrisonDistance(building, unit) > range) {
    if (phase === "fire") return true;
    return (
      moveIntoArea(
        state,
        unit,
        `shell:${building.id}`,
        (point) => garrisonDistance(building, point) <= range,
        building,
      ) !== "unreachable"
    );
  }
  if (phase === "fire") markCombatHeld(state, unit.id);
  if (phase === "move") return true;
  unit.facing = Math.atan2(building.y - unit.y, building.x - unit.x);
  if (
    reload.nextAttack > state.tick ||
    !isSetUp(state, unit) ||
    // Across a smoke edge (#630) it keeps its order but holds fire,
    // spending neither a shot nor its reload.
    smokeBlocksPoint(state, unit, building) ||
    (def.needsSpotter && !shellSpotted(state, unit.owner, building))
  )
    return true;
  deferCombatEffect(state, () => {
    reveal(unit);
  });
  const splash = def.splash;
  if (splash?.primary === "included")
    splashShot(state, unit, building, splash, {}, observer);
  else {
    const dmg = garrisonShotDamage(state, unit, building);
    deferCombatEffect(state, () => {
      damageGarrison(state, building, dmg);
    });
  }
  if (splash?.primary === "excluded")
    splashShot(
      state,
      unit,
      building,
      splash,
      { garrisonId: building.id, layer: "ground" },
      observer,
    );
  reload.nextAttack = state.tick + weaponCooldown(state, unit);
  const ux = unit.x;
  const uy = unit.y;
  const bx = building.x;
  const by = building.y;
  deferCombatEffect(state, () => {
    state.events.push({
      tick: state.tick,
      type: "shot",
      entityId: unit.id,
      owner: unit.owner,
      from: { x: ux, y: uy },
      to: { x: bx, y: by },
    });
  });
  return true;
}

export function updateGarrisonAttack(
  state: GameState,
  unit: Entity,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): void {
  if (unit.order.type !== "attack-garrison") return;
  const building = garrisonOf(state, unit.order.garrisonId);
  if (!building || !attackGarrison(state, unit, building, observer, phase))
    if (phase !== "fire") setOrder(unit, { type: "idle" });
}

/** Fire from the closest window tile centre, without adding range or a weapon. */
function windowToward(building: Garrison, target: Point): Point {
  const dx = target.x - building.x,
    dy = target.y - building.y;
  const scale =
    (GARRISON.halfTiles * TILE) / Math.max(Math.abs(dx), Math.abs(dy), 1);
  return {
    x: building.x + Math.round(dx * Math.min(1, scale)),
    y: building.y + Math.round(dy * Math.min(1, scale)),
  };
}

export function fireGarrisons(
  state: GameState,
  observer?: DamageObserver,
): void {
  for (const building of state.garrisons ?? []) {
    if (building.health <= 0) continue;
    for (const unit of building.occupants) {
      unit.x = building.x;
      unit.y = building.y;
      const weapon = DEFINITIONS[unit.kind].weapon;
      const reload = unit.weapon;
      if (!weapon || !reload) continue;
      const target = nearestEnemy(
        state,
        unit,
        weapon.range + GARRISON.halfTiles * TILE * 2,
      );
      if (!target) continue;
      Object.assign(unit, windowToward(building, target));
      if (
        reload.nextAttack <= state.tick &&
        inRange(
          unit,
          target,
          effectiveAttackRange(state, unit, target, weapon.range),
        )
      ) {
        // A visible window shot must not reveal a hidden occupant's identity.
        fireShot(state, unit, target, observer, { maskIdentity: true });
      }
    }
  }
}
