/**
 * Notices when a newer build of the game is live (#816). The site is
 * redeployed many times a day, and a tab keeps running the build it loaded:
 * its replays only open on that exact build, and its bug reports describe
 * old code. This only tells the player; it never reloads by itself.
 *
 * Browser presentation state only: nothing here touches the match.
 */

/** No check in the first minute after the page loads. */
export const FIRST_CHECK_DELAY_MS = 60_000;
/** At most one check this often while the tab is visible. */
export const CHECK_INTERVAL_MS = 5 * 60_000;

const REVISION = /^[0-9a-f]{7,64}$/i;

/**
 * The revision in a `build-info.json` payload, or null for anything else
 * (an HTML fallback page, a captive portal, a truncated response).
 */
export function parseRevision(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const revision = (value as { revision?: unknown }).revision;
  return typeof revision === "string" && REVISION.test(revision)
    ? revision.toLowerCase()
    : null;
}

interface Dependencies {
  /** The revision this tab is running (`BUILD_INFO.revision`). */
  current: string;
  /** The live revision, or null when it can't be read. Must not throw. */
  fetchRevision: () => Promise<string | null>;
  /** The revision to announce (`pending`) changed. */
  onChange: () => void;
  now?: () => number;
}

export class VersionWatch {
  private readonly now: () => number;
  private readonly startedAt: number;
  private lastCheck: number | null = null;
  private inFlight = false;
  private announced: string | null = null;
  private dismissed: string | null = null;

  constructor(private readonly dependencies: Dependencies) {
    this.now = dependencies.now ?? (() => Date.now());
    this.startedAt = this.now();
  }

  /** Development and source-archive builds have no real revision to compare. */
  get enabled(): boolean {
    return REVISION.test(this.dependencies.current);
  }

  /** The newer revision being shown, or null. */
  get pending(): string | null {
    return this.announced !== this.dismissed ? this.announced : null;
  }

  /**
   * Checks when it is due: the tab is visible, the first minute has passed,
   * and the last check was at least `CHECK_INTERVAL_MS` ago. Call it on a
   * timer and when the tab becomes visible; it spaces the requests itself.
   */
  async poll(visible: boolean): Promise<void> {
    if (!this.enabled || !visible || this.inFlight) return;
    const now = this.now();
    if (now - this.startedAt < FIRST_CHECK_DELAY_MS) return;
    if (this.lastCheck !== null && now - this.lastCheck < CHECK_INTERVAL_MS)
      return;
    await this.check();
  }

  /** Checks now, ignoring the spacing (also used by browser tests). */
  async check(): Promise<void> {
    if (!this.enabled || this.inFlight) return;
    this.lastCheck = this.now();
    this.inFlight = true;
    let live: string | null;
    try {
      live = await this.dependencies.fetchRevision();
    } catch {
      live = null;
    } finally {
      this.inFlight = false;
    }
    const current = this.dependencies.current.toLowerCase();
    if (!live) return;
    if (live === current) {
      // The site went back to this tab's build (a rollback): nothing newer
      // is live any more, so stop announcing one.
      if (this.announced === null) return;
      this.announced = null;
      this.dependencies.onChange();
      return;
    }
    if (live === this.announced || live === this.dismissed) return;
    this.announced = live;
    this.dependencies.onChange();
  }

  /** Hides the notice until a revision other than this one appears. */
  dismiss(): void {
    this.dismissed = this.announced;
  }
}

/** Reads the live revision; any failure is "unknown", never an error. */
export async function fetchLiveRevision(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return null;
    return parseRevision(await response.json());
  } catch {
    return null;
  }
}
