import { parseLabConfirm } from './lab-confirm';

const ID = 'a1b2c3d4-0000-4000-8000-000000000001';
const TODAY = '2026-11-30';
const line = (o: Record<string, unknown> = {}) => ({
  id: ID,
  code: 'ALT',
  printedName: 'SGPT',
  value: '64',
  unit: 'U/L',
  refRange: '0–45',
  flag: 'H',
  rejected: false,
  ...o,
});
const body = (o: Record<string, unknown> = {}) => ({
  reportDate: '2026-11-26',
  labName: ' Tapi  Pathology Lab ',
  values: [line()],
  ...o,
});

describe('parseLabConfirm (DIG-67)', () => {
  it('accepts kept, rejected and added lines and tidies text', () => {
    const out = parseLabConfirm(
      body({
        values: [
          line(),
          { id: 'a1b2c3d4-0000-4000-8000-000000000002', code: 'GGT', rejected: true },
          line({
            id: null,
            code: 'TBIL',
            printedName: 'Bilirubin total',
            value: ' 0.8 ',
            unit: '',
            flag: null,
          }),
        ],
      }),
      TODAY,
    );
    expect(out.labName).toBe('Tapi Pathology Lab');
    expect(out.values[1]).toMatchObject({ rejected: true, printedName: '', value: '' });
    expect(out.values[2]).toMatchObject({ id: null, value: '0.8', unit: null, flag: null });
  });

  it.each([
    [{ reportDate: '26-11-2026' }, /YYYY-MM-DD/],
    [{ reportDate: '2026-12-01' }, /future/],
    [{ values: 'x' }, /list/],
    [{ values: [line({ code: 'XYZ' })] }, /known test/],
    [{ values: [line({ flag: 'High' })] }, /H, L or null/],
    [{ values: [line({ value: '' })] }, /value is required/],
    [{ values: [line({ id: 'nope' })] }, /UUID/],
    [{ values: [line(), line()] }, /twice/],
    [{ values: [line({ id: null, rejected: true })] }, /added line/],
    [{ values: [line({ rejected: 'no' })] }, /true or false/],
    [{ values: [line({ value: 'x'.repeat(201) })] }, /at most 200/],
    [{ values: [line({ refRange: 'x'.repeat(301) })] }, /at most 300/],
  ])('refuses %j', (o, message) => {
    expect(() => parseLabConfirm(body(o), TODAY)).toThrow(message);
  });

  it('does not check the text of a rejected line (a long range there blocked confirming, 2 Dec)', () => {
    const out = parseLabConfirm(
      body({
        values: [
          line(),
          line({
            id: 'a1b2c3d4-0000-4000-8000-000000000002',
            rejected: true,
            refRange: 'x'.repeat(500),
            code: '??',
          }),
        ],
      }),
      TODAY,
    );
    expect(out.values[1]).toMatchObject({ rejected: true, refRange: null, printedName: '' });
    // A kept line still has to fit.
    expect(() => parseLabConfirm(body({ values: [line({ refRange: 'x'.repeat(301) })] }), TODAY)).toThrow(
      /300/,
    );
  });

  it('allows a rejected line without its text, and OTHER for tests outside the list', () => {
    expect(
      parseLabConfirm(body({ values: [line({ code: 'OTHER', printedName: 'Globulin' })] }), TODAY).values,
    ).toHaveLength(1);
    expect(() => parseLabConfirm(null, TODAY)).toThrow(/object/);
  });
});
