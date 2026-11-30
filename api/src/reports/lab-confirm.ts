import { BadRequestException } from '@nestjs/common';
import {
  labTestByCode,
  OTHER_LAB_CODE,
  type LabConfirmInput,
  type LabConfirmLine,
  type LabFlag,
} from '@swasthyaiq/shared';
import { isDate } from '../labs/lab-normalise';
import { isUuid } from '../patients/patient-row';

/** DIG-67: checks the body of PUT /reports/:id/lab. Text limits keep a typo from filling the record. */

const MAX_LINES = 200;

const bad = (message: string) => new BadRequestException({ code: 'invalid_input', message });

function text(v: unknown, name: string, max: number, required: boolean): string | null {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) {
    if (required) throw bad(`${name} is required`);
    return null;
  }
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  const t = v.replace(/\s+/g, ' ').trim();
  if (t.length > max) throw bad(`${name} must be at most ${max} characters`);
  return t;
}

function line(v: unknown, i: number): LabConfirmLine {
  if (!v || typeof v !== 'object') throw bad(`values[${i}] must be an object`);
  const o = v as Record<string, unknown>;
  const id = o.id ?? null;
  if (id !== null && (typeof id !== 'string' || !isUuid(id)))
    throw bad(`values[${i}].id must be a UUID or null`);
  const code = text(o.code, `values[${i}].code`, 20, true) ?? '';
  if (code !== OTHER_LAB_CODE && !labTestByCode(code)) throw bad(`values[${i}].code is not a known test`);
  const flag = o.flag ?? null;
  if (flag !== null && flag !== 'H' && flag !== 'L') throw bad(`values[${i}].flag must be H, L or null`);
  if (typeof o.rejected !== 'boolean') throw bad(`values[${i}].rejected must be true or false`);
  const rejected = o.rejected;
  return {
    id: id as string | null,
    code,
    // A rejected line only needs its id.
    printedName: text(o.printedName, `values[${i}].printedName`, 120, !rejected) ?? '',
    value: text(o.value, `values[${i}].value`, 60, !rejected) ?? '',
    unit: text(o.unit, `values[${i}].unit`, 30, false),
    refRange: text(o.refRange, `values[${i}].refRange`, 60, false),
    flag: flag as LabFlag | null,
    rejected,
  };
}

export function parseLabConfirm(body: unknown, today: string): LabConfirmInput {
  if (!body || typeof body !== 'object') throw bad('body must be an object');
  const o = body as Record<string, unknown>;
  const reportDate = o.reportDate;
  if (typeof reportDate !== 'string' || !isDate(reportDate)) throw bad('reportDate must be YYYY-MM-DD');
  if (reportDate > today) throw bad('reportDate cannot be in the future');
  if (!Array.isArray(o.values)) throw bad('values must be a list');
  if (o.values.length > MAX_LINES) throw bad(`at most ${MAX_LINES} values`);
  const values = o.values.map(line);
  const ids = values.map((v) => v.id).filter((id): id is string => id !== null);
  if (new Set(ids).size !== ids.length) throw bad('a value is listed twice');
  if (values.some((v) => v.id === null && v.rejected)) throw bad('an added line cannot be rejected');
  return { reportDate, labName: text(o.labName, 'labName', 120, false), values };
}
