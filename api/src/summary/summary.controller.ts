import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { PrintSections, SummaryDocument } from '@swasthyaiq/shared';
import { Audit } from '../audit/audit.interceptor';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { parsePrintCopy, sectionIds } from './print-copy-input';
import { SummaryService } from './summary.service';

const pdfFile = (body: Buffer, version: number, edited = false) =>
  new StreamableFile(body, {
    type: 'application/pdf',
    // Ids and the version only in the file name, never the patient's name.
    disposition: `inline; filename="consultation-summary-v${version}${edited ? '-print-copy' : ''}.pdf"`,
    length: body.length,
  });

/** A4 consultation summary with the prescription (DIG-72/73). Doctor role only. */
@ApiTags('visits')
@ApiBearerAuth()
@Roles('doctor')
@Controller('visits')
export class SummaryController {
  constructor(private readonly summary: SummaryService) {}

  /** The summary as laid out on the A4, for the print-copy editor. */
  @Get(':id/summary')
  document(@Param('id', new ParseUUIDPipe()) id: string): Promise<SummaryDocument> {
    return this.summary.document(id);
  }

  /** The A4 PDF of the latest version (a draft is rendered live and marked as such). */
  @Get(':id/summary.pdf')
  @ApiProduces('application/pdf')
  async pdf(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('hide') hide?: string,
    @Query('custom') custom?: string,
  ): Promise<StreamableFile> {
    // DIG-104: ?hide=a,b leaves sections off this print (required ones stay); ?custom=1 marks a
    // choice for this print only. Without ?hide, the visit doctor's default applies.
    const o = {
      hide: hide === undefined ? undefined : sectionIds(hide.split(',').filter(Boolean), 'hide'),
      custom: custom === '1',
    };
    const { body, version } = await this.summary.pdf(user, id, o);
    return pdfFile(body, version);
  }

  /** DIG-105: the one-page spectacle prescription for the optician (eye visits). */
  @Get(':id/glasses.pdf')
  @ApiProduces('application/pdf')
  async glasses(@Param('id', new ParseUUIDPipe()) id: string): Promise<StreamableFile> {
    const { body, version } = await this.summary.glassesPdf(id);
    return new StreamableFile(body, {
      type: 'application/pdf',
      disposition: `inline; filename="spectacle-prescription-v${version}.pdf"`,
      length: body.length,
    });
  }

  /** DIG-73: a reworded printout. Not saved, not written back; audited (no text). */
  @Post(':id/print-copy')
  @HttpCode(200)
  @Audit('visit.print_copy_edit')
  @ApiProduces('application/pdf')
  async printCopy(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<StreamableFile> {
    const input = parsePrintCopy(body);
    return pdfFile(await this.summary.printCopy(user, id, input), input.version, true);
  }
}

/** DIG-104: the signed-in doctor's default sections left off printouts. */
@ApiTags('visits')
@ApiBearerAuth()
@Roles('doctor')
@Controller('me/print-sections')
export class PrintSectionsController {
  constructor(private readonly summary: SummaryService) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<PrintSections> {
    return this.summary.printSections(user);
  }

  @Put()
  @Audit('me.print_sections')
  save(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<PrintSections> {
    const b = (body ?? {}) as { hidden?: unknown };
    return this.summary.savePrintSections(user, { hidden: sectionIds(b.hidden, 'hidden') });
  }
}
