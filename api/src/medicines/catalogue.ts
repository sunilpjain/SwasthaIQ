import type {
  AllergyClass,
  Medicine,
  MedicineDefaults,
  MedicineRoute,
  OrderSet,
  PaedsDose,
  PregnancyRuleId,
  Specialty,
} from '@swasthyaiq/shared';

/**
 * Medicine catalogue and order sets (DIG-69). DRAFT for the doctors to confirm.
 *
 * Generic names only (decision 20 Nov): no brands. Indicative, not a validated formulary; the
 * doses are common adult starting points that the doctor changes per patient. Frequency is the
 * 4-slot morning-noon-evening-night form (1-0-0-1). To change the list, edit this file and deploy;
 * `catalogue.spec.ts` checks every entry.
 */

export const CATALOGUE_NOTE =
  'Indicative list for the prototype, not a validated formulary. Check every dose.';

const OD = '1-0-0-0';
const BD = '1-0-0-1';
const TDS = '1-1-0-1';
const QID = '1-1-1-1';
const HS = '0-0-0-1';
const SOS = 'SOS';

type Row = [
  id: string,
  generic: string,
  strength: string,
  form: string,
  therapeuticClass: string,
  allergy: AllergyClass[],
  dose: string,
  frequency: string,
  timing: string | null,
  duration: string,
  taper?: string,
];

/**
 * DIG-126: the pregnancy and breastfeeding rule for each medicine, by route and therapeutic class,
 * then by id where one medicine differs from its class. DRAFT for the gynaecologist to check.
 * Rules and their wording are in shared/src/note/pregnancy-rx.ts.
 */
const PREGNANCY_BY_CLASS: Record<MedicineRoute, Record<string, PregnancyRuleId>> = {
  oral: {
    ppi: 'safe',
    prokinetic: 'no-data',
    antiemetic: 'first-trimester',
    antispasmodic: 'antispasmodic',
    laxative: 'safe',
    'bile-acid': 'first-trimester',
    'gut-antibiotic': 'no-data',
    'liver-support': 'no-data',
    'pancreatic-enzyme': 'safe',
    'mucosal-protectant': 'safe',
    penicillin: 'safe',
    cephalosporin: 'safe',
    fluoroquinolone: 'fluoroquinolone',
    nitroimidazole: 'nitroimidazole',
    analgesic: 'safe',
    nsaid: 'nsaid',
    opioid: 'opioid',
    rehydration: 'safe',
    tetracycline: 'tetracycline',
    'carbonic-anhydrase-inhibitor': 'acetazolamide',
    // DIG-129: urology.
    'alpha-blocker': 'no-data',
    '5-alpha-reductase-inhibitor': 'five-ari',
    'alpha-blocker-5ari': 'five-ari',
    antimuscarinic: 'no-data',
    'beta3-agonist': 'no-data',
    'pde5-inhibitor': 'no-data',
    'urinary-alkaliniser': 'safe',
    'urinary-antiseptic': 'nitrofurantoin',
    'urinary-antibiotic': 'safe',
    // DIG-129: dermatology.
    antihistamine: 'safe',
    'sedating-antihistamine': 'first-trimester',
    'azole-antifungal': 'azole-antifungal',
    'allylamine-antifungal': 'no-data',
    retinoid: 'retinoid',
    macrolide: 'safe',
    antimetabolite: 'methotrexate',
    antimalarial: 'safe',
    antiviral: 'safe',
    antiparasitic: 'no-data',
    // DIG-122: paediatrics.
    mineral: 'safe',
    // DIG-127: general medicine, orthopaedics, pain and gynaecology.
    biguanide: 'safe',
    sulfonylurea: 'no-data',
    'dpp4-inhibitor': 'no-data',
    'ace-arb': 'ace-arb',
    ccb: 'no-data',
    'beta-blocker': 'no-data',
    diuretic: 'no-data',
    statin: 'statin',
    antiplatelet: 'safe',
    anticoagulant: 'warfarin',
    thyroid: 'safe',
    antithyroid: 'first-trimester',
    vitamin: 'safe',
    iron: 'safe',
    antitussive: 'no-data',
    'muscle-relaxant': 'no-data',
    supplement: 'no-data',
    bisphosphonate: 'no-data',
    gabapentinoid: 'no-data',
    snri: 'no-data',
    tca: 'no-data',
    antiepileptic: 'no-data',
    triptan: 'no-data',
    'antiemetic-pregnancy': 'safe',
    progestogen: 'safe',
    antifibrinolytic: 'no-data',
    'hormonal-contraceptive': 'no-data',
    'antihypertensive-pregnancy': 'safe',
  },
  // Eye drops and ointments: little reaches the blood, so most are safe.
  eye: {
    fluoroquinolone: 'safe',
    aminoglycoside: 'safe',
    antibiotic: 'safe',
    steroid: 'safe',
    'antibiotic-steroid': 'safe',
    nsaid: 'nsaid-eye',
    'beta-blocker': 'beta-blocker-eye',
    prostaglandin: 'prostaglandin',
    'alpha-agonist': 'brimonidine',
    'carbonic-anhydrase-inhibitor': 'no-data',
    lubricant: 'safe',
    'anti-allergy': 'safe',
    cycloplegic: 'no-data',
    antiviral: 'safe',
  },
  // DIG-129: skin creams, ointments, gels, lotions and shampoos. Most are little absorbed.
  topical: {
    'topical-steroid': 'safe',
    'topical-antifungal': 'safe',
    'topical-antibiotic': 'safe',
    'topical-retinoid': 'topical-retinoid',
    'topical-acne': 'safe',
    scabicide: 'safe',
    'topical-calcineurin': 'no-data',
    'vitamin-d-analogue': 'no-data',
    emollient: 'safe',
    'topical-minoxidil': 'no-data',
    // DIG-127
    'topical-nsaid': 'no-data',
    'topical-analgesic': 'no-data',
  },
  // DIG-127: injections (IM / IV / local), vaginal forms, skin patches and inhalers.
  injection: {
    nsaid: 'nsaid',
    steroid: 'no-data',
    'local-anaesthetic': 'safe',
    viscosupplement: 'no-data',
    cephalosporin: 'safe',
    vitamin: 'safe',
  },
  vaginal: {
    'azole-antifungal': 'safe',
    progestogen: 'safe',
  },
  transdermal: {
    nsaid: 'nsaid',
    opioid: 'opioid',
    'local-anaesthetic': 'safe',
  },
  inhaled: {
    bronchodilator: 'safe',
    'inhaled-steroid': 'safe',
  },
};

/**
 * DIG-129: eye first ("Eye gel" is an eye medicine), then skin forms; everything else is oral.
 * DIG-127: injections, vaginal forms ("Vaginal gel" is not a skin gel) and skin patches.
 */
export function routeOf(form: string): MedicineRoute {
  if (/eye/i.test(form)) return 'eye';
  if (/oral/i.test(form)) return 'oral';
  if (/injection/i.test(form)) return 'injection';
  if (/vaginal|pessary/i.test(form)) return 'vaginal';
  if (/patch/i.test(form)) return 'transdermal';
  if (/inhaler|rotacap|respule/i.test(form)) return 'inhaled';
  if (/cream|ointment|gel|lotion|shampoo|solution|foam|paste|jelly/i.test(form)) return 'topical';
  return 'oral';
}

