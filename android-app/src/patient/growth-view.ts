import {
  growthChart,
  growthFalls,
  growthLines,
  latestGrowth,
  type Child,
  type GrowthChart,
  type GrowthLine,
  type GrowthMeasure,
  type GrowthVisit,
} from '@swasthyaiq/shared';

/**
 * DIG-119: what the Growth card and chart show. Centiles come from shared code (WHO / IAP tables);
 * this only lays them out.
 */

/** "Weight 8.2 kg · 25th centile". */
export const growthLineText = (l: GrowthLine) => `${l.value} · ${l.centile}`;

export interface GrowthCard {
  date: string | null;
  lines: GrowthLine[];
  falls: string[];
}

export function growthCard(visits: GrowthVisit[], child: Child): GrowthCard {
  const latest = latestGrowth(visits);
  if (!latest) return { date: null, lines: [], falls: [] };
  return { date: latest.date, lines: growthLines(latest, child), falls: growthFalls(visits, child) };
}

/** The readings for this visit, from the note being written (weight from the vitals). */
export function consultGrowth(
  value: (key: string) => string,
  keys: { weight: string; length: string; height: string; head: string },
  num: (v: string) => number | null,
  date: string,
): GrowthVisit {
  return {
    visitId: 'this',
    date,
    weightKg: num(value(keys.weight)),
    lengthCm: num(value(keys.length)),
    heightCm: num(value(keys.height)),
    headCm: num(value(keys.head)),
  };
}

export type ChartMeasure = Exclude<GrowthMeasure, 'weightForStature'>;
export const CHART_MEASURES: { measure: ChartMeasure; label: string }[] = [
  { measure: 'weight', label: 'Weight' },
  { measure: 'stature', label: 'Length / height' },
  { measure: 'head', label: 'Head' },
  { measure: 'bmi', label: 'BMI' },
];

export interface Segment {
  key: string;
  left: number;
  top: number;
  width: number;
  angle: number;
  /** The 50th line is drawn darker. */
  middle: boolean;
}

export interface Dot {
  key: string;
  left: number;
  top: number;
  date: string;
  y: number;
}

export interface ChartLayout {
  segments: Segment[];
  dots: Dot[];
  labels: { key: string; text: string; top: number }[];
  xTicks: { key: string; text: string; left: number }[];
  yTicks: { key: string; text: string; top: number }[];
}

/**
 * Pixel positions for the centile lines (short straight segments, rotated) and the child's points.
 * Plain Views draw them, so the chart needs no native chart library and goes out over the air.
 */
export function chartLayout(chart: GrowthChart, width: number, height: number): ChartLayout {
  const xs = chart.curves.flatMap((c) => c.points.map((p) => p[0]));
  const ys = [...chart.curves.flatMap((c) => c.points.map((p) => p[1])), ...chart.points.map((p) => p.y)];
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.floor(Math.min(...ys)), Math.ceil(Math.max(...ys))];
  const px = (x: number) => ((x - x0) / (x1 - x0 || 1)) * width;
  const py = (y: number) => height - ((y - y0) / (y1 - y0 || 1)) * height;

  const segments: Segment[] = [];
  chart.curves.forEach((c, ci) => {
    for (let i = 1; i < c.points.length; i++) {
      const [ax, ay] = [px(c.points[i - 1]![0]), py(c.points[i - 1]![1])];
      const [bx, by] = [px(c.points[i]![0]), py(c.points[i]![1])];
      const len = Math.hypot(bx - ax, by - ay);
      segments.push({
        key: `${ci}-${i}`,
        left: (ax + bx) / 2 - len / 2,
        top: (ay + by) / 2,
        width: len,
        angle: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI,
        middle: c.label === '50th',
      });
    }
  });
  const labels = chart.curves.map((c, i) => ({
    key: c.label,
    text: c.label,
    top: py(c.points[c.points.length - 1]![1]),
    i,
  }));
  const dots = chart.points.map((p, i) => ({
    key: `${p.date}-${i}`,
    left: px(p.x),
    top: py(p.y),
    date: p.date,
    y: p.y,
  }));
  const years: number[] = [];
  // The WHO tables end a day short of 5 years (1826 days): still label 5.
  for (let y = Math.ceil(x0); y <= Math.floor(x1 + 0.01); y += x1 - x0 > 8 ? 2 : 1) years.push(y);
  const step = Math.max(1, Math.round((y1 - y0) / 5));
  const yTicks: ChartLayout['yTicks'] = [];
  for (let v = y0; v <= y1; v += step) yTicks.push({ key: String(v), text: String(v), top: py(v) });
  return {
    segments,
    dots,
    labels: labels.map(({ key, text, top }) => ({ key, text, top })),
    xTicks: years.map((y) => ({ key: String(y), text: `${y} y`, left: px(y) })),
    yTicks,
  };
}

export { growthChart };
