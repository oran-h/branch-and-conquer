import { expect, test, vi } from "vitest";
import {
  createGame,
  hashState,
  step,
  submitCommand,
} from "../../packages/simulation/src";
import {
  RECOVERY_INTERVAL,
  RECOVERY_KEY,
  RecoveryCheckpoint,
  recoverableCheckpoint,
  recoveryEntry,
} from "../../apps/web/src/recovery/checkpoint";
import {
  SAVE_BEHAVIOR_VERSION,
  SAVE_KEY,
  type SaveStore,
} from "../../apps/web/src/saved-game";

function fixture() {
  const slots = new Map<string, string>([
    [SAVE_KEY, "manual-one"],
    [`${SAVE_KEY}-2`, "manual-two"],
    ["bac-records", "records"],
  ]);
  let held = false;
  let fail = false;
  const store: SaveStore = {
    getItem: (key) => slots.get(key) ?? null,
    setItem: (key, value) => {
      if (fail) throw new DOMException("Storage full", "QuotaExceededError");
      slots.set(key, value);
    },
    removeItem: (key) => {
      slots.delete(key);
    },
  };
  const acquire = async () => {
    if (held) return null;
    held = true;
    return () => {
      held = false;
    };
  };
  let id = 0;
  const notify = vi.fn();
  const confirmReplacement = vi.fn(async () => true);
  const manager = () =>
    new RecoveryCheckpoint({
      store,
      acquire,
      notify,
      confirmReplacement,
      id: () => `match-${++id}`,
    });
  return {
    slots,
    manager,
    notify,
    confirmReplacement,
    fail: () => {
      fail = true;
    },
  };
}

test("one checkpoint per elapsed minute, paused/excluded states, and exact continuation without touching manual slots", async () => {
  const f = fixture();
  const recovery = f.manager();
  const state = createGame(77);
  await recovery.begin(state);
  state.tick = RECOVERY_INTERVAL - 1;
  recovery.update(state, true);
  expect(f.slots.has(RECOVERY_KEY)).toBe(false);
  state.tick++;
  recovery.update(state, false);
  expect(f.slots.has(RECOVERY_KEY)).toBe(false);
  // A pending legal order proves this restores actual executable state.
  expect(
    submitCommand(state, {
      type: "produce",
      playerId: 0,
      tick: state.tick + 2,
      headquartersId: 1,
      kind: "soldier",
    }).ok,
  ).toBe(true);
  const before = hashState(state);
  recovery.update(state, true);
  expect(hashState(state)).toBe(before);
  const saved = f.slots.get(RECOVERY_KEY)!;
  recovery.update(state, true);
  expect(f.slots.get(RECOVERY_KEY)).toBe(saved);
  recovery.leave(); // Intentional menu exit keeps it.
  expect(f.slots.get(RECOVERY_KEY)).toBe(saved);
  const result = await recovery.recover();
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  expect(hashState(result.state)).toBe(before);
  for (let i = 0; i < 30; i++) {
    step(state);
    step(result.state);
  }
  expect(hashState(result.state)).toBe(hashState(state));
  result.state.outcome = "red";
  recovery.update(result.state, true);
  expect(f.slots.has(RECOVERY_KEY)).toBe(false);
  for (const [key, value] of [
    [SAVE_KEY, "manual-one"],
    [`${SAVE_KEY}-2`, "manual-two"],
    ["bac-records", "records"],
  ])
    expect(f.slots.get(key!)).toBe(value);

  await recovery.begin(createGame(), true); // Tutorial-origin practice.
  expect(recovery.active).toBe(false);
  const laboratory = createGame();
  laboratory.mode = "laboratory";
  await recovery.begin(laboratory);
  expect(recovery.active).toBe(false);
});

test("quota failures retain previous bytes, notify once, and never mutate the live state", async () => {
  const f = fixture();
  const recovery = f.manager();
  const state = createGame();
  await recovery.begin(state);
  state.tick = RECOVERY_INTERVAL;
  recovery.update(state, true);
  const previous = new Map(f.slots);
  f.fail();
  for (let i = 0; i < 3; i++) {
    state.tick += RECOVERY_INTERVAL;
    const before = hashState(state);
    recovery.update(state, true);
    expect(hashState(state)).toBe(before);
  }
  expect(f.slots).toEqual(previous);
  expect(f.notify).toHaveBeenCalledTimes(1);
  expect(f.notify.mock.calls[0]![0]).toContain("storage is full");
  recovery.leave();
});