export function pregnancyRuleFor(route: MedicineRoute, therapeuticClass: string): PregnancyRuleId {
  const rule = PREGNANCY_BY_CLASS[route][therapeuticClass];
  if (!rule) throw new Error(`No pregnancy rule for ${route} ${therapeuticClass}`);
  return rule;
}

function build(specialty: Specialty, rows: Row[]): Medicine[] {
  return rows.map(
    ([
      id,
      generic,
      strength,
      form,
      therapeuticClass,
      allergyClasses,
      dose,
      frequency,
      timing,
      duration,
      taper,
    ]) => {
      const defaults: MedicineDefaults = { dose, frequency, timing, duration };
      if (taper) defaults.taper = taper;
      const route = routeOf(form);
      return {
        id,
        specialty,
        generic,
        strength,
        form,
        route,
        therapeuticClass,
        allergyClasses,
        pregnancyRule: pregnancyRuleFor(route, therapeuticClass),
        ...(PAEDS_DOSE[id] ? { paedsDose: PAEDS_DOSE[id] } : {}),
        defaults,
      };
    },
  );
}

const BEFORE_BREAKFAST = '30 min before breakfast';
const BEFORE_FOOD = 'before food';
const AFTER_FOOD = 'after food';
const WITH_MEALS = 'with meals';

// prettier-ignore
const GASTRO: Row[] = [
  ['pantoprazole-40-tab', 'pantoprazole', '40 mg', 'Tablet', 'ppi', [], '1', OD, BEFORE_BREAKFAST, '4 weeks'],
  ['rabeprazole-20-tab', 'rabeprazole', '20 mg', 'Tablet', 'ppi', [], '1', OD, BEFORE_BREAKFAST, '4 weeks'],
  ['esomeprazole-40-tab', 'esomeprazole', '40 mg', 'Tablet', 'ppi', [], '1', OD, BEFORE_BREAKFAST, '4 weeks'],
  ['omeprazole-20-cap', 'omeprazole', '20 mg', 'Capsule', 'ppi', [], '1', OD, BEFORE_BREAKFAST, '4 weeks'],
  ['domperidone-10-tab', 'domperidone', '10 mg', 'Tablet', 'prokinetic', [], '1', TDS, BEFORE_FOOD, '2 weeks'],
  ['itopride-50-tab', 'itopride', '50 mg', 'Tablet', 'prokinetic', [], '1', TDS, BEFORE_FOOD, '4 weeks'],
  ['levosulpiride-25-tab', 'levosulpiride', '25 mg', 'Tablet', 'prokinetic', [], '1', TDS, BEFORE_FOOD, '2 weeks'],
  ['ondansetron-4-tab', 'ondansetron', '4 mg', 'Tablet', 'antiemetic', [], '1', SOS, null, '3 days'],
  ['drotaverine-80-tab', 'drotaverine', '80 mg', 'Tablet', 'antispasmodic', [], '1', SOS, null, '5 days'],
  ['dicyclomine-20-tab', 'dicyclomine', '20 mg', 'Tablet', 'antispasmodic', [], '1', SOS, null, '5 days'],
  ['hyoscine-10-tab', 'hyoscine butylbromide', '10 mg', 'Tablet', 'antispasmodic', [], '1', SOS, null, '5 days'],
  ['mebeverine-135-tab', 'mebeverine', '135 mg', 'Tablet', 'antispasmodic', [], '1', TDS, BEFORE_FOOD, '4 weeks'],
  ['lactulose-syr', 'lactulose', '10 g/15 ml', 'Syrup', 'laxative', [], '15 ml', HS, null, '2 weeks'],
  ['peg3350-powder', 'polyethylene glycol 3350', '17 g', 'Powder', 'laxative', [], '1 sachet', HS, 'in a glass of water', '2 weeks'],
  ['bisacodyl-5-tab', 'bisacodyl', '5 mg', 'Tablet', 'laxative', [], '1', HS, null, '5 days'],
  ['ispaghula-powder', 'ispaghula husk', '3.5 g', 'Powder', 'laxative', [], '2 tsp', HS, 'in water', '4 weeks'],
  ['udca-300-tab', 'ursodeoxycholic acid', '300 mg', 'Tablet', 'bile-acid', [], '1', BD, AFTER_FOOD, '3 months'],
  ['rifaximin-550-tab', 'rifaximin', '550 mg', 'Tablet', 'gut-antibiotic', [], '1', BD, null, '2 weeks'],
  ['silymarin-140-cap', 'silymarin', '140 mg', 'Capsule', 'liver-support', [], '1', TDS, AFTER_FOOD, '3 months'],
  ['pancreatin-25000-cap', 'pancreatin', '25,000 units', 'Capsule', 'pancreatic-enzyme', [], '1', TDS, WITH_MEALS, '3 months'],
  ['sucralfate-susp', 'sucralfate', '1 g/10 ml', 'Suspension', 'mucosal-protectant', [], '10 ml', TDS, BEFORE_FOOD, '4 weeks'],
  ['amox-clav-625-tab', 'amoxicillin + clavulanic acid', '625 mg', 'Tablet', 'penicillin', ['penicillin'], '1', BD, AFTER_FOOD, '5 days'],
  ['cefixime-200-tab', 'cefixime', '200 mg', 'Tablet', 'cephalosporin', ['cephalosporin'], '1', BD, AFTER_FOOD, '5 days'],
  ['ciprofloxacin-500-tab', 'ciprofloxacin', '500 mg', 'Tablet', 'fluoroquinolone', ['fluoroquinolone'], '1', BD, AFTER_FOOD, '5 days'],
  ['metronidazole-400-tab', 'metronidazole', '400 mg', 'Tablet', 'nitroimidazole', ['nitroimidazole'], '1', TDS, AFTER_FOOD, '5 days'],
  ['ornidazole-500-tab', 'ornidazole', '500 mg', 'Tablet', 'nitroimidazole', ['nitroimidazole'], '1', BD, AFTER_FOOD, '5 days'],
  ['paracetamol-650-tab', 'paracetamol', '650 mg', 'Tablet', 'analgesic', [], '1', SOS, AFTER_FOOD, '5 days'],
  ['diclofenac-50-tab', 'diclofenac', '50 mg', 'Tablet', 'nsaid', ['nsaid'], '1', SOS, AFTER_FOOD, '3 days'],
  ['tramadol-50-tab', 'tramadol', '50 mg', 'Tablet', 'opioid', ['opioid'], '1', SOS, AFTER_FOOD, '3 days'],
  ['ors-sachet', 'oral rehydration salts', '21 g', 'Sachet', 'rehydration', [], '1 sachet in 1 litre water', 'Sip through the day', null, '3 days'],
];

const PRED_TAPER = '6× a day for 1 week, then 4×, 3×, 2× and 1× a day, one week each';

