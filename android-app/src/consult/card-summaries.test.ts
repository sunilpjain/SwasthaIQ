import type { NoteField } from '@swasthyaiq/shared';
import { firstToOpen, historyCards, orderCards, type NoteState } from './card-summaries';

const typed = (value: string): NoteField => ({ value, source: 'typed', confirmed: true });
const note = (o: Partial<NoteState> = {}): NoteState => ({
  fields: {},
  diagnoses: [],
  investigations: [],
  rxLines: [],
  followUp: null,
  ...o,
});
const now = new Date('2026-11-29T05:00:00Z');

describe('accordion card summaries (DIG-103)', () => {
  it('summarises the gastro history cards and opens at the first empty one', () => {
    const cards = historyCards(
      'gastro',
      note({
        fields: {
          'complaint.chief_complaint': typed('Burning after meals\n2 weeks'),
          'vitals.bp': typed('128/84'),
          'vitals.pulse': typed('82'),
        },
      }),
    );
    expect(cards.map((c) => [c.id, c.summary])).toEqual([
      ['complaint', 'Burning after meals · 2 weeks'],
      ['history', null],
      ['vitals', 'BP 128/84 · Pulse 82'],
      ['general', null],
      ['local', null], // DIG-135
      ['pa', null],
    ]);
    expect(firstToOpen(cards)).toEqual(['history']);
  });

  it('gives dermatology a lesions card, one line each, amber when a lesion lacks its site (DIG-133)', () => {
    const lesions = (value: string) =>
      historyCards('dermatology', note({ fields: { 'derm.lesions': typed(value) } })).find(
        (c) => c.id === 'lesions',
      );
    expect(lesions('Plaque, Scale · Erythematous · Symmetrical, Extensor · Arm · Both · 3 cm')).toMatchObject(
      {
        summary: 'Erythematous scaly plaques, symmetrical, extensor · both arms · 3 cm',
        attention: false,
      },
    );
    expect(lesions('Papule · Skin-coloured')?.attention).toBe(true);
    expect(historyCards('urology', note()).some((c) => c.id === 'lesions')).toBe(false);
  });

  it('gives urology a findings card after the systemic exam, amber on an odd value (DIG-131)', () => {
    const cards = historyCards(
      'urology',
      note({
        fields: {
          'uro.prostate_size': typed('45'),
          'uro.prostate_consistency': typed('Firm'),
          'uro.qmax': typed('9'),
          'uro.stones': typed('Right · Lower ureter · 6 mm'),
        },
      }),
    );
    const ids = cards.map((c) => c.id);
    expect(ids.indexOf('uro')).toBe(ids.indexOf('systemic') + 1);
    expect(cards.find((c) => c.id === 'uro')).toMatchObject({
      summary: 'Prostate (DRE): 45 g, firm · Uroflowmetry: Qmax 9 ml/s · Right lower ureteric stone 6 mm',
      attention: false,
    });
    const odd = historyCards('urology', note({ fields: { 'uro.qmax': typed('90') } })).find(
      (c) => c.id === 'uro',
    );
    expect(odd?.attention).toBe(true);
    expect(historyCards('dermatology', note()).some((c) => c.id === 'uro')).toBe(false);
  });

  it('gives urology an IPSS card after pain, amber while partly filled (DIG-130)', () => {
    const q = (...a: string[]) => Object.fromEntries(a.map((v, i) => [`ipss.q${i + 1}`, typed(v)]));
    const full = historyCards(
      'urology',
      note({ fields: { ...q('3', '2', '2', '1', '3', '1', '2'), 'ipss.qol': typed('4') } }),
    );
    expect(full.map((c) => c.id).slice(3, 5)).toEqual(['pain', 'ipss']);
    expect(full.find((c) => c.id === 'ipss')).toMatchObject({
      summary: 'IPSS 14/35 (moderate), QoL 4',
      attention: false,
    });
    const partial = historyCards('urology', note({ fields: q('3', '2') })).find((c) => c.id === 'ipss');
    expect(partial).toMatchObject({ summary: 'IPSS incomplete (2 of 7)', attention: true });
    expect(historyCards('orthopaedics', note()).some((c) => c.id === 'ipss')).toBe(false);
  });

  it('gives dermatology a Severity card, amber while PASI or DLQI is partly filled (DIG-134)', () => {
    const lower = {
      'pasi.lower_e': typed('2'),
      'pasi.lower_i': typed('2'),
      'pasi.lower_s': typed('2'),
      'pasi.lower_a': typed('2'),
    };
    const dlqi = (...a: string[]) => Object.fromEntries(a.map((v, i) => [`dlqi.q${i + 1}`, typed(v)]));
    const full = historyCards(
      'dermatology',
      note({ fields: { ...lower, ...dlqi('1', '1', '0', '1', '0', '0', '1', '1', '0', '1') } }),
    );
    expect(full.find((c) => c.id === 'severity')).toMatchObject({
      summary: 'PASI 4.8 · DLQI 6/30',
      attention: false,
    });
    const partial = historyCards('dermatology', note({ fields: { ...lower, ...dlqi('2') } })).find(
      (c) => c.id === 'severity',
    );
    expect(partial).toMatchObject({ summary: 'PASI 4.8 · DLQI incomplete (1 of 10)', attention: true });
    expect(historyCards('urology', note()).some((c) => c.id === 'severity')).toBe(false);
  });

  it('gives the new specialties the general cards: no P/A, no eye cards (DIG-115)', () => {
    const cards = historyCards(
      'orthopaedics',
      note({
        fields: {
          'exam.local': typed('Right knee effusion'),
          'exam.cvs': typed('NAD'),
          'pain.score': typed('6'),
          'pain.side': typed('Right'),
          'pain.site': typed('Knee'),
          'recovery.plan': typed('plan-1'),
          'recovery.rom': typed('0-80'),
          'recovery.weight_bearing': typed('Partial'),
          'recovery.ms_tkr_walker': typed('2026-12-14'),
        },
      }),
    );
    expect(cards.map((c) => [c.id, c.summary])).toEqual([
      ['complaint', null],
      ['history', null],
      ['vitals', null],
      ['pain', 'Pain 6/10 · Right knee'], // DIG-123
      ['recovery', 'ROM 0–80° · Partial weight-bearing · 1 reached'], // DIG-124
      ['general', null],
      ['local', 'Right knee effusion'], // DIG-135
      ['systemic', 'CVS: NAD'],
      ['photos', null],
    ]);
    expect(historyCards('paediatrics', note()).some((c) => c.id === 'pain')).toBe(false);
    // Recovery is orthopaedics only; pain clinic has pain but no recovery card.
    expect(historyCards('pain', note()).map((c) => c.id)).not.toContain('recovery');
    expect(orderCards('gynaecology', note(), now).map((c) => c.id)).toEqual([
      'diagnosis',
      'medication',
      'plan',
    ]);
  });

  it('flags unconfirmed dictated values, and skips the photos card when choosing what to open', () => {
    const cards = historyCards(
      'eye',
      note({
        fields: {
          'eye.purpose': typed('Review'),
          'complaint.chief_complaint': { value: 'OS: blurred', source: 'dictated', confirmed: false },
          'history.past_medical': typed('Diabetes'),
          'eye.re_va_unaided': typed('6/12'),
          'eye.re_iop': typed('18'),
          'eye.re_pupil': typed('RRR'),
          'eye.dilatation': typed('OU'),
          'vitals.bp': typed('120/80'),
        },
      }),
    );
    expect(cards.find((c) => c.id === 'complaint')?.attention).toBe(true);
    expect(cards.find((c) => c.id === 'vision')?.summary).toBe('VA OD 6/12 · OS —');
    expect(cards.find((c) => c.id === 'exam')?.summary).toMatch(/^1 of \d+ rows filled$/);
    expect(firstToOpen(cards)).toEqual(['complaint']); // nothing empty except photos: first needing attention
  });

  it('marks a missing diagnosis and a missing eye on the orders cards', () => {
    const cards = orderCards(
      'eye',
      note({
        rxLines: [
          {
            id: 'l1',
            medicineId: null,
            route: 'eye',
            medicineGeneric: 'timolol 0.5%',
            form: 'Eye drops',
            eye: null,
            dose: '1 drop',
            frequency: '1-0-0-1',
            timing: null,
            duration: '3 months',
            taper: null,
            instructionsEn: null,
            instructionsLocal: null,
            instructionsLanguage: null,
          },
        ],
        investigations: [{ testName: 'OCT', testCode: null }],
        followUp: '2026-12-29',
      }),
      now,
    );
    expect(cards.map((c) => c.id)).toEqual(['diagnosis', 'surgery', 'medication', 'glasses', 'plan']);
    expect(cards[0]).toMatchObject({ summary: null, attention: true });
    expect(cards[2]).toMatchObject({ summary: '1 medicine · timolol 0.5%', attention: true });
    expect(cards[4]?.summary).toMatch(/^Tests: OCT · In 1 month/);
  });
});

