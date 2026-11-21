import { isHarvester } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import { headquarters } from "../entities";
import { setOrder } from "../orders";

function cargoHarvester(
  state: GameState,
  owner: PlayerId,
  id: unknown,
): Entity | undefined {
  return state.entities.find(
    (unit) =>
      unit.id === id &&
      unit.owner === owner &&
      isHarvester(unit.kind) &&
      unit.health > 0,
  );
}

export function validateReturnCargo(
  state: GameState,
  owner: PlayerId,
  id: unknown,
) {
  const harvester = cargoHarvester(state, owner, id);
  if (!harvester)
    return { ok: false, reason: "Select your Harvester." } as const;
  if (harvester.cargo <= 0)
    return { ok: false, reason: "Harvester is empty." } as const;
  if (harvester.order.type === "return-cargo")
    return { ok: false, reason: "Harvester is already returning." } as const;
  const hq = headquarters(state, owner);
  if (!hq || hq.health <= 0)
    return { ok: false, reason: "No headquarters to deliver to." } as const;
  return { ok: true, harvester } as const;
}

export function applyReturnCargo(
  state: GameState,
  owner: PlayerId,
  id: number,
): void {
  const result = validateReturnCargo(state, owner, id);
  if (!result.ok) return;
  const { harvester } = result;
  setOrder(harvester, {
    type: "return-cargo",
    depositId:
      harvester.order.type === "harvest" ? harvester.order.depositId : null,
  });
}
