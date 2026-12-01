/**
 * Pure timing and alpha helpers for auto-fading temporary presentation ink.
 */

export const INK_HOLD_MS = 3500;
export const INK_FADE_MS = 1500;

/**
 * Computes stroke opacity in [0, 1] at timestamp `now`.
 * Active strokes (`endedAt == null`) or non-fading strokes (`autoFade === false`)
 * remain fully opaque.
 * @param {{ endedAt: number | null, autoFade?: boolean }} stroke
 * @param {number} now
 * @param {number} [holdMs=INK_HOLD_MS]
 * @param {number} [fadeMs=INK_FADE_MS]
 * @returns {number}
 */
export function computeStrokeAlpha(stroke, now, holdMs = INK_HOLD_MS, fadeMs = INK_FADE_MS) {
  if (!stroke || stroke.autoFade === false || stroke.endedAt == null) {
    return 1;
  }
  const elapsed = now - stroke.endedAt;
  if (elapsed <= holdMs) {
    return 1;
  }
  if (elapsed >= holdMs + fadeMs) {
    return 0;
  }
  const progress = (elapsed - holdMs) / fadeMs;
  return Math.max(0, 1 - progress * progress);
}
