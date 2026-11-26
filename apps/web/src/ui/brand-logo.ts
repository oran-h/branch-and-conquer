/**
 * Tactical Branch & Conquer emblem: an armored hex-shield framing a branching
 * command chevron converging into an upward tactical spearhead.
 */
const BRAND_CREST_SVG = `<svg class="brand-crest" viewBox="0 0 40 40" aria-hidden="true">
  <defs>
    <linearGradient id="bac-shield" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2c3a2b"/>
      <stop offset="100%" stop-color="#131a13"/>
    </linearGradient>
    <linearGradient id="bac-spear" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#b6ff6e"/>
      <stop offset="100%" stop-color="#69d93a"/>
    </linearGradient>
  </defs>
  <polygon points="20,2 36,9 36,24 20,38 4,24 4,9" fill="url(#bac-shield)" stroke="#758f68" stroke-width="1.6"/>
  <polygon points="20,5 33,11 33,23 20,34.5 7,23 7,11" fill="none" stroke="#b9d38b33" stroke-width="1"/>
  <path d="M12 27V18.5L20 12.5" fill="none" stroke="#d9e5cc" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M28 27V18.5L20 12.5" fill="none" stroke="#8fb07a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M20 29V11M14.5 16L20 9.5L25.5 16" fill="none" stroke="url(#bac-spear)" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="12" cy="27.2" r="2" fill="#e8c66a"/>
  <circle cx="28" cy="27.2" r="2" fill="#8fb07a"/>
</svg>`;

/** Compact horizontal lockup used in the 48px match top bar. */
export function topbarBrand(): string {
  return `<a class="brand" href="/" aria-label="Branch and Conquer home">${BRAND_CREST_SVG}<span class="brand-wordmark">BRANCH <i>&amp;</i> CONQUER</span></a>`;
}

/** Full tactical lockup used in the Start Screen header. */
export function startScreenBrand(): string {
  return `<div class="start-brand">${BRAND_CREST_SVG}<div class="start-brand-text"><span class="start-brand-title">BRANCH <i>&amp;</i> CONQUER</span><span class="start-brand-sub">REAL-TIME STRATEGY</span></div></div>`;
}
