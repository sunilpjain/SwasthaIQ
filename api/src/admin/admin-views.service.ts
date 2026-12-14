import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { sql, type RawBuilder } from 'kysely';
import type { AdminCell, AdminColumn, AdminTable, AdminView, AdminViewData } from '@swasthyaiq/shared';
import {
  ADMIN_VIEWS,
  CONSULT_FEEDBACK_AREAS,
  CONSULT_FEEDBACK_AREA_LABEL,
  PICK_LIST_LABEL,
  type PickListId,
} from '@swasthyaiq/shared';
import { DB, type Db } from '../db/database';
import { AI_EVENT_TYPES, fixedShare, priceUsage, type UsageGroup } from '../usage/cost-pricing';
import { CostRatesService } from '../usage/cost-rates.service';

/**
 * DIG-75: the admin dashboard views. Numbers, ids, codes and fixed labels only: no patient names,
 * note text or transcripts ever leave here. Dates are IST days; "all doctors" leaves the Play
 * review account out. Seed (pre-loaded) visits and reports are not counted.
 */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME = /^[a-z0-9._-]{1,64}$/;
const TOKEN = /^[A-Z]{1,2}\d{1,4}$/;
const MAX_DAYS = 366;
const AUDIT_LIMIT = 1000;
/** Consult times above this come from drafts left open, not from a consult; left out. */
const MAX_CONSULT_SECONDS = 3 * 3600;

export interface ViewQuery {
  from?: string;
  to?: string;
  doctor?: string;
  patient?: string;
}

interface Person {
  id: string;
  username: string;
  name: string;
}

interface Scope {
  from: string;
  to: string;
  doctor: string | null;
  /** The doctors counted. */
  ids: string[];
  people: Map<string, Person>;
}

const LANGUAGE_LABEL: Record<string, string> = {
  en: 'English',
  mr: 'Marathi',
  hi: 'Hindi',
  gu: 'Gujarati',
  scan: 'Scanned page',
  unknown: 'Not detected',
};
const MODE_LABEL: Record<string, string> = {
  typed: 'Type',
  dictated: 'Dictate',
  scanned: 'Scan',
  mixed: 'Mixed',
  none: 'Nothing filled',
};
const ENGINE_LABEL: Record<string, string> = {
  sarvam: 'Sarvam',
  transcribe: 'Amazon Transcribe',
  textract: 'Textract',
  vision: 'Claude vision',
};

const col = (key: string, label: string, kind: AdminColumn['kind'] = 'number'): AdminColumn => ({
  key,
  label,
  kind,
});
const n = (v: string | number | null | undefined): number => (v === null || v === undefined ? 0 : Number(v));
const share = (part: number, whole: number): number | null =>
  whole ? Math.round((part / whole) * 1000) / 10 : null;
const round1 = (v: number | null): number | null => (v === null ? null : Math.round(v * 10) / 10);
const languageLabel = (code: string): string => LANGUAGE_LABEL[code.slice(0, 2).toLowerCase()] ?? code;

function bad(message: string): never {
  throw new BadRequestException({ code: 'invalid_query', message });
}

