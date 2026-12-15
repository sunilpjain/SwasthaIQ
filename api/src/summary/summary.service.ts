import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  doseRows,
  pregnancyLine,
  shortDate,
  specialtyInfo,
  vaccinesDueLines,
  type PrintCopyInput,
  type PrintSections,
  type SummaryDocument,
} from '@swasthyaiq/shared';
import { PregnancyService } from '../patients/pregnancy.service';
import { ImmunisationService } from '../patients/immunisation.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import type { FileStore } from '../files/file-store';
import type { Job } from '../jobs/job-queue';
import { FILES } from '../jobs/tokens';
import { logger } from '../logging/logger';
import { VisitsService } from '../visits/visits.service';
import { renderGlassesPdf, renderSummaryPdf } from './pdf';
import {
  applyPrintCopy,
  buildSummaryDocument,
  effectiveHidden,
  PrintCopyMismatch,
  withoutSections,
} from './summary-document';

export const summaryKey = (visitId: string, version: number) => `visits/${visitId}/summary-v${version}.pdf`;

/**
 * The A4 consultation summary with the prescription (DIG-72/73). Each signed version is rendered
 * once by a background job and kept in the private bucket; a draft is rendered on request for the
 * preview. Print-copy edits are rendered on request and never stored or written back.
 */
