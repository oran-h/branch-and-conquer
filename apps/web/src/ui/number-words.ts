const WORDS = ["no", "one", "two", "three", "four", "five"];

/** Small counts spelled out for player-facing text; larger ones stay digits. */
export function countWord(count: number): string {
  return WORDS[count] ?? String(count);
}
