import type { PatientReport, ReportLabValue } from '@swasthyaiq/shared';
import {
  confirmErrorMessage,
  confirmLabel,
  editLine,
  isEdited,
  lineTone,
  linesFromReport,
  newLine,
  problem,
  sparkPoints,
  testLabel,
  toInput,
} from './confirm-model';

const v = (o: Partial<ReportLabValue>): ReportLabValue => ({
  id: 'v1',
  code: 'ALT',
  printedName: 'SGPT',
  section: null,
  value: '40',
  valueNum: 40,
  unit: 'U/L',
  refRange: '0–45',
  flag: null,
  abnormal: false,
  confidence: 0.97,
  checks: [],
  page: 1,
  edited: false,
  ...o,
});
const report = (values: ReportLabValue[]) =>
  ({
    id: 'r1',
    lab: { id: 'l1', reportDate: '2026-11-26', labName: 'Tapi', confirmed: false, confirmedAt: null, values },
  }) as PatientReport;

describe('lab confirmation lines (DIG-67)', () => {
  it('starts from the values read, unchanged', () => {
    const [l] = linesFromReport(report([v({ checks: ['flag_from_range', 'unit_unusual'] })]));
    expect(l).toMatchObject({ id: 'v1', value: '40', rejected: false, checks: ['unit_unusual'] });
    expect(l && isEdited(l)).toBe(false);
  });

  it("sets H/L from the range as the value is edited, but keeps the doctor's flag for words", () => {
    const [l] = linesFromReport(report([v({})]));
    if (!l) throw new Error('no line');
    expect(editLine(l, { value: '64' }).flag).toBe('H');
    expect(editLine(l, { value: '40' }).flag).toBeNull();
    expect(editLine({ ...l, flag: 'H' }, { refRange: '0-35' }).flag).toBe('H');
    expect(editLine({ ...l, flag: 'H' }, { value: 'see note' }).flag).toBe('H');
    expect(isEdited(editLine(l, { value: '41' }))).toBe(true);
  });

  it('colours lines: red outside range, amber for an unsure reading until edited, grey when rejected', () => {
    const [ok, high, unsure] = linesFromReport(
      report([v({}), v({ id: 'v2', value: '64', flag: 'H' }), v({ id: 'v3', confidence: 0.6 })]),
    );
    if (!ok || !high || !unsure) throw new Error('lines');
    expect(lineTone(ok)).toBe('normal');
    expect(lineTone(high)).toBe('abnormal');
    expect(lineTone(unsure)).toBe('review');
    expect(lineTone(editLine(unsure, { value: '41' }))).toBe('normal');
    expect(lineTone({ ...high, rejected: true })).toBe('rejected');
    expect(lineTone({ ...ok, value: 'Positive' })).toBe('abnormal');
  });

  it('matches an added line to a test by its name', () => {
    const l = editLine(newLine('n1'), { printedName: 'S. Bilirubin Total' });
    expect(l.code).toBe('TBIL');
    expect(testLabel(l.code)).toBe('Bilirubin, total');
    expect(testLabel('OTHER')).toBeNull();
  });

  it('builds the confirm request: rejected read lines kept by id, empty added lines dropped', () => {
    const [a, b] = linesFromReport(report([v({}), v({ id: 'v2', code: 'GGT' })]));
    if (!a || !b) throw new Error('lines');
    const added = editLine(newLine('n1'), { printedName: ' Urea ', value: ' 34 ', unit: 'mg/dL' });
    const input = toInput(
      [a, { ...b, rejected: true }, added, { ...newLine('n2'), rejected: true }],
      '2026-11-26',
      ' ',
    );
    expect(input.labName).toBeNull();
    expect(input.values.map((x) => [x.id, x.code, x.value, x.rejected])).toEqual([
      ['v1', 'ALT', '40', false],
      ['v2', 'GGT', '40', true],
      [null, 'UREA', '34', false],
    ]);
    expect(confirmLabel([a, { ...b, rejected: true }, added])).toBe('Confirm 2 values · 1 rejected');
  });

  it('says what stops confirming', () => {
    const [a] = linesFromReport(report([v({})]));
    if (!a) throw new Error('line');
    expect(problem([a], '2026-11-26')).toBeNull();
    expect(problem([a], '26/11/2026')).toMatch(/report date/);
    expect(problem([a, newLine('n')], '2026-11-26')).toMatch(/test name and a value/);
    expect(problem([a, { ...newLine('n'), rejected: true }], '2026-11-26')).toBeNull();
  });

  it('puts earlier results and this value on the sparkline', () => {
    const [a] = linesFromReport(report([v({ value: '64', flag: 'H' })]));
    if (!a) throw new Error('line');
    const history = [
      { code: 'ALT', points: [{ date: '2026-07-08', value: 112, text: '112', flag: 'H' as const }] },
    ];
    expect(sparkPoints(history, a)).toEqual([
      { value: 112, flag: 'H', current: false },
      { value: 64, flag: 'H', current: true },
    ]);
    expect(sparkPoints([], a)).toEqual([]);
  });
});

describe('long text on lab lines (2 Dec)', () => {
  it('names the line whose text is too long before sending', () => {
    const [a, b] = linesFromReport(report([v({}), v({ id: 'v2', printedName: 'Anti-CCP' })]));
    if (!a || !b) throw new Error('lines');
    expect(problem([a, { ...b, refRange: 'x'.repeat(301) }], '2026-11-26')).toBe(
      '“Anti-CCP”: the range is too long (at most 300 characters). Shorten it, or reject the line.',
    );
    // A rejected line is not checked.
    expect(problem([a, { ...b, refRange: 'x'.repeat(301), rejected: true }], '2026-11-26')).toBeNull();
  });

  it('turns the server’s values[i] messages into the line’s name', () => {
    const [a, b] = linesFromReport(report([v({}), v({ id: 'v2', printedName: 'Anti-CCP' })]));
    if (!a || !b) throw new Error('lines');
    // An added line that was rejected is not sent, so it does not count.
    const lines = [{ ...newLine('n0'), rejected: true }, a, b];
    expect(confirmErrorMessage('values[1].refRange must be at most 300 characters', lines)).toBe(
      '“Anti-CCP”: the range is too long (at most 300 characters). Shorten it, or reject the line.',
    );
    expect(confirmErrorMessage('values[0].code is not a known test', lines)).toBe(
      '“SGPT”: the test code is not a known test',
    );
    expect(confirmErrorMessage('reportDate must be YYYY-MM-DD', lines)).toBe('reportDate must be YYYY-MM-DD');
  });
});
