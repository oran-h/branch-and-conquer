import {
  DEFAULT_DIFFICULTY,
  isDifficulty,
  type BattlefieldId,
  type CommandResult,
  type Difficulty,
  type GameCommand,
  type GameState,
  type SandboxOpponentSetting,
  type SandboxState,
} from "@bac/shared";
import {
  DEFAULT_BATTLEFIELD,
  NAVAL_BATTLEFIELD,
  isBattlefieldId,
  openingCredits,
} from "@bac/content";
import { createGame } from "./create-game";
import { canHoldPosition } from "./entities";
import { isUnit } from "./buildings/occupancy";
import { setOrder } from "./orders";
import { startTerritory } from "./systems/territory";

/**
 * Sandbox (issue #725): a practice mode on an ordinary ground battlefield.
 * The player picks how red behaves, can keep both banks full and can reveal
 * the map; destroying a headquarters never ends the match. Every change goes
 * through the `sandbox-settings` command, so a Sandbox stays deterministic.
 */

/** Both banks are held at this while unlimited credits is on. */
export const SANDBOX_CREDITS = 99_999;

export const SANDBOX_OPPONENT_SETTINGS: readonly SandboxOpponentSetting[] = [
  "off",
  "passive",
  "easy",
  "normal",
  "hard",
];

export function isSandboxOpponentSetting(
  value: unknown,
): value is SandboxOpponentSetting {
  return SANDBOX_OPPONENT_SETTINGS.some((setting) => setting === value);
}

export interface SandboxOptions {
  seed?: number;
  battlefield?: BattlefieldId;
  opponent?: SandboxOpponentSetting;
  objectives?: import("@bac/shared").StrategicObjectivesSetting;
}

/**
 * A new Sandbox. It starts from an ordinary Skirmish on the battlefield so
 * every field keeps its usual default; Off removes red's base and units, and
 * Off and Passive leave red's remaining units holding position.
 */
export function createSandbox(options: SandboxOptions = {}): GameState {
  const battlefield = options.battlefield ?? DEFAULT_BATTLEFIELD;
  if (!isBattlefieldId(battlefield) || battlefield === NAVAL_BATTLEFIELD)
    throw new RangeError("Sandbox needs a ground battlefield");
  const setting = options.opponent ?? "passive";
  if (!isSandboxOpponentSetting(setting))
    throw new RangeError("Unsupported Sandbox opponent");
  const difficulty: Difficulty = isDifficulty(setting)
    ? setting
    : DEFAULT_DIFFICULTY;
  const state = createGame(
    options.seed,
    battlefield,
    "skirmish",
    difficulty,
    "standard",
    false,
    options.objectives ?? "recommended",
  );
  state.mode = "sandbox";
  state.sandbox = {
    opponent: isDifficulty(setting) ? "active" : setting,
    unlimitedCredits: true,
    mapRevealed: false,
  };
  if (setting === "off") {
    state.entities = state.entities.filter((entity) => entity.owner !== 1);
    state.territory = startTerritory(state);
  }
  resolveSandbox(state);
  return state;
}

/** The opponent choice a Sandbox currently holds, or null outside one. */
export function sandboxOpponentSetting(
  state: Readonly<GameState>,
): SandboxOpponentSetting | null {
  const sandbox = state.mode === "sandbox" ? state.sandbox : undefined;
  if (!sandbox) return null;
  return sandbox.opponent === "active" ? state.difficulty : sandbox.opponent;
}

/**
 * Whether `command` is a red order a non-planning Sandbox opponent must not
 * carry out. Checked when a command is accepted and again when it is applied,
 * so a red order already due on the tick blue switches to Off or Passive is
 * dropped if it comes after the switch, while orders applied before it stay.
 */
export function sandboxBlocksRedCommand(
  state: Readonly<GameState>,
  command: { playerId?: unknown },
): boolean {
  return (
    state.mode === "sandbox" &&
    state.sandbox?.opponent !== "active" &&
    command.playerId === 1
  );
}

/** Whether red currently plans: only an Active opponent does. */
export function sandboxOpponentActive(state: Readonly<GameState>): boolean {
  return state.mode !== "sandbox" || state.sandbox?.opponent === "active";
}

