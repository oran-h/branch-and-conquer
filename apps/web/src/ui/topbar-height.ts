/**
 * Keeps --topbar-height equal to the bar's real height. The bar wraps onto
 * more rows on a narrow screen (styles/topbar-fit.css), and the full-screen
 * overlays start below it. It is 48px otherwise, the value in base.css.
 */
export function bindTopbarHeight(): void {
  const topbar = document.querySelector(".topbar");
  if (!topbar) return;
  const sync = () =>
    document.documentElement.style.setProperty(
      "--topbar-height",
      `${topbar.getBoundingClientRect().height}px`,
    );
  new ResizeObserver(sync).observe(topbar);
  sync();
}
