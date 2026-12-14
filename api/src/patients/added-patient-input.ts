import { BadRequestException } from '@nestjs/common';
import {
  ADDED_PATIENT_LIMITS,
  ADDED_PATIENT_SEXES,
  ageYearsFrom,
  dobProblem,
  istToday,
  normalisePhone,
  type AppointmentInput,
  type Sex,
} from '@swasthyaiq/shared';

/** Error messages name the bad path only, never the submitted value (it may be a name or phone). */
function bad(path: string, problem: string): never {
  throw new BadRequestException({ code: 'invalid_body', message: `${path} ${problem}` });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export interface NewPatient {
  fullName: string;
  sex: Sex;
  ageYears: number;
  dateOfBirth: string | null;
  phone: string | null;
}

/** DIG-106: body of POST /patients. DIG-116: age in years or a date of birth, exactly one. */
export function parseNewPatient(body: unknown, today: string = istToday()): NewPatient {
  if (!isObject(body)) bad('body', 'must be a JSON object');
  const L = ADDED_PATIENT_LIMITS;
  if (typeof body.fullName !== 'string') bad('fullName', 'must be text');
  const fullName = body.fullName.trim().replace(/\s+/g, ' ');
  if (fullName.length < L.nameMin || fullName.length > L.nameMax) {
    bad('fullName', `must be ${L.nameMin}–${L.nameMax} characters`);
  }
  if (typeof body.sex !== 'string' || !(ADDED_PATIENT_SEXES as readonly string[]).includes(body.sex)) {
    bad('sex', `must be one of ${ADDED_PATIENT_SEXES.join(', ')}`);
  }
  const hasAge = body.ageYears !== undefined && body.ageYears !== null;
  const hasDob = body.dateOfBirth !== undefined && body.dateOfBirth !== null && body.dateOfBirth !== '';
  if (hasAge === hasDob) bad('ageYears', 'or dateOfBirth: send exactly one');
  let age: number;
  let dateOfBirth: string | null = null;
  if (hasDob) {
    if (typeof body.dateOfBirth !== 'string') bad('dateOfBirth', 'must be a date YYYY-MM-DD');
    const problem = dobProblem(body.dateOfBirth, today);
    if (problem) bad('dateOfBirth', problem === 'not a real date' ? 'must be a date YYYY-MM-DD' : problem);
    dateOfBirth = body.dateOfBirth;
    age = ageYearsFrom(dateOfBirth, today);
  } else {
    const a = body.ageYears;
    if (typeof a !== 'number' || !Number.isInteger(a) || a < L.ageMin || a > L.ageMax) {
      bad('ageYears', `must be a whole number ${L.ageMin}–${L.ageMax}`);
    }
    age = a;
  }
  let phone: string | null = null;
  if (body.phone !== undefined && body.phone !== null && body.phone !== '') {
    phone = typeof body.phone === 'string' ? normalisePhone(body.phone) : null;
    if (!phone) bad('phone', 'must be a 10-digit Indian mobile number');
  }
  return { fullName, sex: body.sex as Sex, ageYears: age, dateOfBirth, phone };
}

/** DIG-106: body of POST /patients/:id/appointment. */
export function parseAppointment(body: unknown): {
  appointmentAt: Date | null;
  reason: string | null;
  arrived: boolean;
} {
  const b = body === undefined || body === null ? {} : body;
  if (!isObject(b)) bad('body', 'must be a JSON object');
  let appointmentAt: Date | null = null;
  const at = (b as AppointmentInput).appointmentAt;
  if (at !== undefined && at !== null) {
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at)))
      bad('appointmentAt', 'must be an ISO 8601 time');
    appointmentAt = new Date(at);
  }
  let reason: string | null = null;
  if (b.reason !== undefined && b.reason !== null) {
    if (typeof b.reason !== 'string') bad('reason', 'must be text');
    reason = b.reason.trim() || null;
    if (reason && reason.length > ADDED_PATIENT_LIMITS.reasonMax) {
      bad('reason', `must be at most ${ADDED_PATIENT_LIMITS.reasonMax} characters`);
    }
  }
  if (b.arrived !== undefined && typeof b.arrived !== 'boolean') bad('arrived', 'must be true or false');
  return { appointmentAt, reason, arrived: b.arrived === true };
}
