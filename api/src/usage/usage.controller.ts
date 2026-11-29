import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { UsageRow } from '@swasthyaiq/shared';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { parseEvents } from './usage-input';
import { UsageService } from './usage.service';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** DIG-42: the app's own events for the validation metrics. Doctor role only. */
@ApiTags('usage')
@ApiBearerAuth()
@Roles('doctor')
@Controller('usage-events')
export class UsageEventsController {
  constructor(private readonly usage: UsageService) {}

  /** Best-effort metrics (ids and numbers only). Audited like every write. */
  @Post()
  @HttpCode(202)
  record(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<{ recorded: number }> {
    return this.usage.recordApp(user.id, parseEvents(body));
  }
}

/** DIG-42: usage by date and doctor for the admin dashboard. */
@ApiTags('admin')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/usage')
export class AdminUsageController {
  constructor(private readonly usage: UsageService) {}

  @Get()
  summary(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('doctorId') doctorId?: string,
  ): Promise<UsageRow[]> {
    if (!from || !to || !ISO_DATE.test(from) || !ISO_DATE.test(to) || from > to) {
      throw new BadRequestException({
        code: 'invalid_query',
        message: 'from and to must be dates, from ≤ to',
      });
    }
    if (doctorId && !UUID_RE.test(doctorId)) {
      throw new BadRequestException({ code: 'invalid_query', message: 'doctorId must be a UUID' });
    }
    return this.usage.summary(from, to, doctorId);
  }
}
