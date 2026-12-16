import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AllergyList,
  BodySide,
  LatestLab,
  Patient,
  PatientCondition,
  PatientConditionInput,
  PatientConditionUpdate,
  PatientDetail,
  PainSummary,
  IpssSummary,
  SkinSeveritySummary,
  UrologySummary,
  PendingTest,
  PrescriptionSummary,
  RxLine,
  RxLineInput,
  Trend,
  TrendOption,
  VisitSummary,
} from '@swasthyaiq/shared';
import {
  DEVELOPMENT_SECTION,
  devMilestone,
  growthNumber,
  ipssFromRows,
  DLQI_SECTION,
  PASI_SECTION,
  pasiText,
  severityFromRows,
  parseStones,
  stoneText,
  URO_SECTION,
  uroNumber,
  IPSS_SECTION,
  painScore,
  parseDevMark,
  type DevelopmentEntry,
  type GrowthVisit,
} from '@swasthyaiq/shared';
import { sql } from 'kysely';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import {
  currentDiagnosis,
  currentDiagnosisCode,
  currentVersion,
  editedAt,
  istToday,
} from '../visits/visits.service';
import { assertUuid, isReviewer, isUuid, PATIENT_COLS, toPatient } from './patient-row';
import { RecoveryService } from './recovery.service';
import { PregnancyService } from './pregnancy.service';
import { ImmunisationService } from './immunisation.service';

type RxRow = {
  id: string;
  prescription_id: string;
  medicine_brand: string | null;
  medicine_id: string | null;
  route: 'oral' | 'eye' | 'topical' | 'injection' | 'vaginal' | 'transdermal' | 'inhaled' | null;
  medicine_generic: string;
  form: string;
  eye: 'RE' | 'LE' | 'BE' | null;
  side: BodySide | null;
  apply_to: string | null;
  dose: string;
  frequency: string;
  timing: string | null;
  duration: string;
  taper: string | null;
  instructions_en: string | null;
  instructions_local: string | null;
  instructions_language: 'mr' | 'hi' | 'gu' | null;
};

export function toRxLine(l: RxRow): RxLine {
  return {
    id: l.id,
    medicineBrand: l.medicine_brand,
    medicineId: l.medicine_id,
    route: l.route,
    medicineGeneric: l.medicine_generic,
    form: l.form,
    eye: l.eye,
    side: l.side,
    applyTo: l.apply_to,
    dose: l.dose,
    frequency: l.frequency,
    timing: l.timing,
    duration: l.duration,
    taper: l.taper,
    instructionsEn: l.instructions_en,
    instructionsLocal: l.instructions_local,
    instructionsLanguage: l.instructions_language,
  };
}

/** Postgres unique_violation. */
function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === '23505';
}

const PAIN_TREND_NAME = 'Pain score (0–10)';

/** The newest score and the one before it, for "Pain 4/10 (was 7)". */
export function painSummary(rows: { visit_date: string; value: string }[]): PainSummary | null {
  const last = rows[rows.length - 1];
  if (!last) return null;
  const prev = rows[rows.length - 2];
  return {
    score: painScore(last.value)!,
    visitDate: last.visit_date,
    previous: prev ? painScore(prev.value) : null,
  };
}

const IPSS_TREND_NAME = 'IPSS (prostate symptoms, 0–35)';

/** DIG-131: visit-recorded urology numbers that have a trend. */
const URO_TRENDS: Record<string, { key: string; name: string; unit: string }> = {
  QMAX: { key: 'qmax', name: 'Qmax (uroflowmetry)', unit: 'ml/s' },
  PVR: { key: 'pvr', name: 'Post-void residual', unit: 'ml' },
};

/** DIG-130: one signed visit's IPSS with a total (answered in full, or said as a total). */
export interface IpssVisit {
  visit_id: string;
  visit_date: string;
  total: number;
  qol: number | null;
}

/** The newest total and the one before it, for "IPSS 14 (moderate) · QoL 4 · was 21". */
export function ipssSummary(rows: IpssVisit[]): IpssSummary | null {
  const last = rows[rows.length - 1];
  if (!last) return null;
  const prev = rows[rows.length - 2];
  return { total: last.total, qol: last.qol, visitDate: last.visit_date, previous: prev?.total ?? null };
}

