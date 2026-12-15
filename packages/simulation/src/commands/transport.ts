import type { CommandResult, GameCommand, GameState } from "@bac/shared";
import { setOrder } from "../orders";
import {
  canBoard,
  canUnload,
  freeSeats,
  transportOf,
  unloadPassengers,
} from "../systems/passengers";
import { isFrozen } from "../systems/pin";

type BoardCommand = Extract<GameCommand, { type: "board" }>;
type UnloadCommand = Extract<GameCommand, { type: "unload" }>;

/**
 * Sending Sentinels aboard a Troop Transport (#392): the player's own living
 * Sentinels, a living transport of theirs, and no more Sentinels than it has
 * free seats. A seat is only taken on boarding, so when other Sentinels get
 * there first the late ones simply stay out.
 */
export function validateBoard(
  state: GameState,
  owner: number,
  ids: unknown,
  transportId: unknown,
): CommandResult {
  const transport = transportOf(state, owner, transportId);
  if (!transport)
    return {
      ok: false,
      reason:
        state.mode === "naval"
          ? "Select your Gunboat."
          : "Select your Troop Transport.",
    };
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200)
    return { ok: false, reason: "Select your Sentinels." };
  const seen = new Set<number>();
  for (const id of ids) {
    const unit = state.entities.find((e) => e.id === id && e.owner === owner);
    if (!unit || !canBoard(unit) || seen.has(unit.id))
      return { ok: false, reason: "Only Sentinels can board." };
    seen.add(unit.id);
  }
  if (freeSeats(transport) <= 0)
    return {
      ok: false,
      reason:
        state.mode === "naval"
          ? "The Gunboat is full."
          : "The Troop Transport is full.",
    };
  return { ok: true };
}

export function applyBoard(state: GameState, command: BoardCommand): void {
  if (
    !validateBoard(
      state,
      command.playerId,
      command.entityIds,
      command.transportId,
    ).ok
  )
    return;
  for (const id of command.entityIds) {
    const unit = state.entities.find((e) => e.id === id)!;
    setOrder(unit, {
      type: "board-transport",
      transportId: command.transportId,
    });
  }
}

/**
 * Unloading (#392): every named transport must be the player's own living
 * one with someone aboard and room to put at least one of them down.
 */
export function validateUnload(
  state: GameState,
  owner: number,
  ids: unknown,
): CommandResult {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200)
    return { ok: false, reason: "Select your Troop Transport." };
  const seen = new Set<unknown>();
  for (const id of ids) {
    const transport = transportOf(state, owner, id);
    if (!transport || seen.has(id))
      return { ok: false, reason: "Select your Troop Transport." };
    seen.add(id);
    if (isFrozen(state, transport))
      return { ok: false, reason: "The Troop Transport is frozen." };
    if (!transport.passengers?.length)
      return { ok: false, reason: "Nobody is aboard." };
    if (!canUnload(state, transport))
      return { ok: false, reason: "No free tile to unload on." };
  }
  return { ok: true };
}

export function applyUnload(state: GameState, command: UnloadCommand): void {
  if (!validateUnload(state, command.playerId, command.entityIds).ok) return;
  for (const id of command.entityIds)
    unloadPassengers(state, transportOf(state, command.playerId, id)!);
}
