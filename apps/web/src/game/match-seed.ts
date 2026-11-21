/**
 * The seed `?seed=<uint32>` in the page URL fixes for every match, or null
 * when the URL has none or an invalid one. Read once per page.
 */
const urlSeed: number | null = (() => {
  const text =
    typeof location === "undefined"
      ? null
      : new URLSearchParams(location.search).get("seed");
  if (text === null || !/^\d{1,10}$/.test(text)) return null;
  const seed = Number(text);
  return seed <= 0xffffffff ? seed : null;
})();

/**
 * The seed for a new match: the URL's seed when present (for tests and bug
 * reports), otherwise a fresh random 32-bit value, so supply drop sites and
 * terrain artwork differ from match to match.
 */
export function matchSeed(): number {
  return urlSeed ?? crypto.getRandomValues(new Uint32Array(1))[0]!;
}
