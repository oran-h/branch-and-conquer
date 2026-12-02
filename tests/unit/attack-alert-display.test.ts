import { afterEach, expect, it, vi } from "vitest";
import { createGame } from "../../packages/simulation/src/index";
import { attackAlerts } from "../../apps/web/src/game/attack-alerts";
import { AttackAlertDisplay } from "../../apps/web/src/ui/attack-alert-display";
import { sound } from "../../apps/web/src/audio";

vi.mock("../../apps/web/src/audio", () => ({ sound: vi.fn() }));
vi.mock("../../apps/web/src/game/session", () => ({
  view: { started: true, paused: false },
}));

/** Only what the display touches: text, one child and its listeners. */
function element() {
  let text = "";
  let child: ReturnType<typeof element> | undefined;
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  return {
    dataset: {},
    type: "",
    title: "",
    get textContent(): string {
      return child ? child.textContent : text;
    },
    set textContent(value: string) {
      child = undefined;
      text = value;
    },
    get child() {
      return child;
    },
    replaceChildren: vi.fn((next: ReturnType<typeof element>) => {
      child = next;
    }),
    focus: vi.fn(),
    addEventListener(type: string, listener: (event: unknown) => void) {
      (listeners[type] ??= []).push(listener);
    },
    fire(type: string, event: unknown = {}) {
      for (const listener of listeners[type] ?? []) listener(event);
    },
  };
}

function display(reduced: boolean) {
  const status = element();
  const jump = vi.fn();
  vi.stubGlobal("window", { matchMedia: () => ({ matches: reduced }) });
  const document = {
    activeElement: null as unknown,
    getElementById: () => status,
    createElement: element,
  };
  vi.stubGlobal("document", document);
  const canvas = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    globalAlpha: 1,
  };
  const state = createGame();
  const ui = new AttackAlertDisplay(jump);
  const draw = (tick: number) => {
    state.tick = tick;
    ui.draw(canvas as unknown as CanvasRenderingContext2D, state, 0.004);
  };
  return { status, canvas, draw, jump, state, document };
}

afterEach(() => {
  attackAlerts.reset();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("draws both fronts, cues a new loss first, then announces a subsequent raid", () => {
  const { status, canvas, draw } = display(false);
  attackAlerts.record({ kind: "harvester", x: 500, y: 500, health: 0 }, 1);
  attackAlerts.record({ kind: "soldier", x: 10500, y: 500, health: 40 }, 1);
  draw(2);
  expect(canvas.arc).toHaveBeenCalledTimes(2);
  expect(status.textContent).toContain("Harvester lost");
  expect(sound).toHaveBeenCalledExactlyOnceWith("loss-alert");
  draw(3);
  expect(sound).toHaveBeenCalledTimes(1);
  attackAlerts.record(
    { kind: "headquarters", x: 20000, y: 500, health: 400 },
    3,
  );
  draw(4);
  expect(status.textContent).toContain("Headquarters under attack");
  expect(sound).toHaveBeenLastCalledWith("attack-alert");
  draw(90);
  expect(status.textContent).toBe("");
});
it("keeps the reduced-motion outline at one radius while its opacity fades", () => {
  const { canvas, draw } = display(true);
  attackAlerts.record({ kind: "soldier", x: 4500, y: 5500, health: 60 }, 0);
  draw(1);
  const early = canvas.globalAlpha;
  draw(40);
  expect(canvas.arc.mock.calls.map(([x, y, r]) => [x, y, r])).toEqual([
    [18, 22, 6],
    [18, 22, 6],
  ]);
  expect(canvas.globalAlpha).toBeLessThan(early);
});

it("offers the shown incident as a button that jumps to it (#752)", () => {
  const { status, draw, jump, state } = display(false);
  const hq = state.entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  const east = { x: hq.x + 20_000, y: hq.y };
  attackAlerts.record({ kind: "tank", ...east, health: 0 }, 1);
  draw(2);
  expect(status.textContent).toBe("Tank lost · east of HQ");
  const button = status.child!;
  expect(button.type).toBe("button");
  button.fire("click");
  expect(jump).toHaveBeenLastCalledWith(expect.objectContaining(east));

  // Redrawing an unchanged alert leaves the live region alone.
  draw(3);
  expect(status.replaceChildren).toHaveBeenCalledTimes(1);

  // A newer alert gets a control of its own: a click begun on the old one
  // cannot be redirected, and each control keeps its own incident.
  const near = { x: hq.x, y: hq.y + 4000 };
  attackAlerts.record({ kind: "harvester", ...near, health: 50 }, 3);
  draw(4);
  const newer = status.child!;
  expect(newer).not.toBe(button);
  expect(status.textContent).toBe("Harvester under attack · near HQ");
  button.fire("click");
  expect(jump).toHaveBeenLastCalledWith(expect.objectContaining(east));
  newer.fire("click");
  expect(jump).toHaveBeenLastCalledWith(expect.objectContaining(near));

  // The browser menu stays off the control, and expiry empties the alert.
  const preventDefault = vi.fn();
  newer.fire("contextmenu", { preventDefault });
  expect(preventDefault).toHaveBeenCalled();
  draw(200);
  expect(status.textContent).toBe("");
});

it("keeps keyboard focus on the alert when a newer one replaces it (#752)", () => {
  const { status, draw, document } = display(false);
  attackAlerts.record({ kind: "tank", x: 500, y: 500, health: 0 }, 1);
  draw(2);
  document.activeElement = status.child;
  attackAlerts.record({ kind: "tank", x: 30_000, y: 500, health: 0 }, 3);
  draw(4);
  expect(status.child!.focus).toHaveBeenCalledOnce();
});

it("adds no direction for the headquarters itself or without one (#752)", () => {
  const { status, draw, state } = display(false);
  const hq = state.entities.find(
    (e) => e.owner === 0 && e.kind === "headquarters",
  )!;
  attackAlerts.record(
    { kind: "headquarters", x: hq.x, y: hq.y, health: 400 },
    1,
  );
  draw(2);
  expect(status.textContent).toBe("Headquarters under attack");

  // A destroyed headquarters is no landmark any more.
  attackAlerts.reset();
  hq.health = 0;
  attackAlerts.record({ kind: "tank", x: 500, y: 500, health: 0 }, 3);
  draw(4);
  expect(status.textContent).toBe("Tank lost");

  // A combat laboratory has no headquarters to measure from.
  state.entities = state.entities.filter((e) => e.kind !== "headquarters");
  attackAlerts.reset();
  attackAlerts.record({ kind: "harvester", x: 500, y: 500, health: 0 }, 5);
  draw(6);
  expect(status.textContent).toBe("Harvester lost");
});
