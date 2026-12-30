// Small helpers shared by both films. A film is a function of time: `seek(seconds)` draws exactly one moment,
// so every frame can be rendered without dropped frames.
export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (from, to, share) => from + (to - from) * share;
/** 0 before `start`, 1 after `start + length`, smooth in between. */
export const ease = (time, start, length) => {
  const x = clamp((time - start) / length);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};
/** Slightly overshoots, for things that land. */
export const pop = (time, start, length) => {
  const x = clamp((time - start) / length);
  return x === 0 ? 0 : 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
};
