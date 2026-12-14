/**
 * DIG-106: doctors add sample patients in the app (fictitious or altered name and age) and book
 * them into today's queue. The same rules check the form in the app and the body in the API.
 */
import type { Patient, QueueStatus, Sex } from './index';
import { dobFromTyped, dobProblem } from './age';

export const ADDED_PATIENT_SEXES = ['M', 'F', 'O'] as const satisfies readonly Sex[];
export const SEX_LABEL: Record<Sex, string> = { M: 'Male', F: 'Female', O: 'Other' };

export const ADDED_PATIENT_LIMITS = { nameMin: 2, nameMax: 100, ageMin: 0, ageMax: 120, reasonMax: 200 };

/** Indian mobile: 10 digits starting 6–9, after dropping spaces, dashes and a +91 / 0 prefix. */
export function normalisePhone(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '').replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export interface NewPatientInput {
  fullName: string;
  sex: Sex;
  /** Age in whole years, or (DIG-116) the date of birth: send exactly one. */
  ageYears?: number | null;
  /** YYYY-MM-DD. */
  dateOfBirth?: string | null;
  /** Optional; 10-digit Indian mobile. */
  phone?: string | null;
}

export interface AppointmentInput {
  /** ISO 8601 time today (IST). Omitted: the doctor's next free 15-minute slot. */
  appointmentAt?: string | null;
  reason?: string | null;
  /** Already at the clinic: joins as Waiting, checked in now. Otherwise Not arrived. */
  arrived?: boolean;
}

/** A patient the doctor added, with today's booking if there is one. */
export interface AddedPatient {
  patient: Patient;
  addedAt: string;
  today: { status: QueueStatus; appointmentAt: string } | null;
}

/** What is wrong with the form, field by field; empty when it can be saved. */
export function newPatientProblems(input: {
  fullName: string;
  sex: Sex | null;
  age: string;
  /** DIG-116: when given (DD/MM/YYYY as typed), it is checked instead of the age. */
  dob?: string | null;
  phone: string;
  today?: string;
}): Partial<Record<'fullName' | 'sex' | 'age' | 'dob' | 'phone', string>> {
  const out: Partial<Record<'fullName' | 'sex' | 'age' | 'dob' | 'phone', string>> = {};
  const name = input.fullName.trim();
  if (name.length < ADDED_PATIENT_LIMITS.nameMin) out.fullName = 'Enter a name';
  else if (name.length > ADDED_PATIENT_LIMITS.nameMax) out.fullName = 'Name is too long';
  if (!input.sex) out.sex = 'Choose a gender';
  if (input.dob != null) {
    const iso = dobFromTyped(input.dob);
    const problem = iso ? dobProblem(iso, input.today) : 'not a date';
    if (problem) out.dob = problem === 'not a date' ? 'Date as DD/MM/YYYY' : `Date of birth ${problem}`;
  } else {
    const age = input.age.trim();
    if (!/^\d{1,3}$/.test(age) || Number(age) > ADDED_PATIENT_LIMITS.ageMax) out.age = 'Age 0–120 years';
  }
  if (input.phone.trim() && !normalisePhone(input.phone)) out.phone = '10-digit mobile number';
  return out;
}
