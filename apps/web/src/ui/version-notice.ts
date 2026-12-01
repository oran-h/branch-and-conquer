import { BUILD_INFO } from "../build-info";
import { VersionWatch, fetchLiveRevision } from "../version/version-watch";

/** How often the page asks the watch whether a check is due. */
const POLL_MS = 30_000;

/**
 * Shows "a new version is available" in the status bar (#816), which stays
 * visible on the main menu and during a match. Reload is offered only while
 * the main menu is showing, and re-checked when clicked, so it can never
 * discard a match, a replay or any other screen; elsewhere the notice only
 * says so. It never pauses or takes focus. The notice inserts its own
 * elements so the shared layout markup is unchanged.
 */
export function bindVersionNotice(): VersionWatch {
  const notice = document.createElement("div");
  notice.id = "version-notice";
  notice.className = "version-notice";
  notice.setAttribute("role", "status");
  notice.hidden = true;
  notice.innerHTML = `<span id="version-notice-text"></span>
    <button id="version-reload" type="button">Reload</button>
    <button id="version-dismiss" type="button" aria-label="Dismiss new version notice">Dismiss</button>`;
  // Before the control-hint toggle, so that button keeps its place at the
  // right end of the bar.
  const bar = document.querySelector(".statusbar");
  bar?.insertBefore(notice, document.getElementById("toggle-control-hint"));
  const text = notice.querySelector<HTMLElement>("#version-notice-text")!;
  const reload = notice.querySelector<HTMLButtonElement>("#version-reload")!;

  const menu = document.getElementById("start-screen");
  /** Reloading is safe only from the main menu: nothing else is running. */
  const onMenu = () => menu !== null && !menu.hidden;
  /** Writes only what changed, so the live region isn't re-announced. */
  const refresh = () => {
    const hidden = watch.pending === null;
    if (notice.hidden !== hidden) notice.hidden = hidden;
    if (hidden) return;
    const menuShowing = onMenu();
    if (reload.hidden === menuShowing) reload.hidden = !menuShowing;
    const message = menuShowing
      ? "A new version of the game is available."
      : "A new version of the game is available. Reload from the main menu to get it.";
    if (text.textContent !== message) text.textContent = message;
  };

  const watch = new VersionWatch({
    current: BUILD_INFO.revision,
    fetchRevision: () =>
      fetchLiveRevision(`${import.meta.env.BASE_URL}build-info.json`),
    onChange: refresh,
  });
  if (!watch.enabled) return watch;

  reload.addEventListener("click", () => {
    // Checked again at the click: the menu may have closed since the button
    // was drawn (a match started in the same moment), and then it does nothing.
    if (!onMenu()) {
      refresh();
      return;
    }
    window.location.reload();
  });
  notice.querySelector("#version-dismiss")!.addEventListener("click", () => {
    watch.dismiss();
    refresh();
  });

  const poll = () => void watch.poll(!document.hidden);
  document.addEventListener("visibilitychange", poll);
  window.setInterval(poll, POLL_MS);
  // Follow the main menu as it opens and closes (a match, the laboratory, a
  // replay or a recovered match all close it), so Reload is withdrawn at once.
  if (menu)
    new MutationObserver(refresh).observe(menu, {
      attributes: true,
      attributeFilter: ["hidden"],
    });
  active = watch;
  return watch;
}

let active: VersionWatch | null = null;

/** The page's version watch, for the development test hook. */
export function versionWatch(): VersionWatch | null {
  return active;
}
