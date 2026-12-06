import { expect, test, vi } from "vitest";
import { createGame, hashState, step } from "../../packages/simulation/src";
import {
  GraphicsReset,
  RESTORE_WAIT_MS,
  type GraphicsStatus,
} from "../../apps/web/src/game/graphics-reset";
import {
  RECOVERY_INTERVAL,
  RECOVERY_KEY,
  RecoveryCheckpoint,
  recoveryEntry,
} from "../../apps/web/src/recovery/checkpoint";
import { parseSavedGame, type SaveStore } from "../../apps/web/src/saved-game";

/** A controller driven by a fake timer: `elapse` runs what is due. */
function fixture() {
  const timers = new Map<number, { at: number; run: () => void }>();
  let now = 0;
  let next = 1;
  const statuses: GraphicsStatus[] = [];
  const hold = vi.fn();
  const graphics = new GraphicsReset({
    hold,
    onChange: (status) => statuses.push(status),
    setTimer: (run, ms) => {
      timers.set(next, { at: now + ms, run });
      return next++;
    },
    clearTimer: (id) => void timers.delete(id),
  });
  const elapse = (ms: number) => {
    now += ms;
    for (const [id, timer] of [...timers])
      if (timer.at <= now) {
        timers.delete(id);
        timer.run();
      }
  };
  return { graphics, statuses, hold, elapse, pending: () => timers.size };
}

test("a lost context holds the match once and a restore before the deadline clears it", () => {
  const f = fixture();
  f.graphics.lost();
  f.graphics.lost(); // Browsers can report a loss more than once.
  expect(f.hold).toHaveBeenCalledTimes(1);
  expect(f.graphics.status).toBe("restarting");

  f.elapse(RESTORE_WAIT_MS - 1);
  f.graphics.restored();
  expect(f.graphics.status).toBe("running");
  expect(f.pending()).toBe(0);
  f.elapse(RESTORE_WAIT_MS); // The cancelled deadline never fires.
  expect(f.statuses).toEqual(["restarting", "running"]);
});

test("without a restore the notice turns into the reload offer, and a late restore still recovers", () => {
  const f = fixture();
  f.graphics.lost();
  f.elapse(RESTORE_WAIT_MS);
  expect(f.graphics.status).toBe("stalled");
  f.graphics.lost();
  expect(f.graphics.status).toBe("stalled");
  f.graphics.restored();
  expect(f.statuses).toEqual(["restarting", "stalled", "running"]);
});

test("a restore while running and a second loss after recovery are handled independently", () => {
  const f = fixture();
  f.graphics.restored();
  expect(f.statuses).toEqual([]);
  f.graphics.lost();
  f.graphics.restored();
  f.graphics.lost();
  expect(f.hold).toHaveBeenCalledTimes(2);
  f.elapse(RESTORE_WAIT_MS);
  expect(f.statuses).toEqual([
    "restarting",
    "running",
    "restarting",
    "stalled",
  ]);
});

function recoveryFixture() {
  const slots = new Map<string, string>();
  let held = false;
  const store: SaveStore = {
    getItem: (key) => slots.get(key) ?? null,
    setItem: (key, value) => void slots.set(key, value),
    removeItem: (key) => void slots.delete(key),
  };
  const recovery = new RecoveryCheckpoint({
    store,
    acquire: async () => {
      if (held) return null;
      held = true;
      return () => {
        held = false;
      };
    },
    notify: vi.fn(),
    confirmReplacement: vi.fn(async () => true),
    id: () => "match-1",
  });
  return { slots, recovery };
}

test("saveNow stores the exact current state ahead of the one-minute cadence", async () => {
  const { slots, recovery } = recoveryFixture();
  const state = createGame(12);
  await recovery.begin(state);
  for (let i = 0; i < 25; i++) step(state);
  expect(state.tick).toBeLessThan(RECOVERY_INTERVAL);

  expect(recovery.saveNow(state)).toBe(true);
  const saved = parseSavedGame(recoveryEntry(slots.get(RECOVERY_KEY)!)!.save);
  expect(saved.ok).toBe(true);
  if (!saved.ok) throw new Error(saved.reason);
  expect(saved.state.tick).toBe(state.tick);
  expect(hashState(saved.state)).toBe(hashState(state));

  // The regular cadence carries on from the forced save.
  const bytes = slots.get(RECOVERY_KEY);
  state.tick += RECOVERY_INTERVAL - 1;
  recovery.update(state, true);
  expect(slots.get(RECOVERY_KEY)).toBe(bytes);
  recovery.leave();
});

test("saveNow refuses states it does not own or that have ended, leaving storage alone", async () => {
  const { slots, recovery } = recoveryFixture();
  const state = createGame(3);
  expect(recovery.saveNow(state)).toBe(false); // Not begun.
  await recovery.begin(state);
  expect(recovery.saveNow(createGame(3))).toBe(false); // Another state.
  state.outcome = "blue";
  expect(recovery.saveNow(state)).toBe(false);
  expect(slots.has(RECOVERY_KEY)).toBe(false);
});
