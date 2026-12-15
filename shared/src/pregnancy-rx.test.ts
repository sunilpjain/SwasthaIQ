import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRx,
  overridesFor,
  PREGNANCY_RULE_IDS,
  PREGNANCY_RULES,
  pregnancyContext,
  pregnancyRxWarning,
  type Medicine,
  type Pregnancy,
  type PregnancyContext,
  type PregnancyRuleId,
  type RxLineInput,
} from './index';

const T1: PregnancyContext = { state: 'pregnant', weeks: 8 };
const T2a: PregnancyContext = { state: 'pregnant', weeks: 16 };
const T2b: PregnancyContext = { state: 'pregnant', weeks: 24 };
const T3: PregnancyContext = { state: 'pregnant', weeks: 34 };
const BF: PregnancyContext = { state: 'breastfeeding' };

type L = 'safe' | 'caution' | 'avoid';

test('each rule × T1 / early T2 / late T2 / T3 / breastfeeding / neither (DIG-126)', () => {
  //                      T1         T2 (16w)   T2 (24w)   T3 (34w)   breastfeeding
  const table: Record<PregnancyRuleId, [L, L, L, L, L]> = {
    safe: ['safe', 'safe', 'safe', 'safe', 'safe'],
    nsaid: ['caution', 'caution', 'avoid', 'avoid', 'safe'],
    'nsaid-eye': ['safe', 'safe', 'safe', 'caution', 'safe'],
    tetracycline: ['avoid', 'avoid', 'avoid', 'avoid', 'caution'],
    fluoroquinolone: ['avoid', 'avoid', 'avoid', 'avoid', 'caution'],
    nitroimidazole: ['caution', 'safe', 'safe', 'safe', 'caution'],
    opioid: ['caution', 'caution', 'caution', 'caution', 'caution'],
    'no-data': ['caution', 'caution', 'caution', 'caution', 'caution'],
    'first-trimester': ['caution', 'safe', 'safe', 'safe', 'safe'],
    antispasmodic: ['caution', 'caution', 'caution', 'caution', 'caution'],
    acetazolamide: ['avoid', 'caution', 'caution', 'caution', 'caution'],
    'beta-blocker-eye': ['caution', 'caution', 'caution', 'caution', 'caution'],
    prostaglandin: ['avoid', 'avoid', 'avoid', 'avoid', 'caution'],
    brimonidine: ['caution', 'caution', 'caution', 'caution', 'avoid'],
    // DIG-129
    retinoid: ['avoid', 'avoid', 'avoid', 'avoid', 'avoid'],
    'topical-retinoid': ['caution', 'caution', 'caution', 'caution', 'caution'],
    methotrexate: ['avoid', 'avoid', 'avoid', 'avoid', 'avoid'],
    'five-ari': ['avoid', 'avoid', 'avoid', 'avoid', 'avoid'],
    'azole-antifungal': ['caution', 'caution', 'caution', 'caution', 'caution'],
    nitrofurantoin: ['safe', 'safe', 'safe', 'safe', 'caution'],
    // DIG-127
    'ace-arb': ['avoid', 'avoid', 'avoid', 'avoid', 'caution'],
    statin: ['avoid', 'avoid', 'avoid', 'avoid', 'avoid'],
    warfarin: ['avoid', 'avoid', 'avoid', 'avoid', 'safe'],
  };
  assert.deepEqual(Object.keys(table).sort(), [...PREGNANCY_RULE_IDS].sort());
  for (const [rule, levels] of Object.entries(table) as [PregnancyRuleId, L[]][]) {
    [T1, T2a, T2b, T3, BF].forEach((ctx, i) => {
      const w = pregnancyRxWarning(rule, ctx);
      assert.equal(w?.level ?? 'safe', levels[i], `${rule} #${i}`);
    });
    assert.equal(pregnancyRxWarning(rule, null), null, `${rule} neither`);
  }
});

test('DIG-129: nitrofurantoin is avoided from 36 weeks', () => {
  assert.equal(pregnancyRxWarning('nitrofurantoin', { state: 'pregnant', weeks: 35 }), null);
  assert.deepEqual(pregnancyRxWarning('nitrofurantoin', { state: 'pregnant', weeks: 36 }), {
    rule: 'pregnancy:nitrofurantoin:avoid',
    level: 'avoid',
    text: 'Nitrofurantoin: avoid near term (from 36 weeks)',
  });
});

