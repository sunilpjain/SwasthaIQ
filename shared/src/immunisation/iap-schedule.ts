/**
 * DIG-120: the IAP routine immunisation schedule, birth to 18 years, as data.
 *
 * Source: IAP Advisory Committee on Vaccines and Immunization Practices (ACVIP), "Recommended
 * Immunization Schedule (2025) and Update on Immunization for Children Aged 0 Through 18 Years",
 * Indian Pediatr 2026;63:311–324, Table 2 (IAP-ACVIP Immunization Timetable 2025: Vaccines for
 * Routine Use). Ages are completed weeks / months / years, as in the table.
 *
 * Doses the table makes depend on the product (rotavirus 3rd dose, hepatitis B 4th dose,
 * hepatitis A 2nd dose) or that repeat every year (influenza to 5 years) are `optional`: shown
 * as due, never as overdue. The schedule's catch-up limits are not in this table; the doctor
 * decides. DRAFT for the paediatrician to check.
 */

export const IAP_SCHEDULE_SOURCE = 'IAP-ACVIP 2025 (Indian Pediatr 2026;63:311-324, Table 2)';

/** [n, unit]: weeks, months or years after birth. */
export type AgeSpec = [number, 'w' | 'm' | 'y'];

export interface ScheduledDose {
  /** Stable id stored with a given dose, e.g. "dtp-1". */
  id: string;
  /** "DTwP/DTaP-1". */
  label: string;
  /** Due from this age … */
  from: AgeSpec;
  /** … to this age (the table's range, e.g. 6–9 months); same as `from` for a single age. */
  to: AgeSpec;
  /** Shown under the dose; set for doses that are never overdue. */
  optional?: string;
  /** A short note from the table's comments. */
  note?: string;
  /** Only for this sex (HPV 2nd dose: boys). */
  sex?: 'M' | 'F';
  /** Due this long after another dose was given, instead of by age. */
  after?: { dose: string; months: number };
}

const at = (n: number, u: AgeSpec[1]): AgeSpec => [n, u];
const single = (
  id: string,
  label: string,
  age: AgeSpec,
  extra: Partial<ScheduledDose> = {},
): ScheduledDose => ({
  id,
  label,
  from: age,
  to: age,
  ...extra,
});

const ROTA_3 = 'Only for 3-dose rotavirus vaccines (RV1 is a 2-dose schedule)';
const FLU_YEARLY = 'Influenza is repeated every year till 5 years of age';

export const IAP_SCHEDULE: ScheduledDose[] = [
  single('bcg', 'BCG', at(0, 'w'), { note: 'Before discharge' }),
  single('opv-0', 'OPV (birth dose)', at(0, 'w'), { note: 'As soon as possible after birth' }),
  single('hepb-1', 'Hep B-1 (birth dose)', at(0, 'w'), { note: 'Within 24 h of birth' }),

  single('dtp-1', 'DTwP/DTaP-1', at(6, 'w')),
  single('ipv-1', 'IPV-1', at(6, 'w')),
  single('hib-1', 'Hib-1', at(6, 'w')),
  single('hepb-2', 'Hep B-2', at(6, 'w')),
  single('rota-1', 'Rotavirus-1', at(6, 'w')),
  single('pcv-1', 'PCV-1', at(6, 'w')),

  single('dtp-2', 'DTwP/DTaP-2', at(10, 'w')),
  single('ipv-2', 'IPV-2', at(10, 'w')),
  single('hib-2', 'Hib-2', at(10, 'w')),
  single('hepb-3', 'Hep B-3', at(10, 'w')),
  single('rota-2', 'Rotavirus-2', at(10, 'w')),
  single('pcv-2', 'PCV-2', at(10, 'w')),

  single('dtp-3', 'DTwP/DTaP-3', at(14, 'w')),
  single('ipv-3', 'IPV-3', at(14, 'w')),
  single('hib-3', 'Hib-3', at(14, 'w')),
  single('hepb-4', 'Hep B-4', at(14, 'w'), { optional: 'Permitted as part of a combination vaccine' }),
  single('rota-3', 'Rotavirus-3', at(14, 'w'), { optional: ROTA_3 }),
  single('pcv-3', 'PCV-3', at(14, 'w')),

  single('flu-1', 'Influenza (IIV)-1', at(6, 'm')),
  single('flu-2', 'Influenza (IIV)-2', at(7, 'm')),
  { id: 'tcv', label: 'Typhoid conjugate vaccine', from: at(6, 'm'), to: at(9, 'm'), note: 'Single dose' },
  single('mmr-1', 'MMR-1', at(9, 'm')),
  single('hepa-1', 'Hepatitis A-1', at(12, 'm')),
  single('mmr-2', 'MMR-2', at(15, 'm')),
  single('var-1', 'Varicella-1', at(15, 'm')),
  single('pcv-b', 'PCV booster', at(15, 'm')),
  { id: 'dtp-b1', label: 'DTwP/DTaP-B1', from: at(16, 'm'), to: at(18, 'm') },
  { id: 'hib-b1', label: 'Hib-B1', from: at(16, 'm'), to: at(18, 'm') },
  { id: 'ipv-b1', label: 'IPV-B1', from: at(16, 'm'), to: at(18, 'm') },
  {
    id: 'hepa-2',
    label: 'Hepatitis A-2',
    from: at(18, 'm'),
    to: at(19, 'm'),
    optional: 'Only for inactivated hepatitis A vaccine',
  },
  { id: 'var-2', label: 'Varicella-2', from: at(18, 'm'), to: at(19, 'm') },
  ...[2, 3, 4, 5].map((y) => ({
    id: `flu-y${y}`,
    label: `Influenza (yearly, year ${y})`,
    from: at(y - 1, 'y'),
    to: at(y, 'y'),
    optional: FLU_YEARLY,
  })),
  { id: 'dtp-b2', label: 'DTwP/DTaP-B2', from: at(4, 'y'), to: at(6, 'y') },
  { id: 'ipv-b2', label: 'IPV-B2', from: at(4, 'y'), to: at(6, 'y') },
  { id: 'mmr-3', label: 'MMR-3', from: at(4, 'y'), to: at(6, 'y') },
  {
    id: 'hpv-1',
    label: 'HPV-1',
    from: at(9, 'y'),
    to: at(15, 'y'),
    note: 'Girls: a single dose. Boys: 2 doses, 0 and 6 months. From 15 years: 3 doses (0, 2, 6 months)',
  },
  {
    id: 'hpv-2',
    label: 'HPV-2 (boys)',
    from: at(9, 'y'),
    to: at(15, 'y'),
    sex: 'M',
    after: { dose: 'hpv-1', months: 6 },
  },
  single('tdap', 'Tdap', at(10, 'y'), { note: 'Even if Tdap was given earlier as DTP-B2' }),
  { id: 'td', label: 'Td/Tdap', from: at(16, 'y'), to: at(18, 'y') },
];
