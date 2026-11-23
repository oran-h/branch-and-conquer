import {
  TILE,
  type CableCarStation,
  type Entity,
  type Point,
} from "@bac/shared";
import {
  CABLE_CAR_CAPACITY,
  canRideCableCar,
  distance,
  pointExplored,
} from "@bac/simulation";
import { issue, view } from "../game/session";

const STATION_CLICK_RADIUS = TILE * 0.95;

export function handleCableCarClick(at: Point, units: Entity[]): boolean {
  const stations = view.state.map.cableCar?.stations;
  if (!stations) return false;
  const stationsInOrder: CableCarStation[] = [0, 1];
  const station = stationsInOrder.find(
    (index) =>
      distance(stations[index], at) <= STATION_CLICK_RADIUS &&
      pointExplored(view.state, 0, stations[index]),
  );
  if (station === undefined) return false;
  const infantry = units.filter(canRideCableCar);
  if (infantry.length === 0) {
    view.message = "Only infantry can board the cable car.";
    return true;
  }

  if (
    issue({
      type: "board-cable-car",
      station,
      entityIds: infantry.slice(0, CABLE_CAR_CAPACITY).map((unit) => unit.id),
    })
  )
    view.message =
      infantry.length > CABLE_CAR_CAPACITY
        ? "Four selected infantry are heading to the cable car."
        : "Infantry are heading to the cable car.";
  return true;
}
