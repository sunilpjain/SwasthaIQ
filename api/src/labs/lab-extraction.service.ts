import { Inject, Injectable } from '@nestjs/common';
import { LAB_CONFIDENCE_REVIEW, type ExtractedLabReport } from '@swasthyaiq/shared';
import { logger } from '../logging/logger';
import { tokenCostInr } from '../usage/ai-cost';
import { UsageService } from '../usage/usage.service';
import { isDate, normaliseLabRead } from './lab-normalise';
import { LabReadError, type LabFile, type LabReader } from './lab-reader';
import { LAB_READER } from './tokens';

/**
 * DIG-66: reads a lab report and returns lab values for the doctor to confirm (DIG-67). The
 * upload and background job that call this come with DIG-65. Records the AI units in
 * usage_events; logs ids, counts and timings only, never report content.
 */
@Injectable()
export class LabExtractionService {
  constructor(
    @Inject(LAB_READER) private readonly reader: LabReader,
    private readonly usage: UsageService,
  ) {}

  async extract(
    file: LabFile,
    ctx: { userId: string | null; reportId: string },
  ): Promise<ExtractedLabReport> {
    const pages = file.kind === 'images' ? file.pages.length : null;
    const read = await this.reader.read(file);
    const report = normaliseLabRead(read.raw);
    const review = report.values.filter((v) => v.confidence < LAB_CONFIDENCE_REVIEW).length;
    await this.usage.record(
      ctx.userId,
      'ai.lab_extract',
      {
        reportId: ctx.reportId,
        model: read.model,
        inputTokens: read.inputTokens,
        outputTokens: read.outputTokens,
        pages,
        values: report.values.length,
        toReview: review,
        ms: read.ms,
      },
      {
        units: read.inputTokens + read.outputTokens,
        unitType: 'tokens',
        costInr: tokenCostInr(read.model, read.inputTokens, read.outputTokens),
      },
    );
    logger.info(
      { reportId: ctx.reportId, values: report.values.length, toReview: review, ms: read.ms },
      'lab report read',
    );
    return report;
  }

  /** DIG-65: a narrative report (USG, OGD, CT, OCT…) read into a short summary. */
  async summarise(
    file: LabFile,
    ctx: { userId: string | null; reportId: string },
  ): Promise<{ reportType: string | null; reportDate: string | null; summary: string }> {
    const read = await this.reader.summarise(file);
    const tidy = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim() || null;
    const summary = tidy(read.raw.summary);
    if (!summary) throw new LabReadError('no_text');
    await this.usage.record(
      ctx.userId,
      'ai.report_summary',
      {
        reportId: ctx.reportId,
        model: read.model,
        inputTokens: read.inputTokens,
        outputTokens: read.outputTokens,
        pages: file.kind === 'images' ? file.pages.length : null,
        ms: read.ms,
      },
      {
        units: read.inputTokens + read.outputTokens,
        unitType: 'tokens',
        costInr: tokenCostInr(read.model, read.inputTokens, read.outputTokens),
      },
    );
    return {
      reportType: tidy(read.raw.report_type)?.slice(0, 120) ?? null,
      reportDate: isDate(read.raw.report_date) ? read.raw.report_date : null,
      summary: summary.slice(0, 1000),
    };
  }
}
