import {
  TILE,
  type GameCommand,
  type GameState,
  type OpponentStrategy,
  type PlayerId,
} from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import {
  distance,
  headquarters,
  observe,
  other,
  validateCommand,
} from "@bac/simulation";
import { portSite, shipOrders } from "./navy";

/** A coastal economy and replenishing fleet, using only observed information. */
export class NavalOpponent implements OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId = 1): GameCommand[] {
    const hard = state.difficulty === "hard";
    if (
      state.mode !== "naval" ||
      state.outcome !== "playing" ||
      state.tick % (hard ? 10 : 20) !== 0
    )
      return [];
    const seen = observe(state, playerId);
    const hq = headquarters(seen, playerId);
    if (!hq) return [];
    const base = { playerId, tick: state.tick };
    const units = seen.entities.filter(
      (entity) => entity.owner === playerId && entity.health > 0,
    );
    const harvesters = units.filter((entity) => entity.kind === "harvester");
    const ships = units.filter((entity) => entity.kind === "gunboat");
    const port = units.find((entity) => entity.kind === "port");
    const result: GameCommand[] = [];
    const add = (command: GameCommand) => {
      if (validateCommand(seen, command).ok) result.push(command);
    };
    for (const harvester of harvesters.filter(
      (entity) => entity.order.type === "idle",
    )) {
      // Both sources belong to this connected home island. Exhausted foreign
      // sources are deliberately excluded instead of issuing impossible walks.
      const deposit = seen.map.deposits
        .filter(
          (source) => source.amount > 0 && distance(source, hq) < 15 * TILE,
        )
        .sort(
          (a, b) =>
            distance(a, harvester) - distance(b, harvester) || a.id - b.id,
        )[0];
      if (deposit)
        add({
          ...base,
          type: "harvest",
          entityIds: [harvester.id],
          depositId: deposit.id,
        });
    }
    const enemy = headquarters(seen, other(playerId)) ?? {
      x: seen.map.width * TILE - hq.x,
      y: seen.map.height * TILE - hq.y,
    };
    const waiting = ships.filter(
      (ship) => ship.order.type === "idle" && distance(ship, hq) < 12 * TILE,
    );
    const sailing = ships.filter((ship) => !waiting.includes(ship));
    const homeThreat = seen.entities.some(
      (entity) =>
        entity.owner !== playerId &&
        entity.kind === "gunboat" &&
        distance(entity, hq) < 12 * TILE,
    );
    const finalSortie =
      port?.queue.length === 0 &&
      seen.players[playerId].credits < DEFINITIONS.gunboat.cost &&
      !seen.map.deposits.some(
        (source) => source.amount > 0 && distance(source, hq) < 15 * TILE,
      );
    const fleet =
      waiting.length >= (hard ? 4 : 3) || homeThreat || finalSortie
        ? ships
        : sailing;
    if (fleet.length && state.tick % 100 === 0)
      for (const command of shipOrders(seen, playerId, fleet, enemy))
        add(command);
    // One purchase per decision keeps credit reservation shared with ordinary
    // command validation, including human commands queued on the same tick.
    const credits = seen.players[playerId].credits;
    const queuedHarvesters = hq.queue.filter(
      (job) => job.kind === "harvester",
    ).length;
    if (harvesters.length + queuedHarvesters < (hard ? 3 : 2)) {
      add({
        ...base,
        type: "produce",
        headquartersId: hq.id,
        kind: "harvester",
      });
    } else if (!port) {
      const site = portSite(seen, playerId, hq, 48);
      if (site) add({ ...base, type: "build", buildingKind: "port", ...site });
    } else if (
      port.construction === 0 &&
      port.queue.length === 0 &&
      ships.length < (hard ? 8 : 6) &&
      credits >= DEFINITIONS.gunboat.cost
    ) {
      add({
        ...base,
        type: "produce",
        headquartersId: port.id,
        kind: "gunboat",
      });
    }
    return result;
  }
}
