import { ALLERGY_CLASSES, mgPerMl, PREGNANCY_RULE_IDS } from '@swasthyaiq/shared';
import { MEDICINES, ORDER_SETS, routeOf } from './catalogue';

const FREQUENCY = /^([0-9½]-){3}[0-9½]$|^SOS$|× a day$|through the day$|^Once( a week| at night)?$/;
const SKIN = /cream|ointment|gel|lotion|shampoo|solution/i;
/** DIG-127: the route each form should get, checked in this order. */
const ROUTE_BY_FORM: [RegExp, string][] = [
  [/eye/i, 'eye'],
  [/injection/i, 'injection'],
  [/vaginal|pessary/i, 'vaginal'],
  [/patch/i, 'transdermal'],
  [/inhaler/i, 'inhaled'],
  [SKIN, 'topical'],
];

describe('medicine catalogue (DIG-69)', () => {
  it('has about 30 items per specialty with unique ids and names', () => {
    for (const s of ['gastro', 'eye'] as const) {
      expect(MEDICINES.filter((m) => m.specialty === s)).toHaveLength(30);
    }
    // DIG-129
    expect(MEDICINES.filter((m) => m.specialty === 'urology')).toHaveLength(18);
    expect(MEDICINES.filter((m) => m.specialty === 'dermatology')).toHaveLength(32);
    // DIG-122
    expect(MEDICINES.filter((m) => m.specialty === 'paediatrics')).toHaveLength(14);
    // DIG-127
    expect(MEDICINES.filter((m) => m.specialty === 'general_medicine')).toHaveLength(27);
    expect(MEDICINES.filter((m) => m.specialty === 'orthopaedics')).toHaveLength(19);
    expect(MEDICINES.filter((m) => m.specialty === 'pain')).toHaveLength(20);
    expect(MEDICINES.filter((m) => m.specialty === 'gynaecology')).toHaveLength(19);
    expect(new Set(MEDICINES.map((m) => m.id)).size).toBe(MEDICINES.length);
    // DIG-127: a medicine can be on several specialties' lists, once in each.
    for (const s of new Set(MEDICINES.map((m) => m.specialty))) {
      const names = MEDICINES.filter((m) => m.specialty === s).map(
        (m) => `${m.generic} ${m.strength} ${m.form}`,
      );
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it.each(MEDICINES.map((m) => [m.id, m] as const))('%s is complete and generic-only', (_id, m) => {
    expect(m.generic).toBe(m.generic.toLowerCase());
    expect(m.strength).not.toBe('');
    expect(m.defaults.dose).not.toBe('');
    expect(m.defaults.duration).not.toBe('');
    expect(m.defaults.frequency).toMatch(FREQUENCY);
    for (const a of m.allergyClasses) expect(ALLERGY_CLASSES).toContain(a);
    // Eye drops and ointments need an eye on every Rx line; tablets for the eye are oral; skin
    // creams and the like are topical (DIG-129) and say the pack size, e.g. "Cream (15 g)".
    expect(m.route).toBe(ROUTE_BY_FORM.find(([re]) => re.test(m.form))?.[1] ?? 'oral');
    if (m.route === 'topical') expect(m.form).toMatch(/\(\d+ (g|ml)\)$/);
  });

  it('has the order sets, each pointing at medicines of its own specialty', () => {
    expect(ORDER_SETS.map((o) => o.name)).toEqual([
      'GERD',
      'IBS',
      'Post-lap cholecystectomy',
      'Post-cataract',
      'Glaucoma starter',
      'Allergic conjunctivitis',
      'BPH starter',
      'BPH, large prostate',
      'Ureteric colic (stone)',
      'Uncomplicated UTI',
      'Tinea',
      'Acne',
      'Scabies',
      'Psoriasis (limited)',
      'Fever (child)',
      'Acute diarrhoea (child)',
      'Otitis media (child)',
      'Type 2 diabetes starter',
      'Hypertension starter',
      'Upper respiratory infection',
      'Acute low back pain',
      'Knee osteoarthritis',
      'After fracture fixation',
      'Neuropathic pain',
      'Migraine prevention',
      'Early pregnancy',
      'Antenatal supplements',
      'Vaginal candidiasis',
    ]);
    expect(new Set(ORDER_SETS.map((o) => o.id)).size).toBe(ORDER_SETS.length);
    for (const o of ORDER_SETS) {
      for (const l of o.lines) {
        const m = MEDICINES.find((x) => x.id === l.medicineId);
        expect(m?.specialty).toBe(o.specialty);
      }
    }
  });

  it('tags the allergy classes the safety check needs', () => {
    const tagged = (c: string) =>
      MEDICINES.filter((m) => (m.allergyClasses as string[]).includes(c)).map((m) => m.generic);
    expect(tagged('penicillin')).toContain('amoxicillin + clavulanic acid');
    expect(tagged('sulfonamide')).toEqual(
      expect.arrayContaining(['dorzolamide', 'brinzolamide', 'acetazolamide']),
    );
    expect(tagged('nsaid')).toEqual(expect.arrayContaining(['diclofenac', 'nepafenac', 'ketorolac']));
  });

  it('gives every medicine a pregnancy rule, eye drops by their own route (DIG-126)', () => {
    for (const m of MEDICINES) expect(PREGNANCY_RULE_IDS).toContain(m.pregnancyRule);
    const rule = (id: string) => MEDICINES.find((m) => m.id === id)?.pregnancyRule;
    expect(rule('diclofenac-50-tab')).toBe('nsaid');
    expect(rule('ketorolac-05-drops')).toBe('nsaid-eye');
    expect(rule('doxycycline-100-cap')).toBe('tetracycline');
    expect(rule('ciprofloxacin-500-tab')).toBe('fluoroquinolone');
    expect(rule('moxifloxacin-05-drops')).toBe('safe');
    expect(rule('latanoprost-0005-drops')).toBe('prostaglandin');
    expect(rule('brimonidine-02-drops')).toBe('brimonidine');
    expect(rule('acetazolamide-250-tab')).toBe('acetazolamide');
    expect(rule('paracetamol-650-tab')).toBe('safe');
  });

  it('DIG-129: warns on the urology and skin medicines that harm a pregnancy', () => {
    const rule = (id: string) => MEDICINES.find((m) => m.id === id)?.pregnancyRule;
    expect(rule('isotretinoin-20-cap')).toBe('retinoid');
    expect(rule('acitretin-25-cap')).toBe('retinoid');
    expect(rule('methotrexate-75-tab')).toBe('methotrexate');
    expect(rule('finasteride-5-tab')).toBe('five-ari');
    expect(rule('dutasteride-05-cap')).toBe('five-ari');
    expect(rule('tamsulosin-dutasteride-cap')).toBe('five-ari');
    expect(rule('adapalene-01-gel')).toBe('topical-retinoid');
    expect(rule('tretinoin-0025-cream')).toBe('topical-retinoid');
    expect(rule('doxycycline-100-tab')).toBe('tetracycline');
    expect(rule('nitrofurantoin-100-cap')).toBe('nitrofurantoin');
    expect(rule('clobetasol-005-cream')).toBe('safe');
  });

  it('DIG-129: reads the route from the form', () => {
    expect(routeOf('Eye gel')).toBe('eye');
    expect(routeOf('Gel (20 g)')).toBe('topical');
    expect(routeOf('Shampoo (100 ml)')).toBe('topical');
    expect(routeOf('Tablet (SR)')).toBe('oral');
    expect(routeOf('Sachet')).toBe('oral');
    expect(routeOf('Oral solution')).toBe('oral');
  });

  it('DIG-122: paediatric liquids carry a mg/kg/day range and maximums, doses in ml', () => {
    const paeds = MEDICINES.filter((m) => m.specialty === 'paediatrics');
    for (const m of paeds) {
      if (m.paedsDose) {
        const [min, max] = m.paedsDose.mgPerKgDay;
        expect(min).toBeGreaterThan(0);
        expect(max).toBeGreaterThan(min);
        expect(m.paedsDose.maxDailyMg).toBeGreaterThanOrEqual(m.paedsDose.maxSingleMg);
        // A dose range needs a strength the check can read, and a default dose in ml.
        expect(mgPerMl(m.strength)).not.toBeNull();
        expect(m.defaults.dose).toMatch(/^\d+(\.\d+)? ml$/);
      }
    }
    expect(paeds.filter((m) => m.paedsDose)).toHaveLength(11);
    // Only paediatrics carries dose ranges.
    expect(MEDICINES.filter((m) => m.paedsDose && m.specialty !== 'paediatrics')).toEqual([]);
  });
});
