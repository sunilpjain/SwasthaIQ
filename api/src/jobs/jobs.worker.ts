import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DictationStructuringService } from '../dictation/structuring.service';
import { ReportsService } from '../reports/reports.service';
import { SummaryService } from '../summary/summary.service';
import type { JobQueue } from './job-queue';
import { JOBS } from './tokens';

/** Hands each background job to its service (the worker runs in the API process). */
@Injectable()
export class JobsWorker implements OnModuleInit, OnModuleDestroy {
  constructor(
    @Inject(JOBS) private readonly jobs: JobQueue,
    private readonly summary: SummaryService,
    private readonly reports: ReportsService,
    private readonly structuring: DictationStructuringService,
  ) {}

  onModuleInit(): void {
    this.jobs.start((job) => {
      if (job.type === 'read-report') return this.reports.handle(job);
      if (job.type === 'structure-dictation') return this.structuring.handle(job);
      return this.summary.handle(job);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.jobs.stop();
  }
}
