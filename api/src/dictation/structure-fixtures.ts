import type { Specialty } from '@swasthyaiq/shared';

/**
 * DIG-59: scripted dictations (synthetic, no real patients), gastro and eye (DIG-129: urology and
 * dermatology too), in the four
 * languages, written the way Sarvam returns code-mixed speech: English medical words in Latin
 * script inside Indic sentences. Each lists what the structured note must contain.
 *
 * `pnpm --filter api structure-benchmark` runs them against Bedrock and saves the answers in
 * structure-answers.json; structure-fixtures.spec.ts checks those answers through the mapping on
 * every test run.
 */

export interface StructureFixture {
  id: string;
  specialty: Specialty;
  language: 'en' | 'hi' | 'mr' | 'gu';
  transcript: string;
  expect: {
    /** Field key → patterns its value must match (case-insensitive). */
    fields: Record<string, RegExp[]>;
    /** Keys that must stay empty (e.g. the other eye). */
    absent?: string[];
    /** Generic names that must be proposed as Rx lines: the start of the name, or a pattern. */
    medicines?: (string | RegExp)[];
    /** DIG-129: generic name → where a topical line must say to apply it. */
    applyTo?: Record<string, RegExp>;
    /** Rx lines that must be flagged (amber) for the doctor. */
    flaggedMedicines?: string[];
    /** Test names that must be proposed. */
    investigations?: string[];
    /** Pattern each proposed diagnosis label must include, in any order. */
    diagnoses?: RegExp[];
    followUpDays?: number;
    /** Patterns no value may contain (dropped restarts, facts not said). */
    nowhere?: RegExp[];
  };
}

