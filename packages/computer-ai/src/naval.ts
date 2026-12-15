import {
  TILE,
  type GameCommand,
  type GameState,
  type OpponentStrategy,
  type PlayerId,
} from "@bac/shared";
import { DEFINITIONS, domainOf } from "@bac/content";
import { navalRecruit } from "./naval-roster";
import {
  distance,
  headquarters,
  observe,
  other,
  validateCommand,
} from "@bac/simulation";
import { portSite, shipOrders } from "./navy";
import { planNavalLandings } from "./naval-landings";

/** A coastal economy and replenishing fleet, using only observed information. */
export class NavalOpponent implements OpponentStrategy {
  commands(state: Readonly<GameState>, playerId: PlayerId = 1): GameCommand[] {
    const easy = state.difficulty === "easy";
    const hard = state.difficulty === "hard";
    if (
      state.mode !== "naval" ||
      state.outcome !== "playing" ||
      state.tick % (hard ? 10 : easy ? 40 : 20) !== 0
    )
      return [];
    const seen = observe(state, playerId);
    const hq = headquarters(seen, playerId);
    if (!hq) return [];
    const base = { playerId, tick: state.tick };
    const units = seen.entities.filter(
      (entity) => entity.owner === playerId && entity.health > 0,
    );
    const harvesters = units.filter(
      (entity) =>
        entity.kind === "harvester" && distance(entity, hq) < 15 * TILE,
    );
    const ships = units.filter((entity) => domainOf(entity.kind) === "water");
    const port = units.find(
      (entity) => entity.kind === "port" && distance(entity, hq) < 15 * TILE,
    );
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
    const landing = planNavalLandings(seen, playerId, units, enemy);
    for (const command of landing.commands) add(command);
    const fleetShips = ships.filter((ship) => ship.id !== landing.carrierId);
    const waiting = fleetShips.filter(
      (ship) => ship.order.type === "idle" && distance(ship, hq) < 12 * TILE,
    );
    const sailing = fleetShips.filter((ship) => !waiting.includes(ship));
    const homeThreat = seen.entities.some(
      (entity) =>
        entity.owner !== playerId &&
        domainOf(entity.kind) === "water" &&
        distance(entity, hq) < 12 * TILE,
    );
    const finalSortie =
      port?.queue.length === 0 &&
      seen.players[playerId].credits < DEFINITIONS["jet-ski"].cost &&
      !seen.map.deposits.some(
        (source) => source.amount > 0 && distance(source, hq) < 15 * TILE,
      );
    const fleet =
      waiting.length >= (hard ? 4 : easy ? 2 : 3) || homeThreat || finalSortie
        ? fleetShips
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
    if (harvesters.length + queuedHarvesters < (hard ? 3 : easy ? 1 : 2)) {
      add({
        ...base,
        type: "produce",
        headquartersId: hq.id,
        kind: "harvester",
      });
    } else if (!port) {
      const site = portSite(seen, playerId, hq, 48);
      if (site) add({ ...base, type: "build", buildingKind: "port", ...site });
    } else if (landing.purchase) {
      add(landing.purchase);
    } else if (landing.saving) {
      // Reserve the cost of the local economy instead of spending every
      // crystal delivery immediately on another ship.
    } else if (landing.needsSoldier && hq.queue.length === 0) {
      add({ ...base, type: "produce", headquartersId: hq.id, kind: "soldier" });
    } else if (
      port.construction === 0 &&
      port.queue.length === 0 &&
      ships.length < (hard ? 8 : easy ? 4 : 6)
    ) {
      let kind = navalRecruit(ships);
      const incomeRemaining = seen.map.deposits.some(
        (source) => source.amount > 0 && distance(source, hq) < 15 * TILE,
      );
      // Save for the heavy ship while income remains. With depleted deposits,
      // spend the remainder on an affordable hull rather than wait forever.
      if (!incomeRemaining && credits < DEFINITIONS[kind].cost)
        kind = credits >= DEFINITIONS.gunboat.cost ? "gunboat" : "jet-ski";
      if (credits >= DEFINITIONS[kind].cost)
        add({ ...base, type: "produce", headquartersId: port.id, kind });
    }
    return result;
  }
}
