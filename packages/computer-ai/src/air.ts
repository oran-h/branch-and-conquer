import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { canTarget, distance, isAirborne, other } from "@bac/simulation";

/**
 * How the computer opponent builds and flies Attack Helicopters (#328 phase
 * 2). Like the rest of the opponent it decides only from what it observes and
 * acts only through ordinary commands.
 */

/** Fighters it needs before it builds a helicopter on its own initiative. */
const FIRST_HELICOPTER_FIGHTERS = 6;
/**
 * No helicopter of its own before this tick (3 minutes), so an early raid
 * cannot wreck an economy that cannot yet afford a Tank. Seeing the player's
 * flyers lifts the wait.
 */
export const FIRST_HELICOPTER_TICK = 3600;
/** Then about one fighter in this many is a helicopter. */
const HELICOPTER_SHARE = 6;
/** Raids are planned this often, so orders are not reissued every check. */
const RAID_INTERVAL = 100;

/** The enemy flyers it has seen. */
export function enemyFlyers(enemies: readonly Entity[]): Entity[] {
  return enemies.filter((enemy) => isAirborne(enemy));
}

/**
 * How many helicopters it wants. Once its army is large enough, about one
 * fighter in six; and as soon as it sees enemy flyers, at least as many
 * helicopters as it sees (up to a third of its fighters), so the player's air
 * power is answered in the air.
 */
export function desiredHelicopterCount(
  fighters: number,
  observedEnemies: readonly Entity[],
  tick: number,
): number {
  const standard =
    fighters >= FIRST_HELICOPTER_FIGHTERS && tick >= FIRST_HELICOPTER_TICK
      ? Math.floor(fighters / HELICOPTER_SHARE)
      : 0;
  const flyers = enemyFlyers(observedEnemies).length;
  if (flyers === 0 || fighters < 3) return standard;
  return Math.max(standard, Math.min(flyers, Math.ceil(fighters / 3)));
}

/**
 * The enemy flyers that can shoot a helicopter (other helicopters): what its
 * helicopters hunt first. A flyer that cannot hit the air, such as the
 * Anti-Tank Drone, is no threat to them and is left to the raid or assault.
 */
export function enemyAirThreats(
  seen: Readonly<GameState>,
  playerId: PlayerId,
): Entity[] {
  return seen.entities.filter(
    (e) =>
      e.owner === other(playerId) &&
      e.health > 0 &&
      isAirborne(e) &&
      canTarget(e, { kind: "aircraft" }),
  );
}

/**
 * The enemy defenders that cover `target` against a raid: units and finished
 * buildings it has seen that can shoot a helicopter and would reach one
 * firing at `target`. A helicopter fires from its own range, so a defender
 * covers the target when it stands within (its range + a helicopter's body +
 * a tile of slack - the helicopter's range) of it: a Flak Truck next to a
 * Harvester does, one five tiles away does not.
 */
export function coverOf(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  target: Entity,
): number {
  const heli = DEFINITIONS.aircraft;
  return seen.entities.filter((e) => {
    const weapon = DEFINITIONS[e.kind].weapon;
    if (
      e.owner !== other(playerId) ||
      e.health <= 0 ||
      e.construction > 0 ||
      e.id === target.id ||
      !canTarget(e, { kind: "aircraft" }) ||
      !weapon
    )
      return false;
    const reach = weapon.range + heli.radius + TILE - heli.weapon!.range;
    return reach > 0 && distance(e, target) <= reach;
  }).length;
}

/**
 * The target a group of `count` helicopters led by `lead` should attack: the
 * least covered of `targets`, nearest first among equals, and only if the
 * group outnumbers its cover, so it does not fly into certain loss.
 */
export function pickTarget(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  targets: readonly Entity[],
  lead: Entity,
  count: number,
): Entity | undefined {
  return targets
    .map((target) => ({ target, cover: coverOf(seen, playerId, target) }))
    .filter(({ cover }) => cover < count)
    .sort(
      (a, b) =>
        a.cover - b.cover ||
        distance(a.target, lead) - distance(b.target, lead) ||
        a.target.id - b.target.id,
    )[0]?.target;
}

/**
 * Orders for its idle helicopters, and the ones that are busy (attacking
 * something), which the next assault leaves alone so it does not overwrite
 * them. A damaged helicopter keeps fighting like any other unit. Every
 * `RAID_INTERVAL` ticks its idle helicopters are sent together (see
 * `pickTarget`: the least covered target they outnumber):
 * - to hunt an enemy helicopter it can see, first;
 * - otherwise, while its base is not threatened, to raid an enemy Harvester
 *   it can see.
 * With no such target they wait and join the next assault. In a fight a
 * helicopter also turns on any enemy helicopter within its sight by itself
 * (`prioritizesAirThreats`, a simulation rule for both sides).
 */
export function helicopterCommands(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  helicopters: readonly Entity[],
  threatened: boolean,
  tick: number,
): { commands: GameCommand[]; busy: Entity[] } {
  const busy = helicopters.filter((h) => h.order.type === "attack");
  const idle = helicopters.filter((h) => h.order.type === "idle");
  if (tick % RAID_INTERVAL !== 0 || idle.length === 0)
    return { commands: [], busy };
  const lead = idle[0]!;
  const pick = (targets: readonly Entity[]) =>
    pickTarget(seen, playerId, targets, lead, idle.length);
  const target =
    pick(enemyAirThreats(seen, playerId)) ??
    (threatened
      ? undefined
      : pick(
          seen.entities.filter(
            // Any gatherer (the Harvester and the Heavy Harvester), by its
            // behavior rather than a kind list.
            (e) =>
              e.owner === other(playerId) &&
              DEFINITIONS[e.kind].behavior === "harvest",
          ),
        ));
  if (!target) return { commands: [], busy };
  return {
    commands: [
      {
        playerId,
        tick,
        type: "attack",
        entityIds: idle.map((h) => h.id),
        targetId: target.id,
      },
    ],
    busy: [...busy, ...idle],
  };
}
