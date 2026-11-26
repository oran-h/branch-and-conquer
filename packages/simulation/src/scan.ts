import type {
  CommandResult,
  GameCommand,
  GameState,
  PlayerId,
} from "@bac/shared";
import { SCAN_COST, SCAN_TICKS } from "@bac/content";
import { availableCredits } from "./commands/available-credits";

type ScanCommand = Extract<GameCommand, { type: "scan" }>;

/** Whether `owner` currently has live whole-map vision. */
export function scanActive(
  state: Readonly<GameState>,
  owner: PlayerId,
): boolean {
  return (state.players[owner].scanUntil ?? 0) > state.tick;
}

/** Remaining ticks of `owner`'s scan, or 0 when none is active. */
export function scanRemaining(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  return Math.max(0, (state.players[owner].scanUntil ?? 0) - state.tick);
}

/** Whether `owner` has a scan command waiting to be applied. */
export function scanQueued(
  state: Readonly<GameState>,
  owner: PlayerId,
): boolean {
  return state.commands.some(
    (command) => command.type === "scan" && command.playerId === owner,
  );
}

/**
 * Whether `owner` may buy a map scan at `headquartersId` now, with a reason
 * when not. Shared by validation, execution and the Headquarters button.
 */
export function scanCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  headquartersId: unknown,
  includeQueued = true,
): CommandResult {
  if (state.outcome !== "playing")
    return { ok: false, reason: "The match has ended." };
  if (
    !state.entities.some(
      (entity) =>
        entity.id === headquartersId &&
        entity.kind === "headquarters" &&
        entity.owner === owner &&
        entity.health > 0,
    )
  )
    return { ok: false, reason: "Select your headquarters." };
  if (scanActive(state, owner))
    return { ok: false, reason: "A map scan is already active." };
  if (includeQueued && scanQueued(state, owner))
    return { ok: false, reason: "A map scan is already queued." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < SCAN_COST) return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/** Pays for a scan and records the exclusive tick at which it ends. */
export function startScan(state: GameState, command: ScanCommand): void {
  if (!scanCheck(state, command.playerId, command.headquartersId, false).ok)
    return;
  state.players[command.playerId].credits -= SCAN_COST;
  state.players[command.playerId].scanUntil = state.tick + SCAN_TICKS;
}

/**
 * Fills in scans for snapshots made before this ability existed and rejects
 * present but impossible data. An engine-written end tick can never be more
 * than one scan length beyond the snapshot's tick.
 */
export function restoreScan(state: GameState): void {
  for (const player of state.players) {
    if (!Object.hasOwn(player, "scanUntil")) player.scanUntil = 0;
    const until = player.scanUntil;
    if (
      until === undefined ||
      !Number.isSafeInteger(until) ||
      until < 0 ||
      until > state.tick + SCAN_TICKS
    )
      throw new Error("Invalid map scan state");
    // hashState serializes objects directly. Migrations add missing fields at
    // the end, so reinsert all of them in the current createGame order
    // (camouflage, drones, nextDroneTick, upgrades, scanUntil) to keep old and
    // new snapshots identical after restore.
    const { camouflage, drones, nextDroneTick, upgrades } = player;
    Reflect.deleteProperty(player, "camouflage");
    Reflect.deleteProperty(player, "drones");
    Reflect.deleteProperty(player, "nextDroneTick");
    Reflect.deleteProperty(player, "upgrades");
    Reflect.deleteProperty(player, "scanUntil");
    player.camouflage = camouflage;
    player.drones = drones;
    player.nextDroneTick = nextDroneTick;
    player.upgrades = upgrades;
    player.scanUntil = until;
  }
  for (const command of state.commands)
    if (
      command.type === "scan" &&
      !Number.isSafeInteger(command.headquartersId)
    )
      throw new Error("Invalid map scan command");
}