// prettier-ignore
const EYE: Row[] = [
  ['moxifloxacin-05-drops', 'moxifloxacin', '0.5%', 'Eye drops', 'fluoroquinolone', ['fluoroquinolone'], '1 drop', QID, null, '1 week'],
  ['ofloxacin-03-drops', 'ofloxacin', '0.3%', 'Eye drops', 'fluoroquinolone', ['fluoroquinolone'], '1 drop', QID, null, '1 week'],
  ['tobramycin-03-drops', 'tobramycin', '0.3%', 'Eye drops', 'aminoglycoside', ['aminoglycoside'], '1 drop', QID, null, '1 week'],
  ['chloramphenicol-05-drops', 'chloramphenicol', '0.5%', 'Eye drops', 'antibiotic', [], '1 drop', QID, null, '1 week'],
  ['tobramycin-03-ointment', 'tobramycin', '0.3%', 'Eye ointment', 'aminoglycoside', ['aminoglycoside'], '1 cm', HS, null, '1 week'],
  ['prednisolone-1-drops', 'prednisolone acetate', '1%', 'Eye drops', 'steroid', [], '1 drop', '6× a day', null, '5 weeks', PRED_TAPER],
  ['loteprednol-05-drops', 'loteprednol etabonate', '0.5%', 'Eye drops', 'steroid', [], '1 drop', QID, null, '2 weeks'],
  ['fml-01-drops', 'fluorometholone', '0.1%', 'Eye drops', 'steroid', [], '1 drop', QID, null, '1 week'],
  ['dexamethasone-01-drops', 'dexamethasone', '0.1%', 'Eye drops', 'steroid', [], '1 drop', QID, null, '1 week'],
  ['moxi-dexa-drops', 'moxifloxacin + dexamethasone', '0.5% + 0.1%', 'Eye drops', 'antibiotic-steroid', ['fluoroquinolone'], '1 drop', QID, null, '2 weeks'],
  ['nepafenac-01-drops', 'nepafenac', '0.1%', 'Eye drops', 'nsaid', ['nsaid'], '1 drop', TDS, null, '4 weeks'],
  ['ketorolac-05-drops', 'ketorolac', '0.5%', 'Eye drops', 'nsaid', ['nsaid'], '1 drop', QID, null, '2 weeks'],
  ['bromfenac-009-drops', 'bromfenac', '0.09%', 'Eye drops', 'nsaid', ['nsaid'], '1 drop', BD, null, '2 weeks'],
  ['timolol-05-drops', 'timolol', '0.5%', 'Eye drops', 'beta-blocker', [], '1 drop', BD, null, '3 months'],
  ['latanoprost-0005-drops', 'latanoprost', '0.005%', 'Eye drops', 'prostaglandin', [], '1 drop', HS, null, '3 months'],
  ['bimatoprost-001-drops', 'bimatoprost', '0.01%', 'Eye drops', 'prostaglandin', [], '1 drop', HS, null, '3 months'],
  ['brimonidine-02-drops', 'brimonidine', '0.2%', 'Eye drops', 'alpha-agonist', [], '1 drop', BD, null, '3 months'],
  ['dorzolamide-2-drops', 'dorzolamide', '2%', 'Eye drops', 'carbonic-anhydrase-inhibitor', ['sulfonamide'], '1 drop', TDS, null, '3 months'],
  ['brinzolamide-1-drops', 'brinzolamide', '1%', 'Eye drops', 'carbonic-anhydrase-inhibitor', ['sulfonamide'], '1 drop', BD, null, '3 months'],
  ['cmc-05-drops', 'carboxymethylcellulose', '0.5%', 'Eye drops', 'lubricant', [], '1 drop', QID, null, '1 month'],
  ['cmc-1-gel', 'carboxymethylcellulose', '1%', 'Eye gel', 'lubricant', [], '1 drop', HS, null, '1 month'],
  ['hyaluronate-01-drops', 'sodium hyaluronate', '0.1%', 'Eye drops', 'lubricant', [], '1 drop', QID, null, '1 month'],
  ['olopatadine-01-drops', 'olopatadine', '0.1%', 'Eye drops', 'anti-allergy', [], '1 drop', BD, null, '2 weeks'],
  ['ketotifen-0025-drops', 'ketotifen', '0.025%', 'Eye drops', 'anti-allergy', [], '1 drop', BD, null, '2 weeks'],
  ['cyclopentolate-1-drops', 'cyclopentolate', '1%', 'Eye drops', 'cycloplegic', [], '1 drop', BD, null, '1 week'],
  ['homatropine-2-drops', 'homatropine', '2%', 'Eye drops', 'cycloplegic', [], '1 drop', BD, null, '1 week'],
  ['atropine-1-drops', 'atropine', '1%', 'Eye drops', 'cycloplegic', [], '1 drop', OD, null, '1 week'],
  ['acyclovir-3-ointment', 'acyclovir', '3%', 'Eye ointment', 'antiviral', [], '1 cm', '5× a day', null, '2 weeks'],
  ['acetazolamide-250-tab', 'acetazolamide', '250 mg', 'Tablet', 'carbonic-anhydrase-inhibitor', ['sulfonamide'], '1', TDS, AFTER_FOOD, '3 days'],
  ['doxycycline-100-cap', 'doxycycline', '100 mg', 'Capsule', 'tetracycline', ['tetracycline'], '1', OD, AFTER_FOOD, '6 weeks'],
];

const THIN = 'Thin layer';

// DIG-129: DRAFT for the urologist to confirm. Indicative adult doses.
// prettier-ignore
const UROLOGY: Row[] = [
  ['tamsulosin-04-cap', 'tamsulosin', '0.4 mg', 'Capsule', 'alpha-blocker', [], '1', HS, AFTER_FOOD, '1 month'],
  ['silodosin-8-cap', 'silodosin', '8 mg', 'Capsule', 'alpha-blocker', [], '1', HS, AFTER_FOOD, '1 month'],
  ['alfuzosin-10-tab', 'alfuzosin', '10 mg', 'Tablet', 'alpha-blocker', [], '1', HS, AFTER_FOOD, '1 month'],
  ['finasteride-5-tab', 'finasteride', '5 mg', 'Tablet', '5-alpha-reductase-inhibitor', [], '1', OD, null, '3 months'],
  ['dutasteride-05-cap', 'dutasteride', '0.5 mg', 'Capsule', '5-alpha-reductase-inhibitor', [], '1', OD, null, '3 months'],
  ['tamsulosin-dutasteride-cap', 'tamsulosin + dutasteride', '0.4 mg + 0.5 mg', 'Capsule', 'alpha-blocker-5ari', [], '1', HS, AFTER_FOOD, '3 months'],
  ['solifenacin-5-tab', 'solifenacin', '5 mg', 'Tablet', 'antimuscarinic', [], '1', OD, null, '1 month'],
  ['tolterodine-2-tab', 'tolterodine', '2 mg', 'Tablet', 'antimuscarinic', [], '1', BD, null, '1 month'],
  ['mirabegron-25-tab', 'mirabegron', '25 mg', 'Tablet', 'beta3-agonist', [], '1', OD, null, '1 month'],
  ['tadalafil-5-tab', 'tadalafil', '5 mg', 'Tablet', 'pde5-inhibitor', [], '1', OD, null, '1 month'],
  ['potassium-citrate-1080-tab', 'potassium citrate', '1080 mg', 'Tablet', 'urinary-alkaliniser', [], '1', BD, AFTER_FOOD, '3 months'],
  ['nitrofurantoin-100-cap', 'nitrofurantoin', '100 mg', 'Capsule', 'urinary-antiseptic', [], '1', BD, AFTER_FOOD, '5 days'],
  ['fosfomycin-3g-sachet', 'fosfomycin', '3 g', 'Sachet', 'urinary-antibiotic', [], '1', HS, 'empty stomach, single dose', '1 day'],
  ['cefuroxime-500-tab', 'cefuroxime', '500 mg', 'Tablet', 'cephalosporin', ['cephalosporin'], '1', BD, AFTER_FOOD, '5 days'],
  ['ofloxacin-200-tab', 'ofloxacin', '200 mg', 'Tablet', 'fluoroquinolone', ['fluoroquinolone'], '1', BD, AFTER_FOOD, '5 days'],
  ['diclofenac-100-sr-tab', 'diclofenac', '100 mg', 'Tablet (SR)', 'nsaid', ['nsaid'], '1', OD, AFTER_FOOD, '3 days'],
  ['tramadol-paracetamol-tab', 'tramadol + paracetamol', '37.5 mg + 325 mg', 'Tablet', 'opioid', ['opioid'], '1', SOS, AFTER_FOOD, '3 days'],
  ['phloroglucinol-80-tab', 'phloroglucinol', '80 mg', 'Tablet', 'antispasmodic', [], '1', TDS, null, '3 days'],
];

