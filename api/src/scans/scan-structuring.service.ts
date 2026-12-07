import { Inject, Injectable } from '@nestjs/common';
import { PROPOSAL_CONFIDENCE_REVIEW, type StructureStatus } from '@swasthyaiq/shared';
import { DB, type Db } from '../db/database';
import { NOTE_STRUCTURER, type NoteStructurer } from '../dictation/note-structurer';
import { proposalsFromStructure } from '../dictation/structure-map';
import type { Job } from '../jobs/job-queue';
import { logger } from '../logging/logger';
import { MEDICINES } from '../medicines/catalogue';
import { tokenCostInr } from '../usage/ai-cost';
import { UsageService } from '../usage/usage.service';
import { ProposalsService } from '../visits/proposals.service';
import { capForReading, scanNoteText } from './scan-text';

type StructureScanJob = Extract<Job, { type: 'structure-scan' }>;

/**
 * DIG-64: once a scan is read (DIG-63), the chosen reading's lines are structured by the same LLM
 * step as dictation (DIG-59) into proposals: note fields, diagnoses, tests, Rx lines matched to
 * the medicine catalogue, follow-up. They open in the proposals screen with the page above them;
 * nothing reaches the note until the doctor accepts it. Any failure leaves the lines read for the
 * doctor ("failed"); it is not retried. Logs and usage carry ids, counts, tokens and timings only.
 */
@Injectable()
export class ScanStructuringService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(NOTE_STRUCTURER) private readonly structurer: NoteStructurer,
    private readonly proposals: ProposalsService,
    private readonly usage: UsageService,
  ) {}

  async handle(job: StructureScanJob, now = new Date()): Promise<void> {
    const s = await this.db
      .selectFrom('attachments as a')
      .innerJoin('visits as v', 'v.id', 'a.visit_id')
      .innerJoin('users as u', 'u.id', 'v.doctor_id')
      .innerJoin('scan_reads as r', (j) => j.onRef('r.attachment_id', '=', 'a.id').on('r.chosen', '=', true))
      .select([
        'a.id',
        'a.visit_id',
        'a.created_by',
        'a.structure_status',
        'v.status as visit_status',
        'u.specialty',
        'r.lines',
        'r.mean_confidence',
      ])
      .where('a.id', '=', job.attachmentId)
      .where('a.kind', '=', 'scan')
      .executeTakeFirst();
    // Gone (test visits cleared) or already handled (a repeated job).
    if (!s || s.structure_status !== 'pending' || !s.visit_id) return;
    const visitId = s.visit_id;

    const set = (status: StructureStatus | null) =>
      this.db.updateTable('attachments').set({ structure_status: status }).where('id', '=', s.id).execute();

    // Signed while it was being read: the pages stay with the visit, with nothing to propose.
    if (s.visit_status === 'signed') return void (await set(null));
    if (!s.specialty) return void (await set('failed'));
    const text = scanNoteText(s.lines);
    if (!text) return void (await set('empty'));

    try {
      const out = await this.structurer.structure(text, s.specialty, 'scan');
      const mean = s.mean_confidence === null ? null : Number(s.mean_confidence);
      const items = capForReading(proposalsFromStructure(out.note, s.specialty, MEDICINES, now), mean);
      const flagged = items.filter((i) => i.confidence < PROPOSAL_CONFIDENCE_REVIEW).length;
      if (items.length) {
        // The scan id is the batch id, so a repeated job stores the batch once.
        await this.proposals.add(visitId, { source: 'scanned', attachmentId: s.id, items }, s.id);
      }
      await set(items.length ? 'done' : 'empty');
      logger.info(
        {
          scanId: s.id,
          visitId,
          proposals: items.length,
          flagged,
          inputTokens: out.inputTokens,
          outputTokens: out.outputTokens,
          ms: out.ms,
        },
        'scan structured',
      );
      await this.usage.record(
        s.created_by,
        'llm.structure',
        {
          scanId: s.id,
          visitId,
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
      // The message names a reason code or an SDK error, never page text.
      logger.warn({ scanId: s.id, err: (err as Error).message.slice(0, 200) }, 'scan not structured');
      await set('failed');
    }
  }
}
