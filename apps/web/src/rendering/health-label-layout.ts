interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Place the number and its bar together; separate labels for crowded units. */
export function placeHealthLabel(
  anchorX: number,
  anchorY: number,
  width: number,
  height: number,
  viewport: Bounds,
  occupied: Bounds[],
): Bounds {
  const maxLeft = Math.max(viewport.left, viewport.right - width);
  const maxTop = Math.max(viewport.top, viewport.bottom - height);
  const left = Math.max(viewport.left, Math.min(maxLeft, anchorX - width / 2));
  const top = Math.max(viewport.top, Math.min(maxTop, anchorY - height));
  const rect = { left, right: left + width, top, bottom: top + height };
  const overlaps = () =>
    occupied.some(
      (b) =>
        rect.left < b.right &&
        rect.right > b.left &&
        rect.top < b.bottom &&
        rect.bottom > b.top,
    );
  for (
    let row = 0;
    row < Math.ceil((viewport.bottom - viewport.top) / height);
    row++
  ) {
    for (const rowOffset of row ? [-row, row] : [0]) {
      rect.top = top + rowOffset * height;
      rect.bottom = rect.top + height;
      if (rect.top < viewport.top || rect.top > maxTop) continue;
      for (const shift of [0, -width, width]) {
        rect.left = Math.max(viewport.left, Math.min(maxLeft, left + shift));
        rect.right = rect.left + width;
        if (!overlaps()) {
          occupied.push(rect);
          return rect;
        }
      }
    }
  }
  // An entirely full viewport still shows this unit's health at its anchor.
  Object.assign(rect, { left, right: left + width, top, bottom: top + height });
  occupied.push(rect);
  return rect;
}
