import type { Db } from '../db/database';
import { NotFoundException } from '@nestjs/common';
import { ageYearsFrom, istToday, type Patient } from '@swasthyaiq/shared';
import { sql } from 'kysely';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(id: string): boolean {
  return UUID_RE.test(id);
}

export function assertUuid(id: string, what: string): void {
  if (!isUuid(id)) throw new NotFoundException({ code: 'not_found', message: `${what} not found` });
}

export interface PatientRow {
  id: string;
  token: string;
  full_name: string;
  age_years: number;
  date_of_birth: string | null;
  sex: 'M' | 'F' | 'O';
  guardian_name: string | null;
  phone: string | null;
  primary_doctor_id: string;
  allergies: string[];
  conditions: string[];
}

export function toPatient(r: PatientRow): Patient {
  return {
    id: r.id,
    token: r.token,
    fullName: r.full_name,
    // DIG-116: from the date of birth when there is one, so it stays right as the child grows.
    ageYears: r.date_of_birth ? ageYearsFrom(r.date_of_birth, istToday()) : r.age_years,
    dateOfBirth: r.date_of_birth,
    sex: r.sex,
    guardianName: r.guardian_name,
    phone: r.phone,
    primaryDoctorId: r.primary_doctor_id,
    allergies: r.allergies,
    conditions: r.conditions,
  };
}

/** Names of the patient's conditions that are not resolved, oldest first. */
const openConditions = sql<string[]>`coalesce((
  SELECT array_agg(c.name ORDER BY c.created_at, c.name)
  FROM patient_conditions c
  WHERE c.patient_id = patients.id AND c.status <> 'resolved'
), '{}')`.as('conditions');

export const PATIENT_COLS = [
  'patients.id',
  'patients.token',
  'patients.full_name',
  'patients.age_years',
  'patients.date_of_birth',
  'patients.sex',
  'patients.guardian_name',
  'patients.phone',
  'patients.primary_doctor_id',
  'patients.allergies',
  openConditions,
] as const;

/**
 * Whether this user is the Google Play review account (migration 012). Reviewer and clinic
 * accounts never see each other's patients in the queue or in search.
 */
export async function isReviewer(db: Db, userId: string): Promise<boolean> {
  const row = await db.selectFrom('users').select('is_reviewer').where('id', '=', userId).executeTakeFirst();
  return row?.is_reviewer ?? false;
}
