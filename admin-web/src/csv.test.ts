import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { csvFileName, toCsv } from './csv';
import { formatCell } from './format';

describe('CSV export (DIG-75)', () => {
  const table = {
    columns: [
      { key: 'doctor', label: 'Doctor', kind: 'text' as const },
      { key: 'n', label: 'Consults, signed', kind: 'number' as const },
      { key: 'note', label: 'Note', kind: 'text' as const },
    ],
    rows: [
      { doctor: 'Dr. Saiyam Shah', n: 3, note: 'said "ok"' },
      { doctor: '=HYPERLINK("x")', n: null, note: '-2' },
    ],
  };

  it('quotes commas and quotes, keeps numbers, leaves empty cells blank', () => {
    assert.equal(
      toCsv(table),
      'Doctor,"Consults, signed",Note\r\n' +
        'Dr. Saiyam Shah,3,"said ""ok"""\r\n' +
        `"'=HYPERLINK(""x"")",,'-2\r\n`,
    );
  });

  it('names the file after the view, table and filters', () => {
    assert.equal(
      csvFileName('activity', 'by-day', { from: '2026-12-01', to: '2026-12-07', doctor: 'saiyam' }),
      'swasthyaiq-activity-by-day-2026-12-01_2026-12-07-saiyam.csv',
    );
    assert.equal(
      csvFileName('audit', 'audit', { from: '2026-12-08', to: '2026-12-08', doctor: null, patient: 'G1' }),
      'swasthyaiq-audit-audit-2026-12-08_2026-12-08-G1.csv',
    );
  });
});

describe('cell formatting', () => {
  it('formats numbers, shares and times for the screen', () => {
    assert.equal(formatCell('number', 12345), '12,345');
    assert.equal(formatCell('percent', 66.7), '66.7%');
    assert.equal(formatCell('minutes', 10), '10 min');
    assert.equal(formatCell('number', null), '—');
    assert.equal(formatCell('day', '2026-12-08'), 'Tue, 8 Dec');
    assert.match(formatCell('datetime', '2026-12-08T06:30:00.000Z'), /8 Dec.*12:00/);
  });
});
