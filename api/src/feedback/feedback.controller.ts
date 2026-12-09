import { Body, Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { FEEDBACK_NOTE_MAX, FEEDBACK_VOICE_MAX_BYTES, type FeedbackResult } from '@swasthyaiq/shared';
import { Audit } from '../audit/audit.interceptor';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { FeedbackService, parseFeedbackInput } from './feedback.service';

/** DIG-78: the feedback button on every screen of the app. Doctors only. */
@ApiTags('feedback')
@ApiBearerAuth()
@Roles('doctor')
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  /**
   * Multipart form: `screen` (app route), `appVersion`, optional `note` (typed text) and optional
   * `voice` (16 kHz mono 16-bit PCM, at most 30 s). The voice note is turned into text and dropped.
   */
  @Post()
  @Audit('feedback.add')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('voice', {
      limits: { fileSize: FEEDBACK_VOICE_MAX_BYTES, files: 1, fields: 3, fieldSize: FEEDBACK_NOTE_MAX * 4 },
    }),
  )
  add(
    @CurrentUser() user: AuthUser,
    @UploadedFile() voice: { buffer: Buffer } | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<FeedbackResult> {
    const input = parseFeedbackInput(body ?? {}, !!voice);
    return this.feedback.add(user, input, voice?.buffer ?? null);
  }
}
