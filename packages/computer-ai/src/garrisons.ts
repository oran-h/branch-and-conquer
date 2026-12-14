import { GARRISON } from "@bac/content";
import {
  TILE,
  type GameCommand,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import { distance, validateCommand } from "@bac/simulation";

/** One nearby strongpoint, up to three Sentinels, and evacuation before collapse. */
export function withGarrisonPlan(
  state: GameState,
  owner: PlayerId,
  commands: GameCommand[],
  objectiveIds: ReadonlySet<number> = new Set(),
): GameCommand[] {
  // Strongpoints exist only on the Skirmish battlefield, Sandbox included.
  if ((state.mode && state.mode !== "sandbox") || !state.garrisons?.length)
    return commands;
  const plan: GameCommand[] = [];
  const reserved = new Set(
    state.entities
      .filter(
        (unit) => unit.owner === owner && unit.order.type === "enter-garrison",
      )
      .map((unit) => unit.id),
  );
  const own = state.garrisons.find(
    (building) => building.owner === owner && building.health > 0,
  );
  if (own && own.health <= GARRISON.health / 3)
    plan.push({
      type: "exit-garrison",
      playerId: owner,
      tick: state.tick,
      garrisonId: own.id,
    });
  if (!own && reserved.size === 0 && state.tick >= 1200) {
    const soldiers = state.entities.filter(
      (unit) =>
        unit.owner === owner &&
        unit.kind === "soldier" &&
        unit.health > 0 &&
        !objectiveIds.has(unit.id) &&
        !unit.tunnel &&
        (unit.order.type === "idle" || unit.order.type === "attack-move"),
    );
    // Leave at least three surface fighters for the ordinary attack/defense plan.
    if (soldiers.length >= 6) {
      const sites = state.garrisons
        .filter(
          (building) =>
            building.owner === null && building.health > GARRISON.health / 2,
        )
        .sort(
          (a, b) =>
            Math.min(...soldiers.map((unit) => distance(unit, a))) -
              Math.min(...soldiers.map((unit) => distance(unit, b))) ||
            a.id - b.id,
        );
      const site = sites[0];
      const nearby = site
        ? soldiers
            .filter((unit) => distance(unit, site) <= 10 * TILE)
            .sort(
              (a, b) => distance(a, site) - distance(b, site) || a.id - b.id,
            )
            .slice(0, GARRISON.capacity)
        : [];
      if (site && nearby.length) {
        plan.push({
          type: "enter-garrison",
          playerId: owner,
          tick: state.tick,
          entityIds: nearby.map((unit) => unit.id),
          garrisonId: site.id,
        });
        for (const unit of nearby) reserved.add(unit.id);
      }
    }
  }
  const enemy = state.garrisons.find(
    (building) =>
      building.owner !== null &&
      building.owner !== owner &&
      building.health > 0,
  );
  if (enemy) {
    const tanks = state.entities
      .filter(
        (unit) =>
          unit.owner === owner &&
          unit.kind === "tank" &&
          !objectiveIds.has(unit.id) &&
          !unit.tunnel &&
          unit.health > 0 &&
          distance(unit, enemy) < 8 * TILE,
      )
      .sort((a, b) => distance(a, enemy) - distance(b, enemy) || a.id - b.id)
      .slice(0, 2);
    if (tanks.length) {
      plan.push({
        type: "attack-garrison",
        playerId: owner,
        tick: state.tick,
        entityIds: tanks.map((unit) => unit.id),
        garrisonId: enemy.id,
      });
      for (const unit of tanks) reserved.add(unit.id);
    }
  }
  return [
    ...commands.flatMap<GameCommand>((command) => {
      if (!("entityIds" in command)) return [command];
      const entityIds = command.entityIds.filter((id) => !reserved.has(id));
      return entityIds.length ? [{ ...command, entityIds }] : [];
    }),
    ...plan.filter((command) => validateCommand(state, command).ok),
  ];
}