export const STRUCTURE_FIXTURES: StructureFixture[] = [
  {
    id: 'gastro-en-gerd',
    specialty: 'gastro',
    language: 'en',
    transcript:
      'Patient complains of burning pain in the upper abdomen, epigastric pain, for about three months. ' +
      'It is worse after meals and at night. No vomiting, no blood in stool. Loss of weight, significant loss ' +
      'of weight around 8 kgs in the last 2-3 months. Known diabetic on metformin for five years. ' +
      'On examination BP 130 by 80, pulse 82. Per abdomen soft, epigastric tenderness present, no mass. ' +
      'Impression GERD, rule out peptic ulcer. Plan: upper GI endoscopy referral. Start pantoprazole 40 ' +
      'once a day before breakfast for 4 weeks. Do LFT and USG abdomen. Avoid spicy food and late dinners. ' +
      'Review after two weeks.',
    expect: {
      fields: {
        'complaint.chief_complaint': [
          /epigastric|upper abdom/,
          /3 months|three months/,
          /no vomiting/,
          /8 kg/,
        ],
        'history.past_medical': [/diabet/],
        'vitals.bp': [/^130\/80$/],
        'vitals.pulse': [/^82$/],
        'gastro.per_abdomen': [/tender/],
        'plan.advice': [/spicy/],
      },
      medicines: ['pantoprazole'],
      investigations: ['LFT', 'USG abdomen'],
      diagnoses: [/reflux|GERD/i],
      followUpDays: 14,
      nowhere: [/significant loss of weight, significant/i],
    },
  },
  {
    id: 'gastro-hi-gallstones',
    specialty: 'gastro',
    language: 'hi',
    transcript:
      'पेशेंट को right upper quadrant में दर्द है, पिछले दो हफ्ते से, खाना खाने के बाद ज़्यादा होता है। उल्टी नहीं है, ' +
      'बुखार नहीं है। Jaundice नहीं है। USG में multiple gallstones दिखे हैं, gallbladder wall normal है। ' +
      'Examination में RUQ tenderness है, Murphy sign positive. Diagnosis cholelithiasis. ' +
      'Plan laparoscopic cholecystectomy, अगले हफ्ते admission. Pre-op के लिए CBC, LFT और serum amylase करवाइए। ' +
      'Tab paracetamol 650 SOS दर्द के लिए। तला हुआ खाना बंद।',
    expect: {
      fields: {
        'complaint.chief_complaint': [/right upper|RUQ/, /2 weeks|two weeks/, /no vomiting/, /no fever/],
        'gastro.per_abdomen': [/RUQ|right upper/, /murphy/],
        'plan.plan': [/laparoscopic cholecystectomy/],
        'plan.plan_type': [/^Surgery$/],
        'plan.advice': [/fried|oily/],
      },
      medicines: ['paracetamol'],
      investigations: ['CBC', 'LFT', 'Serum amylase'],
      diagnoses: [/cholelithiasis|gallstone/i],
    },
  },
  {
    id: 'gastro-mr-pancreatitis',
    specialty: 'gastro',
    language: 'mr',
    transcript:
      'रुग्णाला epigastric pain आहे, पाठीकडे जातो, गेले चार दिवस. Alcohol चं history आहे, दररोज. उलट्या झाल्या ' +
      'दोन वेळा. Pulse 104, BP 110/70. पोट tender आहे epigastrium मध्ये, guarding नाही. Serum lipase high आहे. ' +
      'Impression acute pancreatitis. Plan admit करायचा, IV fluids, CECT abdomen 72 तासांनंतर. ' +
      'Alcohol पूर्ण बंद. Review after one week.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/epigastric/, /back/, /4 days|four days/, /vomit/],
        'history.family_social': [/alcohol/],
        'vitals.pulse': [/^104$/],
        'vitals.bp': [/^110\/70$/],
        'gastro.per_abdomen': [/tender/, /no guarding/],
        'plan.plan': [/admi/],
        'plan.advice': [/alcohol/],
      },
      investigations: ['CECT abdomen'],
      diagnoses: [/pancreatitis/i],
      followUpDays: 7,
    },
  },
  {
    id: 'gastro-gu-hernia',
    specialty: 'gastro',
    language: 'gu',
    transcript:
      'દર્દીને જમણી બાજુ groin માં સોજો છે, છ મહિનાથી, ઊભા રહે ત્યારે વધે છે, સૂઈ જાય ત્યારે જતો રહે છે. ' +
      'દુખાવો હળવો છે. ઉલ્ટી નથી. Examination માં right inguinal swelling, reducible, cough impulse positive. ' +
      'Diagnosis right inguinal hernia. Plan laparoscopic TEP mesh repair. CBC અને HbA1c કરાવો. ' +
      'વજન ઉપાડવાનું ટાળો. Follow up one month.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/groin|inguinal/, /6 months|six months/, /no vomiting/],
        'exam.local': [/reducible/, /cough impulse/], // DIG-135: a hernia is a local finding
        'plan.plan': [/TEP|mesh/],
        'plan.advice': [/lift/],
      },
      investigations: ['CBC', 'HbA1c'],
      diagnoses: [/inguinal hernia/i],
      followUpDays: 30,
    },
  },
  {
    id: 'gastro-hi-brand',
    specialty: 'gastro',
    language: 'hi',
    transcript:
      'Acidity की complaint है, एक महीने से। खट्टी डकारें आती हैं। Smoking करते हैं, दिन में दस cigarette. ' +
      'Pan D एक गोली सुबह खाली पेट, एक महीने के लिए। और Itopride 50 दिन में तीन बार खाने से पहले, दो हफ्ते। ' +
      'Smoking बंद करने की सलाह। दो हफ्ते बाद दिखाइए।',
    expect: {
      fields: {
        'complaint.chief_complaint': [/acidity|reflux|heartburn/, /1 month|one month/],
        'history.family_social': [/smok/],
        'plan.advice': [/smok/],
      },
      medicines: ['pantoprazole', 'itopride'],
      flaggedMedicines: ['pantoprazole'],
      followUpDays: 14,
    },
  },
  // DIG-135: local examination and one box per system.
  {
    id: 'gastro-en-systems',
    specialty: 'gastro',
    language: 'en',
    transcript:
      'Forty-two year old with painful bleeding per rectum during motions for ten days, constipation present. ' +
      'BP 124 by 80, pulse 78. CVS S1 S2 normal, no murmur. Respiratory system bilateral air entry equal, chest clear. ' +
      'CNS conscious, oriented, no focal deficit. Per abdomen soft, non-tender, no organomegaly. ' +
      'Local examination, posterior midline anal fissure at 6 o clock with a sentinel tag, DRE not done due to pain. ' +
      'Diagnosis acute anal fissure. Advise sitz bath and high fibre diet. Review after two weeks.',
    expect: {
      fields: {
        'exam.local': [/fissure/, /sentinel/],
        'exam.cvs': [/s1 ?s2|murmur/],
        'exam.rs': [/clear|air entry/],
        'exam.cns': [/oriented|focal/],
        'gastro.per_abdomen': [/soft/],
        'plan.advice': [/sitz/, /fib/],
      },
      absent: ['exam.systemic_other'],
      diagnoses: [/fissure/i],
      followUpDays: 14,
    },
  },
  {
    id: 'eye-en-systems',
    specialty: 'eye',
    language: 'en',
    transcript:
      'Pre-op evaluation for left eye cataract, known hypertensive on amlodipine. Vision left eye 6 by 60, right eye 6 by 9. ' +
      'Left eye lens nuclear sclerosis grade 3. Left upper lid mild ptosis. BP 138 by 84. ' +
      'CVS systolic murmur at the apex. Chest clear, no wheeze. CNS no focal deficit. Abdomen soft. ' +
      'Left preauricular node palpable, non-tender. Plan phaco with IOL left eye after physician fitness.',
    expect: {
      fields: {
        'history.past_medical': [/hypertens/],
        'eye.le_lens': [/NS ?3|nuclear sclerosis grade 3/i],
        'exam.local': [/preauricular/],
        'exam.cvs': [/murmur/],
        'exam.rs': [/clear/],
        'exam.cns': [/focal/],
        'exam.pa': [/soft/],
        'plan.plan': [/phaco/],
      },
      absent: ['exam.systemic_other'],
      diagnoses: [/cataract/i],
    },
  },
  {
    id: 'eye-en-cataract',
    specialty: 'eye',
    language: 'en',
    transcript:
      'Sixty-eight year old for pre-op evaluation. Gradual painless diminution of vision in the right eye for one year. ' +
      'Vision right eye unaided 6 by 36, left eye 6 by 9. IOP 16 in the right eye, 15 in the left, by applanation. ' +
      'Right eye lens nuclear sclerosis grade 3, left eye NS1. Cornea clear both eyes. Fundus normal both eyes, ' +
      'cup disc ratio 0.3. Plan phaco with foldable IOL right eye, IOL power 21.5. Start moxifloxacin eye drops ' +
      'four times a day in the right eye from two days before surgery.',
    expect: {
      fields: {
        'eye.purpose': [/^Pre-op$/],
        'complaint.chief_complaint': [/OD|right eye/, /1 year|one year/, /painless/],
        'eye.re_va_unaided': [/6\/36/],
        'eye.le_va_unaided': [/6\/9/],
        'eye.re_iop': [/^16$/],
        'eye.le_iop': [/^15$/],
        'eye.iop_method': [/^Applanation$/],
        'eye.re_lens': [/NS ?3|nuclear sclerosis grade 3/i],
        'eye.le_lens': [/NS ?1/i],
        'eye.re_cornea': [/clear/],
        'eye.le_cornea': [/clear/],
        'eye.surgery_eye': [/^OD$/],
        'eye.surgery_iol': [/21\.5/],
        'plan.plan': [/phaco/],
      },
      medicines: ['moxifloxacin'],
      diagnoses: [/cataract/i],
    },
  },
  {
    id: 'eye-hi-allergy',
    specialty: 'eye',
    language: 'hi',
    transcript:
      'दोनों आँखों में खुजली और लाली है, एक हफ्ते से। पानी आता है। Vision दोनों आँखों में 6/6. ' +
      'Conjunctiva दोनों आँखों में congested, papillae हैं। Cornea clear. Diagnosis allergic conjunctivitis. ' +
      'Ola Patadine eye drops दिन में दो बार दोनों आँखों में, दो हफ्ते। Carboxymethylcellulose drops चार बार। ' +
      'आँखें रगड़ना नहीं। दो हफ्ते बाद review.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/itch/, /red/, /1 week|one week/],
        'eye.re_conjunctiva': [/congest/],
        'eye.le_conjunctiva': [/congest/],
        'plan.advice': [/rub/],
      },
      medicines: ['olopatadine', 'carboxymethylcellulose'],
      flaggedMedicines: ['olopatadine'],
      diagnoses: [/allergic conjunctivitis/i],
      followUpDays: 14,
    },
  },
  {
    id: 'eye-mr-glaucoma',
    specialty: 'eye',
    language: 'mr',
    transcript:
      'Glaucoma चा follow up. डाव्या डोळ्याचा IOP 28, उजव्या डोळ्याचा 17, NCT ने. डाव्या डोळ्यात cup disc ratio 0.8, ' +
      'उजव्या डोळ्यात 0.4. Timolol 0.5 डाव्या डोळ्यात दिवसातून दोनदा सुरू ठेवा. Visual field आणि OCT करायचं. ' +
      'तीन महिन्यांनी परत या.',
    expect: {
      fields: {
        'eye.le_iop': [/^28$/],
        'eye.re_iop': [/^17$/],
        'eye.iop_method': [/^NCT$/],
        'eye.le_fundus': [/0\.8/],
        'eye.re_fundus': [/0\.4/],
      },
      medicines: ['timolol'],
      investigations: ['Visual field'],
      diagnoses: [/glaucoma/i],
      followUpDays: 91,
    },
  },
  {
    id: 'eye-gu-diabetic',
    specialty: 'eye',
    language: 'gu',
    transcript:
      'Diabetes દસ વર્ષથી છે, insulin પર. બંને આંખોમાં ઝાંખું દેખાય છે, ત્રણ મહિનાથી. Vision જમણી આંખ 6/18, ' +
      'ડાબી આંખ 6/12. Fundus માં બંને આંખોમાં dot blot haemorrhages અને hard exudates, જમણી આંખમાં macular oedema. ' +
      'Diagnosis moderate NPDR with macular oedema right eye. OCT macula અને HbA1c કરાવો. Sugar control જરૂરી. ' +
      'એક મહિના પછી બતાવો.',
    expect: {
      fields: {
        'history.past_medical': [/diabet/, /insulin/],
        'complaint.chief_complaint': [/blur|diminution|vision/, /3 months|three months/],
        'eye.re_va_unaided': [/6\/18/],
        'eye.le_va_unaided': [/6\/12/],
        'eye.re_fundus': [/haemorrhage|hemorrhage/, /oedema|edema/],
        'eye.le_fundus': [/haemorrhage|hemorrhage/],
      },
      investigations: ['OCT macula', 'HbA1c'],
      diagnoses: [/retinopathy|NPDR/i],
      followUpDays: 30,
      nowhere: [/left eye macular oedema/i],
    },
  },
  {
    id: 'eye-en-one-eye',
    specialty: 'eye',
    language: 'en',
    transcript:
      'Left eye redness and pain since yesterday, after a dust particle went in. No history of trauma otherwise. ' +
      'Left eye vision 6/9. Left eye cornea, small epithelial defect, fluorescein staining positive, no infiltrate. ' +
      'Conjunctiva congested left eye. Start moxifloxacin eye drops in the left eye four times a day for five days. ' +
      'Review after three days.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/OS|left eye/, /red/],
        'eye.le_cornea': [/epithelial defect/],
        'eye.le_conjunctiva': [/congest/],
      },
      absent: ['eye.re_cornea', 'eye.re_conjunctiva', 'eye.re_va_unaided'],
      medicines: ['moxifloxacin'],
      followUpDays: 3,
    },
  },
  // DIG-129: urology and dermatology.
  {
    id: 'uro-en-bph',
    specialty: 'urology',
    language: 'en',
    transcript:
      'Sixty-eight year old man with poor stream, straining and getting up four times at night to pass urine ' +
      'for one year. No blood in urine, no burning. Known hypertensive on amlodipine. BP 140 by 90. ' +
      'Abdomen soft, bladder not palpable. DRE: prostate grade two enlarged, smooth, firm, median sulcus ' +
      'obliterated, no nodule. Impression benign prostatic hyperplasia with LUTS. Start tamsulosin 0.4 mg ' +
      'at bedtime for one month. Get PSA, USG KUB with post-void residual and uroflowmetry. ' +
      'Reduce fluids after 7 pm. Review in four weeks.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/stream/, /strain/, /night|nocturia/, /1 year|one year/],
        'history.past_medical': [/hypertens/],
        'vitals.bp': [/^140\/90$/],
        'exam.local': [/prostate/, /smooth/, /no nodule/], // DIG-135: DRE is local
        'plan.advice': [/fluid/],
      },
      medicines: ['tamsulosin'],
      investigations: ['PSA', 'USG KUB with PVR', 'Uroflowmetry'],
      diagnoses: [/prostat/i],
      followUpDays: 28,
    },
  },
  {
    id: 'uro-hi-stone',
    specialty: 'urology',
    language: 'hi',
    transcript:
      'पेशेंट को left side flank में बहुत तेज़ दर्द है, कल रात से, groin की तरफ जाता है। Pain score आठ है। ' +
      'उल्टी एक बार हुई। पेशाब में जलन है, बुखार नहीं है। Left renal angle tenderness है। ' +
      'USG में left lower ureter में 6 mm stone है, mild hydronephrosis. Diagnosis left ureteric calculus. ' +
      'Diclofenac 100 SR दिन में एक बार पाँच दिन, tamsulosin 0.4 रात को चार हफ्ते। ' +
      'CT KUB, urine routine और serum creatinine करवाइए। रोज़ तीन लीटर पानी पीना है। दो हफ्ते बाद दिखाइए।',
    expect: {
      fields: {
        'complaint.chief_complaint': [/left/, /flank|loin/, /groin/, /no fever/],
        'pain.score': [/^8$/],
        'exam.pa': [/renal angle/], // DIG-135: abdomen and loins
        'plan.advice': [/3 (litre|l)|three litre/],
      },
      medicines: ['diclofenac', 'tamsulosin'],
      investigations: ['CT KUB', 'Urine routine', 'Serum creatinine'],
      diagnoses: [/ureter|calculus|stone/i],
      followUpDays: 14,
    },
  },
  {
    id: 'derm-en-psoriasis',
    specialty: 'dermatology',
    language: 'en',
    transcript:
      'Thirty-five year old man with itchy red scaly patches on both elbows and knees for two years, worse in ' +
      'winter. No joint pain. Nails show pitting. On examination well-defined erythematous plaques with silvery ' +
      'scales over both elbows and knees, about five percent of the body. Auspitz sign positive. ' +
      'Diagnosis chronic plaque psoriasis. Clobetasol 0.05% cream thin layer on the elbow and knee plaques ' +
      'once a day for two weeks, calcipotriol ointment at night on the same plaques, and an emollient ' +
      'three times a day. Get LFT and lipid profile. Avoid hot water baths. Review after one month.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/scal/, /elbow/, /2 years|two years/],
        'exam.local': [/plaque/, /silver/, /elbow/],
        'plan.advice': [/hot water/],
      },
      medicines: ['clobetasol', 'calcipotriol'],
      applyTo: { clobetasol: /elbow/ },
      investigations: ['LFT', 'Lipid profile'],
      diagnoses: [/psoriasis/i],
      followUpDays: 30,
    },
  },
  {
    id: 'derm-gu-tinea',
    specialty: 'dermatology',
    language: 'gu',
    transcript:
      'દર્દીને બંને groin માં અને કમર પર ખૂબ ખંજવાળ છે, એક મહિનાથી, ઘરમાં પત્નીને પણ છે. ' +
      'Examination માં annular erythematous plaques with raised scaly border, central clearing, both groins ' +
      'અને waist પર. KOH mount કરાવો. Diagnosis tinea cruris et corporis. Luliconazole cream groin અને ' +
      'કમર પર દિવસમાં એક વાર ચાર અઠવાડિયા, terbinafine 250 દિવસમાં એક વાર બે અઠવાડિયા, ' +
      'levocetirizine રાત્રે. કપડાં રોજ ધોવા અને તડકામાં સૂકવવા. બે અઠવાડિયા પછી બતાવો.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/itch/, /groin/, /1 month|one month/],
        'exam.local': [/annular/, /scal/],
        'plan.advice': [/cloth|wash/],
      },
      medicines: ['luliconazole', 'terbinafine', 'levocetirizine'],
      applyTo: { luliconazole: /groin/ },
      investigations: ['KOH mount'],
      diagnoses: [/tinea/i],
      followUpDays: 14,
    },
  },
  // DIG-127: one each for the five specialties added in Sprint 5.
  {
    id: 'med-en-diabetes',
    specialty: 'general_medicine',
    language: 'en',
    transcript:
      'Fifty-two year old man, known diabetic for five years on metformin 500 twice a day, comes for review. ' +
      'Tiredness and passing urine often at night for a month. No chest pain. BP 150 by 94, pulse 84, weight 82 kg. ' +
      'CVS S1 S2 normal, chest clear, no pedal oedema. Fasting sugar today 168. Impression type 2 diabetes, ' +
      'uncontrolled, with hypertension. Increase metformin to 1000 mg twice a day, start telmisartan 40 once daily ' +
      'and atorvastatin 10 at night for one month. Get HbA1c, serum creatinine and lipid profile. ' +
      'Walk thirty minutes a day, no sweets. Review in one month.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/tired|fatigue/, /night|nocturia|nocturnal/],
        'vitals.bp': [/^150\/94$/],
        'vitals.weight_kg': [/^82$/],
        'exam.cvs': [/s1 s2/], // DIG-135: one box per system
        'exam.rs': [/clear/],
        'plan.advice': [/walk|exercise/],
      },
      medicines: ['metformin', 'telmisartan', 'atorvastatin'],
      investigations: ['HbA1c', 'Serum creatinine'],
      diagnoses: [/diabet/i, /hypertens/i],
      followUpDays: 30,
    },
  },
  {
    id: 'paeds-gu-fever',
    specialty: 'paediatrics',
    language: 'gu',
    transcript:
      'ત્રણ વર્ષનો છોકરો, બે દિવસથી તાવ અને શરદી, ઉધરસ છે. જમવાનું ઓછું કરે છે. વજન 14 kg, height 95 cm. ' +
      'Temperature 101. Throat congested છે, chest clear, કાન normal. Diagnosis viral upper respiratory infection. ' +
      'Paracetamol suspension 250 mg per 5 ml, 7.5 ml તાવ આવે ત્યારે, ત્રણ દિવસ. Cetirizine syrup 2.5 ml રાત્રે પાંચ દિવસ. ' +
      'પાણી વધારે પીવડાવવું. ત્રણ દિવસ પછી બતાવવું.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/fever/, /cough|cold/],
        'vitals.weight_kg': [/^14$/],
        'vitals.height_cm': [/^95$/],
        'exam.local': [/throat/], // DIG-135: ENT is the child's local examination
        'exam.rs': [/clear/],
      },
      medicines: ['paracetamol', 'cetirizine'],
      diagnoses: [/respiratory|URI|URTI|rhinitis|pharyngitis/i],
      followUpDays: 3,
    },
  },
  {
    id: 'ortho-en-knee',
    specialty: 'orthopaedics',
    language: 'en',
    transcript:
      'Sixty year old lady with right knee pain for six months, worse on climbing stairs, morning stiffness ten minutes. ' +
      'Pain score six. Right knee: mild effusion, medial joint line tenderness, crepitus, flexion up to 110 degrees. ' +
      'X-ray shows medial joint space narrowing. Impression right knee osteoarthritis. ' +
      'Paracetamol 650 three times a day for two weeks, diclofenac gel locally on the right knee three times a day, ' +
      'calcium with vitamin D twice a day for three months. Quadriceps exercises, avoid squatting and Indian toilet. ' +
      'Get serum vitamin D. Review in six weeks.',
    expect: {
      fields: {
        'complaint.chief_complaint': [/right/, /knee/, /stairs/],
        'pain.score': [/^6$/],
        'exam.local': [/effusion|joint line|crepitus/],
        'plan.advice': [/quadriceps|exercise/, /squat/],
      },
      medicines: ['paracetamol', 'diclofenac'],
      investigations: ['Serum vitamin D'],
      diagnoses: [/osteoarthritis/i],
      followUpDays: 42,
    },
  },
  {
    id: 'pain-hi-sciatica',
    specialty: 'pain',
    language: 'hi',
    transcript:
      'पैंतालीस साल के पुरुष, तीन महीने से कमर में दर्द जो left leg में नीचे तक जाता है, झुनझुनी भी है। ' +
      'Pain score सात, रात को नींद नहीं आती। Left SLR 40 degree पर positive, left ankle reflex कम है, power normal. ' +
      'MRI में L5 S1 disc prolapse है। Diagnosis left L5 S1 radiculopathy. ' +
      'Pregabalin 75 रात को दो हफ्ते, etoricoxib 90 दिन में एक बार खाने के बाद पाँच दिन। ' +
      'Left L5 S1 transforaminal epidural steroid injection plan करेंगे। भारी वज़न नहीं उठाना। दो हफ्ते बाद दिखाइए।',
    expect: {
      fields: {
        'complaint.chief_complaint': [/back|कमर/, /left/, /leg/],
        'pain.score': [/^7$/],
        'exam.local': [/slr/],
        'plan.advice': [/weight|lift/],
      },
      medicines: ['pregabalin', 'etoricoxib'],
      diagnoses: [/radiculopathy|sciatica|disc/i],
      followUpDays: 14,
    },
  },
  {
    id: 'gyn-mr-anc',
    specialty: 'gynaecology',
    language: 'mr',
    transcript:
      'सव्वीस वर्षांची महिला, दुसरी pregnancy, सध्या चोवीस आठवडे. उलट्या आता कमी आहेत, बाळाची हालचाल चांगली जाणवते. ' +
      'BP 110 by 70, वजन 62 kg. Fundal height 24 weeks, fetal heart rate 142 per minute, pedal edema नाही. ' +
      'Hemoglobin 9.8 आहे. Impression 24 weeks pregnancy with mild anaemia. ' +
      'Iron folic acid गोळी रोज एकदा जेवणानंतर तीन महिने, calcium दिवसातून दोनदा तीन महिने. ' +
      'OGTT आणि CBC करा. लोखंडयुक्त आहार घ्या. चार आठवड्यांनी परत या.',
    expect: {
      fields: {
        'vitals.bp': [/^110\/70$/],
        'vitals.weight_kg': [/^62$/],
        'exam.pa': [/fundal|fhr|fetal heart/], // DIG-135: obstetric findings are P/A
      },
      // Said as "iron folic acid": kept as said or written as a ferrous salt, amber either way (not on the list).
      medicines: [/^(iron|ferrous)/, 'calcium'],
      investigations: ['OGTT (75 g)', 'CBC'],
      diagnoses: [/pregnan|anaemia|anemia/i],
      followUpDays: 28,
    },
  },
];
