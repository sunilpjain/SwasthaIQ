import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  addLines,
  PROPOSAL_KINDS,
  proposalKey,
  replacesCurrent,
  type Diagnosis,
  type FieldProposal,
  type InvestigationOrder,
  type ProposalKind,
  type ProposalPayload,
  type RxLineInput,
  type VisitDraftInput,
  type ProposalBatchInput,
  type ProposalDecision,
  type ProposalDecisionsInput,
  type VisitDetail,
} from '@swasthyaiq/shared';
import { sql } from 'kysely';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { assertUuid, isUuid } from '../patients/patient-row';
import { UsageService } from '../usage/usage.service';
import { LIMITS } from './visit-input';
import { VisitsService } from './visits.service';

/**
 * DIG-55: values proposed by dictation (DIG-59) or scanning (DIG-64) wait in field_proposals
 * until the doctor decides. Accept / Edit writes the value into the note, confirmed, with the
 * proposal's source; Reject leaves the note alone. Every decision is recorded for the metrics
 * (field key, source and confidence only, never the text).
 */

const NAME = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_ITEMS = 100;
const MAX_ALTERNATIVES = 5;

const bad = (message: string) => new BadRequestException({ code: 'invalid_input', message });
const visitSigned = () =>
  new ConflictException({
    code: 'visit_signed',
    message: 'Visit is signed; proposals can only go to a draft',
  });
const notYourVisit = () =>
  new ForbiddenException({
    code: 'not_your_visit',
    message: 'Only the visit’s doctor can review its proposals',
  });

/** Checks the body of POST /visits/:id/proposals/decisions. */
export function parseDecisions(body: unknown): ProposalDecisionsInput {
  const o = (body ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.decisions) || !o.decisions.length) throw bad('decisions must be a non-empty list');
  if (o.decisions.length > MAX_ITEMS) throw bad(`at most ${MAX_ITEMS} decisions`);
  const seen = new Set<string>();
  const decisions = o.decisions.map((d: unknown, i): ProposalDecision => {
    const x = (d ?? {}) as Record<string, unknown>;
    if (typeof x.id !== 'string' || !isUuid(x.id)) throw bad(`decisions[${i}].id must be a UUID`);
    if (seen.has(x.id)) throw bad('a proposal is decided twice');
    seen.add(x.id);
    if (x.action !== 'accept' && x.action !== 'edit' && x.action !== 'reject') {
      throw bad(`decisions[${i}].action must be accept, edit or reject`);
    }
    if (x.value !== undefined && typeof x.value !== 'string') throw bad(`decisions[${i}].value must be text`);
    const value = typeof x.value === 'string' ? x.value.trim() : undefined;
    if (x.action === 'edit' && !value) throw bad(`decisions[${i}].value is required to edit`);
    if (value && value.length > LIMITS.valueChars) throw bad(`decisions[${i}].value is too long`);
    return { id: x.id, action: x.action, ...(value !== undefined ? { value } : {}) };
  });
  return { decisions };
}

