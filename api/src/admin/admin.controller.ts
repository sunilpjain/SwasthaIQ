import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { Audit } from '../audit/audit.interceptor';
import { AuditService } from '../audit/audit.service';
import type { AdminViewData, CostRate, OcrEngineConfig } from '@swasthyaiq/shared';
import { CostRatesService } from '../usage/cost-rates.service';
import { SettingsService } from '../settings/settings.service';
import { AdminService } from './admin.service';
import { AdminViewsService } from './admin-views.service';

/** Endpoints for the web Admin dashboard — admin role only. */
@ApiTags('admin')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly costRates: CostRatesService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly views: AdminViewsService,
  ) {}

  /**
   * DIG-75: one dashboard view (activity, capture, labs-rx, engines, cost, errors, audit) for IST days
   * from–to and, optionally, one doctor (user ID) and, for the audit log, one patient token.
   */
  @Get('views/:view')
  view(
    @Param('view') view: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('doctor') doctor?: string,
    @Query('patient') patient?: string,
  ): Promise<AdminViewData> {
    return this.views.view(view, { from, to, doctor, patient });
  }

  /** DIG-63: which OCR engines read scanned pages: both (default), textract or vision. */
  @Get('settings/ocr-engine')
  ocrEngine(): Promise<OcrEngineConfig> {
    return this.settings.ocrEngine();
  }

  @Put('settings/ocr-engine')
  @Audit('settings.ocr_engine')
  setOcrEngine(@CurrentUser() admin: AuthUser, @Body('engine') engine: unknown): Promise<OcrEngineConfig> {
    return this.settings.setOcrEngine(admin, engine);
  }

  /** DIG-77: the rate table that prices AI units, and the fixed AWS cost per month. */
  @Get('cost-rates')
  listCostRates(): Promise<CostRate[]> {
    return this.costRates.list();
  }

  @Put('cost-rates')
  @Audit('settings.cost_rates')
  setCostRates(@CurrentUser() admin: AuthUser, @Body() body: unknown): Promise<CostRate[]> {
    return this.costRates.update(admin, body);
  }

  @Get('users')
  users() {
    return this.admin.listUsers();
  }

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  @Get('audit')
  auditLog(@Query('limit', new DefaultValuePipe(100), ParseIntPipe) limit: number) {
    return this.audit.list(limit); // a non-number limit is a 400, not a database error
  }

  @Post('queue/reset')
  @HttpCode(200)
  @Audit('queue.reset')
  resetQueue() {
    return this.admin.resetQueue();
  }

  @Post('test-visits/clear')
  @HttpCode(200)
  @Audit('visits.clear_test')
  clearTestVisits() {
    return this.admin.clearTestVisits();
  }

  @Post('users/:username/sign-out')
  @HttpCode(200)
  @Audit('user.remote_sign_out')
  signOut(@CurrentUser() admin: AuthUser, @Param('username') username: string) {
    return this.admin.signOut(admin, username);
  }

  @Put('users/:username/enabled')
  @Audit('user.set_enabled')
  setEnabled(@Param('username') username: string, @Body('enabled', ParseBoolPipe) enabled: boolean) {
    return this.admin.setEnabled(username, enabled);
  }
}