function isRealDay(s: string): boolean {
  if (!ISO_DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** Monday of the IST week holding this day (YYYY-MM-DD). */
export function weekOf(day: string): string {
  const t = Date.parse(`${day}T00:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Monday = 0
  return new Date(t - dow * 86_400_000).toISOString().slice(0, 10);
}

/** DIG-126: the rule id says pregnancy or breastfeeding. */
const OVERRIDE_KIND: Record<string, string> = {
  allergy: 'Allergy',
  duplicate: 'Duplicate',
  pregnancy: 'Pregnancy / breastfeeding',
};

@Injectable()
export class AdminViewsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly costRates: CostRatesService,
  ) {}

  async view(view: string, q: ViewQuery): Promise<AdminViewData> {
    if (!(ADMIN_VIEWS as readonly string[]).includes(view))
      bad(`view must be one of ${ADMIN_VIEWS.join(', ')}`);
    const s = await this.scope(q);
    const base = { view: view as AdminView, from: s.from, to: s.to, doctor: s.doctor, patient: null };
    switch (view as AdminView) {
      case 'activity':
        return { ...base, ...(await this.activity(s)) };
      case 'capture':
        return { ...base, ...(await this.capture(s)) };
      case 'labs-rx':
        return { ...base, ...(await this.labsRx(s)) };
      case 'engines':
        return { ...base, ...(await this.engines(s)) };
      case 'cost':
        return { ...base, ...(await this.cost(s)) };
      case 'feedback':
        return { ...base, ...(await this.feedback(s)) };
      case 'errors':
        return { ...base, ...(await this.errors(s)) };
      case 'audit': {
        const patient = q.patient?.trim().toUpperCase() || null;
        if (patient && !TOKEN.test(patient)) bad('patient must be a patient token such as G1');
        return { ...base, patient, ...(await this.audit(s, patient)) };
      }
    }
  }

  private async scope(q: ViewQuery): Promise<Scope> {
    const { from, to } = q;
    if (!from || !to || !isRealDay(from) || !isRealDay(to) || from > to)
      bad('from and to must be dates, from ≤ to');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= MAX_DAYS)
      bad(`the range can be at most ${MAX_DAYS} days`);
    const doctor = q.doctor?.trim().toLowerCase() || null;
    if (doctor && !USERNAME.test(doctor)) bad('doctor must be a user ID');

    const rows = await this.db
      .selectFrom('users')
      .select(['id', 'username', 'display_name', 'is_reviewer'])
      .where('role', '=', 'doctor')
      .orderBy('username')
      .execute();
    const chosen = doctor ? rows.filter((r) => r.username === doctor) : rows.filter((r) => !r.is_reviewer);
    if (doctor && !chosen.length) bad('doctor is not a doctor user ID');
    const people = new Map(rows.map((r) => [r.id, { id: r.id, username: r.username, name: r.display_name }]));
    return { from, to, doctor, ids: chosen.map((r) => r.id), people };
  }

  /** `col` falls on an IST day inside the range. `col` is a fixed column name, never input. */
  private inRange(s: Scope, column: string): RawBuilder<unknown> {
    return sql`(${sql.raw(column)} AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${s.from}::date AND ${s.to}::date`;
  }

  private day(column: string): RawBuilder<string> {
    return sql<string>`to_char(${sql.raw(column)} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;
  }

  private name(s: Scope, id: string | null): string {
    return (id && s.people.get(id)?.name) || 'Unknown';
  }

  // ---------------------------------------------------------------- Activity

  private async activity(s: Scope): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    type Row = { user_id: string; day: string; n: string };
    const ids = s.ids;
    const [started, signed, times, signIns, lastActive] = await Promise.all([
      sql<Row>`SELECT doctor_id AS user_id, ${this.day('created_at')} AS day, count(*) AS n
        FROM visits WHERE NOT is_seed AND doctor_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'created_at')}
        GROUP BY 1, 2`.execute(this.db),
      sql<Row>`SELECT doctor_id AS user_id, ${this.day('signed_at')} AS day, count(*) AS n
        FROM visits WHERE NOT is_seed AND status = 'signed' AND doctor_id = ANY(${ids}::uuid[])
          AND ${this.inRange(s, 'signed_at')}
        GROUP BY 1, 2`.execute(this.db),
      sql<Row & { total: string }>`
        SELECT user_id, day, count(*) AS n, sum(secs) AS total FROM (
          SELECT user_id, ${this.day('at')} AS day,
                 coalesce((meta->>'consultSeconds')::numeric, (meta->>'draftSeconds')::numeric) AS secs
          FROM usage_events
          WHERE event_type = 'visit.signed' AND user_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'at')}
        ) t WHERE secs IS NOT NULL AND secs <= ${MAX_CONSULT_SECONDS}
        GROUP BY 1, 2`.execute(this.db),
      sql<Row>`SELECT user_id, ${this.day('auth_time')} AS day, count(*) AS n
        FROM user_sign_ins WHERE client = 'android' AND user_id = ANY(${ids}::uuid[])
          AND ${this.inRange(s, 'auth_time')}
        GROUP BY 1, 2`.execute(this.db),
      sql<{ id: string; last: Date | null }>`
        SELECT u.id, GREATEST(
          (SELECT max(at) FROM usage_events WHERE user_id = u.id),
          (SELECT max(at) FROM audit_log WHERE user_id = u.id),
          (SELECT max(first_seen_at) FROM user_sign_ins WHERE user_id = u.id AND client = 'android')
        ) AS last
        FROM users u WHERE u.id = ANY(${ids}::uuid[])`.execute(this.db),
    ]);

    interface Acc {
      started: number;
      signed: number;
      timed: number;
      seconds: number;
      signIns: number;
    }
    const empty = (): Acc => ({ started: 0, signed: 0, timed: 0, seconds: 0, signIns: 0 });
    const byDay = new Map<string, Acc>();
    const at = (key: string) => {
      let a = byDay.get(key);
      if (!a) byDay.set(key, (a = empty()));
      return a;
    };
    for (const r of started.rows) at(`${r.day}|${r.user_id}`).started += n(r.n);
    for (const r of signed.rows) at(`${r.day}|${r.user_id}`).signed += n(r.n);
    for (const r of signIns.rows) at(`${r.day}|${r.user_id}`).signIns += n(r.n);
    for (const r of times.rows) {
      const a = at(`${r.day}|${r.user_id}`);
      a.timed += n(r.n);
      a.seconds += n(r.total);
    }

    const roll = (keyOf: (day: string, user: string) => string) => {
      const out = new Map<string, Acc>();
      for (const [k, a] of byDay) {
        const [day, user] = k.split('|') as [string, string];
        const key = keyOf(day, user);
        const b = out.get(key) ?? empty();
        b.started += a.started;
        b.signed += a.signed;
        b.timed += a.timed;
        b.seconds += a.seconds;
        b.signIns += a.signIns;
        out.set(key, b);
      }
      return out;
    };
    const minutes = (a: Acc) => (a.timed ? round1(a.seconds / a.timed / 60) : null);
    const cells = (a: Acc): Record<string, AdminCell> => ({
      started: a.started,
      signed: a.signed,
      minutes: minutes(a),
      signIns: a.signIns,
    });
    const countCols = [
      col('started', 'Consults started'),
      col('signed', 'Consults signed'),
      col('minutes', 'Avg minutes per consult', 'minutes'),
      col('signIns', 'Sign-ins'),
    ];
    const sorted = (m: Map<string, Acc>) => [...m.entries()].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)); // newest first

    const dayRows = sorted(byDay).map(([k, a]) => {
      const [day, user] = k.split('|') as [string, string];
      return { day, doctor: this.name(s, user), ...cells(a) };
    });
    const weekRows = sorted(roll((day, user) => `${weekOf(day)}|${user}`)).map(([k, a]) => {
      const [week, user] = k.split('|') as [string, string];
      return { week, doctor: this.name(s, user), ...cells(a) };
    });
    const perDoctor = roll((_d, user) => user);
    const last = new Map(lastActive.rows.map((r) => [r.id, r.last]));
    const doctorRows = s.ids.map((id) => ({
      doctor: this.name(s, id),
      username: s.people.get(id)?.username ?? null,
      ...cells(perDoctor.get(id) ?? empty()),
      lastActive: last.get(id) ? new Date(last.get(id)!).toISOString() : null,
    }));
    const total = roll(() => 'all').get('all') ?? empty();

    return {
      tiles: [
        { label: 'Consults started', value: total.started, kind: 'number' },
        { label: 'Consults signed', value: total.signed, kind: 'number' },
        {
          label: 'Avg minutes per consult',
          value: minutes(total),
          kind: 'minutes',
          hint: 'Start consult to sign',
        },
        { label: 'Sign-ins (app)', value: total.signIns, kind: 'number' },
      ],
      tables: [
        {
          id: 'doctors',
          title: 'Per doctor',
          note: 'Last active is the latest sign-in, save or app event at any time, not only in the range.',
          columns: [
            col('doctor', 'Doctor', 'text'),
            col('username', 'User ID', 'text'),
            ...countCols,
            col('lastActive', 'Last active', 'datetime'),
          ],
          rows: doctorRows,
        },
        {
          id: 'by-week',
          title: 'By week',
          note: 'Weeks start on Monday (IST).',
          columns: [col('week', 'Week of', 'day'), col('doctor', 'Doctor', 'text'), ...countCols],
          rows: weekRows,
        },
        {
          id: 'by-day',
          title: 'By day',
          note: 'Days with no activity are left out.',
          columns: [col('day', 'Day', 'day'), col('doctor', 'Doctor', 'text'), ...countCols],
          rows: dayRows,
        },
      ],
      notes: [
        'Minutes per consult run from "Start consult" to signing; drafts left open for over 3 hours are not counted.',
        'Sign-ins are counted from 8 Dec 2026, when the server started recording them.',
      ],
    };
  }

  // ---------------------------------------------------------------- Capture modes

  private async capture(s: Scope): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    const ids = s.ids;
    const visits = sql`SELECT id FROM visits
      WHERE NOT is_seed AND doctor_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'created_at')}`;
    const [modes, fields, decisions, bands] = await Promise.all([
      sql<{ mode: string; n: string }>`
        WITH v AS (${visits}),
        src AS (
          SELECT visit_id, source FROM consult_fields WHERE visit_id IN (SELECT id FROM v) AND value <> ''
          UNION
          SELECT p.visit_id, l.source FROM rx_lines l JOIN prescriptions p ON p.id = l.prescription_id
          WHERE p.visit_id IN (SELECT id FROM v)
        ),
        m AS (
          SELECT v.id, array_agg(DISTINCT src.source) FILTER (WHERE src.source IS NOT NULL) AS sources
          FROM v LEFT JOIN src ON src.visit_id = v.id GROUP BY v.id
        )
        SELECT CASE WHEN sources IS NULL THEN 'none'
                    WHEN cardinality(sources) > 1 THEN 'mixed'
                    ELSE sources[1] END AS mode,
               count(*) AS n
        FROM m GROUP BY 1`.execute(this.db),
      sql<{ source: string; n: string; confirmed: string }>`
        SELECT source, count(*) AS n, count(*) FILTER (WHERE confirmed) AS confirmed
        FROM consult_fields WHERE value <> '' AND visit_id IN (${visits})
        GROUP BY 1`.execute(this.db),
      sql<{
        source: string;
        language: string;
        accepted: string;
        edited: string;
        rejected: string;
        pending: string;
      }>`
        SELECT fp.source,
               CASE WHEN fp.source = 'scanned' THEN 'scan' ELSE coalesce((
                 SELECT ds.language FROM dictation_segments ds
                 WHERE ds.dictation_id = fp.batch_id AND ds.language IS NOT NULL
                 GROUP BY ds.language ORDER BY count(*) DESC, ds.language LIMIT 1
               ), 'unknown') END AS language,
               count(*) FILTER (WHERE fp.status = 'accepted') AS accepted,
               count(*) FILTER (WHERE fp.status = 'edited') AS edited,
               count(*) FILTER (WHERE fp.status = 'rejected') AS rejected,
               count(*) FILTER (WHERE fp.status = 'pending') AS pending
        FROM field_proposals fp JOIN visits v ON v.id = fp.visit_id
        WHERE NOT v.is_seed AND v.doctor_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'fp.created_at')}
        GROUP BY 1, 2 ORDER BY 1, 2`.execute(this.db),
      this.confidenceBands(s),
    ]);

    const modeCount = new Map(modes.rows.map((r) => [r.mode, n(r.n)]));
    const consults = [...modeCount.values()].reduce((a, b) => a + b, 0);
    const modeRows = ['typed', 'dictated', 'scanned', 'mixed', 'none'].map((m) => ({
      mode: MODE_LABEL[m]!,
      consults: modeCount.get(m) ?? 0,
      share: share(modeCount.get(m) ?? 0, consults),
    }));
    const fieldRows = ['typed', 'dictated', 'scanned'].map((src) => {
      const r = fields.rows.find((f) => f.source === src);
      return { source: MODE_LABEL[src]!, fields: n(r?.n), confirmed: n(r?.confirmed) };
    });
    let decided = 0;
    let acceptedAll = 0;
    const decisionRows = decisions.rows.map((r) => {
      const d = n(r.accepted) + n(r.edited) + n(r.rejected);
      decided += d;
      acceptedAll += n(r.accepted);
      return {
        source: r.source === 'dictated' ? 'Dictated' : 'Scanned',
        language: languageLabel(r.language),
        accepted: n(r.accepted),
        edited: n(r.edited),
        rejected: n(r.rejected),
        pending: n(r.pending),
        acceptedShare: share(n(r.accepted), d),
      };
    });
    const ocrLines = bands.rows.reduce(
      (a, r) => a + (n(r.lines) && r.engine !== 'chosen' ? n(r.lines) : 0),
      0,
    );

    return {
      tiles: [
        { label: 'Consults', value: consults, kind: 'number' },
        {
          label: 'Used dictation or scan',
          value: share(
            (modeCount.get('dictated') ?? 0) +
              (modeCount.get('scanned') ?? 0) +
              (modeCount.get('mixed') ?? 0),
            consults,
          ),
          kind: 'percent',
          hint: 'Dictate, Scan or Mixed',
        },
        {
          label: 'AI values accepted as is',
          value: share(acceptedAll, decided),
          kind: 'percent',
          hint: 'Of those decided',
        },
        { label: 'OCR lines read', value: ocrLines, kind: 'number' },
      ],
      tables: [
        {
          id: 'modes',
          title: 'Consults by capture mode',
          note: 'From the filled note fields and Rx lines of consults started in the range. Mixed = more than one way.',
          columns: [
            col('mode', 'Mode', 'text'),
            col('consults', 'Consults'),
            col('share', 'Share', 'percent'),
          ],
          rows: modeRows,
        },
        {
          id: 'fields',
          title: 'Filled note fields by source',
          columns: [
            col('source', 'Source', 'text'),
            col('fields', 'Fields'),
            col('confirmed', 'Confirmed by the doctor'),
          ],
          rows: fieldRows,
        },
        {
          id: 'decisions',
          title: 'Dictated and scanned values: doctor decisions by language',
          note: 'Language is the one the speech engine heard most in that dictation.',
          columns: [
            col('source', 'Source', 'text'),
            col('language', 'Language', 'text'),
            col('accepted', 'Accepted'),
            col('edited', 'Edited'),
            col('rejected', 'Rejected'),
            col('pending', 'Not yet decided'),
            col('acceptedShare', 'Accepted as is', 'percent'),
          ],
          rows: decisionRows,
        },
        this.bandsTable(bands.rows),
      ],
      notes: [],
    };
  }

  private confidenceBands(s: Scope) {
    const select = (engine: RawBuilder<unknown>, chosenOnly: boolean) => sql`
      SELECT ${engine} AS engine,
             count(*) FILTER (WHERE (l->>'confidence')::numeric >= 0.9) AS b90,
             count(*) FILTER (WHERE (l->>'confidence')::numeric >= 0.8 AND (l->>'confidence')::numeric < 0.9) AS b80,
             count(*) FILTER (WHERE (l->>'confidence')::numeric >= 0.6 AND (l->>'confidence')::numeric < 0.8) AS b60,
             count(*) FILTER (WHERE (l->>'confidence')::numeric < 0.6) AS low,
             count(*) AS lines
      FROM scan_reads sr
      JOIN attachments a ON a.id = sr.attachment_id
      CROSS JOIN LATERAL jsonb_array_elements(sr.lines) l
      WHERE sr.status = 'ok' AND a.created_by = ANY(${s.ids}::uuid[]) AND ${this.inRange(s, 'sr.created_at')}
        ${chosenOnly ? sql`AND sr.chosen` : sql``}
      GROUP BY 1`;
    return sql<{ engine: string; b90: string; b80: string; b60: string; low: string; lines: string }>`
      ${select(sql`sr.engine`, false)} UNION ALL ${select(sql`'chosen'`, true)}`.execute(this.db);
  }

  private bandsTable(
    rows: { engine: string; b90: string; b80: string; b60: string; low: string; lines: string }[],
  ): AdminTable {
    const order = ['textract', 'vision', 'chosen'];
    return {
      id: 'ocr-confidence',
      title: 'OCR lines by confidence',
      note: 'Every line read from scanned pages. "Shown to the doctor" is the reading the fixed rule picked for each page.',
      columns: [
        col('engine', 'Reading', 'text'),
        col('b90', '0.9 and above'),
        col('b80', '0.8 – 0.9'),
        col('b60', '0.6 – 0.8'),
        col('low', 'Below 0.6'),
        col('lines', 'Lines'),
      ],
      rows: [...rows]
        .sort((a, b) => order.indexOf(a.engine) - order.indexOf(b.engine))
        .map((r) => ({
          engine: r.engine === 'chosen' ? 'Shown to the doctor' : (ENGINE_LABEL[r.engine] ?? r.engine),
          b90: n(r.b90),
          b80: n(r.b80),
          b60: n(r.b60),
          low: n(r.low),
          lines: n(r.lines),
        })),
    };
  }

  // ---------------------------------------------------------------- Labs and prescriptions

  private async labsRx(s: Scope): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    const ids = s.ids;
    const [labs, rx, overrides] = await Promise.all([
      sql<{
        user_id: string;
        reports: string;
        confirmed: string;
        values: string;
        corrected: string;
        abnormal: string;
      }>`
        SELECT coalesce(a.created_by, v.doctor_id) AS user_id,
               count(DISTINCT r.id) AS reports,
               count(DISTINCT r.id) FILTER (WHERE r.confirmed) AS confirmed,
               count(lv.id) AS values,
               count(lv.id) FILTER (WHERE lv.edited) AS corrected,
               count(lv.id) FILTER (WHERE lv.abnormal) AS abnormal
        FROM lab_reports r
        LEFT JOIN attachments a ON a.id = r.attachment_id
        LEFT JOIN visits v ON v.id = r.visit_id
        LEFT JOIN lab_values lv ON lv.lab_report_id = r.id
        WHERE NOT r.is_seed AND ${this.inRange(s, 'r.created_at')}
          AND coalesce(a.created_by, v.doctor_id) = ANY(${ids}::uuid[])
        GROUP BY 1`.execute(this.db),
      sql<{
        user_id: string;
        signed: string;
        with_rx: string;
        lines: string;
        from_list: string;
        free_text: string;
        dictated: string;
        scanned: string;
      }>`
        SELECT v.doctor_id AS user_id,
               count(DISTINCT v.id) AS signed,
               count(DISTINCT v.id) FILTER (WHERE l.id IS NOT NULL) AS with_rx,
               count(l.id) AS lines,
               count(l.id) FILTER (WHERE l.medicine_id IS NOT NULL) AS from_list,
               count(l.id) FILTER (WHERE l.medicine_id IS NULL) AS free_text,
               count(l.id) FILTER (WHERE l.source = 'dictated') AS dictated,
               count(l.id) FILTER (WHERE l.source = 'scanned') AS scanned
        FROM visits v
        LEFT JOIN prescriptions p ON p.visit_id = v.id
        LEFT JOIN rx_lines l ON l.prescription_id = p.id
        WHERE NOT v.is_seed AND v.status = 'signed' AND v.doctor_id = ANY(${ids}::uuid[])
          AND ${this.inRange(s, 'v.signed_at')}
        GROUP BY 1`.execute(this.db),
      sql<{ user_id: string; kind: string; rule: string; n: string }>`
        SELECT overridden_by AS user_id, kind, rule, count(*) AS n
        FROM rx_overrides
        WHERE overridden_by = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'created_at')}
        GROUP BY 1, 2, 3 ORDER BY 4 DESC, 2, 3`.execute(this.db),
    ]);

    const labRows = labs.rows.map((r) => ({
      doctor: this.name(s, r.user_id),
      reports: n(r.reports),
      confirmed: n(r.confirmed),
      values: n(r.values),
      corrected: n(r.corrected),
      correctedShare: share(n(r.corrected), n(r.values)),
      abnormal: n(r.abnormal),
    }));
    const rxRows = rx.rows.map((r) => ({
      doctor: this.name(s, r.user_id),
      signed: n(r.signed),
      withRx: n(r.with_rx),
      lines: n(r.lines),
      fromList: n(r.from_list),
      freeText: n(r.free_text),
      dictated: n(r.dictated),
      scanned: n(r.scanned),
    }));
    const overrideRows = overrides.rows.map((r) => ({
      doctor: this.name(s, r.user_id),
      kind: OVERRIDE_KIND[r.kind] ?? r.kind,
      rule: r.rule,
      count: n(r.n),
    }));
    const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

    return {
      tiles: [
        { label: 'Lab reports read', value: sum(labRows, (r) => r.reports), kind: 'number' },
        { label: 'Lab values corrected', value: sum(labRows, (r) => r.corrected), kind: 'number' },
        { label: 'Prescriptions signed', value: sum(rxRows, (r) => r.withRx), kind: 'number' },
        { label: 'Warnings overridden', value: sum(overrideRows, (r) => r.count), kind: 'number' },
      ],
      tables: [
        {
          id: 'labs',
          title: 'Lab reports',
          note: 'Reports uploaded in the range. Corrected = the doctor changed a value the AI read.',
          columns: [
            col('doctor', 'Doctor', 'text'),
            col('reports', 'Reports'),
            col('confirmed', 'Confirmed'),
            col('values', 'Values read'),
            col('corrected', 'Values corrected'),
            col('correctedShare', 'Corrected', 'percent'),
            col('abnormal', 'Abnormal values'),
          ],
          rows: labRows,
        },
        {
          id: 'rx',
          title: 'Prescriptions',
          note: 'Consults signed in the range. "From the medicine list" includes favourites; the app does not record which lines came from the favourites row.',
          columns: [
            col('doctor', 'Doctor', 'text'),
            col('signed', 'Consults signed'),
            col('withRx', 'With an Rx'),
            col('lines', 'Rx lines'),
            col('fromList', 'From the medicine list'),
            col('freeText', 'Typed by hand'),
            col('dictated', 'Dictated'),
            col('scanned', 'Scanned'),
          ],
          rows: rxRows,
        },
        {
          id: 'overrides',
          title: 'Safety warnings overridden',
          note: 'Allergy, duplicate and pregnancy warnings the doctor kept the medicine through. Warnings never block.',
          columns: [
            col('doctor', 'Doctor', 'text'),
            col('kind', 'Warning', 'text'),
            col('rule', 'Rule', 'text'),
            col('count', 'Times'),
          ],
          rows: overrideRows,
        },
      ],
      notes: [],
    };
  }

  // ---------------------------------------------------------------- Engine comparison

  private async engines(s: Scope): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    const ids = s.ids;
    const [speech, firstWord, ocr, ocrDecisions] = await Promise.all([
      sql<{
        engine: string;
        dictations: string;
        seconds: string;
        done: string;
        empty: string;
        failed: string;
        accepted: string;
        edited: string;
        rejected: string;
      }>`
        SELECT d.engine, count(*) AS dictations, coalesce(sum(d.audio_seconds), 0) AS seconds,
               count(*) FILTER (WHERE d.structure_status = 'done') AS done,
               count(*) FILTER (WHERE d.structure_status = 'empty') AS empty,
               count(*) FILTER (WHERE d.structure_status = 'failed') AS failed,
               coalesce(sum(p.accepted), 0) AS accepted, coalesce(sum(p.edited), 0) AS edited,
               coalesce(sum(p.rejected), 0) AS rejected
        FROM dictations d
        LEFT JOIN LATERAL (
          SELECT count(*) FILTER (WHERE status = 'accepted') AS accepted,
                 count(*) FILTER (WHERE status = 'edited') AS edited,
                 count(*) FILTER (WHERE status = 'rejected') AS rejected
          FROM field_proposals WHERE batch_id = d.id
        ) p ON true
        WHERE d.doctor_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'd.created_at')}
        GROUP BY 1 ORDER BY 1`.execute(this.db),
      sql<{ engine: string; ms: string | null }>`
        SELECT substr(event_type, 5) AS engine, avg((meta->>'firstWordMs')::numeric) AS ms
        FROM usage_events
        WHERE event_type LIKE 'stt.%' AND user_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'at')}
        GROUP BY 1`.execute(this.db),
      sql<{
        engine: string;
        reads: string;
        ok: string;
        failed: string;
        confidence: string | null;
        ms: string | null;
        chosen: string;
      }>`
        SELECT sr.engine, count(*) AS reads,
               count(*) FILTER (WHERE sr.status = 'ok') AS ok,
               count(*) FILTER (WHERE sr.status = 'failed') AS failed,
               avg(sr.mean_confidence) FILTER (WHERE sr.status = 'ok') AS confidence,
               avg(sr.ms) FILTER (WHERE sr.status = 'ok') AS ms,
               count(*) FILTER (WHERE sr.chosen) AS chosen
        FROM scan_reads sr JOIN attachments a ON a.id = sr.attachment_id
        WHERE a.created_by = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'sr.created_at')}
        GROUP BY 1 ORDER BY 1`.execute(this.db),
      sql<{ engine: string; accepted: string; edited: string; rejected: string }>`
        SELECT sr.engine,
               count(*) FILTER (WHERE fp.status = 'accepted') AS accepted,
               count(*) FILTER (WHERE fp.status = 'edited') AS edited,
               count(*) FILTER (WHERE fp.status = 'rejected') AS rejected
        FROM field_proposals fp
        JOIN scan_reads sr ON sr.attachment_id = fp.attachment_id AND sr.chosen
        JOIN visits v ON v.id = fp.visit_id
        WHERE fp.source = 'scanned' AND v.doctor_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'fp.created_at')}
        GROUP BY 1`.execute(this.db),
    ]);

    const fw = new Map(
      firstWord.rows.map((r) => [r.engine, r.ms === null ? null : Math.round(Number(r.ms))]),
    );
    const speechRows = speech.rows.map((r) => {
      const decided = n(r.accepted) + n(r.edited) + n(r.rejected);
      const finished = n(r.done) + n(r.empty) + n(r.failed);
      return {
        engine: ENGINE_LABEL[r.engine] ?? r.engine,
        dictations: n(r.dictations),
        minutes: round1(n(r.seconds) / 60),
        firstWordMs: fw.get(r.engine) ?? null,
        structured: share(n(r.done), finished),
        failed: n(r.failed),
        acceptedShare: share(n(r.accepted), decided),
        edited: n(r.edited),
        rejected: n(r.rejected),
      };
    });
    const decisions = new Map(ocrDecisions.rows.map((r) => [r.engine, r]));
    let reads = 0;
    let visionChosen = 0;
    let chosenAll = 0;
    const ocrRows = ocr.rows.map((r) => {
      const d = decisions.get(r.engine);
      const decided = n(d?.accepted) + n(d?.edited) + n(d?.rejected);
      reads += n(r.reads);
      chosenAll += n(r.chosen);
      if (r.engine === 'vision') visionChosen += n(r.chosen);
      return {
        engine: ENGINE_LABEL[r.engine] ?? r.engine,
        reads: n(r.reads),
        failed: n(r.failed),
        confidence: r.confidence === null ? null : Math.round(Number(r.confidence) * 100) / 100,
        seconds: r.ms === null ? null : round1(Number(r.ms) / 1000),
        chosen: n(r.chosen),
        acceptedShare: share(n(d?.accepted), decided),
      };
    });
    const totalMinutes = speechRows.reduce((a, r) => a + (r.minutes ?? 0), 0);

    return {
      tiles: [
        { label: 'Dictation minutes', value: round1(totalMinutes), kind: 'minutes' },
        {
          label: 'Time to first words',
          value: fw.get('sarvam') ?? null,
          kind: 'number',
          hint: 'Sarvam, milliseconds',
        },
        { label: 'Page reads', value: reads, kind: 'number', hint: 'Textract and Claude vision' },
        {
          label: 'Claude vision picked',
          value: share(visionChosen, chosenAll),
          kind: 'percent',
          hint: 'Of pages shown',
        },
      ],
      tables: [
        {
          id: 'speech',
          title: 'Speech engines',
          note: 'Accuracy here is how often the doctor accepted a dictated value as is.',
          columns: [
            col('engine', 'Engine', 'text'),
            col('dictations', 'Dictations'),
            col('minutes', 'Audio minutes', 'minutes'),
            col('firstWordMs', 'First words (ms)'),
            col('structured', 'Structured OK', 'percent'),
            col('failed', 'Structuring failed'),
            col('acceptedShare', 'Values accepted as is', 'percent'),
            col('edited', 'Values edited'),
            col('rejected', 'Values rejected'),
          ],
          rows: speechRows,
        },
        {
          id: 'ocr',
          title: 'Page reading: Textract and Claude vision',
          note: 'Both read every scanned page; a fixed rule picks the one the doctor sees. Accepted as is counts values from pages where that engine was picked.',
          columns: [
            col('engine', 'Engine', 'text'),
            col('reads', 'Page reads'),
            col('failed', 'Failed'),
            col('confidence', 'Mean confidence'),
            col('seconds', 'Seconds per page', 'seconds'),
            col('chosen', 'Picked'),
            col('acceptedShare', 'Values accepted as is', 'percent'),
          ],
          rows: ocrRows,
        },
      ],
      notes: [
        'Amazon Transcribe as a second speech engine arrives with DIG-58; until then only Sarvam is listed.',
      ],
    };
  }

  // ---------------------------------------------------------------- Cost (DIG-77)

  private async cost(s: Scope): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    const ids = s.ids;
    const [rates, usage, consults] = await Promise.all([
      this.costRates.rates(),
      sql<{
        day: string;
        event_type: string;
        model: string | null;
        from_scan: boolean;
        calls: string;
        units: string;
        input: string | null;
        output: string | null;
        legacy_calls: string;
        legacy_cost: string | null;
      }>`
        SELECT ${this.day('at')} AS day, event_type, meta->>'model' AS model, (meta ? 'scanId') AS from_scan,
               count(*) AS calls, coalesce(sum(units), 0) AS units,
               sum((meta->>'inputTokens')::numeric) AS input, sum((meta->>'outputTokens')::numeric) AS output,
               count(*) FILTER (WHERE unit_type = 'tokens' AND NOT meta ? 'inputTokens') AS legacy_calls,
               sum(cost_inr) FILTER (WHERE unit_type = 'tokens' AND NOT meta ? 'inputTokens') AS legacy_cost
        FROM usage_events
        WHERE (event_type = ANY(${AI_EVENT_TYPES}::text[]) OR event_type LIKE 'stt.%')
          AND user_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'at')}
        GROUP BY 1, 2, 3, 4`.execute(this.db),
      sql<{ day: string; n: string }>`
        SELECT ${this.day('signed_at')} AS day, count(*) AS n FROM visits
        WHERE NOT is_seed AND status = 'signed' AND doctor_id = ANY(${ids}::uuid[])
          AND ${this.inRange(s, 'signed_at')}
        GROUP BY 1`.execute(this.db),
    ]);

    const groups: UsageGroup[] = usage.rows.map((r) => ({
      day: r.day,
      eventType: r.event_type,
      model: r.model,
      fromScan: r.from_scan,
      calls: n(r.calls),
      units: n(r.units),
      inputTokens: n(r.input),
      outputTokens: n(r.output),
      legacyCalls: n(r.legacy_calls),
      legacyCostInr: n(r.legacy_cost),
    }));
    const priced = priceUsage(groups, rates);
    const days = Math.round((Date.parse(s.to) - Date.parse(s.from)) / 86_400_000) + 1;
    // The fixed AWS cost is the clinic's, not one doctor's: left out when a doctor is chosen.
    const fixed = s.doctor ? null : fixedShare(rates.aws_fixed_month, days);
    const consultsByDay = new Map(consults.rows.map((r) => [r.day, n(r.n)]));
    const totalConsults = [...consultsByDay.values()].reduce((a, b) => a + b, 0);
    const perConsult = (rupees: number, count: number): number | null =>
      count ? Math.round((rupees / count) * 100) / 100 : null;
    const total = priced.aiRupees + (fixed ?? 0);
    const dayKeys = [...new Set([...priced.days.map((d) => d.day), ...consultsByDay.keys()])]
      .sort()
      .reverse();
    const aiByDay = new Map(priced.days.map((d) => [d.day, d.rupees]));
    const dailyFixed = fixed === null ? null : fixedShare(rates.aws_fixed_month, 1);

    const notes = [
      `Prices come from the rate table below as it is now, for the whole period. Fixed AWS is ₹${rates.aws_fixed_month.toLocaleString('en-IN')} a month, shared out by day (₹${fixedShare(rates.aws_fixed_month, 1)} a day).`,
      'A consult is a visit signed in the period. The target is under ₹5 of AI per consult.',
      'Monthly check: pick This month, then compare Textract, Claude (Bedrock) and fixed AWS with AWS Cost Explorer for the account (Sarvam bills separately). Benchmarks run from a laptop are not recorded here.',
    ];
    if (s.doctor)
      notes.push('Fixed AWS cost is left out when one doctor is chosen; it belongs to the clinic.');
    if (priced.unpriced.length)
      notes.push(`No rate yet for: ${priced.unpriced.join('; ')}. These count as ₹0.`);
    if (groups.some((g) => g.legacyCalls))
      notes.push(
        'Some page reads from before DIG-77 recorded only a token total; they use the cost stored at the time.',
      );

    return {
      tiles: [
        { label: 'AI spend', value: priced.aiRupees, kind: 'inr', hint: 'Speech, page reading, Claude' },
        {
          label: 'Fixed AWS share',
          value: fixed,
          kind: 'inr',
          hint: s.doctor ? 'All doctors only' : `${days} day${days === 1 ? '' : 's'}`,
        },
        { label: 'Signed consults', value: totalConsults, kind: 'number' },
        {
          label: 'AI per consult',
          value: perConsult(priced.aiRupees, totalConsults),
          kind: 'inr',
          hint: 'Target under ₹5',
        },
        {
          label: 'All-in per consult',
          value: perConsult(total, totalConsults),
          kind: 'inr',
          hint: s.doctor ? 'AI only (one doctor)' : 'AI and fixed AWS',
        },
      ],
      tables: [
        {
          id: 'items',
          title: 'Spend by item',
          note: 'Quantity is audio minutes, pages or tokens (input and output together).',
          columns: [
            col('item', 'Item', 'text'),
            col('engine', 'Engine', 'text'),
            col('calls', 'Calls'),
            col('quantity', 'Quantity'),
            col('unit', 'Unit', 'text'),
            col('rupees', 'Rupees', 'inr'),
            col('share', 'Share', 'percent'),
          ],
          rows: [
            ...priced.items.map((i) => ({ ...i, share: share(i.rupees ?? 0, total) })),
            ...(fixed === null
              ? []
              : [
                  {
                    item: 'Fixed AWS',
                    engine: 'Server, database, storage, network',
                    calls: null,
                    quantity: days,
                    unit: 'days',
                    rupees: fixed,
                    share: share(fixed, total),
                  },
                ]),
          ],
        },
        {
          id: 'days',
          title: 'By day',
          columns: [
            col('day', 'Day', 'day'),
            col('ai', 'AI spend', 'inr'),
            col('fixed', 'Fixed AWS', 'inr'),
            col('consults', 'Signed consults'),
            col('aiPerConsult', 'AI per consult', 'inr'),
          ],
          rows: dayKeys.map((day) => {
            const aiDay = aiByDay.get(day) ?? 0;
            const c = consultsByDay.get(day) ?? 0;
            return { day, ai: aiDay, fixed: dailyFixed, consults: c, aiPerConsult: perConsult(aiDay, c) };
          }),
        },
      ],
      notes,
    };
  }

  // ---------------------------------------------------------------- Feedback (DIG-78)

  private async feedback(s: Scope): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    const rows = (
      await sql<{
        created_at: Date;
        user_id: string;
        screen: string;
        app_version: string;
        note: string | null;
        voice_status: string;
        voice_seconds: string | null;
        transcript: string | null;
      }>`
        SELECT created_at, user_id, screen, app_version, note, voice_status, voice_seconds, transcript
        FROM app_feedback
        WHERE user_id = ANY(${s.ids}::uuid[]) AND ${this.inRange(s, 'created_at')}
        ORDER BY created_at DESC LIMIT ${AUDIT_LIMIT}`.execute(this.db)
    ).rows;
    const consult = (
      await sql<{
        updated_at: Date;
        day: string;
        doctor_id: string;
        visit_id: string;
        outcome: string;
        areas: string[];
        note: string | null;
        voice_status: string;
        transcript: string | null;
      }>`
        SELECT updated_at, ${this.day('updated_at')} AS day, doctor_id, visit_id, outcome, areas, note,
               voice_status, transcript
        FROM consult_feedback
        WHERE doctor_id = ANY(${s.ids}::uuid[]) AND ${this.inRange(s, 'updated_at')}
        ORDER BY updated_at DESC`.execute(this.db)
    ).rows;
    // DIG-107: the doctors' own tap-to-add lists as they are now (not limited to the dates).
    const lists = await this.db
      .selectFrom('doctor_pick_lists')
      .select(['user_id', 'list_id', 'hidden', 'added', 'updated_at'])
      .where('user_id', 'in', s.ids.length ? s.ids : ['00000000-0000-0000-0000-000000000000'])
      .orderBy('user_id')
      .orderBy('list_id')
      .execute();
    const VOICE: Record<string, string | null> = {
      none: null,
      empty: '(nothing heard)',
      failed: '(could not be turned into text)',
    };
    const voiced = rows.filter((r) => r.voice_status !== 'none').length;
    const worked = consult.filter((c) => c.outcome === 'worked').length;
    const byDay = new Map<string, Record<string, AdminCell>>();
    for (const c of consult) {
      const key = `${c.day}|${c.doctor_id}`;
      const r =
        byDay.get(key) ??
        ({
          day: c.day,
          doctor: this.name(s, c.doctor_id),
          worked: 0,
          notWorked: 0,
          ...Object.fromEntries(CONSULT_FEEDBACK_AREAS.map((a) => [a, 0])),
        } as Record<string, AdminCell>);
      if (c.outcome === 'worked') r.worked = Number(r.worked) + 1;
      else r.notWorked = Number(r.notWorked) + 1;
      for (const a of c.areas) if (a in r) r[a] = Number(r[a]) + 1;
      byDay.set(key, r);
    }
    const doctors = new Set(rows.map((r) => r.user_id)).size;
    return {
      tiles: [
        { label: 'Consults rated', value: consult.length, kind: 'number', hint: 'After Sign & save' },
        { label: 'Everything worked', value: share(worked, consult.length), kind: 'percent' },
        { label: "Didn't work", value: consult.length - worked, kind: 'number' },
        { label: 'Feedback button', value: rows.length, kind: 'number', hint: 'Any screen' },
        { label: 'With a voice note', value: voiced, kind: 'number', hint: 'Feedback button' },
        { label: 'Doctors', value: doctors, kind: 'number', hint: 'Feedback button' },
      ],
      tables: [
        {
          id: 'consults',
          title: 'After each consult: by day and doctor',
          note: 'Optional question after Sign & save. The area columns count "didn\'t work" answers.',
          columns: [
            col('day', 'Day', 'day'),
            col('doctor', 'Doctor', 'text'),
            col('worked', 'Everything worked'),
            col('notWorked', "Didn't work"),
            ...CONSULT_FEEDBACK_AREAS.map((a) => col(a, CONSULT_FEEDBACK_AREA_LABEL[a])),
          ],
          rows: [...byDay.values()],
        },
        {
          id: 'consult-issues',
          title: "What didn't work, newest first",
          columns: [
            col('at', 'When', 'datetime'),
            col('doctor', 'Doctor', 'text'),
            col('visitId', 'Visit id', 'text'),
            col('areas', 'Areas', 'text'),
            col('note', 'Typed note', 'text'),
            col('voice', 'Voice note', 'text'),
          ],
          rows: consult
            .filter((c) => c.outcome === 'not_worked')
            .map((c) => ({
              at: new Date(c.updated_at).toISOString(),
              doctor: this.name(s, c.doctor_id),
              visitId: c.visit_id,
              areas: c.areas
                .map((a) => CONSULT_FEEDBACK_AREA_LABEL[a as keyof typeof CONSULT_FEEDBACK_AREA_LABEL] ?? a)
                .join(', '),
              note: c.note,
              voice: c.transcript ?? VOICE[c.voice_status] ?? null,
            })),
        },
        {
          id: 'pick-lists',
          title: "Doctors' own tap-to-add lists",
          note: 'Options each doctor removed from or added to the built-in lists in the consult, as they are now. Use it to change the lists for everyone. Reordering alone is not shown.',
          columns: [
            col('doctor', 'Doctor', 'text'),
            col('list', 'List', 'text'),
            col('added', 'Added', 'text'),
            col('removed', 'Removed', 'text'),
            col('changed', 'Last changed', 'datetime'),
          ],
          rows: lists
            .filter((l) => l.hidden.length || l.added.length)
            .map((l) => ({
              doctor: this.name(s, l.user_id),
              list: PICK_LIST_LABEL[l.list_id as PickListId] ?? l.list_id,
              added: l.added.join('; ') || null,
              removed: l.hidden.join('; ') || null,
              changed: new Date(l.updated_at).toISOString(),
            })),
        },
        {
          id: 'feedback',
          title: 'Feedback button, newest first',
          note: 'From the Feedback button in the app. Voice notes are shown as text; the audio is not kept.',
          columns: [
            col('at', 'When', 'datetime'),
            col('doctor', 'Doctor', 'text'),
            col('screen', 'Screen', 'text'),
            col('note', 'Typed note', 'text'),
            col('voice', 'Voice note', 'text'),
            col('seconds', 'Voice seconds', 'seconds'),
            col('version', 'App version', 'text'),
          ],
          rows: rows.map((r) => ({
            at: new Date(r.created_at).toISOString(),
            doctor: this.name(s, r.user_id),
            screen: r.screen,
            note: r.note,
            voice: r.transcript ?? VOICE[r.voice_status] ?? null,
            seconds: r.voice_seconds === null ? null : Number(r.voice_seconds),
            version: r.app_version,
          })),
        },
      ],
      notes: [
        ...(rows.length === AUDIT_LIMIT
          ? [`Showing the newest ${AUDIT_LIMIT}; narrow the dates for older ones.`]
          : []),
      ],
    };
  }

  // ---------------------------------------------------------------- Errors

  private async errors(s: Scope): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    const ids = s.ids;
    const [app, server, sessions, crashes, apiErrors] = await Promise.all([
      sql<{ day: string; user_id: string; code: string | null; screen: string | null; n: string }>`
        SELECT ${this.day('at')} AS day, user_id, meta->>'code' AS code, meta->>'screen' AS screen, count(*) AS n
        FROM usage_events
        WHERE event_type = 'app.error' AND user_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'at')}
        GROUP BY 1, 2, 3, 4 ORDER BY 1 DESC, 5 DESC`.execute(this.db),
      sql<{ area: string; code: string; n: string }>`
        SELECT 'Upload (' || kind || ')' AS area, coalesce(error_code, 'unknown') AS code, count(*) AS n
        FROM attachments
        WHERE status = 'failed' AND created_by = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'created_at')}
        GROUP BY 1, 2
        UNION ALL
        SELECT 'Page read (' || sr.engine || ')', coalesce(sr.error_code, 'unknown'), count(*)
        FROM scan_reads sr JOIN attachments a ON a.id = sr.attachment_id
        WHERE sr.status = 'failed' AND a.created_by = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'sr.created_at')}
        GROUP BY 1, 2
        UNION ALL
        SELECT 'Dictation structuring', 'failed', count(*)
        FROM dictations
        WHERE structure_status = 'failed' AND doctor_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'created_at')}
        HAVING count(*) > 0
        UNION ALL
        SELECT 'Scan structuring', 'failed', count(*)
        FROM attachments
        WHERE structure_status = 'failed' AND created_by = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'created_at')}
        HAVING count(*) > 0
        UNION ALL
        SELECT 'Server error (' || coalesce(http_method, '?') || ')', status_code::text, count(*)
        FROM audit_log
        WHERE status_code >= 500 AND user_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'at')}
        GROUP BY 1, 2
        ORDER BY 3 DESC, 1, 2`.execute(this.db),
      // DIG-45: sessions, and crash reports from the phones.
      sql<{ n: string }>`
        SELECT count(*) AS n FROM usage_events
        WHERE event_type = 'app.session' AND user_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'at')}`.execute(
        this.db,
      ),
      sql<{
        at: Date;
        user_id: string | null;
        kind: string;
        session_id: string | null;
        screen: string;
        app_version: string | null;
        name: string;
        message: string;
        frames: string[];
        freeze_ms: number | null;
      }>`
        SELECT at, user_id, kind, session_id, screen, app_version, name, message, frames, freeze_ms
        FROM crash_reports
        WHERE source = 'app' AND user_id = ANY(${ids}::uuid[]) AND ${this.inRange(s, 'at')}
        ORDER BY at DESC LIMIT ${AUDIT_LIMIT}`.execute(this.db),
      sql<{ route: string; name: string; status: number | null; n: string; last: Date }>`
        SELECT screen AS route, name, max(status_code) AS status, count(*) AS n, max(at) AS last
        FROM crash_reports
        WHERE source = 'api' AND ${this.inRange(s, 'at')}
          AND (user_id = ANY(${ids}::uuid[]) OR (${s.doctor === null} AND user_id IS NULL))
        GROUP BY 1, 2 ORDER BY 4 DESC, 1`.execute(this.db),
    ]);
    const appRows = app.rows.map((r) => ({
      day: r.day,
      doctor: this.name(s, r.user_id),
      code: r.code ?? 'unknown',
      screen: r.screen,
      count: n(r.n),
    }));
    const serverRows = server.rows.map((r) => ({ area: r.area, code: r.code, count: n(r.n) }));
    const total = (rows: { count: number }[]) => rows.reduce((a, r) => a + r.count, 0);
    const sessionCount = n(sessions.rows[0]?.n);
    const crashed = new Set(
      crashes.rows.filter((c) => c.kind === 'crash').map((c) => c.session_id ?? c.at.toString()),
    );
    const count = (kind: string) => crashes.rows.filter((c) => c.kind === kind).length;
    return {
      tiles: [
        {
          label: 'Crash-free sessions',
          value: sessionCount ? Math.max(0, Math.round((1 - crashed.size / sessionCount) * 1000) / 10) : null,
          kind: 'percent',
          hint: `${sessionCount} app session${sessionCount === 1 ? '' : 's'}`,
        },
        { label: 'Crashes', value: count('crash'), kind: 'number', hint: 'The app had to stop' },
        { label: 'Freezes', value: count('freeze'), kind: 'number', hint: 'No response for 5 s or more' },
        {
          label: 'App errors',
          value: total(appRows) + count('error'),
          kind: 'number',
          hint: 'Reported by the phones',
        },
        { label: 'Server-side failures', value: total(serverRows), kind: 'number' },
      ],
      tables: [
        {
          id: 'crashes',
          title: 'Crashes, unhandled errors and freezes, newest first',
          note: 'From the phones (DIG-45). Messages are scrubbed: quoted text and long numbers are taken out, so no patient data. Native crashes are in Play Console, Android vitals.',
          columns: [
            col('at', 'When', 'datetime'),
            col('doctor', 'Doctor', 'text'),
            col('kind', 'What', 'text'),
            col('screen', 'Screen', 'text'),
            col('name', 'Error', 'text'),
            col('message', 'Message', 'text'),
            col('where', 'Where in the code', 'text'),
            col('seconds', 'Freeze (s)', 'seconds'),
            col('version', 'App version', 'text'),
          ],
          rows: crashes.rows.map((c) => ({
            at: new Date(c.at).toISOString(),
            doctor: this.name(s, c.user_id),
            kind: c.kind === 'crash' ? 'Crash' : c.kind === 'freeze' ? 'Freeze' : 'Error',
            screen: c.screen,
            name: c.kind === 'freeze' ? null : c.name,
            message: c.message || null,
            where: c.frames.slice(0, 2).join(' ← ') || null,
            seconds: c.freeze_ms === null ? null : round1(c.freeze_ms / 1000),
            version: c.app_version,
          })),
        },
        {
          id: 'api-errors',
          title: 'Server errors (unhandled)',
          note: 'Errors the server did not expect, by route; the route pattern and the error name only.',
          columns: [
            col('route', 'Route', 'text'),
            col('name', 'Error', 'text'),
            col('status', 'Answer', 'number'),
            col('count', 'Times'),
            col('last', 'Last', 'datetime'),
          ],
          rows: apiErrors.rows.map((r) => ({
            route: r.route,
            name: r.name,
            status: r.status,
            count: n(r.n),
            last: new Date(r.last).toISOString(),
          })),
        },
        {
          id: 'app-errors',
          title: 'App errors',
          note: 'Short codes only; the app never sends error messages or patient data.',
          columns: [
            col('day', 'Day', 'day'),
            col('doctor', 'Doctor', 'text'),
            col('code', 'Code', 'text'),
            col('screen', 'Screen', 'text'),
            col('count', 'Times'),
          ],
          rows: appRows,
        },
        {
          id: 'server-failures',
          title: 'Server-side failures',
          note: 'Uploads and page reads that failed, structuring that failed, and 5xx answers to saves.',
          columns: [col('area', 'Where', 'text'), col('code', 'Code', 'text'), col('count', 'Times')],
          rows: serverRows,
        },
      ],
      notes: [],
    };
  }

  // ---------------------------------------------------------------- Audit log

  private async audit(
    s: Scope,
    token: string | null,
  ): Promise<Pick<AdminViewData, 'tiles' | 'tables' | 'notes'>> {
    const notes: string[] = [];
    let patientId: string | null = null;
    if (token) {
      const p = await this.db
        .selectFrom('patients')
        .select('id')
        .where('token', '=', token)
        .executeTakeFirst();
      if (!p) {
        return {
          tiles: [],
          tables: [this.auditTable([])],
          notes: [`No patient has the token ${token}.`],
        };
      }
      patientId = p.id;
    }
    const userId = s.doctor ? s.ids[0]! : null;
    const rows = await sql<{
      at: Date;
      username: string | null;
      action: string;
      entity_type: string | null;
      entity_id: string | null;
      http_method: string | null;
      path: string | null;
      status_code: number | null;
    }>`
      SELECT al.at, al.username, al.action, al.entity_type, al.entity_id, al.http_method, al.path, al.status_code
      FROM audit_log al
      WHERE ${this.inRange(s, 'al.at')}
        ${userId ? sql`AND al.user_id = ${userId}` : sql``}
        ${
          patientId
            ? sql`AND (al.entity_id IN (
                     SELECT ${patientId}::text
                     UNION SELECT id::text FROM visits WHERE patient_id = ${patientId}
                     UNION SELECT id::text FROM attachments WHERE patient_id = ${patientId}
                     UNION SELECT id::text FROM lab_reports WHERE patient_id = ${patientId})
                   OR al.path LIKE '%' || ${patientId}::text || '%')`
            : sql``
        }
      ORDER BY al.at DESC
      LIMIT ${AUDIT_LIMIT + 1}`.execute(this.db);
    const list = rows.rows.slice(0, AUDIT_LIMIT);
    if (rows.rows.length > AUDIT_LIMIT)
      notes.push(`Showing the newest ${AUDIT_LIMIT} entries; narrow the range to see older ones.`);
    if (!s.doctor) notes.push('All users, the admin included. Pick a doctor to see only their entries.');
    return {
      tiles: [
        { label: 'Entries', value: list.length, kind: 'number' },
        {
          label: 'Refused or failed',
          value: list.filter((r) => (r.status_code ?? 0) >= 400).length,
          kind: 'number',
          hint: 'Status 400 and above',
        },
        { label: 'Users', value: new Set(list.map((r) => r.username)).size, kind: 'number' },
      ],
      tables: [
        this.auditTable(
          list.map((r) => ({
            at: new Date(r.at).toISOString(),
            user: r.username,
            action: r.action,
            entityType: r.entity_type,
            entityId: r.entity_id,
            method: r.http_method,
            path: r.path,
            status: r.status_code,
          })),
        ),
      ],
      notes,
    };
  }

  private auditTable(rows: Record<string, AdminCell>[]): AdminTable {
    return {
      id: 'audit',
      title: 'Audit log',
      note: 'Every save, newest first. Ids only; request bodies are never stored.',
      columns: [
        col('at', 'Time', 'datetime'),
        col('user', 'User', 'text'),
        col('action', 'Action', 'text'),
        col('entityType', 'Entity', 'text'),
        col('entityId', 'Entity id', 'text'),
        col('method', 'Method', 'text'),
        col('path', 'Path', 'text'),
        col('status', 'Status'),
      ],
      rows,
    };
  }
}
