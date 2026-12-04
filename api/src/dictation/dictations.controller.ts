import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Dictation } from '@swasthyaiq/shared';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { DictationService } from './dictation.service';

/** DIG-56/57: a visit's dictations with their transcripts (the live stream is on /ws). */
@ApiTags('visits')
@ApiBearerAuth()
@Roles('doctor')
@Controller('visits/:id/dictations')
export class DictationsController {
  constructor(private readonly dictations: DictationService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string): Promise<Dictation[]> {
    return this.dictations.list(user, id);
  }
}