// DIG-129: DRAFT for the dermatologist to confirm. Topical lines: dose is the amount to apply,
// and the doctor adds where to apply it on the Rx line.
// prettier-ignore
const DERMATOLOGY: Row[] = [
  ['cetirizine-10-tab', 'cetirizine', '10 mg', 'Tablet', 'antihistamine', [], '1', HS, null, '2 weeks'],
  ['levocetirizine-5-tab', 'levocetirizine', '5 mg', 'Tablet', 'antihistamine', [], '1', HS, null, '2 weeks'],
  ['fexofenadine-180-tab', 'fexofenadine', '180 mg', 'Tablet', 'antihistamine', [], '1', OD, null, '2 weeks'],
  ['hydroxyzine-25-tab', 'hydroxyzine', '25 mg', 'Tablet', 'sedating-antihistamine', [], '1', HS, null, '2 weeks'],
  ['itraconazole-100-cap', 'itraconazole', '100 mg', 'Capsule', 'azole-antifungal', [], '1', BD, AFTER_FOOD, '2 weeks'],
  ['terbinafine-250-tab', 'terbinafine', '250 mg', 'Tablet', 'allylamine-antifungal', [], '1', OD, AFTER_FOOD, '2 weeks'],
  ['isotretinoin-20-cap', 'isotretinoin', '20 mg', 'Capsule', 'retinoid', [], '1', OD, AFTER_FOOD, '1 month'],
  ['acitretin-25-cap', 'acitretin', '25 mg', 'Capsule', 'retinoid', [], '1', OD, AFTER_FOOD, '1 month'],
  ['doxycycline-100-tab', 'doxycycline', '100 mg', 'Tablet', 'tetracycline', ['tetracycline'], '1', OD, AFTER_FOOD, '6 weeks'],
  ['azithromycin-500-tab', 'azithromycin', '500 mg', 'Tablet', 'macrolide', [], '1', OD, null, '3 days'],
  ['methotrexate-75-tab', 'methotrexate', '7.5 mg', 'Tablet', 'antimetabolite', [], '1', OD, 'ONCE A WEEK only, same day each week', '1 month'],
  ['hydroxychloroquine-200-tab', 'hydroxychloroquine', '200 mg', 'Tablet', 'antimalarial', [], '1', BD, AFTER_FOOD, '3 months'],
  ['acyclovir-800-tab', 'acyclovir', '800 mg', 'Tablet', 'antiviral', [], '1', '5× a day', null, '7 days'],
  ['ivermectin-12-tab', 'ivermectin', '12 mg', 'Tablet', 'antiparasitic', [], '1', OD, 'empty stomach, single dose', '1 day'],
  ['clobetasol-005-cream', 'clobetasol propionate', '0.05%', 'Cream (30 g)', 'topical-steroid', [], THIN, BD, null, '2 weeks'],
  ['mometasone-01-cream', 'mometasone furoate', '0.1%', 'Cream (15 g)', 'topical-steroid', [], THIN, OD, null, '2 weeks'],
  ['fluticasone-005-cream', 'fluticasone propionate', '0.05%', 'Cream (15 g)', 'topical-steroid', [], THIN, BD, null, '2 weeks'],
  ['hydrocortisone-1-cream', 'hydrocortisone', '1%', 'Cream (15 g)', 'topical-steroid', [], THIN, BD, null, '1 week'],
  ['luliconazole-1-cream', 'luliconazole', '1%', 'Cream (30 g)', 'topical-antifungal', [], THIN, OD, null, '4 weeks'],
  ['clotrimazole-1-cream', 'clotrimazole', '1%', 'Cream (30 g)', 'topical-antifungal', [], THIN, BD, null, '4 weeks'],
  ['ketoconazole-2-shampoo', 'ketoconazole', '2%', 'Shampoo (100 ml)', 'topical-antifungal', [], 'Lather, leave 5 min, wash off', OD, 'twice a week', '4 weeks'],
  ['mupirocin-2-ointment', 'mupirocin', '2%', 'Ointment (5 g)', 'topical-antibiotic', [], THIN, TDS, null, '1 week'],
  ['fusidic-acid-2-cream', 'fusidic acid', '2%', 'Cream (10 g)', 'topical-antibiotic', [], THIN, TDS, null, '1 week'],
  ['clindamycin-1-gel', 'clindamycin', '1%', 'Gel (20 g)', 'topical-antibiotic', [], THIN, BD, null, '3 months'],
  ['adapalene-01-gel', 'adapalene', '0.1%', 'Gel (15 g)', 'topical-retinoid', [], THIN, HS, null, '3 months'],
  ['tretinoin-0025-cream', 'tretinoin', '0.025%', 'Cream (20 g)', 'topical-retinoid', [], THIN, HS, null, '3 months'],
  ['benzoyl-peroxide-25-gel', 'benzoyl peroxide', '2.5%', 'Gel (20 g)', 'topical-acne', [], THIN, OD, null, '3 months'],
  ['permethrin-5-cream', 'permethrin', '5%', 'Cream (30 g)', 'scabicide', [], 'Whole body below the neck', HS, 'wash off after 8–12 hours; repeat after 1 week', '1 day'],
  ['tacrolimus-01-ointment', 'tacrolimus', '0.1%', 'Ointment (10 g)', 'topical-calcineurin', [], THIN, BD, null, '4 weeks'],
  ['calcipotriol-0005-ointment', 'calcipotriol', '0.005%', 'Ointment (30 g)', 'vitamin-d-analogue', [], THIN, BD, null, '4 weeks'],
  ['paraffin-emollient-cream', 'light liquid paraffin + white soft paraffin', '6% + 15%', 'Cream (100 g)', 'emollient', [], 'Apply generously', TDS, null, '4 weeks'],
  ['minoxidil-5-solution', 'minoxidil', '5%', 'Solution (60 ml)', 'topical-minoxidil', [], '1 ml', BD, null, '3 months'],
];

