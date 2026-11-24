import { describe, expect, it, vi } from "vitest";
import type { GameState, PlayerId } from "../../packages/shared/src/index";
import {
  createGame,
  headquarters,
  step,
  submitCommand,
} from "../../packages/simulation/src/index";
import { researchButtonView } from "../../apps/web/src/ui/research-button";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
  issue: vi.fn(),
}));

const READY_TITLE =
  "Sentinels and Shielded Sentinels deal +3 damage per shot (13 → 16). Researches in 30 s alongside production. Bought once; no refund.";

function game(): { state: GameState; hq: number } {
  const state = createGame();
  return { state, hq: headquarters(state, 0)!.id };
}

function research(state: GameState, playerId: PlayerId = 0) {
  return submitCommand(state, {
    type: "research",
    tick: state.tick,
    playerId,
    headquartersId: headquarters(state, playerId)!.id,
    upgrade: "sentinel-weapons",
  });
}

function advance(state: GameState, ticks: number) {
  for (let i = 0; i < ticks; i++) step(state);
}

describe("research button view", () => {
  it("offers the upgrade with its price when it can be bought", () => {
    const { state, hq } = game();
    expect(researchButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: false,
      status: "◆ 150",
      title: READY_TITLE,
    });
  });

  it("disables the upgrade with the credit reason when unaffordable", () => {
    const { state, hq } = game();
    state.players[0].credits = 149;
    expect(researchButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: true,
      status: "◆ 150",
      title: "Not enough credits.",
    });
  });

  it("counts other queued spending toward affordability", () => {
    const { state, hq } = game();
    state.players[0].credits = 150;
    expect(
      submitCommand(state, {
        type: "produce",
        tick: state.tick,
        playerId: 0,
        headquartersId: hq,
        kind: "soldier",
      }).ok,
    ).toBe(true);
    expect(researchButtonView(state, hq, false, true)).toMatchObject({
      disabled: true,
      title: "Not enough credits.",
    });
  });

  it("shows the full duration while the research command is pending", () => {
    const { state, hq } = game();
    expect(research(state).ok).toBe(true);
    expect(researchButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: true,
      status: "30 s",
      title: "Research is already underway.",
    });
  });

  it("counts down whole seconds, rounding up, while research is underway", () => {
    const { state, hq } = game();
    expect(research(state).ok).toBe(true);
    step(state); // applied at tick 0, ready at tick 600
    expect(researchButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: true,
      status: "30 s",
      title: "Research is already underway.",
    });
    advance(state, 20); // tick 21: 579 ticks left
    expect(researchButtonView(state, hq, false, true).status).toBe("29 s");
    advance(state, 578); // tick 599: 1 tick left
    expect(researchButtonView(state, hq, false, true)).toMatchObject({
      disabled: true,
      status: "1 s",
      title: "Research is already underway.",
    });
  });

  it("reports completion from the tick research becomes active", () => {
    const { state, hq } = game();
    expect(research(state).ok).toBe(true);
    advance(state, 600);
    expect(researchButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: true,
      status: "Researched",
      title: "Sentinel Weapons is already researched.",
    });
  });

  it("asks to resume while paused and stays disabled before the match starts", () => {
    const { state, hq } = game();
    expect(researchButtonView(state, hq, true, true)).toEqual({
      hidden: false,
      disabled: true,
      status: "◆ 150",
      title: "Resume the match to research.",
    });
    expect(researchButtonView(state, hq, false, false)).toMatchObject({
      hidden: false,
      disabled: true,
    });
  });

  it("while paused, shows the rejection reason first and asks to resume only when research would be allowed", () => {
    const underway = game();
    expect(research(underway.state).ok).toBe(true);
    step(underway.state);
    expect(researchButtonView(underway.state, underway.hq, true, true)).toEqual(
      {
        hidden: false,
        disabled: true,
        status: "30 s",
        title: "Research is already underway.",
      },
    );

    const done = game();
    expect(research(done.state).ok).toBe(true);
    advance(done.state, 600);
    expect(researchButtonView(done.state, done.hq, true, true)).toEqual({
      hidden: false,
      disabled: true,
      status: "Researched",
      title: "Sentinel Weapons is already researched.",
    });

    const poor = game();
    poor.state.players[0].credits = 149;
    expect(researchButtonView(poor.state, poor.hq, true, true)).toMatchObject({
      disabled: true,
      title: "Not enough credits.",
    });

    const ready = game();
    expect(researchButtonView(ready.state, ready.hq, true, true)).toMatchObject(
      {
        disabled: true,
        title: "Resume the match to research.",
      },
    );
  });

  it("is disabled after the match ends", () => {
    const { state, hq } = game();
    state.outcome = "red";
    expect(researchButtonView(state, hq, false, true)).toMatchObject({
      hidden: false,
      disabled: true,
    });
  });

  it("is hidden for the enemy headquarters, a unit, a missing id or no selection", () => {
    const { state } = game();
    const enemyHq = headquarters(state, 1)!.id;
    const soldier = state.entities.find(
      (e) => e.owner === 0 && e.kind === "soldier",
    )!.id;
    for (const id of [enemyHq, soldier, 999, undefined])
      expect(researchButtonView(state, id, false, true).hidden).toBe(true);
  });

  it("ignores the opponent's research", () => {
    const { state, hq } = game();
    expect(research(state, 1).ok).toBe(true);
    advance(state, 600);
    expect(researchButtonView(state, hq, false, true)).toEqual({
      hidden: false,
      disabled: false,
      status: "◆ 150",
      title: READY_TITLE,
    });
  });
});

describe("Production Efficiency research button", () => {
  it("shows its own cost and start-time effect", () => {
    const { state, hq } = game();
    const model = researchButtonView(
      state,
      hq,
      false,
      true,
      "production-efficiency",
    );
    expect(model).toMatchObject({
      hidden: false,
      disabled: false,
      status: "◆ 300",
    });
    expect(model.title).toContain("20% less time");
    expect(model.title).toContain("Waiting jobs benefit when they start");
    state.players[0].credits = 299;
    expect(
      researchButtonView(state, hq, false, true, "production-efficiency"),
    ).toMatchObject({ disabled: true, title: "Not enough credits." });
  });

  it("shows research progress and completion independently of Sentinel Weapons", () => {
    const { state, hq } = game();
    expect(
      submitCommand(state, {
        type: "research",
        playerId: 0,
        tick: state.tick,
        headquartersId: hq,
        upgrade: "production-efficiency",
      }).ok,
    ).toBe(true);
    expect(
      researchButtonView(state, hq, false, true, "production-efficiency"),
    ).toMatchObject({ disabled: true, status: "30 s" });
    advance(state, 600);
    expect(
      researchButtonView(state, hq, false, true, "production-efficiency"),
    ).toMatchObject({
      disabled: true,
      status: "Researched",
      title: "Production Efficiency is already researched.",
    });
    expect(state.players[0].upgrades["sentinel-weapons"]).toBeUndefined();
    expect(
      researchButtonView(state, undefined, false, true, "production-efficiency")
        .hidden,
    ).toBe(true);
  });
});
