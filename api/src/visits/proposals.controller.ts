import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { FieldProposal, VisitDetail } from '@swasthyaiq/shared';
import { Audit } from '../audit/audit.interceptor';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { parseDecisions, ProposalsService } from './proposals.service';

/** DIG-55: values proposed by dictation or scanning, waiting for the visit's doctor. */
@ApiTags('visits')
@ApiBearerAuth()
@Roles('doctor')
@Controller('visits/:id/proposals')
export class ProposalsController {
  constructor(private readonly proposals: ProposalsService) {}

  @Get()
  pending(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<FieldProposal[]> {
    return this.proposals.pending(user, id);
  }

  /** Accept, edit or reject proposals; accepted and edited values go into the note, confirmed. */
  @Post('decisions')
  @HttpCode(200)
  @Audit('proposals.decide')
  decide(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<{ proposals: FieldProposal[]; visit: VisitDetail }> {
    return this.proposals.decide(user, id, parseDecisions(body));
  }
}
