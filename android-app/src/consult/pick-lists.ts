import type { Specialty } from '@swasthyaiq/shared';

/**
 * Tap-to-add options for history-taking (DIG-99). DRAFT lists written by Claude on 27 Nov 2026
 * for the doctors to confirm or edit; keep every list in this one file so their changes are small.
 * Tapping a chip adds its phrase to the field's text, which stays freely editable. Fixed lists,
 * not AI suggestions.
 */

export const COMPLAINT_CHIPS: Record<Specialty, string[]> = {
  gastro: [
    'Abdominal pain',
    'Epigastric pain',
    'Heartburn / acid reflux',
    'Bloating',
    'Nausea',
    'Vomiting',
    'Loss of appetite',
    'Weight loss',
    'Constipation',
    'Diarrhoea',
    'Blood in stool',
    'Black stools',
    'Jaundice',
    'Difficulty swallowing',
    'Swelling / lump in abdomen',
    'Gallstones on USG',
    'Fatty liver on USG',
  ],
  eye: [
    'Blurred vision for distance',
    'Blurred vision for near',
    'Redness',
    'Itching',
    'Watering',
    'Pain',
    'Discharge',
    'Foreign body sensation',
    'Glare / halos',
    'Floaters',
    'Flashes of light',
    'Double vision',
    'Headache with eye strain',
    'Routine check-up',
    'Post-op review',
  ],
  // DIG-127: DRAFT lists for each new doctor to confirm.
  general_medicine: [
    'Fever',
    'Cough',
    'Breathlessness',
    'Chest pain',
    'Palpitations',
    'Headache',
    'Giddiness',
    'Body ache',
    'Weakness / fatigue',
    'Loss of appetite',
    'Weight loss',
    'Burning urination',
    'Swelling of feet',
    'High sugar on test',
    'High BP on check-up',
    'Follow-up for diabetes / BP',
  ],
  paediatrics: [
    'Fever',
    'Cough',
    'Cold / running nose',
    'Fast breathing',
    'Vomiting',
    'Loose motions',
    'Not feeding well',
    'Ear pain',
    'Rash',
    'Abdominal pain',
    'Poor weight gain',
    'Fits',
    'Excessive crying',
    'Delayed milestones',
    'Due for vaccination',
    'Well-baby check-up',
  ],
  orthopaedics: [
    'Knee pain',
    'Back pain',
    'Neck pain',
    'Shoulder pain',
    'Hip pain',
    'Ankle / foot pain',
    'Wrist / hand pain',
    'Joint swelling',
    'Stiffness in the morning',
    'Injury / fall',
    'Swelling after injury',
    'Unable to bear weight',
    'Tingling / numbness in hands',
    'Pain radiating to leg',
    'Post-op review',
    'Plaster / cast check',
  ],
  pain: [
    'Low back pain',
    'Neck pain',
    'Pain radiating to leg',
    'Pain radiating to arm',
    'Knee pain',
    'Shoulder pain',
    'Headache / migraine',
    'Facial pain',
    'Burning pain in feet',
    'Pain all over the body',
    'Pain after shingles',
    'Cancer pain',
    'Pain not relieved by tablets',
    'Disturbed sleep due to pain',
    'Follow-up after injection',
    'Follow-up after procedure',
  ],
  gynaecology: [
    'Missed period',
    'Irregular periods',
    'Heavy periods',
    'Painful periods',
    'White discharge',
    'Lower abdominal pain',
    'Bleeding between periods',
    'Bleeding after menopause',
    'Nausea / vomiting in pregnancy',
    'Antenatal check-up',
    'Reduced fetal movements',
    'Leaking per vaginum',
    'Trying to conceive',
    'Hot flushes',
    'Lump in the abdomen',
    'Post-natal check-up',
  ],
  // DIG-129: DRAFT lists for the urologist and dermatologist to confirm.
  urology: [
    'Burning urination',
    'Frequency of urination',
    'Urgency',
    'Getting up at night to pass urine',
    'Weak stream',
    'Straining to pass urine',
    'Incomplete emptying',
    'Dribbling',
    'Unable to pass urine',
    'Blood in urine',
    'Flank pain',
    'Pain radiating to groin',
    'Leakage of urine',
    'Scrotal swelling',
    'Stone on USG',
    'Erectile difficulty',
  ],
  dermatology: [
    'Itching',
    'Rash',
    'Red scaly patches',
    'White patches',
    'Dark patches',
    'Pimples / acne',
    'Hair fall',
    'Dandruff',
    'Ring-like itchy patches',
    'Blisters',
    'Warts',
    'Nail changes',
    'Hives',
    'Itching worse at night',
    'Mouth ulcers',
    'Genital lesion',
  ],
};

