// Keeps committed production screenshots small enough for the game-history
// branch. Quality steps down only when a frame is over budget, so simple
// frames keep the highest quality the budget allows.
export const MAX_CAPTURE_BYTES = 350_000;
export const JPEG_QUALITIES = [78, 70, 62, 54, 46];

/**
 * @param {(quality: number) => Promise<Uint8Array>} takeJpeg
 * @param {number} [limit]
 * @returns {Promise<{ image: Uint8Array, quality: number }>}
 */
export async function jpegUnderBudget(takeJpeg, limit = MAX_CAPTURE_BYTES) {
  let last = null;
  for (const quality of JPEG_QUALITIES) {
    const image = await takeJpeg(quality);
    if (image.length <= limit) return { image, quality };
    last = { size: image.length, quality };
  }
  throw new Error(
    `Capture is ${last.size} bytes even at JPEG quality ${last.quality}; limit is ${limit}`,
  );
}