/**
 * DIG-122: children's syrups, suspensions and drops. Liquid strengths are per ml ("250 mg/5 ml"),
 * doses in ml. DRAFT for the paediatrician to confirm; ranges are common textbook values.
 */
// prettier-ignore
const PAEDIATRICS: Row[] = [
  ['paracetamol-250-susp', 'paracetamol', '250 mg/5 ml', 'Oral suspension', 'analgesic', [], '5 ml', QID, null, '3 days'],
  ['paracetamol-120-syr', 'paracetamol', '120 mg/5 ml', 'Syrup', 'analgesic', [], '5 ml', QID, null, '3 days'],
  ['paracetamol-100-drops', 'paracetamol', '100 mg/ml', 'Oral drops', 'analgesic', [], '0.6 ml', QID, null, '3 days'],
  ['ibuprofen-100-susp', 'ibuprofen', '100 mg/5 ml', 'Oral suspension', 'nsaid', ['nsaid'], '5 ml', TDS, AFTER_FOOD, '3 days'],
  ['amoxicillin-250-susp', 'amoxicillin', '250 mg/5 ml', 'Oral suspension', 'penicillin', ['penicillin'], '5 ml', TDS, null, '5 days'],
  ['amox-clav-228-susp', 'amoxicillin + clavulanic acid', '200 mg + 28.5 mg/5 ml', 'Oral suspension', 'penicillin', ['penicillin'], '5 ml', BD, null, '5 days'],
  ['azithromycin-200-susp', 'azithromycin', '200 mg/5 ml', 'Oral suspension', 'macrolide', [], '5 ml', OD, null, '3 days'],
  ['cefixime-100-susp', 'cefixime', '100 mg/5 ml', 'Oral suspension', 'cephalosporin', ['cephalosporin'], '5 ml', BD, null, '7 days'],
  ['metronidazole-200-susp', 'metronidazole', '200 mg/5 ml', 'Oral suspension', 'nitroimidazole', ['nitroimidazole'], '5 ml', TDS, AFTER_FOOD, '5 days'],
  ['cetirizine-5-syr', 'cetirizine', '5 mg/5 ml', 'Syrup', 'antihistamine', [], '2.5 ml', BD, null, '5 days'],
  ['ondansetron-2-syr', 'ondansetron', '2 mg/5 ml', 'Syrup', 'antiemetic', [], '2.5 ml', SOS, null, '2 days'],
  ['zinc-20-syr', 'zinc sulphate', '20 mg/5 ml', 'Syrup', 'mineral', [], '5 ml', OD, null, '14 days'],
  ['ors-lo-sachet', 'oral rehydration salts (low osmolarity)', '20.5 g', 'Sachet', 'rehydration', [], '1 sachet in 1 litre water', 'Sip through the day', null, '3 days'],
  ['albendazole-400-susp', 'albendazole', '400 mg/10 ml', 'Oral suspension', 'antiparasitic', [], '10 ml', OD, null, '1 day'],
];

/** DIG-122: mg/kg/day range and maximums, by catalogue id. Fixed-dose medicines have none. */
const PAEDS_DOSE: Record<string, PaedsDose> = {
  'paracetamol-250-susp': { mgPerKgDay: [30, 60], maxSingleMg: 1000, maxDailyMg: 4000 },
  'paracetamol-120-syr': { mgPerKgDay: [30, 60], maxSingleMg: 1000, maxDailyMg: 4000 },
  'paracetamol-100-drops': { mgPerKgDay: [30, 60], maxSingleMg: 1000, maxDailyMg: 4000 },
  'ibuprofen-100-susp': { mgPerKgDay: [15, 30], maxSingleMg: 400, maxDailyMg: 1200 },
  'amoxicillin-250-susp': { mgPerKgDay: [25, 90], maxSingleMg: 1000, maxDailyMg: 3000 },
  'amox-clav-228-susp': { mgPerKgDay: [25, 45], maxSingleMg: 875, maxDailyMg: 1750 },
  'azithromycin-200-susp': { mgPerKgDay: [5, 12], maxSingleMg: 500, maxDailyMg: 500 },
  'cefixime-100-susp': { mgPerKgDay: [6, 10], maxSingleMg: 400, maxDailyMg: 400 },
  'metronidazole-200-susp': { mgPerKgDay: [15, 40], maxSingleMg: 800, maxDailyMg: 2400 },
  'cetirizine-5-syr': { mgPerKgDay: [0.2, 0.5], maxSingleMg: 10, maxDailyMg: 10 },
  'ondansetron-2-syr': { mgPerKgDay: [0.1, 0.45], maxSingleMg: 8, maxDailyMg: 16 },
};

/** DIG-127: DRAFT lists for each new doctor to confirm. Common adult starting doses. */
// prettier-ignore
const GENERAL_MEDICINE: Row[] = [
  ['metformin-500-tab', 'metformin', '500 mg', 'Tablet', 'biguanide', [], '1', BD, AFTER_FOOD, '1 month'],
  ['metformin-sr-1000-tab', 'metformin', '1000 mg', 'Tablet (SR)', 'biguanide', [], '1', '0-0-0-1', AFTER_FOOD, '1 month'],
  ['glimepiride-1-tab', 'glimepiride', '1 mg', 'Tablet', 'sulfonylurea', ['sulfonamide'], '1', OD, BEFORE_BREAKFAST, '1 month'],
  ['sitagliptin-100-tab', 'sitagliptin', '100 mg', 'Tablet', 'dpp4-inhibitor', [], '1', OD, null, '1 month'],
  ['telmisartan-40-tab', 'telmisartan', '40 mg', 'Tablet', 'ace-arb', [], '1', OD, null, '1 month'],
  ['ramipril-5-tab', 'ramipril', '5 mg', 'Tablet', 'ace-arb', [], '1', OD, null, '1 month'],
  ['amlodipine-5-tab', 'amlodipine', '5 mg', 'Tablet', 'ccb', [], '1', OD, null, '1 month'],
  ['metoprolol-25-tab', 'metoprolol succinate', '25 mg', 'Tablet (ER)', 'beta-blocker', [], '1', OD, null, '1 month'],
  ['hydrochlorothiazide-12-tab', 'hydrochlorothiazide', '12.5 mg', 'Tablet', 'diuretic', ['sulfonamide'], '1', OD, null, '1 month'],
  ['atorvastatin-10-tab', 'atorvastatin', '10 mg', 'Tablet', 'statin', [], '1', HS, null, '1 month'],
  ['rosuvastatin-10-tab', 'rosuvastatin', '10 mg', 'Tablet', 'statin', [], '1', HS, null, '1 month'],
  ['aspirin-75-tab', 'aspirin', '75 mg', 'Tablet', 'antiplatelet', ['nsaid'], '1', OD, AFTER_FOOD, '1 month'],
  ['clopidogrel-75-tab', 'clopidogrel', '75 mg', 'Tablet', 'antiplatelet', [], '1', OD, AFTER_FOOD, '1 month'],
  ['warfarin-5-tab', 'warfarin', '5 mg', 'Tablet', 'anticoagulant', [], '1', HS, null, '1 month'],
  ['levothyroxine-50-tab', 'levothyroxine', '50 mcg', 'Tablet', 'thyroid', [], '1', OD, '30 min before breakfast', '1 month'],
  ['carbimazole-10-tab', 'carbimazole', '10 mg', 'Tablet', 'antithyroid', [], '1', BD, null, '1 month'],
  ['paracetamol-500-tab', 'paracetamol', '500 mg', 'Tablet', 'analgesic', [], '1', TDS, AFTER_FOOD, '3 days'],
  ['med-azithromycin-500-tab', 'azithromycin', '500 mg', 'Tablet', 'macrolide', [], '1', OD, null, '3 days'],
  ['amoxicillin-500-cap', 'amoxicillin', '500 mg', 'Capsule', 'penicillin', ['penicillin'], '1', TDS, null, '5 days'],
  ['med-doxycycline-100-cap', 'doxycycline', '100 mg', 'Capsule', 'tetracycline', ['tetracycline'], '1', BD, AFTER_FOOD, '5 days'],
  ['med-levocetirizine-5-tab', 'levocetirizine', '5 mg', 'Tablet', 'antihistamine', [], '1', HS, null, '5 days'],
  ['dextromethorphan-syr', 'dextromethorphan', '10 mg/5 ml', 'Syrup', 'antitussive', [], '10 ml', TDS, null, '5 days'],
  ['salbutamol-100-inhaler', 'salbutamol', '100 mcg/puff', 'Inhaler (200 doses)', 'bronchodilator', [], '2 puffs', SOS, null, '1 month'],
  ['budesonide-formoterol-inhaler', 'budesonide + formoterol', '200 mcg + 6 mcg', 'Rotacap inhaler (30)', 'inhaled-steroid', [], '1 rotacap', BD, null, '1 month'],
  ['vitamin-d3-60k-sachet', 'cholecalciferol', '60000 IU', 'Sachet', 'vitamin', [], '1 in milk', 'Once a week', null, '8 weeks'],
  ['methylcobalamin-1500-tab', 'methylcobalamin', '1500 mcg', 'Tablet', 'vitamin', [], '1', OD, null, '1 month'],
  ['ferrous-ascorbate-tab', 'ferrous ascorbate + folic acid', '100 mg + 1.5 mg', 'Tablet', 'iron', [], '1', OD, AFTER_FOOD, '1 month'],
];

