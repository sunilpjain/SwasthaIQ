import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  AddedPatient,
  AllergyList,
  ImmunisationRecord,
  Patient,
  PatientCondition,
  PatientDetail,
  Pregnancy,
  RecoveryPlan,
  RecoveryProgress,
  Trend,
  TrendOption,
} from '@swasthyaiq/shared';
import { Audit } from '../audit/audit.interceptor';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { parseAppointment, parseNewPatient } from './added-patient-input';
import { AddedPatientsService } from './added-patients.service';
import { parseAllergyInput, parseConditionInput, parseConditionUpdate } from './condition-input';
import { PatientsService } from './patients.service';
import { parseRecoveryPlanInput, RecoveryService } from './recovery.service';
import { parsePregnancyEnd, parsePregnancyInput, PregnancyService } from './pregnancy.service';
import {
  ImmunisationService,
  parseImmunisationCorrection,
  parseImmunisationInput,
} from './immunisation.service';
import { istToday } from '../visits/visits.service';

/** Patient search, summary, history and conditions (DIG-40). Doctor role only. */
@ApiTags('patients')
@ApiBearerAuth()
@Roles('doctor')
@Controller('patients')
export class PatientsController {
  constructor(
    private readonly patients: PatientsService,
    private readonly added: AddedPatientsService,
    private readonly recovery: RecoveryService,
    private readonly pregnancies: PregnancyService,
    private readonly immunisations: ImmunisationService,
  ) {}

  @Get()
  search(@CurrentUser() user: AuthUser, @Query('q') q = ''): Promise<Patient[]> {
    return this.patients.searchPatients(user, q);
  }

  /** DIG-106: add a sample patient (fictitious or altered name and age); the doctor becomes their doctor. */
  @Post()
  @Audit('patient.add')
  add(@CurrentUser() user: AuthUser, @Body() body: unknown): Promise<AddedPatient> {
    return this.added.add(user, parseNewPatient(body));
  }

  /** DIG-106: the doctor's own added patients, by name or phone digits, with today's booking. */
  @Get('added')
  addedPatients(@CurrentUser() user: AuthUser, @Query('q') q = ''): Promise<AddedPatient[]> {
    return this.added.list(user, q);
  }

