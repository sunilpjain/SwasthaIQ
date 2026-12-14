/**
 * DIG-119: Cole's LMS method. A measurement x with the reference's L, M and S at that age gives
 * a z-score, and the z-score a centile. Fixed arithmetic, never AI.
 */

/** [x, L, M, S]: x is age in days, or length / height in cm. */
export type LmsRow = [number, number, number, number];

/** L, M and S at x, interpolated linearly between the two nearest rows; null outside the table. */
export function lmsAt(rows: LmsRow[], x: number): [number, number, number] | null {
  if (!rows.length || !Number.isFinite(x)) return null;
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  if (x < first[0] || x > last[0]) return null;
  let lo = 0;
  let hi = rows.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]![0] <= x) lo = mid;
    else hi = mid;
  }
  const a = rows[lo]!;
  const b = rows[hi]!;
  if (a[0] === x || a === b) return [a[1], a[2], a[3]];
  const t = (x - a[0]) / (b[0] - a[0]);
  return [a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2]), a[3] + t * (b[3] - a[3])];
}

/** z = ((x / M)^L − 1) / (L·S), or ln(x / M) / S when L is 0. */
export function lmsZ(x: number, l: number, m: number, s: number): number {
  if (Math.abs(l) < 1e-9) return Math.log(x / m) / s;
  return (Math.pow(x / m, l) - 1) / (l * s);
}

/** The value at a z-score (used to draw the centile lines). */
export function lmsValue(z: number, l: number, m: number, s: number): number {
  if (Math.abs(l) < 1e-9) return m * Math.exp(s * z);
  return m * Math.pow(1 + l * s * z, 1 / l);
}

/** Standard normal cumulative probability (Abramowitz and Stegun 7.1.26, error < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** The z-score of a centile (bisection on normalCdf; for drawing lines). */
export function centileZ(centile: number): number {
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) * 100 < centile) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
