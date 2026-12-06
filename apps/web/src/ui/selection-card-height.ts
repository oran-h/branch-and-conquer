/**
 * Floors the selection card at its full content height (#861 / #939): portrait
 * row plus primary orders. The card itself does not shrink or scroll; production
 * yields height instead so More orders is never clipped.
 */
export function bindSelectionCardHeight(): void {
  const card = document.querySelector<HTMLElement>(".selection-panel")!;
  const hero = card.querySelector<HTMLElement>(".selection-hero")!;
  const tunnels = card.querySelector<HTMLElement>("#tunnel-panel")!;
  const orders = card.querySelector<HTMLElement>(".order-actions")!;
  let frame = 0;
  const update = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = 0;
      const style = getComputedStyle(card);
      const chrome =
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth);
      let content = 0;
      for (const child of card.children) {
        if (!(child instanceof HTMLElement)) continue;
        if (getComputedStyle(child).display === "none") continue;
        content += child.offsetHeight;
      }
      const needed = Math.ceil(content + chrome);
      card.style.setProperty("--selection-card-min", `${needed}px`);
      card.style.setProperty("--selection-hero-clear", "0px");
    });
  };
  const tray = document.getElementById("more-orders-panel");
  const observer = new ResizeObserver(update);
  observer.observe(hero);
  observer.observe(tunnels);
  observer.observe(orders);
  if (tray) observer.observe(tray);
  new MutationObserver(update).observe(orders, {
    attributes: true,
    attributeFilter: ["hidden", "style", "class"],
  });
  if (tray)
    new MutationObserver(update).observe(tray, {
      attributes: true,
      attributeFilter: ["hidden", "class", "style"],
    });
  new MutationObserver(update).observe(card, {
    attributes: true,
    attributeFilter: ["class", "hidden"],
    childList: true,
    subtree: true,
  });
  update();
}
