/**
 * Keeps the selection card at least as tall as its top row (#861): the
 * portrait, name, health and activity line. The card is the first part of
 * the Command panel to give up height, and its lower rows and order buttons
 * scroll inside it, but the top row always stays in view. A shield, an
 * upgrade badge or a longer activity line makes that row taller, so the
 * minimum follows its measured size rather than a fixed number.
 */
export function bindSelectionCardHeight(): void {
  const card = document.querySelector<HTMLElement>(".selection-panel")!;
  const hero = card.querySelector<HTMLElement>(".selection-hero")!;
  const tunnels = card.querySelector<HTMLElement>("#tunnel-panel")!;
  const update = () => {
    const style = getComputedStyle(card);
    // From the card's top edge to the bottom of the row, wherever the card
    // is scrolled, plus the padding and border below it.
    const top = card.getBoundingClientRect().top - card.scrollTop;
    const bottom =
      hero.getBoundingClientRect().bottom -
      top +
      parseFloat(style.paddingBottom) +
      parseFloat(style.borderBottomWidth);
    card.style.setProperty("--selection-card-min", `${Math.ceil(bottom)}px`);
  };
  // The row's size changes with its contents and the window's size tier; the
  // tunnel routes shown above it move it down.
  const observer = new ResizeObserver(update);
  observer.observe(hero);
  observer.observe(tunnels);
}
