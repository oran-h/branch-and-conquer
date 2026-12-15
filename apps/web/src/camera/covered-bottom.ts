/**
 * Pixels along the bottom of the battlefield that the command sheet covers.
 * In Phone mode portrait the sidebar is a fixed bottom sheet (its handle, when
 * closed) drawn over the canvas; everywhere else it is a column beside it and
 * covers nothing. A headquarters placed at the canvas centre would sit lower
 * than the middle of what the player can see, so the start view allows for it.
 */
export function coveredBottomOfBattlefield(): number {
  const canvas = document.querySelector("#game canvas");
  const sheet = document.querySelector(".sidebar");
  if (!canvas || !sheet || getComputedStyle(sheet).position !== "fixed")
    return 0;
  const c = canvas.getBoundingClientRect();
  const s = sheet.getBoundingClientRect();
  return Math.max(0, Math.min(c.height, c.bottom - s.top));
}
