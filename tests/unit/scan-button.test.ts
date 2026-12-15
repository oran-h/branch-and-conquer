import { describe, expect, it, vi } from "vitest";
import {
  TICKS_PER_SECOND,
  type GameState,
  type PlayerId,
} from "../../packages/shared/src/index";
import { SCAN_COST, SCAN_TICKS } from "../../packages/content/src/index";
import {
  createGame,
  headquarters,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import { scanButtonView } from "../../apps/web/src/ui/scan-button";

vi.mock("../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
  issue: vi.fn(),
}));

const READY_TITLE = `Reveals the whole battlefield, including enemy units, for ${SCAN_TICKS / TICKS_PER_SECOND} s. Permanent exploration, hidden mines, enemy credits and research are unchanged; Artillery still needs its own spotter.`;

function game(): { state: GameState; hq: number } {
  const state = createGame();
  state.players[0].credits = 2 * SCAN_COST;
  return { state, hq: headquarters(state, 0)!.id };
}

function scan(state: GameState, playerId: PlayerId = 0) {
  return submitCommand(state, {
    type: "scan",
    playerId,
    tick: state.tick,
    headquartersId: headquarters(state, playerId)!.id,
  });
}

function advance(state: GameState, ticks: number) {
  for (let i = 0; i < ticks; i++) step(state);
}

describe("map scan button view", () => {
  it("offers the scan with its price when it can be bought", () => {
    const { state, hq } = game();
    expect(scanButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: false,
      status: `◆ ${SCAN_COST}`,
      title: READY_TITLE,
    });
  });

  it("disables the scan with reasons when it cannot be bought", () => {
    const poor = game();
    poor.state.players[0].credits = SCAN_COST - 1;
    expect(scanButtonView(poor.state, poor.hq, false, true)).toMatchObject({
      disabled: true,
      status: `◆ ${SCAN_COST}`,
      title: "Not enough credits.",
    });

    const queued = game();
    queued.state.players[0].credits = SCAN_COST;
    expect(
      submitCommand(queued.state, {
        type: "produce",
        playerId: 0,
        tick: queued.state.tick,
        headquartersId: queued.hq,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    expect(scanButtonView(queued.state, queued.hq, false, true)).toMatchObject({
      disabled: true,
      title: "Not enough credits.",
    });

    const ended = game();
    ended.state.outcome = "red";
    expect(scanButtonView(ended.state, ended.hq, false, true)).toMatchObject({
      disabled: true,
      title: "The match has ended.",
    });
  });

  it("counts down while pending and active, then offers the scan again", () => {
    const { state, hq } = game();
    expect(scan(state).ok).toBe(true);
    expect(scanButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: true,
      status: "5 s",
      title: "A map scan is already queued.",
    });

    step(state);
    expect(scanButtonView(state, hq, false, true)).toMatchObject({
      disabled: true,
      status: "5 s",
      title: "A map scan is already active.",
    });
    advance(state, 79); // tick 80: 20 ticks left
    expect(scanButtonView(state, hq, false, true).status).toBe("1 s");
    advance(state, 20); // tick 100: the scan has ended
    expect(scanButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: false,
      status: `◆ ${SCAN_COST}`,
      title: READY_TITLE,
    });
  });

  it("asks to resume while paused and stays disabled before the match starts", () => {
    const { state, hq } = game();
    expect(scanButtonView(state, hq, true, true)).toMatchObject({
      disabled: true,
      title: "Resume the match to scan.",
    });
    expect(scanButtonView(state, hq, false, false).disabled).toBe(true);
  });

  it("is hidden for the enemy headquarters, a unit, a missing id or no selection", () => {
    const { state } = game();
    const enemyHq = headquarters(state, 1)!.id;
    const soldier = state.entities.find(
      (entity) => entity.owner === 0 && entity.kind === "soldier",
    )!.id;
    for (const id of [enemyHq, soldier, 999, undefined])
      expect(scanButtonView(state, id, false, true).hidden).toBe(true);
  });

  it("ignores the opponent's scan", () => {
    const { state, hq } = game();
    state.players[1].credits = SCAN_COST;
    expect(scan(state, 1).ok).toBe(true);
    step(state);
    expect(scanButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: false,
      status: `◆ ${SCAN_COST}`,
      title: READY_TITLE,
    });
  });
});
