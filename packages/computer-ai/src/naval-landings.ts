import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { NAVAL_ISLAND_PORT_SITES, tileCenter } from "@bac/content";
import { canUnload, distance, validateCommand } from "@bac/simulation";

export interface NavalLandingPlan {
  carrierId?: number;
  commands: GameCommand[];
  purchase?: GameCommand;
  saving: boolean;
  needsSoldier: boolean;
}

const onIsland = (e: Pick<Entity, "x" | "y">) =>
  e.x >= 32 * TILE && e.x < 40 * TILE && e.y >= 20 * TILE && e.y < 28 * TILE;

/** One landing party, then a working island Port, then an enemy-coast assault.
 * All phase information comes from observed units, cargo and queues; no private
 * strategy counter can diverge after save/resume.
 */
export function planNavalLandings(
  seen: GameState,
  owner: PlayerId,
  units: readonly Entity[],
  enemy: Point,
): NavalLandingPlan {
  const base = { playerId: owner, tick: seen.tick };
  const commands: GameCommand[] = [];
  const site = NAVAL_ISLAND_PORT_SITES[owner];
  const port = units.find((e) => e.kind === "port" && onIsland(e));
  const workers = units.filter((e) => e.kind === "harvester" && onIsland(e));
  const soldiers = units.filter((e) => e.kind === "soldier");
  const islandSoldiers = soldiers.filter(onIsland);
  const homeSoldiers = soldiers.filter((e) =>
    owner === 0 ? e.x < 19 * TILE : e.x >= 53 * TILE,
  );
  const boat = units.find((e) => e.kind === "gunboat");
  const working = !!port && port.construction === 0 && workers.length > 0;
  const result: NavalLandingPlan = {
    commands,
    saving: false,
    needsSoldier: false,
  };
  const acting = seen.tick % 100 === 0;
  const planPurchase = (command: GameCommand) => {
    const check = validateCommand(seen, command);
    if (check.ok) result.purchase = command;
    // Reserve only an otherwise available purchase, not a blocked site,
    // unfinished producer or occupied queue. Carrier loss cannot gate this.
    else result.saving = check.reason === "Not enough credits.";
  };

  if (islandSoldiers.length && !port) {
    // Vacate the chosen construction tile without moving the party off-island.
    const standing = islandSoldiers.filter(
      (e) => distance(e, tileCenter(site.tileX, site.tileY)) < TILE,
    );
    if (acting && standing.length)
      commands.push({
        ...base,
        type: "move",
        entityIds: standing.map((e) => e.id),
        destination: tileCenter(
          site.tileX + (owner === 0 ? 2 : -2),
          site.tileY,
        ),
      });
    planPurchase({
      ...base,
      type: "build",
      buildingKind: "port",
      ...site,
    });
  } else if (
    port?.construction === 0 &&
    !workers.length &&
    !port.queue.length
  ) {
    planPurchase({
      ...base,
      type: "produce",
      headquartersId: port.id,
      kind: "harvester",
    });
  }
  if (acting)
    for (const worker of workers.filter((e) => e.order.type === "idle")) {
      const deposit = seen.map.deposits
        .filter((d) => d.amount > 0 && onIsland(d))
        .sort(
          (a, b) => distance(a, worker) - distance(b, worker) || a.id - b.id,
        )[0];
      if (deposit)
        commands.push({
          ...base,
          type: "harvest",
          entityIds: [worker.id],
          depositId: deposit.id,
        });
    }
  if (acting && working) {
    const invaders = soldiers.filter(
      (e) =>
        !onIsland(e) &&
        !homeSoldiers.includes(e) &&
        !(
          e.order.type === "attack-move" &&
          distance(e.order.destination, enemy) < TILE
        ),
    );
    if (invaders.length)
      commands.push({
        ...base,
        type: "attack-move",
        entityIds: invaders.map((e) => e.id),
        destination: enemy,
      });
  }
  if (!boat) return result;
  const aboard = boat.passengers?.length ?? 0;
  const totalSoldiers =
    soldiers.length +
    units.reduce((sum, e) => sum + (e.passengers?.length ?? 0), 0);
  result.needsSoldier = totalSoldiers < 3;
  const boarding =
    working && islandSoldiers.length ? islandSoldiers : homeSoldiers;
  if (aboard || boarding.length) result.carrierId = boat.id;
  if (!acting) return result;

  const homeWater = owner === 0 ? tileCenter(19, 24) : tileCenter(52, 23);
  const islandWater = tileCenter(
    site.tileX + (owner === 0 ? -1 : 1),
    site.tileY,
  );
  const enemyWater = owner === 0 ? tileCenter(52, 23) : tileCenter(19, 24);
  const moveBoat = (destination: Point) => {
    if (distance(boat, destination) < TILE / 3) return;
    if (
      boat.order.type === "move" &&
      distance(boat.order.destination, destination) < TILE / 3
    )
      return;
    commands.push({ ...base, type: "move", entityIds: [boat.id], destination });
  };
  if (aboard) {
    const destination = working ? enemyWater : islandWater;
    if (distance(boat, destination) < 1.5 * TILE && canUnload(seen, boat))
      commands.push({ ...base, type: "unload", entityIds: [boat.id] });
    else moveBoat(destination);
  } else if (boarding.length) {
    const destination =
      working && islandSoldiers.length ? islandWater : homeWater;
    moveBoat(destination);
    const ready = boarding.filter(
      (e) =>
        e.order.type !== "board-transport" || e.order.transportId !== boat.id,
    );
    if (ready.length)
      commands.push({
        ...base,
        type: "board",
        entityIds: ready.map((e) => e.id),
        transportId: boat.id,
      });
  }

  return result;
}