test("exclusive ownership blocks other tabs, permits recovery after owner loss, and requires consent to replace", async () => {
  const f = fixture();
  const a = f.manager(),
    b = f.manager();
  const state = createGame();
  await a.begin(state);
  state.tick = RECOVERY_INTERVAL;
  a.update(state, true);
  const original = f.slots.get(RECOVERY_KEY)!;
  await b.begin(createGame());
  expect(b.active).toBe(false);
  expect(await b.dismiss(original)).toBe(false);
  expect(f.confirmReplacement).not.toHaveBeenCalled();
  expect(f.slots.get(RECOVERY_KEY)).toBe(original);
  a.leave(); // Browser lock release on owner disappearance.
  expect((await b.recover()).ok).toBe(true);
  expect(b.active).toBe(true);
  b.leave();
  f.confirmReplacement.mockResolvedValueOnce(false);
  const replacement = createGame(99);
  await b.begin(replacement);
  expect(b.active).toBe(false);
  expect(f.slots.get(RECOVERY_KEY)).toBe(original);
  await b.begin(replacement);
  expect(b.active).toBe(true);
  expect(f.slots.get(RECOVERY_KEY)).toBe(original); // Consent does not erase it.
  replacement.tick = RECOVERY_INTERVAL;
  b.update(replacement, true);
  const newer = f.slots.get(RECOVERY_KEY)!;
  expect(recoveryEntry(newer)?.match).not.toBe(recoveryEntry(original)?.match);
  state.outcome = "blue";
  a.leave(); // Delayed old-session cleanup cannot delete the replacement.
  expect(f.slots.get(RECOVERY_KEY)).toBe(newer);
  b.leave();
  expect(await a.dismiss(original)).toBe(false);
  expect(await a.dismiss(newer)).toBe(true);
});

test("bad/incompatible recovery is refused intact, and cancelled asynchronous acquisition releases ownership", async () => {
  const f = fixture();
  const manager = f.manager();
  for (const text of ["broken", JSON.stringify({ match: "x", save: "{}" })]) {
    f.slots.set(RECOVERY_KEY, text);
    expect((await manager.recover()).ok).toBe(false);
    expect(manager.active).toBe(false);
    expect(f.slots.get(RECOVERY_KEY)).toBe(text);
  }
  f.slots.delete(RECOVERY_KEY);
  const state = createGame();
  await manager.begin(state);
  state.tick = RECOVERY_INTERVAL;
  manager.update(state, true);
  manager.leave();
  const entry = recoveryEntry(f.slots.get(RECOVERY_KEY)!)!;
  const validSave = JSON.parse(entry.save) as Record<string, unknown>;
  expect(validSave.behaviorVersion).toBe(SAVE_BEHAVIOR_VERSION);
  entry.save = JSON.stringify({
    ...validSave,
    rules: "different",
  });
  const incompatible = JSON.stringify(entry);
  f.slots.set(RECOVERY_KEY, incompatible);
  expect(await manager.recover()).toMatchObject({
    ok: false,
    reason: expect.stringContaining("different game rules"),
  });
  expect(f.slots.get(RECOVERY_KEY)).toBe(incompatible);

  // Behavior-only prior/mismatched envelopes keep the stored checkpoint intact
  // and refuse with a version explanation rather than calling it damaged (#850).
  const unversionedSave = { ...validSave };
  delete unversionedSave.behaviorVersion;
  for (const outdatedSave of [
    unversionedSave,
    { ...validSave, behaviorVersion: 1 },
    { ...validSave, behaviorVersion: SAVE_BEHAVIOR_VERSION + 1 },
  ]) {
    const outdated = JSON.stringify({
      ...entry,
      save: JSON.stringify(outdatedSave),
    });
    f.slots.set(RECOVERY_KEY, outdated);
    expect(recoverableCheckpoint(outdated)).toBeNull();
    const res = await manager.recover();
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error("Expected behavior version refusal");
    expect(res.reason).toContain("version");
    expect(res.reason).not.toContain("damaged");
    expect(manager.active).toBe(false);
    expect(f.slots.get(RECOVERY_KEY)).toBe(outdated);
  }

  const release = vi.fn();
  let acquired!: (release: () => void) => void;
  const delayed = new RecoveryCheckpoint({
    store: { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() },
    acquire: () =>
      new Promise((resolve) => {
        acquired = resolve;
      }),
    confirmReplacement: async () => true,
    notify: vi.fn(),
  });
  const pending = delayed.begin(createGame());
  delayed.leave();
  acquired(release);
  await pending;
  expect(delayed.active).toBe(false);
  expect(release).toHaveBeenCalledOnce();
});