// prettier-ignore
const ORTHOPAEDICS: Row[] = [
  ['aceclofenac-100-tab', 'aceclofenac', '100 mg', 'Tablet', 'nsaid', ['nsaid'], '1', BD, AFTER_FOOD, '5 days'],
  ['etoricoxib-90-tab', 'etoricoxib', '90 mg', 'Tablet', 'nsaid', ['nsaid'], '1', OD, AFTER_FOOD, '5 days'],
  ['ortho-paracetamol-650-tab', 'paracetamol', '650 mg', 'Tablet', 'analgesic', [], '1', TDS, AFTER_FOOD, '5 days'],
  ['ortho-tramadol-50-cap', 'tramadol', '50 mg', 'Capsule', 'opioid', ['opioid'], '1', SOS, AFTER_FOOD, '3 days'],
  ['thiocolchicoside-4-cap', 'thiocolchicoside', '4 mg', 'Capsule', 'muscle-relaxant', [], '1', BD, AFTER_FOOD, '5 days'],
  ['ortho-pantoprazole-40-tab', 'pantoprazole', '40 mg', 'Tablet', 'ppi', [], '1', OD, BEFORE_BREAKFAST, '5 days'],
  ['calcium-vitd3-tab', 'calcium carbonate + vitamin d3', '500 mg + 250 IU', 'Tablet', 'mineral', [], '1', BD, AFTER_FOOD, '3 months'],
  ['ortho-vitamin-d3-60k-sachet', 'cholecalciferol', '60000 IU', 'Sachet', 'vitamin', [], '1 in milk', 'Once a week', null, '8 weeks'],
  ['glucosamine-1500-sachet', 'glucosamine sulphate', '1500 mg', 'Powder sachet', 'supplement', [], '1', OD, AFTER_FOOD, '3 months'],
  ['alendronate-70-tab', 'alendronate', '70 mg', 'Tablet', 'bisphosphonate', [], '1 once a week', 'Once a week', '30 min before breakfast', '3 months'],
  ['ortho-cefuroxime-500-tab', 'cefuroxime', '500 mg', 'Tablet', 'cephalosporin', ['cephalosporin'], '1', BD, AFTER_FOOD, '5 days'],
  ['ortho-amox-clav-625-tab', 'amoxicillin + clavulanic acid', '625 mg', 'Tablet', 'penicillin', ['penicillin'], '1', BD, AFTER_FOOD, '5 days'],
  ['diclofenac-1-gel', 'diclofenac', '1%', 'Gel (30 g)', 'topical-nsaid', ['nsaid'], 'Apply thin layer', TDS, null, '2 weeks'],
  ['diclofenac-patch', 'diclofenac', '200 mg', 'Transdermal patch', 'nsaid', ['nsaid'], '1 patch', '1-0-0-0', null, '5 days'],
  ['diclofenac-75-inj', 'diclofenac', '75 mg/ml', 'Injection (IM)', 'nsaid', ['nsaid'], '1 ml', 'Once', null, '1 day'],
  ['methylprednisolone-40-inj', 'methylprednisolone acetate', '40 mg/ml', 'Injection (local)', 'steroid', [], '1 ml', 'Once', null, '1 day'],
  ['triamcinolone-40-inj', 'triamcinolone acetonide', '40 mg/ml', 'Injection (local)', 'steroid', [], '1 ml', 'Once', null, '1 day'],
  ['lignocaine-2-inj', 'lignocaine', '2%', 'Injection (local)', 'local-anaesthetic', [], '2 ml', 'Once', null, '1 day'],
  ['hyaluronate-knee-inj', 'sodium hyaluronate', '20 mg/2 ml', 'Injection (intra-articular)', 'viscosupplement', [], '2 ml', 'Once', null, '1 day'],
];

