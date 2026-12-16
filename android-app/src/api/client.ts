import type {
  AddedPatient,
  ConsultFeedbackArea,
  CrashReportBatch,
  ConsultFeedbackOutcome,
  ConsultFeedbackResult,
  FeedbackResult,
  PickListCustom,
  PickListId,
  PickListUpdate,
  AppointmentInput,
  NewPatientInput,
  AllergyList,
  AppEventBatch,
  DiagnosisFavourite,
  Dictation,
  FieldProposal,
  HealthResponse,
  LabConfirmInput,
  LabHistory,
  MedicineCatalogue,
  MedicineFavourite,
  Patient,
  PatientCondition,
  PatientConditionInput,
  Pregnancy,
  PregnancyEndInput,
  PregnancyInput,
  RecoveryPlan,
  RecoveryPlanInput,
  RecoveryProgress,
  PatientConditionUpdate,
  PatientDetail,
  PatientReport,
  PrintCopyInput,
  PrintSections,
  ProposalDecisionsInput,
  QueueEntry,
  QueueResetResult,
  ReportKind,
  SignInput,
  SummaryDocument,
  Trend,
  TrendOption,
  UserSummary,
  VisitAmendmentInput,
  VisitDetail,
  VisitDraftInput,
  BodySite,
  PatientPhoto,
  PhotoDetails,
  ScanReading,
  VisitPhoto,
  VisitScan,
  ImmunisationCorrection,
  ImmunisationInput,
  ImmunisationRecord,
} from '@swasthyaiq/shared';

/** Error codes the API returns in `{ code }`; the app maps them to messages and actions. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Extra fields from the error body, e.g. inConsultWithName on a 409. Never logged. */
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }

  /** True when the user must sign in again (expired, revoked, disabled). */
  get needsLogin(): boolean {
    return this.status === 401;
  }
}

export type TokenProvider = () => Promise<string | null>;

/** API codes that end the session: remote sign-out by the Admin, a disabled or removed account. */
export const SESSION_ENDING_CODES = new Set(['session_revoked', 'user_disabled', 'unknown_user']);
type Fetch = typeof fetch;

/**
 * Typed client for the SwasthyaIQ API. Response types come from @swasthyaiq/shared,
 * the same package the API is built against. Never logs request or response bodies.
 */
