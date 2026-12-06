/**
 * Toggle one friendly unit without changing the relative order of
 * the other selected entities. Keep selection IDs unique.
 */
export function toggleSelectedUnit(
  selected: readonly number[],
  unitId: number,
): number[] {
  const unique = [...new Set(selected)];

  return unique.includes(unitId)
    ? unique.filter((id) => id !== unitId)
    : [...unique, unitId];
}