/** Added after the last complaint: "Epigastric pain for 2 weeks". */
export const DURATION_CHIPS = [
  'since today',
  'for 2 days',
  'for 1 week',
  'for 2 weeks',
  'for 1 month',
  'for 3 months',
  'for 6 months',
  'for 1 year',
];

export const PROCEDURE_CHIPS: Record<Specialty, string[]> = {
  gastro: [
    'No previous surgery',
    'Lap cholecystectomy',
    'Open cholecystectomy',
    'Appendicectomy',
    'Hernia repair',
    'OGD (upper endoscopy)',
    'Colonoscopy',
    'ERCP',
    'Caesarean section',
  ],
  eye: [
    'No previous eye surgery',
    'Cataract surgery OD',
    'Cataract surgery OS',
    'LASIK / refractive surgery',
    'Glaucoma surgery',
    'YAG laser',
    'Retinal laser (PRP)',
    'Intravitreal injection',
  ],
  general_medicine: [
    'No previous surgery',
    'Angiography / angioplasty',
    'Bypass surgery (CABG)',
    'Appendicectomy',
    'Hernia repair',
    'Cholecystectomy',
    'Caesarean section',
    'Hysterectomy',
  ],
  paediatrics: [
    'No previous surgery',
    'NICU stay after birth',
    'Circumcision',
    'Hernia repair',
    'Tonsillectomy / adenoidectomy',
    'Hospital admission for pneumonia',
    'Hospital admission for diarrhoea',
  ],
  orthopaedics: [
    'No previous surgery',
    'Fracture fixation (plate / nail)',
    'Plaster / cast',
    'Total knee replacement',
    'Total hip replacement',
    'Arthroscopy',
    'ACL reconstruction',
    'Spine surgery',
    'Joint injection',
  ],
  pain: [
    'No previous procedure',
    'Epidural steroid injection',
    'Facet joint injection',
    'Nerve block',
    'Radiofrequency ablation',
    'Trigger point injection',
    'Spine surgery',
    'Knee joint injection',
  ],
  gynaecology: [
    'No previous surgery',
    'Normal delivery',
    'Caesarean section',
    'D&C',
    'Hysterectomy',
    'Laparoscopy',
    'Tubal ligation',
    'Copper-T insertion',
    'Myomectomy',
  ],
  urology: [
    'No previous surgery',
    'TURP',
    'URS / stone removal',
    'PCNL',
    'ESWL',
    'DJ stent',
    'Cystoscopy',
    'Prostate biopsy',
    'Circumcision',
    'Hernia repair',
  ],
  dermatology: [
    'No previous procedure',
    'Skin biopsy',
    'Cryotherapy',
    'Electrocautery',
    'Chemical peel',
    'Laser',
    'Intralesional steroid injection',
    'Excision of cyst / mole',
  ],
};

export const FAMILY_SOCIAL_CHIPS = [
  'Diabetes in family',
  'Hypertension in family',
  'Heart disease in family',
  'Glaucoma in family',
  'Cancer in family',
  'Non-smoker',
  'Smoker',
  'Tobacco chewing',
  'No alcohol',
  'Occasional alcohol',
  'Regular alcohol',
  'Vegetarian',
  'Desk job / screen work',
];

export const NO_KNOWN_ALLERGIES = 'No known allergies';

/** Common drug-class allergies; picking one also adds it to the patient's allergy list. */
export const ALLERGY_CHIPS = [
  NO_KNOWN_ALLERGIES,
  'Sulfonamides',
  'Penicillins',
  'Cephalosporins',
  'NSAIDs',
  'Aspirin',
  'Iodine contrast',
  'Latex',
  'Atropine eye drops',
];

/** "Epigastric pain" + "for 2 weeks" → "Epigastric pain for 2 weeks" (joins with a space). */
export function appendDuration(text: string, duration: string): string {
  const t = text.trimEnd();
  return t ? `${t} ${duration}` : duration;
}

/** True when the text ends with this duration, i.e. it was the last one added. */
export function endsWithDuration(text: string, duration: string): boolean {
  const t = text.trimEnd().toLowerCase();
  const d = duration.toLowerCase();
  return t === d || t.endsWith(` ${d}`);
}

/**
 * Duration chips (DIG-86): a tap adds the duration after the last complaint; tapping the same chip
 * again takes back that last one. The same duration can rightly appear for two complaints, so only
 * the one at the end is ever taken back.
 */
export function toggleDuration(text: string, duration: string): string {
  if (!endsWithDuration(text, duration)) return appendDuration(text, duration);
  const t = text.trimEnd();
  return t.slice(0, t.length - duration.length).trimEnd();
}