// prettier-ignore
const PAIN: Row[] = [
  ['pregabalin-75-cap', 'pregabalin', '75 mg', 'Capsule', 'gabapentinoid', [], '1', HS, null, '2 weeks'],
  ['gabapentin-300-cap', 'gabapentin', '300 mg', 'Capsule', 'gabapentinoid', [], '1', HS, null, '2 weeks'],
  ['duloxetine-30-cap', 'duloxetine', '30 mg', 'Capsule', 'snri', [], '1', OD, AFTER_FOOD, '1 month'],
  ['amitriptyline-10-tab', 'amitriptyline', '10 mg', 'Tablet', 'tca', [], '1', HS, null, '1 month'],
  ['nortriptyline-10-tab', 'nortriptyline', '10 mg', 'Tablet', 'tca', [], '1', HS, null, '1 month'],
  ['carbamazepine-200-tab', 'carbamazepine', '200 mg', 'Tablet', 'antiepileptic', [], '1', BD, null, '1 month'],
  ['tapentadol-50-tab', 'tapentadol', '50 mg', 'Tablet', 'opioid', ['opioid'], '1', SOS, AFTER_FOOD, '5 days'],
  ['pain-tramadol-paracetamol-tab', 'tramadol + paracetamol', '37.5 mg + 325 mg', 'Tablet', 'opioid', ['opioid'], '1', BD, AFTER_FOOD, '5 days'],
  ['naproxen-250-tab', 'naproxen', '250 mg', 'Tablet', 'nsaid', ['nsaid'], '1', BD, AFTER_FOOD, '5 days'],
  ['pain-etoricoxib-60-tab', 'etoricoxib', '60 mg', 'Tablet', 'nsaid', ['nsaid'], '1', OD, AFTER_FOOD, '5 days'],
  ['sumatriptan-50-tab', 'sumatriptan', '50 mg', 'Tablet', 'triptan', [], '1', SOS, null, '1 month'],
  ['propranolol-20-tab', 'propranolol', '20 mg', 'Tablet', 'beta-blocker', [], '1', BD, null, '1 month'],
  ['flunarizine-10-tab', 'flunarizine', '10 mg', 'Tablet', 'ccb', [], '1', HS, null, '1 month'],
  ['pain-methylcobalamin-1500-tab', 'methylcobalamin', '1500 mcg', 'Tablet', 'vitamin', [], '1', OD, null, '1 month'],
  ['buprenorphine-5-patch', 'buprenorphine', '5 mcg/hour', 'Transdermal patch', 'opioid', ['opioid'], '1 patch', 'Once a week', null, '4 weeks'],
  ['lidocaine-5-patch', 'lidocaine', '5%', 'Transdermal patch', 'local-anaesthetic', [], '1 patch, 12 h on, 12 h off', '1-0-0-0', null, '2 weeks'],
  ['capsaicin-0075-cream', 'capsaicin', '0.075%', 'Cream (30 g)', 'topical-analgesic', [], 'Apply thin layer', TDS, null, '4 weeks'],
  ['pain-diclofenac-gel', 'diclofenac diethylamine', '1.16%', 'Gel (30 g)', 'topical-nsaid', ['nsaid'], 'Apply thin layer', TDS, null, '2 weeks'],
  ['pain-methylprednisolone-80-inj', 'methylprednisolone acetate', '80 mg/2 ml', 'Injection (epidural)', 'steroid', [], '2 ml', 'Once', null, '1 day'],
  ['bupivacaine-05-inj', 'bupivacaine', '0.5%', 'Injection (local)', 'local-anaesthetic', [], '5 ml', 'Once', null, '1 day'],
];

// prettier-ignore
const GYNAECOLOGY: Row[] = [
  ['folic-acid-5-tab', 'folic acid', '5 mg', 'Tablet', 'vitamin', [], '1', OD, null, '3 months'],
  ['iron-folic-tab', 'ferrous fumarate + folic acid', '100 mg + 0.5 mg', 'Tablet', 'iron', [], '1', OD, AFTER_FOOD, '3 months'],
  ['gyn-calcium-vitd3-tab', 'calcium carbonate + vitamin d3', '500 mg + 250 IU', 'Tablet', 'mineral', [], '1', BD, AFTER_FOOD, '3 months'],
  ['doxylamine-pyridoxine-tab', 'doxylamine + pyridoxine', '10 mg + 10 mg', 'Tablet (DR)', 'antiemetic-pregnancy', [], '1', HS, null, '2 weeks'],
  ['progesterone-200-cap', 'micronised progesterone', '200 mg', 'Capsule', 'progestogen', [], '1', HS, null, '2 weeks'],
  ['progesterone-200-pessary', 'micronised progesterone', '200 mg', 'Vaginal pessary', 'progestogen', [], '1', HS, null, '2 weeks'],
  ['dydrogesterone-10-tab', 'dydrogesterone', '10 mg', 'Tablet', 'progestogen', [], '1', BD, null, '10 days'],
  ['clotrimazole-500-pessary', 'clotrimazole', '500 mg', 'Vaginal pessary', 'azole-antifungal', [], '1', 'Once at night', null, '1 day'],
  ['clotrimazole-2-vaginal-gel', 'clotrimazole', '2%', 'Vaginal gel (20 g)', 'azole-antifungal', [], '1 applicator', HS, null, '3 days'],
  ['gyn-metronidazole-400-tab', 'metronidazole', '400 mg', 'Tablet', 'nitroimidazole', ['nitroimidazole'], '1', TDS, AFTER_FOOD, '7 days'],
  ['tranexamic-500-tab', 'tranexamic acid', '500 mg', 'Tablet', 'antifibrinolytic', [], '1', TDS, null, '5 days'],
  ['mefenamic-500-tab', 'mefenamic acid', '500 mg', 'Tablet', 'nsaid', ['nsaid'], '1', TDS, AFTER_FOOD, '3 days'],
  ['gyn-drotaverine-80-tab', 'drotaverine', '80 mg', 'Tablet', 'antispasmodic', [], '1', SOS, null, '3 days'],
  ['levonorgestrel-ee-tab', 'levonorgestrel + ethinyl estradiol', '0.15 mg + 0.03 mg', 'Tablet (21-day pack)', 'hormonal-contraceptive', [], '1', HS, null, '3 months'],
  ['gyn-metformin-500-tab', 'metformin', '500 mg', 'Tablet', 'biguanide', [], '1', BD, AFTER_FOOD, '3 months'],
  ['labetalol-100-tab', 'labetalol', '100 mg', 'Tablet', 'antihypertensive-pregnancy', [], '1', BD, null, '1 month'],
  ['gyn-aspirin-75-tab', 'aspirin', '75 mg', 'Tablet', 'antiplatelet', ['nsaid'], '1', HS, AFTER_FOOD, '3 months'],
  ['gyn-cefixime-200-tab', 'cefixime', '200 mg', 'Tablet', 'cephalosporin', ['cephalosporin'], '1', BD, AFTER_FOOD, '5 days'],
  ['gyn-clotrimazole-1-cream', 'clotrimazole', '1%', 'Cream (15 g)', 'topical-antifungal', [], 'Apply thin layer', BD, null, '2 weeks'],
];

export const MEDICINES: Medicine[] = [
  ...build('gastro', GASTRO),
  ...build('eye', EYE),
  ...build('urology', UROLOGY),
  ...build('dermatology', DERMATOLOGY),
  ...build('paediatrics', PAEDIATRICS),
  ...build('general_medicine', GENERAL_MEDICINE),
  ...build('orthopaedics', ORTHOPAEDICS),
  ...build('pain', PAIN),
  ...build('gynaecology', GYNAECOLOGY),
];

