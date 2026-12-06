import type { GameState } from "@bac/shared";
import {
  availableInMode,
  NAVAL_BATTLEFIELD,
  producerSupports,
} from "@bac/content";

/** Naval saves retain their roster and map as one mode contract. */
export function restoreNaval(state: GameState): void {
  if (state.mode !== "naval") {
    if (state.map.id === NAVAL_BATTLEFIELD)
      throw new Error("Invalid naval mode/map pairing");
    return;
  }
  if (
    state.map.id !== NAVAL_BATTLEFIELD ||
    state.supplyDrop !== null ||
    state.tunnels.length > 0 ||
    state.entities.some(
      (entity) =>
        !availableInMode(entity.kind, state.mode) ||
        entity.queue.some(
          (job) =>
            !availableInMode(job.kind, state.mode) ||
            !producerSupports(job.kind, entity.kind, state.mode),
        ),
    ) ||
    state.commands.some(
      (command) =>
        command.type === "build-tunnel" ||
        (command.type === "produce" &&
          !availableInMode(command.kind, state.mode)) ||
        (command.type === "build" &&
          !availableInMode(command.buildingKind, state.mode)),
    )
  )
    throw new Error("Invalid Naval Warfare snapshot");
}
