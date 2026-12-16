import { GROWTH_FIELD, growthChart, growthNumber, type Child, type GrowthVisit } from '@swasthyaiq/shared';
import { chartLayout, consultGrowth, growthCard, growthLineText } from './growth-view';

const DOB = '2025-01-01';
const boy: Child = { sex: 'M', dateOfBirth: DOB };
const v = (date: string, o: Partial<GrowthVisit>): GrowthVisit => ({
  visitId: date,
  date,
  weightKg: null,
  lengthCm: null,
  heightCm: null,
  headCm: null,
  ...o,
});

describe('growth card and chart (DIG-119)', () => {
  it('shows the latest readings with centiles, and a fall across two lines', () => {
    const card = growthCard(
      [v('2025-07-02', { weightKg: 7.93 }), v('2026-01-01', { weightKg: 8.3, lengthCm: 74 })],
      boy,
    );
    expect(card.date).toBe('2026-01-01');
    expect(growthLineText(card.lines[0]!)).toMatch(/^Weight 8\.3 kg · \d+\w\w centile$/);
    expect(card.lines.map((l) => l.measure)).toEqual(['weight', 'stature', 'bmi', 'weightForStature']);
    expect(card.falls).toHaveLength(1);
    expect(growthCard([], boy)).toEqual({ date: null, lines: [], falls: [] });
    const noDob = growthCard([v('2026-01-01', { weightKg: 9 })], { sex: 'M', dateOfBirth: null });
    expect(growthLineText(noDob.lines[0]!)).toBe('Weight 9 kg · add date of birth for centile');
  });

  it('reads this visit’s readings from the note', () => {
    const fields: Record<string, string> = { [GROWTH_FIELD.weight]: '9.6', [GROWTH_FIELD.head]: '46' };
    expect(consultGrowth((k) => fields[k] ?? '', GROWTH_FIELD, growthNumber, '2026-01-01')).toEqual({
      visitId: 'this',
      date: '2026-01-01',
      weightKg: 9.6,
      lengthCm: null,
      heightCm: null,
      headCm: 46,
    });
  });

  it('lays the chart out inside the box, with the child’s points', () => {
    const chart = growthChart('weight', [v('2025-07-02', { weightKg: 7.9 })], boy, '2026-01-01')!;
    const layout = chartLayout(chart, 300, 200);
    expect(layout.segments.length).toBeGreaterThan(7 * 50);
    expect(layout.segments.filter((s) => s.middle).length).toBe(chart.curves[3]!.points.length - 1);
    expect(layout.dots).toHaveLength(1);
    const d = layout.dots[0]!;
    expect(d.left).toBeGreaterThan(0);
    expect(d.left).toBeLessThan(300);
    expect(d.top).toBeGreaterThan(0);
    expect(d.top).toBeLessThan(200);
    expect(layout.labels.map((l) => l.text)).toEqual(['3rd', '10th', '25th', '50th', '75th', '90th', '97th']);
    expect(layout.xTicks.map((t) => t.text)).toEqual(['0 y', '1 y', '2 y', '3 y', '4 y', '5 y']);
  });
});
