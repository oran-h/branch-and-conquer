import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type * as Music from "../../apps/web/src/music";

const backend = vi.hoisted(() => ({
  enabled: true,
  output: undefined as unknown,
}));
vi.mock("../../apps/web/src/audio", () => ({
  audible: () => backend.enabled,
  channel: () => backend.output,
}));
let music: typeof Music;
let context: {
  currentTime: number;
  createBufferSource: ReturnType<typeof vi.fn>;
  decodeAudioData: ReturnType<typeof vi.fn>;
};
let nodes: {
  context: typeof context;
  buffer: unknown;
  loop: boolean;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}[];
const buffer = { duration: 120 };
const input = {};
const response = () => ({
  ok: true,
  arrayBuffer: async () => new ArrayBuffer(8),
});

beforeEach(async () => {
  vi.resetModules();
  backend.enabled = true;
  nodes = [];
  context = {
    currentTime: 0,
    decodeAudioData: vi.fn(async () => buffer),
    createBufferSource: vi.fn(() => {
      const node = {
        context,
        buffer: undefined as unknown,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      nodes.push(node);
      return node;
    }),
  };
  backend.output = { context, input };
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => response()),
  );
  music = await import("../../apps/web/src/music");
});
afterEach(() => {
  music.updateMusic("stopped");
  vi.unstubAllGlobals();
});
const loaded = () => vi.waitFor(() => expect(music.musicRunning()).toBe(true));

test("one original buffer loops directly through Music; repeated frames cannot duplicate it", async () => {
  music.updateMusic("playing");
  await loaded();
  for (let frame = 0; frame < 100; frame++) music.updateMusic("playing");
  expect(fetch).toHaveBeenCalledOnce();
  expect(context.decodeAudioData).toHaveBeenCalledOnce();
  expect(nodes).toHaveLength(1);
  expect(nodes[0]!.buffer).toBe(buffer);
  expect(nodes[0]!.loop).toBe(true);
  expect(nodes[0]!.connect).toHaveBeenCalledExactlyOnceWith(input);
  expect(nodes[0]!.start).toHaveBeenCalledExactlyOnceWith(0, 0);
  expect(nodes[0]!.stop).not.toHaveBeenCalled();
});

test("pause and music mute retain sample-clock position; restart rewinds without decoding again", async () => {
  music.updateMusic("playing");
  await loaded();
  context.currentTime = 7.5;
  music.updateMusic("paused");
  expect(music.musicStatus().position).toBe(7.5);
  expect(nodes[0]!.stop).toHaveBeenCalledOnce();
  expect(nodes[0]!.disconnect).toHaveBeenCalledOnce();
  context.currentTime = 40;
  music.updateMusic("playing");
  expect(nodes[1]!.start).toHaveBeenCalledExactlyOnceWith(0, 7.5);
  context.currentTime = 42;
  backend.enabled = false;
  music.updateMusic("playing");
  expect(music.musicRunning()).toBe(false);
  backend.enabled = true;
  music.updateMusic("playing");
  expect(nodes[2]!.start).toHaveBeenCalledExactlyOnceWith(0, 9.5);
  music.updateMusic("stopped");
  music.updateMusic("playing");
  expect(nodes[3]!.start).toHaveBeenCalledExactlyOnceWith(0, 0);
  expect(context.decodeAudioData).toHaveBeenCalledOnce();
});

test("pause after a loop resumes at the wrapped position instead of the file end", async () => {
  music.updateMusic("playing");
  await loaded();
  context.currentTime = 123;
  music.updateMusic("paused");
  expect(music.musicStatus().position).toBe(3);
  music.updateMusic("playing");
  expect(nodes[1]!.start).toHaveBeenCalledExactlyOnceWith(0, 3);
});

test.each(["paused", "stopped", "hidden", "muted"] as const)(
  "a late load cannot start after %s",
  async (state) => {
    let complete!: (value: ReturnType<typeof response>) => void;
    vi.mocked(fetch).mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve as typeof complete;
        }),
    );
    music.updateMusic("playing");
    if (state === "hidden") Object.assign(document, { hidden: true });
    else if (state === "muted") backend.enabled = false;
    else music.updateMusic(state);
    complete(response());
    await vi.waitFor(() => expect(music.musicStatus().loading).toBe(false));
    expect(nodes).toHaveLength(0);
    Object.assign(document, { hidden: false });
    backend.enabled = true;
    music.updateMusic("playing");
    expect(nodes).toHaveLength(1);
    expect(fetch).toHaveBeenCalledOnce();
  },
);

test("HTTP failure is contained, does not retry each frame, and a new match may retry", async () => {
  vi.mocked(fetch).mockResolvedValueOnce({
    ok: false,
    status: 503,
  } as Response);
  music.updateMusic("playing");
  await vi.waitFor(() => expect(music.musicStatus().error).toContain("503"));
  for (let frame = 0; frame < 20; frame++) music.updateMusic("playing");
  expect(fetch).toHaveBeenCalledOnce();
  expect(nodes).toHaveLength(0);
  music.updateMusic("stopped");
  music.updateMusic("playing");
  await loaded();
  expect(fetch).toHaveBeenCalledTimes(2);
});
