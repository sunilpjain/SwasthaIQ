import { Inject, Injectable } from '@nestjs/common';
import { dictationText } from '@swasthyaiq/shared';
import { DB, type Db } from '../db/database';
import type { Job } from '../jobs/job-queue';
import { logger } from '../logging/logger';
import { MEDICINES } from '../medicines/catalogue';
import { tokenCostInr } from '../usage/ai-cost';
import { UsageService } from '../usage/usage.service';
import { ProposalsService } from '../visits/proposals.service';
import { NOTE_STRUCTURER, type NoteStructurer } from './note-structurer';
import { proposalsFromStructure } from './structure-map';

type StructureJob = Extract<Job, { type: 'structure-dictation' }>;

/**
 * DIG-59: after Stop, the dictation's transcript is split by the LLM into proposals (note fields,
 * diagnoses, tests, Rx lines, follow-up) that the doctor reviews in the proposals screen. Nothing
 * reaches the note until the doctor accepts it. Any failure leaves the transcript for the doctor
 * ("failed"); it is not retried, so the phone never waits on a job that will not finish.
 * Logs and usage carry ids, counts, tokens and timings only.
 */
@Injectable()
export class DictationStructuringService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(NOTE_STRUCTURER) private readonly structurer: NoteStructurer,
    private readonly proposals: ProposalsService,
    private readonly usage: UsageService,
  ) {}

  async handle(job: StructureJob, now = new Date()): Promise<void> {
    const d = await this.db
      .selectFrom('dictations as d')
      .innerJoin('visits as v', 'v.id', 'd.visit_id')
      .innerJoin('users as u', 'u.id', 'd.doctor_id')
      .select([
        'd.id',
        'd.visit_id',
        'd.doctor_id',
        'd.structure_status',
        'v.status as visit_status',
        'u.specialty',
      ])
      .where('d.id', '=', job.dictationId)
      .executeTakeFirst();
    // Gone (test visits cleared) or already handled (a repeated job).
    if (!d || d.structure_status !== 'pending') return;

    const set = (status: 'done' | 'empty' | 'failed') =>
      this.db.updateTable('dictations').set({ structure_status: status }).where('id', '=', d.id).execute();

    if (d.visit_status === 'signed' || !d.specialty) {
      await set('failed');
      return;
    }
    const segments = await this.db
      .selectFrom('dictation_segments')
      .select(['seq', 'text', 'language'])
      .where('dictation_id', '=', d.id)
      .orderBy('seq')
      .execute();
    const transcript = dictationText(segments).trim();
    if (!transcript) {
      await set('empty');
      return;
    }

    try {
      const out = await this.structurer.structure(transcript, d.specialty);
      const items = proposalsFromStructure(out.note, d.specialty, MEDICINES, now);
      const flagged = items.filter((i) => i.confidence < 0.85).length;
      if (items.length) {
        await this.proposals.add(d.visit_id, { source: 'dictated', items }, d.id);
      }
      await set(items.length ? 'done' : 'empty');
      logger.info(
        {
          dictationId: d.id,
          visitId: d.visit_id,
          proposals: items.length,
          flagged,
          inputTokens: out.inputTokens,
          outputTokens: out.outputTokens,
          ms: out.ms,
        },
        'dictation structured',
      );
      await this.usage.record(
        d.doctor_id,
        'llm.structure',
        {
          dictationId: d.id,
          visitId: d.visit_id,
          model: out.model,
          inputTokens: out.inputTokens,
          outputTokens: out.outputTokens,
          proposals: items.length,
          flagged,
          ms: out.ms,
        },
        {
          units: out.inputTokens + out.outputTokens,
          unitType: 'tokens',
          costInr: tokenCostInr(out.model, out.inputTokens, out.outputTokens),
        },
      );
    } catch (err) {
      // The message names a reason code or an SDK error, never transcript text.
      logger.warn(
        { dictationId: d.id, err: (err as Error).message.slice(0, 200) },
        'dictation not structured',
      );
      await set('failed');
    }
  }
}