@Injectable()
export class ProposalsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly visits: VisitsService,
    private readonly usage: UsageService,
  ) {}

  /**
   * For producers: stores one batch of proposed values for a draft visit. Returns the batch id.
   * A producer that passes its own batch id (DIG-59: the dictation id) gets each batch stored once.
   */
  async add(visitId: string, batch: ProposalBatchInput, batchId: string = randomUUID()): Promise<string> {
    assertUuid(visitId, 'Visit');
    if (!batch.items.length || batch.items.length > MAX_ITEMS) throw bad(`1 to ${MAX_ITEMS} proposals`);
    for (const it of batch.items) {
      if (!NAME.test(it.section) || !NAME.test(it.key)) throw bad('section and key must be field names');
      if (!it.value.trim() || it.value.length > LIMITS.valueChars)
        throw bad('value must be 1 to 10,000 characters');
      if (!(it.confidence >= 0 && it.confidence <= 1)) throw bad('confidence must be 0 to 1');
      if ((it.alternatives ?? []).length > MAX_ALTERNATIVES)
        throw bad(`at most ${MAX_ALTERNATIVES} alternatives`);
      if (it.payload && !PROPOSAL_KINDS.includes(it.payload.kind)) throw bad('unknown proposal kind');
      if (it.payload && it.alternatives?.length) throw bad('list proposals take no alternatives');
    }
    const v = await this.db
      .selectFrom('visits')
      .select('status')
      .where('id', '=', visitId)
      .executeTakeFirst();
    if (!v) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
    if (v.status === 'signed') throw visitSigned();
    const stored = await this.db
      .selectFrom('field_proposals')
      .select('id')
      .where('visit_id', '=', visitId)
      .where('batch_id', '=', batchId)
      .executeTakeFirst();
    if (stored) return batchId;
    await this.db
      .insertInto('field_proposals')
      .values(
        batch.items.map((it, i) => ({
          visit_id: visitId,
          batch_id: batchId,
          position: i + 1,
          source: batch.source,
          attachment_id: batch.attachmentId ?? null,
          section: it.section,
          key: it.key,
          value: it.value.trim(),
          confidence: Math.round(it.confidence * 1000) / 1000,
          alternatives: (it.alternatives ?? []).map((a) => a.trim()).filter(Boolean),
          kind: it.payload?.kind ?? 'field',
          payload: it.payload ? JSON.stringify(it.payload) : null,
        })),
      )
      .execute();
    return batchId;
  }

  /** The visit's proposals still waiting for the doctor, oldest first, with the note's current values. */
  async pending(user: AuthUser, visitId: string): Promise<FieldProposal[]> {
    assertUuid(visitId, 'Visit');
    const v = await this.db
      .selectFrom('visits')
      .select('doctor_id')
      .where('id', '=', visitId)
      .executeTakeFirst();
    // A visit not saved yet has no proposals.
    if (!v) return [];
    if (v.doctor_id !== user.id) throw notYourVisit();
    return this.list(visitId);
  }

  /** Applies the doctor's decisions in one transaction. Already decided proposals are skipped (a retry). */
  async decide(
    user: AuthUser,
    visitId: string,
    input: ProposalDecisionsInput,
  ): Promise<{ proposals: FieldProposal[]; visit: VisitDetail }> {
    assertUuid(visitId, 'Visit');
    const decided: {
      d: ProposalDecision;
      field: string;
      source: string;
      confidence: number;
      alternative: boolean;
      replaced: boolean;
    }[] = [];
    await this.db.transaction().execute(async (trx) => {
      const v = await trx
        .selectFrom('visits')
        .select(['doctor_id', 'status'])
        .where('id', '=', visitId)
        .forUpdate()
        .executeTakeFirst();
      if (!v) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
      if (v.doctor_id !== user.id) throw notYourVisit();
      if (v.status === 'signed') throw visitSigned();

      const ids = input.decisions.map((d) => d.id);
      const rows = await trx
        .selectFrom('field_proposals')
        .selectAll()
        .where('visit_id', '=', visitId)
        .where('id', 'in', ids)
        .execute();
      const byId = new Map(rows.map((r) => [r.id, r]));
      const unknown = ids.filter((id) => !byId.has(id));
      if (unknown.length) throw new NotFoundException({ code: 'not_found', message: 'Proposal not found' });

      const now = new Date();
      const added: ProposalPayload[] = [];
      for (const d of input.decisions) {
        const p = byId.get(d.id);
        if (!p || p.status !== 'pending') continue;
        if (p.kind !== 'field') {
          // DIG-59: a list proposal is accepted as proposed (change it on the note afterwards) or rejected.
          if (
            d.action === 'edit' ||
            (d.action === 'accept' && d.value !== undefined && d.value !== p.value)
          ) {
            throw new BadRequestException({
              code: 'invalid_value',
              message: 'Medicines, tests, diagnoses and follow-up are accepted as proposed or rejected',
            });
          }
          if (d.action === 'accept') added.push(p.payload as ProposalPayload);
          await trx
            .updateTable('field_proposals')
            .set({
              status: d.action === 'accept' ? 'accepted' : 'rejected',
              decided_by: user.id,
              decided_at: now,
            })
            .where('id', '=', p.id)
            .execute();
          decided.push({
            d,
            field: proposalKey(p),
            source: p.source,
            confidence: Number(p.confidence),
            alternative: false,
            replaced: false,
          });
          continue;
        }
        let value: string | null = null;
        if (d.action === 'accept') {
          value = d.value ?? p.value;
          if (value !== p.value && !p.alternatives.includes(value)) {
            throw new BadRequestException({
              code: 'invalid_value',
              message: 'Accept takes the proposed value or one of its alternatives; use edit for other text',
            });
          }
        } else if (d.action === 'edit') {
          value = d.value ?? '';
        }
        const current = await trx
          .selectFrom('consult_fields')
          .select('value')
          .where('visit_id', '=', visitId)
          .where('section', '=', p.section)
          .where('key', '=', p.key)
          .executeTakeFirst();
        if (value !== null) {
          await trx
            .insertInto('consult_fields')
            .values({
              visit_id: visitId,
              section: p.section,
              key: p.key,
              value,
              source: p.source,
              confirmed: true,
              confidence: p.confidence,
              original_language: null,
              original_transcript: null,
              client_updated_at: now,
            })
            .onConflict((oc) =>
              oc.columns(['visit_id', 'section', 'key']).doUpdateSet({
                value: (eb) => eb.ref('excluded.value'),
                source: (eb) => eb.ref('excluded.source'),
                confirmed: true,
                confidence: (eb) => eb.ref('excluded.confidence'),
                client_updated_at: (eb) => eb.ref('excluded.client_updated_at'),
                updated_at: sql<Date>`now()`,
              }),
            )
            .execute();
        }
        await trx
          .updateTable('field_proposals')
          .set({
            status: d.action === 'accept' ? 'accepted' : d.action === 'edit' ? 'edited' : 'rejected',
            decided_by: user.id,
            decided_at: now,
          })
          .where('id', '=', p.id)
          .execute();
        decided.push({
          d,
          field: proposalKey(p),
          source: p.source,
          confidence: Number(p.confidence),
          alternative: d.action === 'accept' && value !== p.value,
          replaced: replacesCurrent({ current: current?.value ?? null, value: p.value }),
        });
      }
      if (added.length) {
        await this.visits.writeLists(trx, visitId, await this.withAdded(visitId, added, now), now);
      }
    });

    // Validation metrics: one event per decision; keys and numbers only, never the text.
    for (const x of decided) {
      await this.usage.record(
        user.id,
        `field.${x.d.action === 'accept' ? 'accepted' : x.d.action === 'edit' ? 'edited' : 'rejected'}`,
        {
          visitId,
          proposalId: x.d.id,
          field: x.field,
          source: x.source,
          confidence: x.confidence,
          alternative: x.alternative,
          replaced: x.replaced,
        },
      );
    }
    return { proposals: await this.list(visitId), visit: await this.visits.detail(visitId) };
  }

  /** Pending proposals on a visit (for the sign check). */
  async pendingCount(visitId: string): Promise<number> {
    const r = await this.db
      .selectFrom('field_proposals')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('visit_id', '=', visitId)
      .where('status', '=', 'pending')
      .executeTakeFirstOrThrow();
    return Number(r.n);
  }

  /**
   * The visit's lists with the accepted proposals added, as a draft save stamped now (so they win
   * over older edits). Duplicates are skipped: a test or diagnosis already there, or a medicine
   * already on the Rx (same name and form).
   */
  private async withAdded(visitId: string, added: ProposalPayload[], now: Date): Promise<VisitDraftInput> {
    const cur = await this.visits.detail(visitId);
    const at = now.toISOString();
    const input: VisitDraftInput = { patientId: cur.patientId };
    const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

    const dx = added.flatMap((a) => (a.kind === 'diagnosis' ? [a.diagnosis] : []));
    if (dx.length) {
      const list: Diagnosis[] = cur.diagnoses.map((d) => ({
        kind: d.kind,
        icd10Code: d.icd10Code,
        label: d.label,
        role: d.role,
        certainty: d.certainty,
        eye: d.eye,
        diagnosedOn: d.diagnosedOn,
      }));
      for (const d of dx) {
        const dup = list.some((x) => (d.icd10Code && x.icd10Code === d.icd10Code) || same(x.label, d.label));
        if (!dup) list.push({ ...d, role: list.length ? 'comorbidity' : 'primary' });
      }
      input.diagnoses = list;
      input.diagnosesClientUpdatedAt = at;
    }

    const tests = added.flatMap((a) => (a.kind === 'investigation' ? [a.order] : []));
    if (tests.length) {
      const list: InvestigationOrder[] = [...cur.investigations];
      for (const t of tests) if (!list.some((x) => same(x.testName, t.testName))) list.push(t);
      input.investigations = list;
      input.investigationsClientUpdatedAt = at;
    }

    const rx = added.flatMap((a): RxLineInput[] =>
      a.kind === 'rx_line' ? [{ ...a.line, id: randomUUID() }] : [],
    );
    if (rx.length) {
      const current: RxLineInput[] = cur.rxLines.map(({ medicineBrand: _brand, ...l }) => l);
      input.rxLines = addLines(current, rx);
      input.rxClientUpdatedAt = at;
    }

    const follow = added.findLast((a) => a.kind === 'follow_up');
    if (follow?.kind === 'follow_up') input.followUp = follow.date;
    return input;
  }

  private async list(visitId: string): Promise<FieldProposal[]> {
    const [rows, fields] = await Promise.all([
      this.db
        .selectFrom('field_proposals')
        .selectAll()
        .where('visit_id', '=', visitId)
        .where('status', '=', 'pending')
        .orderBy('created_at')
        .orderBy('batch_id')
        .orderBy('position')
        .execute(),
      this.db
        .selectFrom('consult_fields')
        .select(['section', 'key', 'value'])
        .where('visit_id', '=', visitId)
        .execute(),
    ]);
    const current = new Map(fields.map((f) => [`${f.section}.${f.key}`, f.value]));
    return rows.map((r) => ({
      id: r.id,
      visitId: r.visit_id,
      batchId: r.batch_id,
      source: r.source,
      attachmentId: r.attachment_id,
      kind: r.kind as ProposalKind,
      payload: (r.payload ?? null) as ProposalPayload | null,
      section: r.section,
      key: r.key,
      value: r.value,
      confidence: Number(r.confidence),
      alternatives: r.alternatives,
      current: current.get(`${r.section}.${r.key}`) ?? null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }
}
