/**
 * A second doctor in a specialty gets their own copy of its five sample cases with new fictional
 * names, so either doctor can test without touching the other's patients (DIG-138, DIG-139).
 * ALL NAMES AND CLINICAL DETAILS ARE FICTIONAL.
 *
 * Visits and pregnancy records by the first doctor are copied as the second doctor's; a visit by
 * another doctor (e.g. W2's General Medicine visit) stays with that doctor.
 */
import { SPECIALTY_PATIENTS, SPECIALTY_VISITS } from './seed-data-specialties';
import type { SeedPatient, SeedUsername, SeedVisit } from './seed-data';

interface CopySet {
  from: SeedUsername;
  to: SeedUsername;
  patients: Record<string, { token: string; fullName: string; phone: string }>;
}

const COPY_SETS: CopySet[] = [
  // DIG-138: Dr. Shreesha Bairy, second dermatologist.
  {
    from: 'varsha',
    to: 'shreesha',
    patients: {
      D1: { token: 'D6', fullName: 'Vikram Joshi', phone: '90000 91006' },
      D2: { token: 'D7', fullName: 'Pooja Desai', phone: '90000 91007' },
      D3: { token: 'D8', fullName: 'Karan Mehta', phone: '90000 91008' },
      D4: { token: 'D9', fullName: 'Sunita Iyer', phone: '90000 91009' },
      D5: { token: 'D10', fullName: 'Zoya Sheikh', phone: '90000 91010' },
    },
  },
  // DIG-139: Dr. Mugdha Joshi, second gynaecologist.
  {
    from: 'maithili',
    to: 'mugdha',
    patients: {
      W1: { token: 'W6', fullName: 'Isha Kulkarni', phone: '90000 80006' },
      W2: { token: 'W7', fullName: 'Meera Pillai', phone: '90000 80007' },
      W3: { token: 'W8', fullName: 'Ritu Saxena', phone: '90000 80008' },
      W4: { token: 'W9', fullName: 'Farah Ansari', phone: '90000 80009' },
      W5: { token: 'W10', fullName: 'Tanvi Gokhale', phone: '90000 80010' },
    },
  },
];

export const COPIED_PATIENTS: SeedPatient[] = COPY_SETS.flatMap(({ from, to, patients }) =>
  SPECIALTY_PATIENTS.filter((p) => p.token in patients).map((original) => {
    const p = structuredClone(original);
    if (p.pregnancy?.recordedBy === from) p.pregnancy.recordedBy = to;
    return { ...p, ...patients[p.token]!, doctor: to };
  }),
);

export const COPIED_VISITS: SeedVisit[] = COPY_SETS.flatMap(({ from, to, patients }) =>
  SPECIALTY_VISITS.filter((v) => v.patient in patients).map((v) => {
    const token = patients[v.patient]!.token;
    return {
      ...structuredClone(v),
      key: `${token}${v.key.slice(v.patient.length)}`,
      patient: token,
      doctor: v.doctor === from ? to : v.doctor,
    };
  }),
);