  /** DIG-106: book an added patient into today's queue (given time or next free slot). */
  @Post(':id/appointment')
  @Audit('patient.book')
  book(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<AddedPatient> {
    return this.added.book(user, id, parseAppointment(body));
  }

  /** Summary and visits; `doctorId` narrows the visit list to one doctor. */
  @Get(':id')
  patient(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('doctorId') doctorId?: string,
  ): Promise<PatientDetail> {
    return this.patients.patient(id, doctorId);
  }

  /** DIG-49: the tests that can be shown as a trend (labs with values, IOP from eye exams). */
  @Get(':id/trends')
  trends(@Param('id', new ParseUUIDPipe()) id: string): Promise<TrendOption[]> {
    return this.patients.trendOptions(id);
  }

  /** DIG-49: one test over time, e.g. ALT, HBA1C, or IOP (OD and OS). */
  @Get(':id/trends/:code')
  trend(@Param('id', new ParseUUIDPipe()) id: string, @Param('code') code: string): Promise<Trend> {
    return this.patients.trend(id, code);
  }

  @Post(':id/conditions')
  @Audit('condition.add')
  addCondition(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<PatientCondition> {
    return this.patients.addCondition(user, id, parseConditionInput(body));
  }

  /** DIG-124: start a recovery plan from a template (one open plan per patient). */
  @Post(':id/recovery-plans')
  @Audit('recovery.start')
  startRecovery(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<RecoveryProgress> {
    return this.recovery.start(user, id, parseRecoveryPlanInput(body, istToday(new Date())));
  }

  /** DIG-124: close the open plan when recovery is done (it stays in the record). */
  @Post(':id/recovery-plans/:planId/close')
  @Audit('recovery.close')
  closeRecovery(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('planId', new ParseUUIDPipe()) planId: string,
  ): Promise<RecoveryPlan> {
    return this.recovery.close(id, planId);
  }

  /** DIG-125: record a pregnancy (female patients; one ongoing at a time). */
  @Post(':id/pregnancies')
  @Audit('pregnancy.record')
  recordPregnancy(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<Pregnancy> {
    return this.pregnancies.record(user, id, parsePregnancyInput(body, istToday(new Date())));
  }

  /** DIG-125: correct the ongoing pregnancy (dates, counts, risk flags). */
  @Put(':id/pregnancies/:pregnancyId')
  @Audit('pregnancy.update')
  updatePregnancy(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('pregnancyId', new ParseUUIDPipe()) pregnancyId: string,
    @Body() body: unknown,
  ): Promise<Pregnancy> {
    return this.pregnancies.update(id, pregnancyId, parsePregnancyInput(body, istToday(new Date())));
  }

  /** DIG-125: end it with an outcome; a delivery marks the patient breastfeeding for 6 months. */
  @Post(':id/pregnancies/:pregnancyId/end')
  @Audit('pregnancy.end')
  endPregnancy(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('pregnancyId', new ParseUUIDPipe()) pregnancyId: string,
    @Body() body: unknown,
  ): Promise<Pregnancy> {
    return this.pregnancies.end(id, pregnancyId, parsePregnancyEnd(body, istToday(new Date())));
  }

  /** DIG-125: the doctor ends breastfeeding sooner than 6 months. */
  @Post(':id/pregnancies/:pregnancyId/stop-breastfeeding')
  @Audit('pregnancy.stop_breastfeeding')
  stopBreastfeeding(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('pregnancyId', new ParseUUIDPipe()) pregnancyId: string,
  ): Promise<Pregnancy> {
    return this.pregnancies.stopBreastfeeding(id, pregnancyId);
  }

  /** DIG-120: every vaccine record, corrections included; the app works out given / due / overdue. */
  @Get(':id/immunisations')
  listImmunisations(@Param('id', new ParseUUIDPipe()) id: string): Promise<ImmunisationRecord[]> {
    return this.immunisations.list(id);
  }

  /** DIG-120: record a dose given here (optionally in the open visit) or elsewhere. */
  @Post(':id/immunisations')
  @Audit('immunisation.record')
  recordImmunisation(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ): Promise<ImmunisationRecord> {
    return this.immunisations.record(user, id, parseImmunisationInput(body, istToday(new Date())));
  }

  /** DIG-120: change a dose that is not locked (its visit not signed yet). */
  @Put(':id/immunisations/:recordId')
  @Audit('immunisation.update')
  updateImmunisation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('recordId', new ParseUUIDPipe()) recordId: string,
    @Body() body: unknown,
  ): Promise<ImmunisationRecord> {
    return this.immunisations.update(id, recordId, parseImmunisationInput(body, istToday(new Date())));
  }

  /** DIG-120: delete a dose recorded by mistake, while it is not locked. */
  @Delete(':id/immunisations/:recordId')
  @HttpCode(204)
  @Audit('immunisation.delete')
  async deleteImmunisation(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('recordId', new ParseUUIDPipe()) recordId: string,
  ): Promise<void> {
    await this.immunisations.remove(id, recordId);
  }

  /** DIG-120: correct a dose recorded in a signed visit: a new dated record with the reason. */
  @Post(':id/immunisations/:recordId/correct')
  @Audit('immunisation.correct')
  correctImmunisation(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('recordId', new ParseUUIDPipe()) recordId: string,
    @Body() body: unknown,
  ): Promise<ImmunisationRecord> {
    return this.immunisations.correct(
      user,
      id,
      recordId,
      parseImmunisationCorrection(body, istToday(new Date())),
    );
  }

  /** DIG-99: add an allergy picked or typed in the consult to the patient's list. */
  @Post(':id/allergies')
  @Audit('allergy.add')
  addAllergy(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: unknown): Promise<AllergyList> {
    return this.patients.addAllergy(id, parseAllergyInput(body).name);
  }

  @Patch(':id/conditions/:conditionId')
  @Audit('condition.update_status')
  updateCondition(
    @CurrentUser() user: AuthUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('conditionId', new ParseUUIDPipe()) conditionId: string,
    @Body() body: unknown,
  ): Promise<PatientCondition> {
    return this.patients.updateCondition(user, id, conditionId, parseConditionUpdate(body));
  }
}