export function validateSandboxSettings(
  state: Readonly<GameState>,
  command: Record<string, unknown>,
): CommandResult {
  if (state.mode !== "sandbox" || !state.sandbox)
    return { ok: false, reason: "Sandbox settings exist only in a Sandbox." };
  if (command.playerId !== 0)
    return { ok: false, reason: "Only the player changes Sandbox settings." };
  const { opponent, unlimitedCredits, revealMap } = command;
  if (
    opponent === undefined &&
    unlimitedCredits === undefined &&
    revealMap === undefined
  )
    return { ok: false, reason: "Choose a Sandbox setting." };
  if (
    (opponent !== undefined && !isSandboxOpponentSetting(opponent)) ||
    (unlimitedCredits !== undefined && typeof unlimitedCredits !== "boolean") ||
    (revealMap !== undefined && revealMap !== true)
  )
    return { ok: false, reason: "Invalid Sandbox setting." };
  return { ok: true };
}

export function applySandboxSettings(
  state: GameState,
  command: Extract<GameCommand, { type: "sandbox-settings" }>,
): void {
  const sandbox = state.sandbox;
  if (state.mode !== "sandbox" || !sandbox || command.playerId !== 0) return;
  const { opponent, unlimitedCredits, revealMap } = command;
  if (opponent !== undefined && isSandboxOpponentSetting(opponent)) {
    if (isDifficulty(opponent)) {
      sandbox.opponent = "active";
      state.difficulty = opponent;
    } else {
      sandbox.opponent = opponent;
      // Red stops planning now: queued orders are dropped here, orders already
      // due this tick are skipped by `sandboxBlocksRedCommand` when applied,
      // and its units go on holding position from this tick.
      state.commands = state.commands.filter((c) => c.playerId !== 1);
    }
  }
  if (typeof unlimitedCredits === "boolean") {
    sandbox.unlimitedCredits = unlimitedCredits;
    // Turning it off starts a real economy from a fair Skirmish bank, not
    // from whatever the refill left behind.
    if (!unlimitedCredits)
      for (const player of state.players)
        player.credits = openingCredits("standard");
  }
  if (revealMap === true) {
    state.explored[0].fill(1);
    sandbox.mapRevealed = true;
  }
  resolveSandbox(state);
}

/**
 * The per-tick Sandbox rules: refill both banks while unlimited credits is
 * on, and keep red holding position while it does not plan. Combat units take
 * the ordinary Hold Position order, so they still defend by automatic
 * acquisition but never chase or leave to assist; other units stay idle.
 */
export function resolveSandbox(state: GameState): void {
  const sandbox = state.sandbox;
  if (state.mode !== "sandbox" || !sandbox) return;
  if (sandbox.unlimitedCredits)
    for (const player of state.players) player.credits = SANDBOX_CREDITS;
  if (sandbox.opponent === "active") return;
  for (const entity of state.entities) {
    if (entity.owner !== 1 || entity.health <= 0 || entity.tunnel) continue;
    if (canHoldPosition(entity)) {
      if (entity.order.type !== "hold-position")
        setOrder(entity, { type: "hold-position" });
    } else if (isUnit(entity) && entity.order.type !== "idle")
      setOrder(entity, { type: "idle" });
  }
}

/**
 * Validates restored Sandbox data: the settings are present exactly in a
 * Sandbox, have exactly the known fields and values, and a revealed map
 * really is fully explored by blue.
 */
export function restoreSandbox(state: GameState): void {
  const raw = state as { mode?: unknown; sandbox?: unknown };
  if (raw.mode !== "sandbox") {
    if (raw.sandbox !== undefined) throw new Error("Invalid Sandbox snapshot");
    return;
  }
  const sandbox = raw.sandbox as Partial<SandboxState> | undefined;
  if (
    !sandbox ||
    typeof sandbox !== "object" ||
    Array.isArray(sandbox) ||
    Object.keys(sandbox).length !== 3 ||
    !["off", "passive", "active"].includes(sandbox.opponent as string) ||
    typeof sandbox.unlimitedCredits !== "boolean" ||
    typeof sandbox.mapRevealed !== "boolean" ||
    state.map.id === NAVAL_BATTLEFIELD ||
    (sandbox.mapRevealed && state.explored[0].some((tile) => tile !== 1))
  )
    throw new Error("Invalid Sandbox snapshot");
}
