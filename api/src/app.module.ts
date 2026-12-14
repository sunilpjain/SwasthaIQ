import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { AdminViewsService } from './admin/admin-views.service';
import { CostRatesService } from './usage/cost-rates.service';
import { PickListsController } from './pick-lists/pick-lists.controller';
import { CrashReportsController } from './crash/crash-reports.controller';
import { CrashReportsService } from './crash/crash-reports.service';
import { ServerErrorsInterceptor } from './crash/server-errors.interceptor';
import { PickListsService } from './pick-lists/pick-lists.service';
import { ConsultFeedbackController, FeedbackController } from './feedback/feedback.controller';
import { ConsultFeedbackService } from './feedback/consult-feedback.service';
import { FeedbackService } from './feedback/feedback.service';
import { FEEDBACK_FRAME_PACE_MS, VoiceNoteService } from './feedback/voice-note.service';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AuditService } from './audit/audit.service';
import { AuthGuard } from './auth/auth.guard';
import { AuthService, STATUS_TTL, STATUS_TTL_MS } from './auth/auth.service';
import { CognitoAdmin } from './auth/cognito-admin';
import { TokenVerifier } from './auth/token-verifier';
import { ClinicController, MeController } from './clinic/clinic.controller';
import { ClinicService } from './clinic/clinic.service';
import { QueueResetScheduler } from './clinic/queue-reset.scheduler';
import { DB, type Db } from './db/database';
import { DictationService } from './dictation/dictation.service';
import { NOTE_STRUCTURER, UnavailableNoteStructurer, type NoteStructurer } from './dictation/note-structurer';
import { DictationStructuringService } from './dictation/structuring.service';
import { DictationsController } from './dictation/dictations.controller';
import { SPEECH_ENGINE, UnavailableSpeechEngine, type SpeechEngine } from './dictation/speech-engine';
import { HealthController } from './health/health.controller';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { APP_VERSION } from './tokens';
import { MedicinesController } from './medicines/medicines.controller';
import { MedicinesService } from './medicines/medicines.service';
import { MemoryFileStore, type FileStore } from './files/file-store';
import { InlineJobQueue, type JobQueue } from './jobs/job-queue';
import { FILES, JOBS } from './jobs/tokens';
import { JobsWorker } from './jobs/jobs.worker';
import { LabExtractionService } from './labs/lab-extraction.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { OCR_ENGINES_TOKEN, UnavailableOcrReader, type OcrReader } from './scans/ocr-engine';
import { PhotosController } from './photos/photos.controller';
import { PhotosService } from './photos/photos.service';
import { ScanStructuringService } from './scans/scan-structuring.service';
import { ScansService } from './scans/scans.service';
import { SettingsService } from './settings/settings.service';
import { UnavailableLabReader, type LabReader } from './labs/lab-reader';
import { LAB_READER } from './labs/tokens';
import { PrintSectionsController, SummaryController } from './summary/summary.controller';
import { SummaryService } from './summary/summary.service';
import { AdminUsageController, UsageEventsController } from './usage/usage.controller';
import { UsageService } from './usage/usage.service';
import { PatientsController } from './patients/patients.controller';
import { PatientsService } from './patients/patients.service';
import { AddedPatientsService } from './patients/added-patients.service';
import { RecoveryService } from './patients/recovery.service';
import { PregnancyService } from './patients/pregnancy.service';
import { ImmunisationService } from './patients/immunisation.service';
import { DiagnosesController } from './visits/diagnoses.controller';
import { ProposalsController } from './visits/proposals.controller';
import { ProposalsService } from './visits/proposals.service';
import { VisitsController } from './visits/visits.controller';
import { VisitsService } from './visits/visits.service';

export interface AppDeps {
  db: Db;
  verifier: TokenVerifier;
  cognitoAdmin: CognitoAdmin;
  version: string;
  statusTtlMs?: number;
  /** Private files (DIG-72). Defaults to memory (local runs and tests). */
  files?: FileStore;
  /** Background jobs (DIG-72). Defaults to running them in-process straight away. */
  jobs?: JobQueue;
  /** Lab report reader (DIG-66). Defaults to unavailable (local runs and tests). */
  labReader?: LabReader;
  /** Speech-to-text for dictation (DIG-57). Defaults to unavailable (local runs and tests). */
  speech?: SpeechEngine;
  /** DIG-59: dictation transcript to note proposals (Bedrock on AWS). */
  structurer?: NoteStructurer;
  /** DIG-63: OCR engines for scanned pages (Textract and Claude vision on AWS). */
  ocrReaders?: OcrReader[];
  /** DIG-78: pause between voice-note frames sent to the speech engine (tests use 0). */
  feedbackPaceMs?: number;
}

/**
 * Root module. External dependencies (DB, token verifier, Cognito admin) are passed in,
 * so main.ts wires the real AWS ones and tests wire local fakes with the same code paths.
 */
@Module({})
export class AppModule {
  static forRoot(deps: AppDeps): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        MeController,
        ClinicController,
        PatientsController,
        VisitsController,
        DiagnosesController,
        MedicinesController,
        SummaryController,
        PrintSectionsController,
        UsageEventsController,
        AdminUsageController,
        AdminController,
        ReportsController,
        ProposalsController,
        DictationsController,
        PhotosController,
        FeedbackController,
        ConsultFeedbackController,
        PickListsController,
        CrashReportsController,
      ],
      providers: [
        { provide: DB, useValue: deps.db },
        { provide: TokenVerifier, useValue: deps.verifier },
        { provide: CognitoAdmin, useValue: deps.cognitoAdmin },
        { provide: APP_VERSION, useValue: deps.version },
        { provide: FILES, useValue: deps.files ?? new MemoryFileStore() },
        { provide: JOBS, useValue: deps.jobs ?? new InlineJobQueue() },
        { provide: STATUS_TTL, useValue: deps.statusTtlMs ?? STATUS_TTL_MS },
        { provide: LAB_READER, useValue: deps.labReader ?? new UnavailableLabReader() },
        { provide: SPEECH_ENGINE, useValue: deps.speech ?? new UnavailableSpeechEngine() },
        { provide: NOTE_STRUCTURER, useValue: deps.structurer ?? new UnavailableNoteStructurer() },
        {
          provide: OCR_ENGINES_TOKEN,
          useValue: deps.ocrReaders ?? [
            new UnavailableOcrReader('textract'),
            new UnavailableOcrReader('vision'),
          ],
        },
        ScansService,
        ScanStructuringService,
        PhotosService,
        SettingsService,
        DictationService,
        DictationStructuringService,
        LabExtractionService,
        ReportsService,
        ProposalsService,
        JobsWorker,
        AuthService,
        AuditService,
        ClinicService,
        PatientsService,
        AddedPatientsService,
        RecoveryService,
        PregnancyService,
        ImmunisationService,
        VisitsService,
        MedicinesService,
        SummaryService,
        UsageService,
        AdminService,
        AdminViewsService,
        CostRatesService,
        FeedbackService,
        VoiceNoteService,
        ConsultFeedbackService,
        PickListsService,
        CrashReportsService,
        { provide: 'FEEDBACK_FRAME_PACE_MS', useValue: deps.feedbackPaceMs ?? FEEDBACK_FRAME_PACE_MS },
        QueueResetScheduler,
        RealtimeGateway,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
        { provide: APP_INTERCEPTOR, useClass: ServerErrorsInterceptor },
      ],
    };
  }
}
