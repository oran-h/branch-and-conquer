import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "../../packages/shared/src/index";
import { RECON_COST, SCAN_COST } from "../../packages/content/src/index";
import { createGame, headquarters } from "../../packages/simulation/src/index";

// #943: Map scan and Recon drone are base-wide Abilities, like Airstrike
// (#444). They appear whenever the player's own headquarters is alive, with or
// without a selection, and act from that headquarters rather than from
// `view.selected`.

const session = vi.hoisted(() => ({
  view: {
    state: undefined as unknown as GameState,
    selected: [] as number[],
    started: true,
    paused: false,
    message: "",
  },
  issue: vi.fn(() => true),
  refuse: vi.fn(),
}));
vi.mock("../../apps/web/src/game/session", () => session);

interface FakeButton {
  hidden: boolean;
  disabled: boolean;
  title: string;
  textContent: string;
  click?: () => void;
  setAttribute: () => void;
  classList: { toggle: () => void };
  addEventListener: (type: string, listener: () => void) => void;
}

const elements = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../../apps/web/src/ui/dom", () => ({
  $: (id: string) => {
    if (!elements.has(id)) {
      const element: FakeButton = {
        hidden: true,
        disabled: false,
        title: "",
        textContent: "",
        setAttribute: () => {},
        classList: { toggle: () => {} },
        addEventListener: (_type, listener) => {
          element.click = listener;
        },
      };
      elements.set(id, element);
    }
    return elements.get(id);
  },
}));

const { bindScanButton, updateScanButton } =
  await import("../../apps/web/src/ui/scan-button");
const { updateReconButton } =
  await import("../../apps/web/src/ui/recon-button");
const { cancelRecon, planningRecon, reconOrigin, toggleRecon } =
  await import("../../apps/web/src/input/recon");
const { $ } = await import("../../apps/web/src/ui/dom");

const button = (id: string) => $(id) as unknown as FakeButton;

function selection(ids: number[]): void {
  session.view.selected = ids;
}

let hq: { id: number };
let soldier: { id: number };

beforeEach(() => {
  elements.clear();
  cancelRecon();
  session.issue.mockClear();
  session.refuse.mockClear();
  const state = createGame();
  state.players[0].credits = SCAN_COST + RECON_COST;
  session.view.state = state;
  session.view.message = "";
  hq = headquarters(state, 0)!;
  soldier = state.entities.find((e) => e.owner === 0 && e.kind === "soldier")!;
  selection([]);
});

describe.each([
  ["nothing selected", () => [] as number[]],
  ["a combat unit selected", () => [soldier.id]],
  ["the headquarters selected", () => [hq.id]],
])("with %s", (_name, ids) => {
  it("shows Map scan and Recon drone, enabled", () => {
    selection(ids());
    updateScanButton();
    updateReconButton();
    for (const id of ["map-scan", "recon-drone"]) {
      expect(button(id).hidden).toBe(false);
      expect(button(id).disabled).toBe(false);
    }
  });

  it("orders the scan from the player's own headquarters", () => {
    selection(ids());
    bindScanButton();
    button("map-scan").click!();
    expect(session.issue).toHaveBeenCalledWith({
      type: "scan",
      headquartersId: hq.id,
    });
    expect(session.view.message).toBe("Map scan ordered.");
  });

  it("plans a recon route from the player's own headquarters", () => {
    selection(ids());
    toggleRecon();
    expect(planningRecon()).toBe(true);
    expect(reconOrigin()?.id).toBe(hq.id);
  });
});

it("keeps route planning when the selection changes", () => {
  toggleRecon();
  selection([soldier.id]);
  expect(planningRecon()).toBe(true);
});

it("hides both and refuses both once the headquarters is destroyed", () => {
  const state = session.view.state;
  state.entities = state.entities.filter((e) => e.id !== hq.id);
  updateScanButton();
  updateReconButton();
  expect(button("map-scan").hidden).toBe(true);
  expect(button("recon-drone").hidden).toBe(true);
  bindScanButton();
  button("map-scan").click!();
  expect(session.issue).not.toHaveBeenCalled();
  toggleRecon();
  expect(planningRecon()).toBe(false);
});

it("cancels route planning once the headquarters is destroyed", () => {
  toggleRecon();
  const state = session.view.state;
  state.entities = state.entities.filter((e) => e.id !== hq.id);
  expect(planningRecon()).toBe(false);
});
