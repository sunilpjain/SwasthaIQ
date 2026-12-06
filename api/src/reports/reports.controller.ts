import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  IST_OFFSET_MS,
  REPORT_MAX_BYTES,
  REPORT_MAX_PAGES,
  type LabHistory,
  type PatientReport,
  type ScanReading,
  type VisitScan,
} from '@swasthyaiq/shared';
import { Audit } from '../audit/audit.interceptor';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { parseLabConfirm } from './lab-confirm';
import { ScansService } from '../scans/scans.service';
import { parseScanInput, parseUploadInput, ReportsService } from './reports.service';

/** DIG-65: lab and narrative reports, added from the phone and read in the background. Doctors only. */
@ApiTags('reports')
@ApiBearerAuth()
@Roles('doctor')
@Controller()
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly scans: ScansService,
  ) {}

  /**
   * Multipart form: `kind` (lab_report | narrative_report), optional `visitId` and
   * `clientUploadId`, and `files` (one PDF, or 1–10 JPG/PNG photos; at most 10 MB in all).
   */
  @Post('patients/:id/reports')
  @Audit('report.upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('files', REPORT_MAX_PAGES, {
      limits: { fileSize: REPORT_MAX_BYTES, files: REPORT_MAX_PAGES, fields: 5, fieldSize: 200 },
    }),
  )
  upload(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) patientId: string,
    @UploadedFiles() files: { buffer: Buffer; size: number }[] | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<PatientReport> {
    const input = parseUploadInput(body ?? {});
    return this.reports.upload(
      user,
      patientId,
      input,
      (files ?? []).map((f) => ({ buffer: f.buffer, size: f.size })),
    );
  }

  /**
   * DIG-62: pages scanned in a consult (handwritten notes, old records), kept with the visit.
   * Multipart form: optional `clientUploadId`, and `files` (1–10 JPG/PNG pages). Read in the
   * background by OCR (DIG-63).
   */
  @Post('visits/:id/scans')
  @Audit('scan.upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('files', REPORT_MAX_PAGES, {
      limits: { fileSize: REPORT_MAX_BYTES, files: REPORT_MAX_PAGES, fields: 2, fieldSize: 200 },
    }),
  )
  uploadScan(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) visitId: string,
    @UploadedFiles() files: { buffer: Buffer; size: number }[] | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<VisitScan> {
    const { clientUploadId } = parseScanInput(body ?? {});
    return this.scans.upload(
      user,
      visitId,
      clientUploadId,
      (files ?? []).map((f) => ({ buffer: f.buffer, size: f.size })),
    );
  }

  /** DIG-62: the visit's scanned pages; view one with GET /reports/:id/file. */
  @Get('visits/:id/scans')
  listScans(@Param('id', new ParseUUIDPipe()) visitId: string): Promise<VisitScan[]> {
    return this.scans.list(visitId);
  }

  /** DIG-63: the text read from a scan, with a confidence per line, and how each OCR engine did. */
  @Get('scans/:id/reading')
  scanReading(@Param('id', new ParseUUIDPipe()) id: string): Promise<ScanReading> {
    return this.scans.reading(id);
  }

  @Get('patients/:id/reports')
  list(@Param('id', new ParseUUIDPipe()) patientId: string): Promise<PatientReport[]> {
    return this.reports.list(patientId);
  }

  @Get('reports/:id')
  one(@Param('id', new ParseUUIDPipe()) id: string): Promise<PatientReport> {
    return this.reports.one(id);
  }

  /** DIG-67: confirm the values read from a lab report (edit, reject or add lines). */
  @Put('reports/:id/lab')
  @Audit('lab.confirm')
  confirm(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<PatientReport> {
    const today = new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
    return this.reports.confirm(user, id, parseLabConfirm(body, today));
  }

  /** DIG-67: earlier confirmed results of this report's tests, for the sparklines. */
  @Get('reports/:id/history')
  history(@Param('id', new ParseUUIDPipe()) id: string): Promise<LabHistory[]> {
    return this.reports.history(id);
  }

  @Get('reports/:id/file')
  @ApiProduces('application/pdf', 'image/jpeg', 'image/png')
  async file(@Param('id', new ParseUUIDPipe()) id: string): Promise<StreamableFile> {
    const f = await this.reports.file(id);
    const ext = f.mimeType === 'application/pdf' ? 'pdf' : f.mimeType === 'image/png' ? 'png' : 'jpg';
    return new StreamableFile(f.body, {
      type: f.mimeType,
      // The report id only in the file name, never the patient's name.
      disposition: `inline; filename="report-${id}.${ext}"`,
      length: f.body.length,
    });
  }
}
