/**
 * DIG-138: Dr. Shreesha Bairy joins as a second dermatologist. She gets her own copy of the five
 * dermatology cases (D1–D5 become D6–D10) with new fictional names, so either dermatologist can
 * test without touching the other's patients. ALL NAMES AND CLINICAL DETAILS ARE FICTIONAL.
 *
 * Visits by Dr. S. Varsha are copied as Dr. Shreesha's; a visit by another doctor (D2's
 * gynaecology visit) stays with that doctor.
 */
import { SPECIALTY_PATIENTS, SPECIALTY_VISITS } from './seed-data-specialties';
import type { SeedPatient, SeedVisit } from './seed-data';

const COPIES: Record<string, { token: string; fullName: string; phone: string }> = {
  D1: { token: 'D6', fullName: 'Vikram Joshi', phone: '90000 91006' },
  D2: { token: 'D7', fullName: 'Pooja Desai', phone: '90000 91007' },
  D3: { token: 'D8', fullName: 'Karan Mehta', phone: '90000 91008' },
  D4: { token: 'D9', fullName: 'Sunita Iyer', phone: '90000 91009' },
  D5: { token: 'D10', fullName: 'Zoya Sheikh', phone: '90000 91010' },
};

const doctor = (d: SeedVisit['doctor']): SeedVisit['doctor'] => (d === 'varsha' ? 'shreesha' : d);

export const DERM_COPY_PATIENTS: SeedPatient[] = SPECIALTY_PATIENTS.filter((p) => p.token in COPIES).map(
  (p) => ({ ...structuredClone(p), ...COPIES[p.token]!, doctor: 'shreesha' }),
);

export const DERM_COPY_VISITS: SeedVisit[] = SPECIALTY_VISITS.filter((v) => v.patient in COPIES).map((v) => {
  const to = COPIES[v.patient]!.token;
  return {
    ...structuredClone(v),
    key: `${to}${v.key.slice(v.patient.length)}`,
    patient: to,
    doctor: doctor(v.doctor),
  };
});