describe('DIG-135 examination cards', () => {
  it('shows a visit from before DIG-135 in the systemic card, with its one combined box', () => {
    const cards = historyCards(
      'general_medicine',
      note({ fields: { 'exam.systemic': typed('CVS, RS: NAD') } }),
    );
    expect(cards.find((c) => c.id === 'local')?.summary).toBeNull();
    expect(cards.find((c) => c.id === 'systemic')?.summary).toBe('CVS, RS: NAD');
  });

  it('lists each filled system with its label', () => {
    const cards = historyCards(
      'general_medicine',
      note({
        fields: {
          'exam.rs': typed('Wheeze'),
          'exam.pa': typed('Soft'),
          'exam.systemic_other': typed('Pedal oedema'),
        },
      }),
    );
    expect(cards.find((c) => c.id === 'systemic')?.summary).toContain('RS: Wheeze');
    expect(cards.find((c) => c.id === 'systemic')?.summary).toContain('P/A: Soft');
    expect(cards.find((c) => c.id === 'systemic')?.summary).toContain('Other: Pedal oedema');
  });

  it('gastro: P/A first on the folded card, then the other systems', () => {
    const cards = historyCards(
      'gastro',
      note({
        fields: {
          'exam.local': typed('Perianal: fissure at 6 o’clock'),
          'exam.cvs': typed('NAD'),
          'gastro.per_abdomen': typed('Soft'),
        },
      }),
    );
    expect(cards.find((c) => c.id === 'local')?.summary).toBe('Perianal: fissure at 6 o’clock');
    expect(cards.find((c) => c.id === 'pa')?.summary).toBe('Soft · CVS: NAD');
  });

  it('eye: has both cards after dilatation; empty ones are never opened first', () => {
    const empty = historyCards('eye', note());
    const ids = empty.map((c) => c.id);
    expect(ids.slice(ids.indexOf('dilatation'))).toEqual([
      'dilatation',
      'local',
      'systemic',
      'photos',
      'vitals',
    ]);
    expect(empty.find((c) => c.id === 'systemic')?.filled).toBe(false);
    const filled = historyCards('eye', note({ fields: { 'exam.cvs': typed('Murmur') } }));
    const systemic = filled.find((c) => c.id === 'systemic');
    expect(systemic?.summary).toBe('CVS: Murmur');
    expect(systemic?.filled).toBeUndefined(); // shows the tick
  });
});
