/**
 * Pure zoom calculation helpers for Ctrl+Wheel / trackpad pinch PDF zooming.
 */

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5.0;

/**
 * Computes the next PDF zoom scale from a wheel event's deltaY and deltaMode.
 * @param {number} currentScale
 * @param {number} deltaY
 * @param {number} [deltaMode=0]
 * @returns {number}
 */
export function computeWheelZoomScale(currentScale, deltaY, deltaMode = 0) {
  if (!Number.isFinite(currentScale) || currentScale <= 0) {
    return 1;
  }
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return currentScale;
  }

  let normalizedDelta = deltaY;
  if (deltaMode === 1) {
    normalizedDelta *= 16;
  } else if (deltaMode === 2) {
    normalizedDelta *= 120;
  }

  const clampedDelta = Math.max(-120, Math.min(120, normalizedDelta));
  const rawNext = currentScale * Math.exp(-clampedDelta * 0.0014);
  const clampedScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawNext));
  return Math.round(clampedScale * 1000) / 1000;
}