export class ApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly getToken: TokenProvider,
    private readonly fetchImpl: Fetch = fetch,
    private readonly timeoutMs = 15_000,
    /** Told when the API ends the session (see SESSION_ENDING_CODES). */
    private readonly onSessionEnded?: (code: string) => void | Promise<void>,
  ) {}

  health(): Promise<HealthResponse> {
    return this.request('GET', '/health', false);
  }
  me(): Promise<UserSummary> {
    return this.request('GET', '/me');
  }
  queue(): Promise<QueueEntry[]> {
    return this.request('GET', '/queue');
  }
  openConsult(patientId: string): Promise<QueueEntry> {
    return this.request('POST', `/queue/${encodeURIComponent(patientId)}/open`);
  }
  /** Doctor's "Reset queue": everyone back to Waiting with fresh times. Never deletes visits. */
  resetQueue(): Promise<QueueResetResult> {
    return this.request('POST', '/queue/reset');
  }
  searchPatients(q: string): Promise<Patient[]> {
    return this.request('GET', `/patients?q=${encodeURIComponent(q)}`);
  }
  /** DIG-106: add a sample patient; the signed-in doctor becomes their doctor. */
  addPatient(input: NewPatientInput): Promise<AddedPatient> {
    return this.request('POST', '/patients', true, input);
  }
  /** DIG-106: the doctor's own added patients (by name or phone digits), with today's booking. */
  addedPatients(q: string): Promise<AddedPatient[]> {
    return this.request('GET', `/patients/added?q=${encodeURIComponent(q)}`);
  }
  /** DIG-106: book an added patient into today's queue. */
  bookToday(patientId: string, input: AppointmentInput): Promise<AddedPatient> {
    return this.request('POST', `/patients/${encodeURIComponent(patientId)}/appointment`, true, input);
  }
  patient(id: string): Promise<PatientDetail> {
    return this.request('GET', `/patients/${encodeURIComponent(id)}`);
  }
  /** DIG-99: adds an allergy to the patient's list (no-op if already there). */
  addAllergy(patientId: string, name: string): Promise<AllergyList> {
    return this.request('POST', `/patients/${encodeURIComponent(patientId)}/allergies`, true, { name });
  }
  /** DIG-125 */
  recordPregnancy(patientId: string, input: PregnancyInput): Promise<Pregnancy> {
    return this.request('POST', `/patients/${encodeURIComponent(patientId)}/pregnancies`, true, input);
  }
  updatePregnancy(patientId: string, pregnancyId: string, input: PregnancyInput): Promise<Pregnancy> {
    const path = `/patients/${encodeURIComponent(patientId)}/pregnancies/${encodeURIComponent(pregnancyId)}`;
    return this.request('PUT', path, true, input);
  }
  endPregnancy(patientId: string, pregnancyId: string, input: PregnancyEndInput): Promise<Pregnancy> {
    const path = `/patients/${encodeURIComponent(patientId)}/pregnancies/${encodeURIComponent(pregnancyId)}/end`;
    return this.request('POST', path, true, input);
  }
  stopBreastfeeding(patientId: string, pregnancyId: string): Promise<Pregnancy> {
    const path = `/patients/${encodeURIComponent(patientId)}/pregnancies/${encodeURIComponent(pregnancyId)}/stop-breastfeeding`;
    return this.request('POST', path, true, {});
  }
  /** DIG-120 */
  immunisations(patientId: string): Promise<ImmunisationRecord[]> {
    return this.request('GET', `/patients/${encodeURIComponent(patientId)}/immunisations`);
  }
  recordImmunisation(patientId: string, input: ImmunisationInput): Promise<ImmunisationRecord> {
    return this.request('POST', `/patients/${encodeURIComponent(patientId)}/immunisations`, true, input);
  }
  updateImmunisation(
    patientId: string,
    recordId: string,
    input: ImmunisationInput,
  ): Promise<ImmunisationRecord> {
    const path = `/patients/${encodeURIComponent(patientId)}/immunisations/${encodeURIComponent(recordId)}`;
    return this.request('PUT', path, true, input);
  }
  deleteImmunisation(patientId: string, recordId: string): Promise<null> {
    const path = `/patients/${encodeURIComponent(patientId)}/immunisations/${encodeURIComponent(recordId)}`;
    return this.request('DELETE', path);
  }
  correctImmunisation(
    patientId: string,
    recordId: string,
    input: ImmunisationCorrection,
  ): Promise<ImmunisationRecord> {
    const path = `/patients/${encodeURIComponent(patientId)}/immunisations/${encodeURIComponent(recordId)}/correct`;
    return this.request('POST', path, true, input);
  }
  /** DIG-124 */
  startRecovery(patientId: string, input: RecoveryPlanInput): Promise<RecoveryProgress> {
    return this.request('POST', `/patients/${encodeURIComponent(patientId)}/recovery-plans`, true, input);
  }
  closeRecovery(patientId: string, planId: string): Promise<RecoveryPlan> {
    const path = `/patients/${encodeURIComponent(patientId)}/recovery-plans/${encodeURIComponent(planId)}/close`;
    return this.request('POST', path, true, {});
  }
  addCondition(patientId: string, input: PatientConditionInput): Promise<PatientCondition> {
    return this.request('POST', `/patients/${encodeURIComponent(patientId)}/conditions`, true, input);
  }
  updateCondition(
    patientId: string,
    conditionId: string,
    input: PatientConditionUpdate,
  ): Promise<PatientCondition> {
    return this.request(
      'PATCH',
      `/patients/${encodeURIComponent(patientId)}/conditions/${encodeURIComponent(conditionId)}`,
      true,
      input,
    );
  }
  /** Draft save (DIG-41): the app picks the visit id, so a retried save creates nothing twice. */
  saveDraft(visitId: string, input: VisitDraftInput): Promise<VisitDetail> {
    return this.request('PUT', `/visits/${encodeURIComponent(visitId)}`, true, input);
  }
  /** Sign (DIG-41): checks a diagnosis is present, locks the visit and sets the queue entry to Done. */
  signVisit(visitId: string, input: SignInput = {}): Promise<VisitDetail> {
    return this.request('POST', `/visits/${encodeURIComponent(visitId)}/sign`, true, input);
  }
  /** Edit a signed visit (DIG-97): saved as the next version; the signed note is kept. */
  amendVisit(visitId: string, input: VisitAmendmentInput): Promise<VisitDetail> {
    return this.request('POST', `/visits/${encodeURIComponent(visitId)}/amendments`, true, input);
  }
  /** The doctor's most-used diagnoses, shown first in the diagnosis picker (DIG-53). */
  diagnosisFavourites(): Promise<DiagnosisFavourite[]> {
    return this.request('GET', '/diagnoses/favourites');
  }
  /** Medicine catalogue and the doctor's order sets (DIG-69). Indicative, generic names only. */
  medicines(): Promise<MedicineCatalogue> {
    return this.request('GET', '/medicines');
  }
  /** The doctor's most-prescribed catalogue medicines (DIG-69). */
  medicineFavourites(): Promise<MedicineFavourite[]> {
    return this.request('GET', '/medicines/favourites');
  }
  /** The A4 summary as data, for the print-copy editor (DIG-73). */
  summary(visitId: string): Promise<SummaryDocument> {
    return this.request('GET', `/visits/${encodeURIComponent(visitId)}/summary`);
  }
  /** The A4 PDF of the latest version (DIG-72): stored for a signed visit, live for a draft. */
  summaryPdf(visitId: string, o: { hide?: string[]; custom?: boolean } = {}): Promise<Uint8Array> {
    // DIG-104: sections left off this print; without `hide` the doctor's default applies.
    const q = new URLSearchParams();
    if (o.hide) q.set('hide', o.hide.join(','));
    if (o.custom) q.set('custom', '1');
    const query = q.toString();
    return this.binary(
      'GET',
      `/visits/${encodeURIComponent(visitId)}/summary.pdf${query ? `?${query}` : ''}`,
    );
  }
  /** DIG-104: my default sections left off printouts. */
  printSections(): Promise<PrintSections> {
    return this.request('GET', '/me/print-sections');
  }
  savePrintSections(hidden: string[]): Promise<PrintSections> {
    return this.request('PUT', '/me/print-sections', true, { hidden });
  }
  /** The one-page spectacle prescription (DIG-105); 404 no_glasses when the visit has none. */
  glassesPdf(visitId: string): Promise<Uint8Array> {
    return this.binary('GET', `/visits/${encodeURIComponent(visitId)}/glasses.pdf`);
  }
  /** A reworded printout (DIG-73): not saved, not written back to the visit. */
  printCopyPdf(visitId: string, input: PrintCopyInput): Promise<Uint8Array> {
    return this.binary('POST', `/visits/${encodeURIComponent(visitId)}/print-copy`, input);
  }
  /** The latest version, or (DIG-49) an earlier one, read-only. */
  visit(id: string, version?: number): Promise<VisitDetail> {
    const q = version ? `?version=${version}` : '';
    return this.request('GET', `/visits/${encodeURIComponent(id)}${q}`);
  }
  /** DIG-42: the app's usage events (ids and numbers only). */
  sendUsageEvents(batch: AppEventBatch): Promise<{ recorded: number }> {
    return this.request('POST', '/usage-events', true, batch);
  }
  /** DIG-45: crash, error and freeze reports (scrubbed; no patient data). */
  sendCrashReports(batch: CrashReportBatch): Promise<{ recorded: number }> {
    return this.request('POST', '/crash-reports', true, batch);
  }
  /** DIG-49: what can be shown as a trend for this patient (labs, IOP). */
  trends(patientId: string): Promise<TrendOption[]> {
    return this.request('GET', `/patients/${encodeURIComponent(patientId)}/trends`);
  }
  trend(patientId: string, code: string): Promise<Trend> {
    return this.request(
      'GET',
      `/patients/${encodeURIComponent(patientId)}/trends/${encodeURIComponent(code)}`,
    );
  }

  /** DIG-56/57: the visit's dictations with their transcripts (the live stream is on /ws). */
  dictations(visitId: string): Promise<Dictation[]> {
    return this.request('GET', `/visits/${encodeURIComponent(visitId)}/dictations`);
  }
  /** DIG-55: dictated or scanned values waiting for the doctor on this visit. */
  proposals(visitId: string): Promise<FieldProposal[]> {
    return this.request('GET', `/visits/${encodeURIComponent(visitId)}/proposals`);
  }
  /** DIG-55: accept, edit or reject proposals; accepted values go into the note, confirmed. */
  decideProposals(
    visitId: string,
    input: ProposalDecisionsInput,
  ): Promise<{ proposals: FieldProposal[]; visit: VisitDetail }> {
    return this.request('POST', `/visits/${encodeURIComponent(visitId)}/proposals/decisions`, true, input);
  }
  /** DIG-65: the patient's lab and narrative reports, newest first. */
  reports(patientId: string): Promise<PatientReport[]> {
    return this.request('GET', `/patients/${encodeURIComponent(patientId)}/reports`);
  }
  report(id: string): Promise<PatientReport> {
    return this.request('GET', `/reports/${encodeURIComponent(id)}`);
  }
  /** DIG-62: pages scanned in this visit, oldest first. */
  visitScans(visitId: string): Promise<VisitScan[]> {
    return this.request('GET', `/visits/${encodeURIComponent(visitId)}/scans`);
  }
  /** DIG-63: the text read from a scan, a confidence per line, and how each OCR engine did. */
  scanReading(scanId: string): Promise<ScanReading> {
    return this.request('GET', `/scans/${encodeURIComponent(scanId)}/reading`);
  }
  /** DIG-62: uploads scanned pages to the visit; a retry with the same clientUploadId is stored once. */
  async uploadScan(
    visitId: string,
    input: { clientUploadId: string; files: { name: string; data: Blob }[] },
  ): Promise<VisitScan> {
    const form = new FormData();
    form.append('clientUploadId', input.clientUploadId);
    for (const f of input.files) form.append('files', f.data, f.name);
    return this.request('POST', `/visits/${encodeURIComponent(visitId)}/scans`, true, form, 120_000);
  }
  /**
   * DIG-78: feedback from any screen: a typed note, a voice note (16 kHz PCM; turned into text on
   * the server, audio not kept), or both.
   */
  sendFeedback(input: {
    screen: string;
    appVersion: string;
    note: string | null;
    voice: Blob | null;
  }): Promise<FeedbackResult> {
    const form = new FormData();
    form.append('screen', input.screen);
    form.append('appVersion', input.appVersion);
    if (input.note) form.append('note', input.note);
    if (input.voice) form.append('voice', input.voice, 'voice.pcm');
    return this.request('POST', '/feedback', true, form, 60_000);
  }
  /** DIG-107: the doctor's own tap-to-add lists (only the ones changed). */
  pickLists(): Promise<PickListCustom[]> {
    return this.request('GET', '/me/pick-lists');
  }
  /** DIG-107: saves one list; the server keeps the newest change and answers with it. */
  savePickList(list: PickListId, u: PickListUpdate): Promise<PickListCustom> {
    return this.request('PUT', `/me/pick-lists/${encodeURIComponent(list)}`, true, u);
  }
  /** DIG-92: the optional "worked / didn't work" answer after Sign & save; a resend replaces it. */
  sendConsultFeedback(
    visitId: string,
    input: {
      outcome: ConsultFeedbackOutcome;
      areas: ConsultFeedbackArea[];
      note: string | null;
      voice: Blob | null;
    },
  ): Promise<ConsultFeedbackResult> {
    const form = new FormData();
    form.append('outcome', input.outcome);
    if (input.areas.length) form.append('areas', input.areas.join(','));
    if (input.note) form.append('note', input.note);
    if (input.voice) form.append('voice', input.voice, 'voice.pcm');
    return this.request('POST', `/visits/${encodeURIComponent(visitId)}/feedback`, true, form, 60_000);
  }
  /** DIG-94: photos on this visit, oldest first (view one with reportFile). */
  visitPhotos(visitId: string): Promise<VisitPhoto[]> {
    return this.request('GET', `/visits/${encodeURIComponent(visitId)}/photos`);
  }
  /** DIG-94: one photo on the visit; a retry with the same clientUploadId is stored once. */
  async uploadPhoto(
    visitId: string,
    input: {
      clientUploadId: string;
      file: { name: string; data: Blob };
    } & PhotoDetails,
  ): Promise<VisitPhoto> {
    const form = new FormData();
    form.append('photoType', input.photoType);
    if (input.eye) form.append('eye', input.eye);
    // DIG-132: clinical photos name their body site (and side).
    if (input.bodySite) form.append('bodySite', input.bodySite);
    if (input.side) form.append('side', input.side);
    form.append('clientUploadId', input.clientUploadId);
    form.append('files', input.file.data, input.file.name);
    return this.request('POST', `/visits/${encodeURIComponent(visitId)}/photos`, true, form, 120_000);
  }
  /** DIG-132: the patient's photos across visits, oldest visit first; with a site, that site only. */
  patientPhotos(patientId: string, site?: BodySite): Promise<PatientPhoto[]> {
    const q = site ? `?site=${encodeURIComponent(site)}` : '';
    return this.request('GET', `/patients/${encodeURIComponent(patientId)}/photos${q}`);
  }
  /** DIG-94: removes a photo from a draft visit (the visit's own doctor only). */
  async removePhoto(id: string): Promise<void> {
    await this.request('DELETE', `/photos/${encodeURIComponent(id)}`);
  }
  /** The stored report (or scan): a PDF, or a JPG/PNG photo. */
  reportFile(id: string): Promise<Uint8Array> {
    return this.binary('GET', `/reports/${encodeURIComponent(id)}/file`, undefined, '*/*');
  }
  /** DIG-67: confirm the values read from a lab report (edit, reject or add lines). */
  confirmLab(id: string, input: LabConfirmInput): Promise<PatientReport> {
    return this.request('PUT', `/reports/${encodeURIComponent(id)}/lab`, true, input);
  }
  /** DIG-67: earlier confirmed results of the report's tests, for the sparklines. */
  labHistory(id: string): Promise<LabHistory[]> {
    return this.request('GET', `/reports/${encodeURIComponent(id)}/history`);
  }
  /**
   * DIG-65: uploads a report (one PDF, or 1–10 photos). The phone picks clientUploadId, so a
   * retried upload is stored once.
   */
  async uploadReport(
    patientId: string,
    input: {
      kind: ReportKind;
      visitId: string | null;
      clientUploadId: string;
      /** Blob-like file contents with a file name; on the phone, expo-file-system `File`s. */
      files: { name: string; data: Blob }[];
    },
  ): Promise<PatientReport> {
    const form = new FormData();
    form.append('kind', input.kind);
    form.append('clientUploadId', input.clientUploadId);
    if (input.visitId) form.append('visitId', input.visitId);
    // Expo's fetch (the app's global fetch) reads Blob-like parts; it does not support React
    // Native's { uri, name, type } file parts and failed before sending (1 Dec 2026).
    for (const f of input.files) form.append('files', f.data, f.name);
    return this.request('POST', `/patients/${encodeURIComponent(patientId)}/reports`, true, form, 120_000);
  }

  /** A binary (PDF) response; errors are JSON like every other call. */
  private async binary(
    method: string,
    path: string,
    body?: object,
    accept = 'application/pdf',
  ): Promise<Uint8Array> {
    const token = await this.getToken();
    if (!token) throw new ApiError(401, 'not_signed_in', 'Please sign in');
    const headers: Record<string, string> = { Accept: accept, Authorization: `Bearer ${token}` };
    if (body) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs * 2);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        signal: controller.signal,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    } catch {
      throw new ApiError(0, 'network', 'Offline — try again when connected');
    } finally {
      clearTimeout(timer);
    }
    const b = ((await res.json().catch(() => null)) ?? {}) as { code?: string; message?: string };
    throw new ApiError(res.status, b.code ?? `http_${res.status}`, b.message ?? 'Something went wrong');
  }

  private async request<T>(
    method: string,
    path: string,
    auth = true,
    body?: object,
    timeoutMs = this.timeoutMs,
  ): Promise<T> {
    const multipart = body instanceof FormData;
    const headers: Record<string, string> = { Accept: 'application/json' };
    // Multipart: fetch sets the content type with its boundary.
    if (body && !multipart) headers['Content-Type'] = 'application/json';
    if (auth) {
      const token = await this.getToken();
      if (!token) throw new ApiError(401, 'not_signed_in', 'Please sign in');
      headers.Authorization = `Bearer ${token}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        signal: controller.signal,
        ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ApiError(0, 'network', 'Offline — will retry');
    } finally {
      clearTimeout(timer);
    }
    const payload: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const b = (payload ?? {}) as { code?: string; message?: string } & Record<string, unknown>;
      if (res.status === 401 && b.code && SESSION_ENDING_CODES.has(b.code))
        await this.onSessionEnded?.(b.code);
      const { code, message, ...details } = b;
      throw new ApiError(
        res.status,
        code ?? `http_${res.status}`,
        message ?? 'Something went wrong',
        details,
      );
    }
    return payload as T;
  }
}
