// Pixel operations for the baker, written out in plain arithmetic instead of
// using the 2D canvas. Canvas scaling and antialiasing differ between
// platforms; these functions give the same bytes everywhere.
//
// An image is { width, height, data }: straight (not premultiplied) RGBA
// bytes, top row first.

export function createImage(width, height = width) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/**
 * Averages each `factor` × `factor` block of a WebGL read-back into one pixel.
 * `source` is premultiplied RGBA with the bottom row first, as readPixels
 * returns it; the result is straight RGBA with the top row first.
 */
export function downsample(source, size, factor) {
  const image = createImage(size),
    wide = size * factor,
    samples = factor * factor;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let dy = 0; dy < factor; dy++) {
        const row = wide - 1 - (y * factor + dy);
        for (let dx = 0; dx < factor; dx++) {
          const i = (row * wide + x * factor + dx) * 4;
          r += source[i];
          g += source[i + 1];
          b += source[i + 2];
          a += source[i + 3];
        }
      }
      const o = (y * size + x) * 4;
      if (a === 0) continue;
      // Sums are premultiplied, so dividing by the alpha sum un-premultiplies.
      image.data[o] = Math.round((r * 255) / a);
      image.data[o + 1] = Math.round((g * 255) / a);
      image.data[o + 2] = Math.round((b * 255) / a);
      image.data[o + 3] = Math.round(a / samples);
    }
  return image;
}

const hex = (color) =>
  [1, 3, 5, 7].map((i) =>
    i < color.length ? parseInt(color.slice(i, i + 2), 16) : 255,
  );

/** Puts one straight-alpha color over a pixel ("source over"). */
function over(data, o, r, g, b, alpha) {
  if (alpha <= 0) return;
  const below = data[o + 3] / 255,
    out = alpha + below * (1 - alpha);
  for (const [k, value] of [r, g, b].entries())
    data[o + k] = Math.round(
      (value * alpha + data[o + k] * below * (1 - alpha)) / out,
    );
  data[o + 3] = Math.round(out * 255);
}

/** Blends a contact shadow from its center to a fully transparent edge. */
export function featheredEllipse(image, cx, cy, rx, ry, color) {
  const [r, g, b, a] = hex(color);
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const distance = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
      const falloff = Math.max(0, 1 - distance);
      over(image.data, (y * image.width + x) * 4, r, g, b, (a / 255) * falloff);
    }
}

/**
 * Draws an ellipse in `color` ("#rrggbb" or "#rrggbbaa"), filled or as a ring
 * `stroke` pixels wide. Edges are smoothed by testing a 4 × 4 grid of points
 * inside each pixel.
 */
export function ellipse(image, cx, cy, rx, ry, color, stroke = 0) {
  const [r, g, b, a] = hex(color),
    grid = 4;
  const inside = (px, py, grow) => {
    const dx = (px - cx) / (rx + grow),
      dy = (py - cy) / (ry + grow);
    return dx * dx + dy * dy <= 1;
  };
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      let hits = 0;
      for (let sy = 0; sy < grid; sy++)
        for (let sx = 0; sx < grid; sx++) {
          const px = x + (sx + 0.5) / grid,
            py = y + (sy + 0.5) / grid;
          if (stroke) {
            if (inside(px, py, stroke / 2) && !inside(px, py, -stroke / 2))
              hits++;
          } else if (inside(px, py, 0)) hits++;
        }
      if (hits)
        over(
          image.data,
          (y * image.width + x) * 4,
          r,
          g,
          b,
          ((a / 255) * hits) / (grid * grid),
        );
    }
}

/** Puts `top` over `image` at the same position. */
export function composite(image, top) {
  for (let o = 0; o < image.data.length; o += 4)
    over(
      image.data,
      o,
      top.data[o],
      top.data[o + 1],
      top.data[o + 2],
      top.data[o + 3] / 255,
    );
}

/**
 * The figure with a one-pixel outline in `color` around it, so it reads
 * against the ground.
 */
export function outlined(figure, color) {
  const [r, g, b] = hex(color),
    { width, height, data } = figure,
    image = createImage(width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let alpha = 0;
      for (const [dx, dy] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        alpha = Math.max(alpha, data[(ny * width + nx) * 4 + 3]);
      }
      over(image.data, (y * width + x) * 4, r, g, b, alpha / 255);
    }
  composite(image, figure);
  return image;
}

/** Copies `part` into `image` at the given upper-left pixel. */
export function paste(image, part, left, top = 0) {
  for (let y = 0; y < part.height; y++)
    image.data.set(
      part.data.subarray(y * part.width * 4, (y + 1) * part.width * 4),
      ((top + y) * image.width + left) * 4,
    );
}

function toHsl(r, g, b) {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min,
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r
      ? (g - b) / d + (g < b ? 6 : 0)
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12,
      a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

/** Color rules applied to the rendered pixels of terrain objects. */
const RECOLOR = {
  /** A muted crystal green, like the crystals drawn by hand before. */
  green(r, g, b) {
    const [, s, l] = toHsl(r, g, b);
    return fromHsl(0.22, s * 0.62, l * 0.84);
  },
  /**
   * An exhausted crystal: the crystal green darkened toward a dull grey-green
   * (0x6f7a6a), the tint the game used for an empty deposit.
   */
  depleted(r, g, b) {
    const [gr, gg, gb] = RECOLOR.green(r, g, b);
    return [(gr * 0x6f) / 255, (gg * 0x7a) / 255, (gb * 0x6a) / 255];
  },
  /**
   * Armor plating for the Heavy Harvester: the same hues, darker and less
   * saturated, so the team tint still shows on a heavier-looking hull.
   */
  armored(r, g, b) {
    const [h, s, l] = toHsl(r, g, b);
    return fromHsl(h, s * 0.72, l * 0.66);
  },
  /** Grey-green stone, like the rocks drawn by hand before. */
  stone(r, g, b) {
    const light = 0.3 * r + 0.59 * g + 0.11 * b;
    return [light * 0.92, light, light * 0.9];
  },
};

/** Applies a RECOLOR rule to every visible pixel of an image, in place. */
export function recolor(image, rule) {
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const out = RECOLOR[rule](d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
    for (let k = 0; k < 3; k++) d[i + k] = Math.round(out[k] * 255);
  }
  return image;
}