const SEVERITY_TREND: Record<'PASI' | 'DLQI', { name: string; unit: string; refRange: string }> = {
  PASI: { name: 'PASI (psoriasis severity, 0–72)', unit: '/72', refRange: 'lower is better' },
  DLQI: {
    name: 'DLQI (effect on daily life, 0–30)',
    unit: '/30',
    refRange: '0–1 none, 2–5 small, 6–10 moderate, 11–20 very large, 21–30 extremely large',
  },
};

/** DIG-134: one signed visit's complete PASI and / or DLQI. */
export interface SeverityVisit {
  visit_id: string;
  visit_date: string;
  pasi: number | null;
  dlqi: number | null;
}

/** The newest complete score of each, and the one before it. */
export function skinSeveritySummary(rows: SeverityVisit[]): SkinSeveritySummary | null {
  const pick = (k: 'pasi' | 'dlqi') => {
    const withScore = rows.filter((r) => r[k] !== null);
    const last = withScore[withScore.length - 1];
    if (!last) return null;
    return {
      value: last[k]!,
      previous: withScore[withScore.length - 2]?.[k] ?? null,
      visitDate: last.visit_date,
    };
  };
  const pasi = pick('pasi');
  const dlqi = pick('dlqi');
  return pasi || dlqi ? { pasi, dlqi } : null;
}