test('the warning text and the rule id (no clinical text in the id)', () => {
  assert.deepEqual(pregnancyRxWarning('nsaid', T2b), {
    rule: 'pregnancy:nsaid:avoid',
    level: 'avoid',
    text: 'NSAID: avoid after 20 weeks of pregnancy',
  });
  assert.deepEqual(pregnancyRxWarning('brimonidine', BF), {
    rule: 'breastfeeding:brimonidine:avoid',
    level: 'avoid',
    text: 'Brimonidine: avoid while breastfeeding (breathing problems in babies)',
  });
  // Rule ids fit the override column (DIG-71: ^[a-z0-9:-]{1,64}$); every non-safe step has words.
  for (const id of PREGNANCY_RULE_IDS) {
    for (const ctx of [T1, T2a, T2b, T3, BF]) {
      const w = pregnancyRxWarning(id, ctx);
      if (!w) continue;
      assert.match(w.rule, /^[a-z0-9:-]{1,64}$/);
      assert.ok(w.text.length > PREGNANCY_RULES[id].label.length + 2, `${id} has text`);
    }
  }
});

test('the context comes from the patient status on the visit day', () => {
  const p = { lmp: '2026-06-10', scanEdd: null } as Pregnancy;
  assert.equal(pregnancyContext(null, '2026-11-27'), null);
  assert.deepEqual(pregnancyContext({ state: 'pregnant', pregnancy: p }, '2026-11-27'), {
    state: 'pregnant',
    weeks: 24,
  });
  assert.deepEqual(pregnancyContext({ state: 'breastfeeding', pregnancy: p }, '2026-11-27'), {
    state: 'breastfeeding',
  });
});

const med = (id: string, generic: string, rule: PregnancyRuleId): Medicine => ({
  id,
  specialty: 'gastro',
  generic,
  strength: '50 mg',
  form: 'Tablet',
  route: 'oral',
  therapeuticClass: id,
  allergyClasses: [],
  pregnancyRule: rule,
  defaults: { dose: '1', frequency: '1-0-0-1', timing: null, duration: '5 days' },
});
const line = (id: string, medicineId: string | null, generic: string): RxLineInput => ({
  id,
  medicineId,
  route: 'oral',
  medicineGeneric: generic,
  form: 'Tablet',
  eye: null,
  dose: '1',
  frequency: '1-0-0-1',
  timing: null,
  duration: '5 days',
  taper: null,
  instructionsEn: null,
  instructionsLocal: null,
  instructionsLanguage: null,
});

test('checkRx warns on flagged lines for every specialty, typed lines matched by name', () => {
  const catalogue = [
    med('diclo', 'diclofenac', 'nsaid'),
    med('doxy', 'doxycycline', 'tetracycline'),
    med('para', 'paracetamol', 'safe'),
  ];
  const lines = [
    line('a', 'diclo', 'diclofenac 50 mg'),
    line('b', null, 'doxycycline 100 mg'), // typed freely, e.g. by general medicine
    line('c', 'para', 'paracetamol 650 mg'),
    line('d', null, 'something new 5 mg'), // not in the catalogue: no rule, no warning
  ];
  const base = { lines, catalogue, allergies: [], otherRx: [] };
  assert.deepEqual(checkRx(base), []);
  const w = checkRx({ ...base, pregnancy: T2b });
  assert.deepEqual(
    w.map((x) => [x.rxLineId, x.kind, x.rule]),
    [
      ['a', 'pregnancy', 'pregnancy:nsaid:avoid'],
      ['b', 'pregnancy', 'pregnancy:tetracycline:avoid'],
    ],
  );
  assert.deepEqual(overridesFor(w), [
    { rxLineId: 'a', kind: 'pregnancy', rule: 'pregnancy:nsaid:avoid' },
    { rxLineId: 'b', kind: 'pregnancy', rule: 'pregnancy:tetracycline:avoid' },
  ]);
  assert.deepEqual(
    checkRx({ ...base, pregnancy: BF }).map((x) => x.rule),
    ['breastfeeding:tetracycline:caution'],
  );
});