export const ORDER_SETS: OrderSet[] = [
  {
    id: 'gerd',
    specialty: 'gastro',
    name: 'GERD',
    lines: [{ medicineId: 'pantoprazole-40-tab', duration: '8 weeks' }, { medicineId: 'itopride-50-tab' }],
  },
  {
    id: 'ibs',
    specialty: 'gastro',
    name: 'IBS',
    lines: [{ medicineId: 'mebeverine-135-tab' }, { medicineId: 'ispaghula-powder' }],
  },
  {
    id: 'post-lap-chole',
    specialty: 'gastro',
    name: 'Post-lap cholecystectomy',
    lines: [
      { medicineId: 'amox-clav-625-tab' },
      { medicineId: 'pantoprazole-40-tab', duration: '5 days' },
      { medicineId: 'paracetamol-650-tab', frequency: TDS },
    ],
  },
  {
    id: 'post-cataract',
    specialty: 'eye',
    name: 'Post-cataract',
    lines: [
      { medicineId: 'moxifloxacin-05-drops' },
      { medicineId: 'prednisolone-1-drops' },
      { medicineId: 'nepafenac-01-drops' },
      { medicineId: 'cmc-05-drops' },
    ],
  },
  {
    id: 'glaucoma-starter',
    specialty: 'eye',
    name: 'Glaucoma starter',
    lines: [{ medicineId: 'latanoprost-0005-drops' }],
  },
  {
    id: 'allergic-conjunctivitis',
    specialty: 'eye',
    name: 'Allergic conjunctivitis',
    lines: [{ medicineId: 'olopatadine-01-drops' }, { medicineId: 'cmc-05-drops', duration: '2 weeks' }],
  },
  // DIG-129: DRAFT order sets for the urologist and dermatologist.
  {
    id: 'bph-starter',
    specialty: 'urology',
    name: 'BPH starter',
    lines: [{ medicineId: 'tamsulosin-04-cap' }],
  },
  {
    id: 'bph-large-prostate',
    specialty: 'urology',
    name: 'BPH, large prostate',
    lines: [{ medicineId: 'tamsulosin-dutasteride-cap', duration: '6 months' }],
  },
  {
    id: 'ureteric-colic',
    specialty: 'urology',
    name: 'Ureteric colic (stone)',
    lines: [
      { medicineId: 'diclofenac-100-sr-tab', duration: '5 days' },
      { medicineId: 'tamsulosin-04-cap', duration: '4 weeks' },
      { medicineId: 'phloroglucinol-80-tab', frequency: SOS },
    ],
  },
  {
    id: 'uncomplicated-uti',
    specialty: 'urology',
    name: 'Uncomplicated UTI',
    lines: [{ medicineId: 'nitrofurantoin-100-cap' }],
  },
  {
    id: 'tinea',
    specialty: 'dermatology',
    name: 'Tinea',
    lines: [
      { medicineId: 'luliconazole-1-cream' },
      { medicineId: 'terbinafine-250-tab', duration: '4 weeks' },
      { medicineId: 'levocetirizine-5-tab' },
    ],
  },
  {
    id: 'acne',
    specialty: 'dermatology',
    name: 'Acne',
    lines: [{ medicineId: 'adapalene-01-gel' }, { medicineId: 'clindamycin-1-gel', frequency: '1-0-0-0' }],
  },
  {
    id: 'scabies',
    specialty: 'dermatology',
    name: 'Scabies',
    lines: [{ medicineId: 'permethrin-5-cream' }, { medicineId: 'levocetirizine-5-tab' }],
  },
  {
    id: 'psoriasis-limited',
    specialty: 'dermatology',
    name: 'Psoriasis (limited)',
    lines: [
      { medicineId: 'clobetasol-005-cream', frequency: '1-0-0-0' },
      { medicineId: 'calcipotriol-0005-ointment', frequency: '0-0-0-1' },
      { medicineId: 'paraffin-emollient-cream' },
    ],
  },
  // DIG-122: paediatrics.
  {
    id: 'paeds-fever',
    specialty: 'paediatrics',
    name: 'Fever (child)',
    lines: [{ medicineId: 'paracetamol-250-susp', frequency: SOS }],
  },
  {
    id: 'paeds-diarrhoea',
    specialty: 'paediatrics',
    name: 'Acute diarrhoea (child)',
    lines: [{ medicineId: 'ors-lo-sachet' }, { medicineId: 'zinc-20-syr' }],
  },
  {
    id: 'paeds-otitis',
    specialty: 'paediatrics',
    name: 'Otitis media (child)',
    lines: [{ medicineId: 'amoxicillin-250-susp' }, { medicineId: 'paracetamol-250-susp', frequency: SOS }],
  },
  // DIG-127
  {
    id: 'diabetes-starter',
    specialty: 'general_medicine',
    name: 'Type 2 diabetes starter',
    lines: [{ medicineId: 'metformin-500-tab' }, { medicineId: 'atorvastatin-10-tab' }],
  },
  {
    id: 'hypertension-starter',
    specialty: 'general_medicine',
    name: 'Hypertension starter',
    lines: [{ medicineId: 'telmisartan-40-tab' }, { medicineId: 'amlodipine-5-tab' }],
  },
  {
    id: 'urti',
    specialty: 'general_medicine',
    name: 'Upper respiratory infection',
    lines: [{ medicineId: 'paracetamol-500-tab' }, { medicineId: 'med-levocetirizine-5-tab' }],
  },
  {
    id: 'acute-low-back-pain',
    specialty: 'orthopaedics',
    name: 'Acute low back pain',
    lines: [
      { medicineId: 'aceclofenac-100-tab' },
      { medicineId: 'thiocolchicoside-4-cap' },
      { medicineId: 'ortho-pantoprazole-40-tab' },
      { medicineId: 'diclofenac-1-gel' },
    ],
  },
  {
    id: 'knee-oa',
    specialty: 'orthopaedics',
    name: 'Knee osteoarthritis',
    lines: [
      { medicineId: 'ortho-paracetamol-650-tab' },
      { medicineId: 'calcium-vitd3-tab' },
      { medicineId: 'diclofenac-1-gel' },
    ],
  },
  {
    id: 'post-fracture',
    specialty: 'orthopaedics',
    name: 'After fracture fixation',
    lines: [
      { medicineId: 'ortho-cefuroxime-500-tab' },
      { medicineId: 'aceclofenac-100-tab' },
      { medicineId: 'ortho-pantoprazole-40-tab' },
      { medicineId: 'calcium-vitd3-tab' },
    ],
  },
  {
    id: 'neuropathic-pain',
    specialty: 'pain',
    name: 'Neuropathic pain',
    lines: [{ medicineId: 'pregabalin-75-cap' }, { medicineId: 'pain-methylcobalamin-1500-tab' }],
  },
  {
    id: 'migraine-prophylaxis',
    specialty: 'pain',
    name: 'Migraine prevention',
    lines: [{ medicineId: 'propranolol-20-tab' }, { medicineId: 'sumatriptan-50-tab' }],
  },
  {
    id: 'early-pregnancy',
    specialty: 'gynaecology',
    name: 'Early pregnancy',
    lines: [{ medicineId: 'folic-acid-5-tab' }, { medicineId: 'doxylamine-pyridoxine-tab' }],
  },
  {
    id: 'antenatal-supplements',
    specialty: 'gynaecology',
    name: 'Antenatal supplements',
    lines: [{ medicineId: 'iron-folic-tab' }, { medicineId: 'gyn-calcium-vitd3-tab' }],
  },
  {
    id: 'vaginal-candidiasis',
    specialty: 'gynaecology',
    name: 'Vaginal candidiasis',
    lines: [{ medicineId: 'clotrimazole-500-pessary' }, { medicineId: 'gyn-clotrimazole-1-cream' }],
  },
];
