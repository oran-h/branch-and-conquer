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
    const heroRect = hero.getBoundingClientRect();
    const heroSticky = getComputedStyle(hero).position === "sticky";
    const borderAndPaddingBottom =
      parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
    // Keep the card at least tall enough for #tunnel-panel + .selection-hero.
    // When .selection-hero is sticky inside a scrolled card, subtract scrollTop
    // would double-count the scroll offset, so measure layout heights directly.
    const bottom = heroSticky
      ? (tunnels.hidden ? 0 : tunnels.offsetHeight) +
        hero.offsetHeight +
        parseFloat(style.borderTopWidth) +
        borderAndPaddingBottom
      : heroRect.bottom -
        (card.getBoundingClientRect().top - card.scrollTop) +
        borderAndPaddingBottom;
    card.style.setProperty("--selection-card-min", `${Math.ceil(bottom)}px`);
    card.style.setProperty(
      "--selection-hero-clear",
      heroSticky ? `${Math.ceil(heroRect.height)}px` : "0px",
    );
  };
  // The row's size changes with its contents and the window's size tier; the
  // tunnel routes shown above it move it down.
  const observer = new ResizeObserver(update);
  observer.observe(hero);
  observer.observe(tunnels);
}
