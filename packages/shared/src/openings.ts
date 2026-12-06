/** Skirmish starting rosters. Missing snapshot metadata means Standard. */
export const OPENING_KINDS = [
  "standard",
  "economy",
  "armored-defense",
] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];
export function isOpeningKind(value: unknown): value is OpeningKind {
  return OPENING_KINDS.some((kind) => kind === value);
}
