import {
  formatDiopter,
  glassesKey,
  glassesPrefill,
  glassesTable,
  glassesWarnings,
  parseRefraction,
  type NoteField,
} from '@swasthyaiq/shared';

const typed = (value: string): NoteField => ({ value, source: 'typed', confirmed: true });

describe('glasses prescription (DIG-105)', () => {
  it.each<[string, ReturnType<typeof parseRefraction>]>([
    ['−1.00 / −0.50 × 90', { sph: '−1.00', cyl: '−0.50', axis: '90' }],
    ['-2.25/-1.00x180', { sph: '−2.25', cyl: '−1.00', axis: '180' }],
    ['+0.75 DS / -0.25 DC x 5°', { sph: '+0.75', cyl: '−0.25', axis: '5' }],
    ['+1.5 DS', { sph: '+1.50', cyl: '', axis: '' }],
    ['plano', { sph: '0.00', cyl: '', axis: '' }],
    ['see notes', null],
  ])('reads the refraction "%s"', (text, out) => {
    expect(parseRefraction(text)).toEqual(out);
  });

  it('formats dioptres with a sign and two decimals', () => {
    expect(formatDiopter('1.5')).toBe('+1.50');
    expect(formatDiopter('-0.5')).toBe('−0.50');
    expect(formatDiopter('0')).toBe('0.00');
    expect(formatDiopter('abc')).toBe('abc');
  });

  it('pre-fills only empty cells from the vision card', () => {
    const fields = {
      'eye.re_refraction': typed('−1.00 / −0.50 × 90'),
      'eye.re_add': typed('1.5'),
      'eye.re_bcva': typed('6/6'),
      'eye.le_refraction': typed('-1.25'),
      [glassesKey('OS', 'dist_sph')]: typed('−1.50'), // already typed: kept
    };
    expect(glassesPrefill(fields)).toEqual({
      'glasses.re_dist_sph': '−1.00',
      'glasses.re_dist_cyl': '−0.50',
      'glasses.re_dist_axis': '90',
      'glasses.re_add': '+1.50',
      'glasses.re_dist_va': '6/6',
    });
  });

  it('warns (never blocks) on quarter steps, axis, add and PD', () => {
    const fields = {
      [glassesKey('OD', 'dist_sph')]: typed('-1.1'),
      [glassesKey('OD', 'dist_cyl')]: typed('-0.50'),
      [glassesKey('OS', 'dist_cyl')]: typed('-0.75'),
      [glassesKey('OS', 'dist_axis')]: typed('200'),
      [glassesKey('OS', 'add')]: typed('+4.00'),
      'glasses.pd': typed('90'),
    };
    expect(glassesWarnings(fields)).toEqual([
      'OD SPH -1.1: not in 0.25 D steps.',
      'OD has a CYL but no AXIS.',
      'OS AXIS 200: should be 1–180.',
      'OS ADD +4.00: usually +0.75 to +3.50.',
      'PD 90 mm: usually 45–80 mm.',
    ]);
    expect(glassesWarnings({ [glassesKey('OD', 'dist_sph')]: typed('-1.25') })).toEqual([]);
  });

  it('lays out the table with OD and OS rows and the details', () => {
    expect(glassesTable({})).toBeNull();
    const t = glassesTable({
      [glassesKey('OD', 'dist_sph')]: typed('-1.25'),
      [glassesKey('OD', 'add')]: typed('1.5'),
      'glasses.lens_type': typed('Progressive'),
      'glasses.pd': typed('62'),
    });
    expect(t?.rows).toEqual([
      ['OD', '−1.25', '—', '—', '—', '+1.50', '—'],
      ['OS', '—', '—', '—', '—', '—', '—'],
    ]);
    expect(t?.details).toEqual(['PD 62 mm', 'Lens: Progressive']);
  });
});