@Injectable()
export class PatientsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly recovery: RecoveryService,
    private readonly pregnancies: PregnancyService,
    private readonly immunisations: ImmunisationService,
  ) {}

  async searchPatients(user: AuthUser, q: string): Promise<Patient[]> {
    const term = q.trim();
    if (term.length < 2) return [];
    const like = `%${term.toLowerCase()}%`;
    const rows = await this.db
      .selectFrom('patients')
      .innerJoin('users as primary_doctor', 'primary_doctor.id', 'patients.primary_doctor_id')
      .select(PATIENT_COLS)
      .where('primary_doctor.is_reviewer', '=', await isReviewer(this.db, user.id))
      .where((eb) =>
        eb.or([
          eb(eb.fn('lower', ['patients.full_name']), 'like', like),
          eb('patients.phone', 'like', `%${term}%`),
          eb(eb.fn('lower', ['patients.token']), '=', term.toLowerCase()),
        ]),
      )
      .orderBy('patients.token')
      .limit(25)
      .execute();
    return rows.map(toPatient);
  }

  /**
   * Patient summary: conditions, visits (optionally one doctor's), and what the doctor needs at a
   * glance from both doctors' records: last visit, last Rx, current medicines, latest labs and
   * pending tests.
   */
  async patient(patientId: string, doctorId?: string): Promise<PatientDetail> {
    assertUuid(patientId, 'Patient');
    if (doctorId !== undefined && !isUuid(doctorId)) {
      throw new BadRequestException({ code: 'invalid_query', message: 'doctorId must be a UUID' });
    }
    const p = await this.db
      .selectFrom('patients')
      .select(PATIENT_COLS)
      .where('id', '=', patientId)
      .executeTakeFirst();
    if (!p) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });

    const child = toPatient(p).ageYears <= 18;
    const [
      allVisits,
      conditions,
      prescriptions,
      latestLabs,
      pendingTests,
      painRows,
      ipssRows,
      severityRows,
      urology,
      recovery,
      pregnancy,
      growth,
      immunisations,
      development,
    ] = await Promise.all([
      this.visitSummaries(patientId),
      this.conditions(patientId),
      this.signedPrescriptions(patientId),
      this.latestLabs(patientId),
      this.pendingTests(patientId),
      this.painRows(patientId),
      this.ipssVisits(patientId),
      this.severityVisits(patientId),
      this.urology(patientId),
      this.recovery.progress(patientId),
      this.pregnancies.on(patientId, istToday(new Date())),
      child ? this.growth(patientId) : Promise.resolve([]),
      child ? this.immunisations.list(patientId) : Promise.resolve([]),
      child ? this.development(patientId) : Promise.resolve([]),
    ]);

    // One per doctor: the newest signed prescription each has written (list is newest first).
    const currentMedicines: PrescriptionSummary[] = [];
    for (const rx of prescriptions) {
      if (!currentMedicines.some((c) => c.doctorId === rx.doctorId)) currentMedicines.push(rx);
    }

    return {
      patient: toPatient(p),
      conditions,
      visits: doctorId ? allVisits.filter((v) => v.doctorId === doctorId) : allVisits,
      lastVisit: allVisits.find((v) => v.status === 'signed') ?? null,
      lastRx: prescriptions[0] ?? null,
      currentMedicines,
      latestLabs,
      pendingTests,
      pain: painSummary(painRows),
      ipss: ipssSummary(ipssRows),
      skinSeverity: skinSeveritySummary(severityRows),
      urology,
      recovery,
      pregnancy,
      growth,
      immunisations,
      development,
    };
  }

  /** Values of one lab test across all of a patient's reports, oldest first (for trend lines). */
  /** DIG-49: labs with a value on confirmed reports, and IOP when an eye exam recorded it. */
  async trendOptions(patientId: string): Promise<TrendOption[]> {
    assertUuid(patientId, 'Patient');
    const labs = await this.db
      .selectFrom('lab_values')
      .innerJoin('lab_reports', 'lab_reports.id', 'lab_values.lab_report_id')
      .select(['lab_values.test_code as code', (eb) => eb.fn.max('lab_values.test_name').as('name')])
      .select((eb) => eb.fn.count<string>('lab_values.test_code').as('count'))
      .where('lab_reports.patient_id', '=', patientId)
      .where('lab_reports.confirmed', '=', true)
      .groupBy('lab_values.test_code')
      .orderBy('lab_values.test_code')
      .execute();
    const iop = await this.iopRows(patientId);
    const out: TrendOption[] = labs.map((l) => ({
      code: l.code,
      name: l.name ?? l.code,
      count: Number(l.count),
    }));
    const iopVisits = new Set(iop.map((r) => r.visit_id)).size;
    if (iopVisits) out.unshift({ code: 'IOP', name: 'IOP (eye pressure)', count: iopVisits });
    const pain = await this.painRows(patientId);
    if (pain.length) out.unshift({ code: 'PAIN', name: PAIN_TREND_NAME, count: pain.length });
    for (const [code, t] of Object.entries(URO_TRENDS).reverse()) {
      const rows = await this.uroRows(patientId, t.key);
      if (rows.length) out.unshift({ code, name: t.name, count: rows.length });
    }
    const ipss = await this.ipssVisits(patientId);
    if (ipss.length) out.unshift({ code: 'IPSS', name: IPSS_TREND_NAME, count: ipss.length });
    const severity = await this.severityVisits(patientId);
    for (const code of ['DLQI', 'PASI'] as const) {
      const count = severity.filter((r) => r[code === 'PASI' ? 'pasi' : 'dlqi'] !== null).length;
      if (count) out.unshift({ code, name: SEVERITY_TREND[code].name, count });
    }
    return out;
  }

  /** DIG-49: one test over time, oldest first. Lab ranges and flags come from each report. */
  async trend(patientId: string, code: string): Promise<Trend> {
    assertUuid(patientId, 'Patient');
    const c = code.toUpperCase();
    if (!/^[A-Z0-9_]{1,20}$/.test(c))
      throw new NotFoundException({ code: 'not_found', message: 'No such test' });
    const num = (t: string) => {
      const n = Number.parseFloat(t.replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };
    const uro = URO_TRENDS[c];
    if (uro) {
      const rows = await this.uroRows(patientId, uro.key);
      if (!rows.length) throw new NotFoundException({ code: 'not_found', message: 'No values yet' });
      return {
        code: c,
        name: uro.name,
        unit: uro.unit,
        refRange: null,
        points: rows.map((r) => ({
          date: r.visit_date,
          value: r.n,
          text: r.value,
          flag: null,
          series: c,
          visitId: r.visit_id,
        })),
      };
    }
    if (c === 'PASI' || c === 'DLQI') {
      const k = c === 'PASI' ? 'pasi' : 'dlqi';
      const rows = (await this.severityVisits(patientId)).filter((r) => r[k] !== null);
      if (!rows.length) throw new NotFoundException({ code: 'not_found', message: `No ${c} yet` });
      return {
        code: c,
        ...SEVERITY_TREND[c],
        points: rows.map((r) => ({
          date: r.visit_date,
          value: r[k]!,
          text: c === 'PASI' ? pasiText(r[k]!) : String(r[k]),
          flag: null,
          series: c,
          visitId: r.visit_id,
        })),
      };
    }
    if (c === 'IPSS') {
      const rows = await this.ipssVisits(patientId);
      if (!rows.length) throw new NotFoundException({ code: 'not_found', message: 'No IPSS yet' });
      return {
        code: 'IPSS',
        name: IPSS_TREND_NAME,
        unit: '/35',
        refRange: '0–7 mild, 8–19 moderate, 20–35 severe',
        points: rows.map((r) => ({
          date: r.visit_date,
          value: r.total,
          text: String(r.total),
          flag: null,
          series: 'IPSS',
          visitId: r.visit_id,
        })),
      };
    }
    if (c === 'PAIN') {
      const rows = await this.painRows(patientId);
      if (!rows.length) throw new NotFoundException({ code: 'not_found', message: 'No pain scores yet' });
      return {
        code: 'PAIN',
        name: PAIN_TREND_NAME,
        unit: '/10',
        refRange: null,
        points: rows.map((r) => ({
          date: r.visit_date,
          value: painScore(r.value),
          text: r.value,
          flag: null,
          series: 'Pain',
          visitId: r.visit_id,
        })),
      };
    }
    if (c === 'IOP') {
      const rows = await this.iopRows(patientId);
      return {
        code: 'IOP',
        name: 'IOP (eye pressure)',
        unit: 'mmHg',
        refRange: '10–21',
        points: rows.map((r) => ({
          date: r.visit_date,
          value: num(r.value),
          text: r.value,
          flag: (num(r.value) ?? 0) > 21 ? 'H' : null,
          series: r.key === 're_iop' ? 'OD' : 'OS',
          visitId: r.visit_id,
        })),
      };
    }
    const rows = await this.db
      .selectFrom('lab_values')
      .innerJoin('lab_reports', 'lab_reports.id', 'lab_values.lab_report_id')
      .select([
        'lab_reports.report_date',
        'lab_values.test_name',
        'lab_values.value_text',
        'lab_values.unit',
        'lab_values.ref_range',
        'lab_values.flag',
      ])
      .where('lab_reports.patient_id', '=', patientId)
      .where('lab_reports.confirmed', '=', true)
      .where('lab_values.test_code', '=', c)
      .orderBy('lab_reports.report_date', 'asc')
      .execute();
    if (!rows.length) throw new NotFoundException({ code: 'not_found', message: 'No values for this test' });
    const last = rows[rows.length - 1]!;
    return {
      code: c,
      name: last.test_name,
      unit: last.unit,
      refRange: last.ref_range,
      points: rows.map((r) => ({
        date: r.report_date,
        value: num(r.value_text),
        text: r.value_text,
        flag: r.flag,
        series: c,
        visitId: null,
      })),
    };
  }

  /**
   * DIG-119: growth readings from signed visits (any doctor), oldest first. A visit with none is
   * left out; a value that isn't a plain number is left out too.
   */
  async growth(patientId: string): Promise<GrowthVisit[]> {
    const rows = await this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select(['visits.id as visit_id', 'visits.visit_date', 'consult_fields.key', 'consult_fields.value'])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', '=', 'vitals')
      .where('consult_fields.key', 'in', ['weight_kg', 'length_cm', 'height_cm', 'head_circ_cm'])
      .orderBy('visits.visit_date', 'asc')
      .orderBy('visits.signed_at', 'asc')
      .execute();
    const byVisit = new Map<string, GrowthVisit>();
    const prop = {
      weight_kg: 'weightKg',
      length_cm: 'lengthCm',
      height_cm: 'heightCm',
      head_circ_cm: 'headCm',
    } as const;
    for (const r of rows) {
      const n = growthNumber(r.value);
      if (n === null) continue;
      const v = byVisit.get(r.visit_id) ?? {
        visitId: r.visit_id,
        date: r.visit_date,
        weightKg: null,
        lengthCm: null,
        heightCm: null,
        headCm: null,
      };
      v[prop[r.key as keyof typeof prop]] = n;
      byVisit.set(r.visit_id, v);
    }
    return [...byVisit.values()];
  }

  /** DIG-121: milestone marks from signed visits (section "development"), oldest first. */
  async development(patientId: string): Promise<DevelopmentEntry[]> {
    const rows = await this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select(['visits.visit_date', 'consult_fields.key', 'consult_fields.value'])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', '=', DEVELOPMENT_SECTION)
      .where('consult_fields.value', '!=', '')
      .orderBy('visits.visit_date', 'asc')
      .orderBy('visits.signed_at', 'asc')
      .execute();
    return rows
      .filter((r) => devMilestone(r.key) && parseDevMark(r.value))
      .map((r) => ({ milestoneId: r.key, value: r.value.trim().toLowerCase(), visitDate: r.visit_date }));
  }

  /** DIG-131: one urology number from signed visits (any doctor), oldest first; non-numbers left out. */
  private async uroRows(patientId: string, key: string) {
    const rows = await this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select(['visits.id as visit_id', 'visits.visit_date', 'consult_fields.value'])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', '=', URO_SECTION)
      .where('consult_fields.key', '=', key)
      .orderBy('visits.visit_date', 'asc')
      .orderBy('visits.signed_at', 'asc')
      .execute();
    return rows.flatMap((r) => {
      const n = uroNumber(r.value);
      return n === null ? [] : [{ ...r, n }];
    });
  }

  /**
   * DIG-131: the Urology card. PSA from confirmed lab reports (the two newest); Qmax and PVR from
   * the newest signed visit that recorded them; stones from the newest signed visit with any.
   */
  async urology(patientId: string): Promise<UrologySummary | null> {
    const [psaRows, qmax, pvr, stoneRows] = await Promise.all([
      this.db
        .selectFrom('lab_values')
        .innerJoin('lab_reports', 'lab_reports.id', 'lab_values.lab_report_id')
        .select(['lab_values.value_num', 'lab_reports.report_date'])
        .where('lab_reports.patient_id', '=', patientId)
        .where('lab_reports.confirmed', '=', true)
        .where('lab_values.test_code', '=', 'PSA')
        .where('lab_values.value_num', 'is not', null)
        .orderBy('lab_reports.report_date', 'desc')
        .orderBy('lab_reports.created_at', 'desc')
        .limit(2)
        .execute(),
      this.uroRows(patientId, 'qmax'),
      this.uroRows(patientId, 'pvr'),
      this.db
        .selectFrom('consult_fields')
        .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
        .select(['visits.visit_date', 'consult_fields.value'])
        .where('visits.patient_id', '=', patientId)
        .where('visits.status', '=', 'signed')
        .where('consult_fields.section', '=', URO_SECTION)
        .where('consult_fields.key', '=', 'stones')
        .where('consult_fields.value', '<>', '')
        .orderBy('visits.visit_date', 'desc')
        .orderBy('visits.signed_at', 'desc')
        .limit(1)
        .execute(),
    ]);
    const [p0, p1] = psaRows;
    const last = <T>(a: T[]) => a[a.length - 1];
    const q = last(qmax);
    const r = last(pvr);
    const stones = stoneRows[0];
    const lines = stones ? parseStones(stones.value).map(stoneText).filter(Boolean) : [];
    const u: UrologySummary = {
      psa: p0
        ? { value: Number(p0.value_num), date: p0.report_date, previous: p1 ? Number(p1.value_num) : null }
        : null,
      qmax: q ? { value: q.n, date: q.visit_date } : null,
      pvr: r ? { value: r.n, date: r.visit_date } : null,
      stones: stones && lines.length ? { lines, date: stones.visit_date } : null,
    };
    return u.psa || u.qmax || u.pvr || u.stones ? u : null;
  }

  /** DIG-134: complete PASI / DLQI scores from signed visits (any doctor), oldest first. */
  private async severityVisits(patientId: string): Promise<SeverityVisit[]> {
    const rows = await this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select([
        'visits.id as visit_id',
        'visits.visit_date',
        'consult_fields.section',
        'consult_fields.key',
        'consult_fields.value',
      ])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', 'in', [PASI_SECTION, DLQI_SECTION])
      .orderBy('visits.visit_date', 'asc')
      .orderBy('visits.signed_at', 'asc')
      .execute();
    const byVisit = new Map<
      string,
      { visit_date: string; rows: { section: string; key: string; value: string }[] }
    >();
    for (const r of rows) {
      const v = byVisit.get(r.visit_id) ?? { visit_date: r.visit_date, rows: [] };
      v.rows.push({ section: r.section, key: r.key, value: r.value });
      byVisit.set(r.visit_id, v);
    }
    return [...byVisit].flatMap(([visit_id, v]) => {
      const { pasi, dlqi } = severityFromRows(v.rows);
      return pasi === null && dlqi === null ? [] : [{ visit_id, visit_date: v.visit_date, pasi, dlqi }];
    });
  }

  /** DIG-130: IPSS totals from signed visits (any doctor), oldest first; incomplete scores are left out. */
  private async ipssVisits(patientId: string): Promise<IpssVisit[]> {
    const rows = await this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select(['visits.id as visit_id', 'visits.visit_date', 'consult_fields.key', 'consult_fields.value'])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', '=', IPSS_SECTION)
      .orderBy('visits.visit_date', 'asc')
      .orderBy('visits.signed_at', 'asc')
      .execute();
    const byVisit = new Map<string, { visit_date: string; rows: { key: string; value: string }[] }>();
    for (const r of rows) {
      const v = byVisit.get(r.visit_id) ?? { visit_date: r.visit_date, rows: [] };
      v.rows.push({ key: r.key, value: r.value });
      byVisit.set(r.visit_id, v);
    }
    return [...byVisit].flatMap(([visit_id, v]) => {
      const r = ipssFromRows(v.rows);
      return r?.total == null ? [] : [{ visit_id, visit_date: v.visit_date, total: r.total, qol: r.qol }];
    });
  }

  /** DIG-123: pain scores from signed visits (any doctor), oldest first; text that isn't 0–10 is left out. */
  private async painRows(patientId: string) {
    const rows = await this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select(['visits.id as visit_id', 'visits.visit_date', 'consult_fields.value'])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', '=', 'pain')
      .where('consult_fields.key', '=', 'score')
      .orderBy('visits.visit_date', 'asc')
      .orderBy('visits.signed_at', 'asc')
      .execute();
    return rows.filter((r) => painScore(r.value) !== null);
  }

  /** IOP per eye from signed visits (the signed note; see DIG-97 for edits). */
  private iopRows(patientId: string) {
    return this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select(['visits.id as visit_id', 'visits.visit_date', 'consult_fields.key', 'consult_fields.value'])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', '=', 'eye')
      .where('consult_fields.key', 'in', ['re_iop', 'le_iop'])
      .where('consult_fields.value', '!=', '')
      .orderBy('visits.visit_date', 'asc')
      .orderBy('consult_fields.key', 'desc')
      .execute();
  }

  /**
   * Adds an allergy to the patient's list unless it is already there (case-insensitive).
   * Either doctor may add one: an allergy is safety information whoever records it (DIG-99).
   */
  async addAllergy(patientId: string, name: string): Promise<AllergyList> {
    assertUuid(patientId, 'Patient');
    return this.db.transaction().execute(async (trx) => {
      const p = await trx
        .selectFrom('patients')
        .select('allergies')
        .where('id', '=', patientId)
        .forUpdate()
        .executeTakeFirst();
      if (!p) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
      if (p.allergies.some((a) => a.toLowerCase() === name.toLowerCase())) return { allergies: p.allergies };
      const allergies = [...p.allergies, name];
      await trx.updateTable('patients').set({ allergies }).where('id', '=', patientId).execute();
      return { allergies };
    });
  }

  /** Adds a condition (status history starts with its first status). */
  async addCondition(
    user: AuthUser,
    patientId: string,
    input: PatientConditionInput,
  ): Promise<PatientCondition> {
    assertUuid(patientId, 'Patient');
    const id = await this.db.transaction().execute(async (trx) => {
      const p = await trx.selectFrom('patients').select('id').where('id', '=', patientId).executeTakeFirst();
      if (!p) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
      try {
        const row = await trx
          .insertInto('patient_conditions')
          .values({
            patient_id: patientId,
            name: input.name,
            icd10_code: input.icd10Code ?? null,
            status: input.status,
            since: input.since ?? null,
            updated_by: user.id,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('patient_condition_history')
          .values({ condition_id: row.id, status: input.status, changed_by: user.id })
          .execute();
        return row.id;
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictException({
            code: 'condition_exists',
            message: 'Patient already has this condition; change its status instead',
          });
        }
        throw err;
      }
    });
    return this.condition(patientId, id);
  }

  /** Changes a condition's status (Active / Controlled / Resolved) and records the change. */
  async updateCondition(
    user: AuthUser,
    patientId: string,
    conditionId: string,
    input: PatientConditionUpdate,
  ): Promise<PatientCondition> {
    assertUuid(patientId, 'Patient');
    assertUuid(conditionId, 'Condition');
    await this.db.transaction().execute(async (trx) => {
      const c = await trx
        .selectFrom('patient_conditions')
        .select('status')
        .where('id', '=', conditionId)
        .where('patient_id', '=', patientId)
        .forUpdate()
        .executeTakeFirst();
      if (!c) throw new NotFoundException({ code: 'not_found', message: 'Condition not found' });
      if (c.status === input.status) return; // a retried change adds nothing
      await trx
        .updateTable('patient_conditions')
        .set({ status: input.status, updated_by: user.id, updated_at: new Date() })
        .where('id', '=', conditionId)
        .execute();
      await trx
        .insertInto('patient_condition_history')
        .values({ condition_id: conditionId, status: input.status, changed_by: user.id })
        .execute();
    });
    return this.condition(patientId, conditionId);
  }

  private async condition(patientId: string, conditionId: string): Promise<PatientCondition> {
    const found = (await this.conditions(patientId)).find((c) => c.id === conditionId);
    if (!found) throw new NotFoundException({ code: 'not_found', message: 'Condition not found' });
    return found;
  }

  /** Open conditions first (active, then controlled), then resolved; oldest first within each. */
  private async conditions(patientId: string): Promise<PatientCondition[]> {
    const rows = await this.db
      .selectFrom('patient_conditions')
      .select(['id', 'name', 'icd10_code', 'status', 'since', 'updated_at'])
      .where('patient_id', '=', patientId)
      .orderBy(sql`array_position(ARRAY['active', 'controlled', 'resolved'], status)`)
      .orderBy('created_at')
      .orderBy('name')
      .execute();
    const history = rows.length
      ? await this.db
          .selectFrom('patient_condition_history')
          .leftJoin('users', 'users.id', 'patient_condition_history.changed_by')
          .select([
            'patient_condition_history.condition_id',
            'patient_condition_history.status',
            'users.display_name',
            'patient_condition_history.changed_at',
          ])
          .where(
            'patient_condition_history.condition_id',
            'in',
            rows.map((r) => r.id),
          )
          .orderBy('patient_condition_history.changed_at')
          .orderBy('patient_condition_history.id')
          .execute()
      : [];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      icd10Code: r.icd10_code,
      status: r.status,
      since: r.since,
      updatedAt: r.updated_at.toISOString(),
      history: history
        .filter((h) => h.condition_id === r.id)
        .map((h) => ({
          status: h.status,
          changedByName: h.display_name,
          changedAt: h.changed_at.toISOString(),
        })),
    }));
  }

  private async visitSummaries(patientId: string): Promise<VisitSummary[]> {
    const rows = await this.db
      .selectFrom('visits')
      .innerJoin('users', 'users.id', 'visits.doctor_id')
      .select([
        'visits.id',
        'visits.patient_id',
        'visits.doctor_id',
        'users.display_name',
        'users.specialty',
        'visits.visit_date',
        'visits.status',
        currentVersion.as('version'),
        currentDiagnosis.as('diagnosis'),
        currentDiagnosisCode.as('icd10_code'),
        editedAt.as('edited_at'),
        'visits.is_seed',
      ])
      .where('visits.patient_id', '=', patientId)
      .orderBy('visits.visit_date', 'desc')
      .orderBy('visits.created_at', 'desc')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      doctorId: r.doctor_id,
      doctorName: r.display_name,
      doctorSpecialty: r.specialty,
      visitDate: r.visit_date,
      status: r.status,
      version: Number(r.version),
      diagnosis: r.diagnosis,
      diagnosisCode: r.icd10_code,
      editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
      isSeed: r.is_seed,
    }));
  }

  /**
   * Every signed visit's prescription that has at least one line, newest first. An edit after
   * signing (DIG-97) that changed the Rx replaces the signed lines, so the latest version shows.
   */
  private async signedPrescriptions(patientId: string): Promise<PrescriptionSummary[]> {
    const heads = await this.db
      .selectFrom('visits')
      .leftJoin('prescriptions', 'prescriptions.visit_id', 'visits.id')
      .innerJoin('users', 'users.id', 'visits.doctor_id')
      .select([
        'prescriptions.id',
        'prescriptions.advice',
        'visits.id as visit_id',
        'visits.visit_date',
        'visits.doctor_id',
        'users.display_name',
        'users.specialty',
      ])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .orderBy('visits.visit_date', 'desc')
      .orderBy('visits.signed_at', 'desc')
      .execute();
    if (!heads.length) return [];
    const rxIds = heads.flatMap((h) => (h.id ? [h.id] : []));
    const lines = rxIds.length
      ? await this.db
          .selectFrom('rx_lines')
          .selectAll()
          .where('prescription_id', 'in', rxIds)
          .orderBy('position')
          .execute()
      : [];
    const amended = await sql<{ visit_id: string; rx: RxLineInput[] | string }>`
      SELECT DISTINCT ON (visit_id) visit_id, changes->'rxLines' AS rx
      FROM visit_amendments
      WHERE visit_id IN (${sql.join(heads.map((h) => h.visit_id))}) AND changes ? 'rxLines'
      ORDER BY visit_id, version DESC`.execute(this.db);
    const latest = new Map(
      amended.rows.map((r) => [
        r.visit_id,
        (typeof r.rx === 'string' ? (JSON.parse(r.rx) as RxLineInput[]) : r.rx).map((l): RxLine => ({
          ...l,
          medicineBrand: null,
        })),
      ]),
    );
    return heads
      .map((h) => ({
        visitId: h.visit_id,
        visitDate: h.visit_date,
        doctorId: h.doctor_id,
        doctorName: h.display_name,
        doctorSpecialty: h.specialty,
        advice: h.advice,
        lines: latest.get(h.visit_id) ?? lines.filter((l) => l.prescription_id === h.id).map(toRxLine),
      }))
      .filter((rx) => rx.lines.length > 0);
  }

  /** Latest confirmed value per test code. */
  private async latestLabs(patientId: string): Promise<LatestLab[]> {
    const rows = await this.db
      .selectFrom('lab_values')
      .innerJoin('lab_reports', 'lab_reports.id', 'lab_values.lab_report_id')
      .select([
        'lab_values.test_code',
        'lab_values.test_name',
        'lab_values.value_text',
        'lab_values.unit',
        'lab_values.ref_range',
        'lab_values.flag',
        'lab_reports.report_date',
      ])
      .distinctOn('lab_values.test_code')
      .where('lab_reports.patient_id', '=', patientId)
      .where('lab_reports.confirmed', '=', true)
      .orderBy('lab_values.test_code')
      .orderBy('lab_reports.report_date', 'desc')
      .orderBy('lab_reports.created_at', 'desc')
      .execute();
    return rows.map((r) => ({
      testCode: r.test_code,
      testName: r.test_name,
      value: r.value_text,
      unit: r.unit,
      refRange: r.ref_range,
      flag: r.flag,
      reportDate: r.report_date,
    }));
  }

  /**
   * Tests ordered on signed visits that are still waiting. A lab test is done once a confirmed
   * result for its code is dated on or after the visit. A test without a code (imaging, OCT…)
   * counts as pending until the ordering doctor's next signed visit for this patient.
   */
  private async pendingTests(patientId: string): Promise<PendingTest[]> {
    const orders = await this.db
      .selectFrom('investigation_orders')
      .innerJoin('visits', 'visits.id', 'investigation_orders.visit_id')
      .innerJoin('users', 'users.id', 'visits.doctor_id')
      .select([
        'investigation_orders.test_name',
        'investigation_orders.test_code',
        'visits.id as visit_id',
        'visits.visit_date',
        'visits.doctor_id',
        'users.display_name',
      ])
      .where('visits.patient_id', '=', patientId)
      .where('visits.status', '=', 'signed')
      .orderBy('visits.visit_date', 'desc')
      .orderBy('investigation_orders.position')
      .execute();
    if (!orders.length) return [];

    const [results, signed] = await Promise.all([
      this.db
        .selectFrom('lab_values')
        .innerJoin('lab_reports', 'lab_reports.id', 'lab_values.lab_report_id')
        .select(['lab_values.test_code', 'lab_reports.report_date'])
        .where('lab_reports.patient_id', '=', patientId)
        .where('lab_reports.confirmed', '=', true)
        .execute(),
      this.db
        .selectFrom('visits')
        .select(['doctor_id', 'visit_date'])
        .where('patient_id', '=', patientId)
        .where('status', '=', 'signed')
        .execute(),
    ]);

    return orders
      .filter((o) =>
        o.test_code
          ? !results.some((r) => r.test_code === o.test_code && r.report_date >= o.visit_date)
          : !signed.some((v) => v.doctor_id === o.doctor_id && v.visit_date > o.visit_date),
      )
      .map((o) => ({
        testName: o.test_name,
        testCode: o.test_code,
        visitId: o.visit_id,
        visitDate: o.visit_date,
        doctorId: o.doctor_id,
        doctorName: o.display_name,
      }));
  }
}
