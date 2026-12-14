import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { CrashReportsService, parseCrashReports } from './crash-reports.service';

/** DIG-45: crash, error and freeze reports from the app. Doctors only. */
@ApiTags('usage')
@ApiBearerAuth()
@Roles('doctor')
@Controller('crash-reports')
export class CrashReportsController {
  constructor(private readonly crashes: CrashReportsService) {}

  /** Body: `reports` (at most 20). A report sent again (same id) is stored once. */
  @Post()
  @HttpCode(202)
  add(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<{ recorded: number }> {
    return this.crashes.addFromApp(user, parseCrashReports(body));
  }
}