@Injectable()
export class SummaryService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly visits: VisitsService,
    @Inject(FILES) private readonly files: FileStore,
    private readonly audit: AuditService,
    private readonly pregnancies: PregnancyService,
    private readonly immunisations: ImmunisationService,
  ) {}

  async document(visitId: string): Promise<SummaryDocument> {
    const visit = await this.visits.detail(visitId);
    const [patient, doctor, pregnancy, doses] = await Promise.all([
      this.db
        .selectFrom('patients')
        .select(['full_name', 'age_years', 'date_of_birth', 'sex', 'allergies'])
        .where('id', '=', visit.patientId)
        .executeTakeFirstOrThrow(),
      this.db
        .selectFrom('users')
        .select(['display_name', 'specialty', 'qualifications', 'registration_no'])
        .where('id', '=', visit.doctorId)
        .executeTakeFirstOrThrow(),
      // DIG-125: as it was on the visit day, so a reprint later says the same.
      this.pregnancies.on(visit.patientId, visit.visitDate),
      this.immunisations.list(visit.patientId),
    ]);
    // DIG-120: paediatrics, with a date of birth: what was due or overdue on the visit day.
    const vaccinesDue =
      specialtyInfo(doctor.specialty).immunisation && patient.date_of_birth
        ? vaccinesDueLines(
            doseRows(
              { sex: patient.sex, dateOfBirth: patient.date_of_birth },
              doses.filter((d) => d.givenOn <= visit.visitDate),
              visit.visitDate,
            ),
            (d) => shortDate(d, true),
          )
        : [];
    return buildSummaryDocument(
      visit,
      {
        fullName: patient.full_name,
        ageYears: patient.age_years,
        dateOfBirth: patient.date_of_birth,
        sex: patient.sex,
        allergies: patient.allergies,
        pregnancy: pregnancyLine(pregnancy, visit.visitDate),
        vaccinesDue,
      },
      {
        displayName: doctor.display_name,
        specialty: doctor.specialty,
        qualifications: doctor.qualifications,
        registrationNo: doctor.registration_no,
      },
    );
  }

  /**
   * The PDF of the latest version. With no sections hidden: stored for a signed visit, rendered
   * live for a draft. DIG-104: sections are left off per the visit doctor's default, or per
   * `hide` for this print only (`custom`: footer note, audited). The stored file stays complete.
   */
  async pdf(
    user: AuthUser,
    visitId: string,
    o: { hide?: string[]; custom?: boolean } = {},
  ): Promise<{ body: Buffer; version: number }> {
    const doc = await this.document(visitId);
    const hidden = effectiveHidden(doc, o.hide ?? (await this.defaultHidden(doc.visitId)));
    if (o.custom) await this.auditSections(user, visitId, 'visit.print_sections');
    if (!hidden.length && !o.custom) {
      const body = doc.status === 'signed' ? await this.stored(doc) : await renderSummaryPdf(doc);
      return { body, version: doc.version };
    }
    const body = await renderSummaryPdf(withoutSections(doc, hidden), { sectionsChosen: !!o.custom });
    return { body, version: doc.version };
  }

  /** DIG-104: a doctor's default sections left off printouts. */
  async printSections(user: AuthUser): Promise<PrintSections> {
    const row = await this.db
      .selectFrom('users')
      .leftJoin('print_preferences', 'print_preferences.user_id', 'users.id')
      .select(['print_preferences.hidden_sections', 'users.specialty'])
      .where('users.id', '=', user.id)
      .executeTakeFirst();
    // DIG-127: the specialty's default until the doctor saves their own.
    return { hidden: row?.hidden_sections ?? [...specialtyInfo(row?.specialty).printHidden] };
  }

  async savePrintSections(user: AuthUser, input: PrintSections): Promise<PrintSections> {
    await this.db
      .insertInto('print_preferences')
      .values({ user_id: user.id, hidden_sections: input.hidden })
      .onConflict((oc) =>
        oc.column('user_id').doUpdateSet({ hidden_sections: input.hidden, updated_at: new Date() }),
      )
      .execute();
    return this.printSections(user);
  }

  /** The default of the doctor who owns the visit (it is their prescription). */
  private async defaultHidden(visitId: string): Promise<string[]> {
    const row = await this.db
      .selectFrom('visits')
      .innerJoin('users', 'users.id', 'visits.doctor_id')
      .leftJoin('print_preferences', 'print_preferences.user_id', 'visits.doctor_id')
      .select(['print_preferences.hidden_sections', 'users.specialty'])
      .where('visits.id', '=', visitId)
      .executeTakeFirst();
    // DIG-127: the specialty's default until the doctor saves their own.
    return row?.hidden_sections ?? [...specialtyInfo(row?.specialty).printHidden];
  }

  private auditSections(user: AuthUser, visitId: string, action: string): Promise<void> {
    return this.audit.record({
      userId: user.id,
      username: user.username,
      action,
      entityType: 'visit',
      entityId: visitId,
      httpMethod: 'GET',
      path: '/visits/:id/summary.pdf',
      statusCode: 200,
    });
  }

  /** DIG-105: the one-page spectacle prescription; 404 when the visit has none. */
  async glassesPdf(visitId: string): Promise<{ body: Buffer; version: number }> {
    const doc = await this.document(visitId);
    const pending = renderGlassesPdf(doc);
    if (!pending) {
      throw new NotFoundException({ code: 'no_glasses', message: 'This visit has no glasses prescription' });
    }
    return { body: await pending, version: doc.version };
  }

  /** DIG-73: the doctor's reworded printout. Only the visit's doctor; never saved. */
  async printCopy(user: AuthUser, visitId: string, input: PrintCopyInput): Promise<Buffer> {
    const doc = await this.document(visitId);
    const visit = await this.db
      .selectFrom('visits')
      .select('doctor_id')
      .where('id', '=', visitId)
      .executeTakeFirstOrThrow();
    if (visit.doctor_id !== user.id) {
      throw new ForbiddenException({
        code: 'not_your_visit',
        message: 'Only the visit’s doctor can edit its print copy',
      });
    }
    try {
      const hidden = effectiveHidden(doc, input.hidden ?? (await this.defaultHidden(doc.visitId)));
      const edited = withoutSections(applyPrintCopy(doc, input), hidden);
      return await renderSummaryPdf(edited, {
        printCopyEdited: true,
        sectionsChosen: !!input.customSections,
      });
    } catch (err) {
      if (err instanceof PrintCopyMismatch) {
        throw new BadRequestException({
          code: 'print_copy_stale',
          message: 'The visit changed; open the print copy again',
        });
      }
      throw err;
    }
  }

  /** Background job: render and keep the summary of a signed version (idempotent). */
  async handle(job: Job): Promise<void> {
    if (job.type !== 'render-summary') return;
    const doc = await this.document(job.visitId);
    // A newer version has its own job; an unsigned visit has nothing to keep.
    if (doc.status !== 'signed' || doc.version !== job.version) return;
    await this.stored(doc);
  }

  private async stored(doc: SummaryDocument): Promise<Buffer> {
    const row = await this.db
      .selectFrom('visit_documents')
      .select('s3_key')
      .where('visit_id', '=', doc.visitId)
      .where('version', '=', doc.version)
      .executeTakeFirst();
    if (row) {
      const body = await this.files.get(row.s3_key);
      if (body) return body;
    }
    const body = await renderSummaryPdf(doc);
    const key = summaryKey(doc.visitId, doc.version);
    await this.files.put(key, body, 'application/pdf');
    await this.db
      .insertInto('visit_documents')
      .values({ visit_id: doc.visitId, version: doc.version, s3_key: key, bytes: body.length })
      .onConflict((oc) => oc.columns(['visit_id', 'version']).doNothing())
      .execute();
    logger.info({ visitId: doc.visitId, version: doc.version, bytes: body.length }, 'summary pdf stored');
    return body;
  }
}
