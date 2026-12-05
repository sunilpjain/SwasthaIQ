import type {
  CaptureSource,
  Diagnosis,
  InvestigationOrder,
  RxLineInput,
  VisitAmendmentInput,
  VisitDetail,
  VisitDraftInput,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { splitKey } from '@swasthyaiq/shared';

/**
 * One consult draft on the phone (DIG-50). Edits autosave shortly after typing stops: only the
 * changed fields are sent, each with the device time of its edit, so the server keeps the newest
 * edit even if saves arrive out of order (DIG-41). Unsaved edits stay in memory and are retried;
 * keeping them across an app restart is DIG-44 (encrypted offline drafts).
 */

export const SAVE_DEBOUNCE_MS = 1_500;
export const RETRY_MS = 10_000;

export interface DraftField {
  value: string;
  source: CaptureSource;
  confirmed: boolean;
  /** Device time of the last edit (ISO). */
  updatedAt: string;
}

/** 'editing': a signed visit reopened for an edit (DIG-97); nothing autosaves, the edit is saved as a new version. */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'offline' | 'error' | 'signed' | 'editing';

export interface DraftState {
  visitId: string;
  patientId: string;
  fields: Record<string, DraftField>;
  investigations: InvestigationOrder[];
  /** Diagnoses with their tags (DIG-53); at least one is needed to sign. */
  diagnoses: Diagnosis[];
  /** The prescription (DIG-70), saved whole like the diagnoses. */
  rxLines: RxLineInput[];
  followUp: string | null;
  status: SaveStatus;
  lastSavedAt: string | null;
  /** Number of edits not yet saved. */
  unsaved: number;
}

/** The list parts a dictated proposal can add to (DIG-59). */
export type ListKind = 'rx_line' | 'investigation' | 'diagnosis' | 'follow_up';

type DraftApi = { saveDraft(visitId: string, input: VisitDraftInput): Promise<VisitDetail> };

interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class DraftStore {
  private current: DraftState;
  private listeners = new Set<(s: DraftState) => void>();
  private dirtyFields = new Set<string>();
  private investigationsAt: string | null = null;
  private diagnosesAt: string | null = null;
  private rxAt: string | null = null;
  private followUpDirty = false;
  private timer: unknown = null;
  private saving: Promise<void> | null = null;
  private again = false;
  /** The visit exists on the server: opened from there, or saved once from this phone. */
  private onServer: boolean;
  /** DIG-97: editing a signed visit. Edits stay on the phone until saved as an amendment. */
  private readonly editing: boolean;
  private readonly original: Pick<
    DraftState,
    'fields' | 'investigations' | 'diagnoses' | 'rxLines' | 'followUp'
  >;

  constructor(
    private readonly api: DraftApi,
    init: { visitId: string; patientId: string; existing?: VisitDetail; edit?: boolean },
    private readonly now: () => Date = () => new Date(),
    private readonly timers: Timers = realTimers,
  ) {
    const fields: Record<string, DraftField> = {};
    for (const f of init.existing?.fields ?? []) {
      fields[`${f.section}.${f.key}`] = {
        value: f.value,
        source: f.source,
        confirmed: f.confirmed,
        updatedAt: init.existing?.signedAt ?? '1970-01-01T00:00:00.000Z',
      };
    }
    this.current = {
      visitId: init.visitId,
      patientId: init.patientId,
      fields,
      investigations: init.existing?.investigations ?? [],
      diagnoses: init.existing?.diagnoses ?? [],
      rxLines: (init.existing?.rxLines ?? []).map(({ medicineBrand: _brand, ...l }) => l),
      followUp: init.existing?.followUp ?? null,
      status: init.edit ? 'editing' : init.existing ? 'saved' : 'idle',
      lastSavedAt: null,
      unsaved: 0,
    };
    this.editing = !!init.edit;
    this.onServer = !!init.existing;
    const { fields: f, investigations, diagnoses, rxLines, followUp } = this.current;
    this.original = { fields: f, investigations, diagnoses, rxLines, followUp };
  }

  /**
   * DIG-97: what changed since the signed (or latest) version, as an amendment body; null when
   * nothing changed. Fields typed back to their old value don't count.
   */
  amendment(id: string, reason?: string): VisitAmendmentInput | null {
    const o = this.original;
    const c = this.current;
    const input: VisitAmendmentInput = { id };
    if (reason?.trim()) input.reason = reason.trim();
    const fields = [...this.dirtyFields]
      .filter((k) => (c.fields[k]?.value ?? '') !== (o.fields[k]?.value ?? ''))
      .map((k) => {
        const f = c.fields[k]!;
        return { ...splitKey(k), value: f.value, source: f.source, confirmed: true };
      });
    if (fields.length) input.fields = fields;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    if (!same(c.diagnoses, o.diagnoses)) input.diagnoses = c.diagnoses;
    if (!same(c.investigations, o.investigations)) input.investigations = c.investigations;
    if (!same(c.rxLines, o.rxLines)) input.rxLines = c.rxLines;
    if (c.followUp !== o.followUp) input.followUp = c.followUp;
    const changed =
      input.fields ||
      input.diagnoses ||
      input.investigations ||
      input.rxLines ||
      input.followUp !== undefined;
    return changed ? input : null;
  }

  get state(): DraftState {
    return this.current;
  }

  subscribe(listener: (s: DraftState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  value(key: string): string {
    return this.current.fields[key]?.value ?? '';
  }

  /** A typed edit: source Typed, confirmed (the doctor wrote it). */
  setField(key: string, value: string): void {
    if (this.current.status === 'signed') return;
    this.dirtyFields.add(key);
    this.set({
      fields: {
        ...this.current.fields,
        [key]: { value, source: 'typed', confirmed: true, updatedAt: this.now().toISOString() },
      },
    });
    this.schedule();
  }

  setInvestigations(list: InvestigationOrder[]): void {
    if (this.current.status === 'signed') return;
    this.investigationsAt = this.now().toISOString();
    this.set({ investigations: list });
    this.schedule();
  }

  setDiagnoses(list: Diagnosis[]): void {
    if (this.current.status === 'signed') return;
    this.diagnosesAt = this.now().toISOString();
    this.set({ diagnoses: list });
    this.schedule();
  }

  setRxLines(list: RxLineInput[]): void {
    if (this.current.status === 'signed') return;
    this.rxAt = this.now().toISOString();
    this.set({ rxLines: list });
    this.schedule();
  }

  setFollowUp(date: string | null): void {
    if (this.current.status === 'signed') return;
    this.followUpDirty = true;
    this.set({ followUp: date });
    this.schedule();
  }

  /**
   * DIG-55: the doctor decided dictated or scanned proposals, and the server wrote the accepted
   * values into the note. Take those fields as the server now has them; a local edit to the same
   * field waiting to save is dropped, since the decision came after it.
   */
  absorb(visit: VisitDetail, keys: string[]): void {
    const fields = { ...this.current.fields };
    for (const k of keys) {
      const f = visit.fields.find((x) => `${x.section}.${x.key}` === k);
      if (!f) continue;
      fields[k] = {
        value: f.value,
        source: f.source,
        confirmed: f.confirmed,
        updatedAt: this.now().toISOString(),
      };
      this.dirtyFields.delete(k);
    }
    this.set({ fields, unsaved: this.pendingCount() });
  }

  /**
   * DIG-59: accepted dictated medicines, tests, diagnoses or a follow-up were added on the server.
   * Take those lists as the server now has them; a local change to the same list waiting to save
   * is dropped, since the decision came after it.
   */
  absorbLists(visit: VisitDetail, kinds: ReadonlySet<ListKind>): void {
    const patch: Partial<DraftState> = {};
    if (kinds.has('diagnosis')) {
      patch.diagnoses = visit.diagnoses;
      this.diagnosesAt = null;
    }
    if (kinds.has('investigation')) {
      patch.investigations = visit.investigations;
      this.investigationsAt = null;
    }
    if (kinds.has('rx_line')) {
      patch.rxLines = visit.rxLines.map(({ medicineBrand: _brand, ...l }) => l);
      this.rxAt = null;
    }
    if (kinds.has('follow_up')) {
      patch.followUp = visit.followUp;
      this.followUpDirty = false;
    }
    this.set({ ...patch, unsaved: this.pendingCount() });
  }

  /** After a successful sign: read-only from now on, nothing more is saved. */
  markSigned(): void {
    if (this.timer) this.timers.clear(this.timer);
    this.timer = null;
    this.set({ status: 'signed' });
  }

  /** "Save draft" button, leaving the screen, or the app going to the background. */
  flush(): Promise<void> {
    if (this.timer) this.timers.clear(this.timer);
    this.timer = null;
    return this.save();
  }

  /**
   * DIG-56: makes sure the visit exists on the server, saving an empty draft if nothing has been
   * typed yet (dictation needs the visit before it can start). Resolves false when the save failed,
   * e.g. offline; the caller retries.
   */
  async ensureSaved(): Promise<boolean> {
    await this.flush();
    if (this.onServer) return true;
    if (this.saving) await this.saving;
    if (this.onServer || this.current.status === 'signed') return true;
    return this.send();
  }

  dispose(): void {
    if (this.timer) this.timers.clear(this.timer);
    this.timer = null;
    this.listeners.clear();
  }

  private schedule(delay = SAVE_DEBOUNCE_MS): void {
    if (this.editing) {
      this.set({ unsaved: this.pendingCount() });
      return;
    }
    if (this.timer) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = null;
      void this.save();
    }, delay);
  }

  private pendingCount(): number {
    return (
      this.dirtyFields.size +
      (this.investigationsAt ? 1 : 0) +
      (this.diagnosesAt ? 1 : 0) +
      (this.rxAt ? 1 : 0) +
      (this.followUpDirty ? 1 : 0)
    );
  }

  private save(): Promise<void> {
    if (this.saving) {
      this.again = true;
      return this.saving;
    }
    if (this.editing || this.pendingCount() === 0 || this.current.status === 'signed') {
      return Promise.resolve();
    }
    this.saving = this.send()
      .then(() => undefined)
      .finally(() => {
        this.saving = null;
        if (this.again) {
          this.again = false;
          if (this.pendingCount() > 0) void this.save();
        }
      });
    return this.saving;
  }

  /** True when the server took the save. */
  private async send(): Promise<boolean> {
    // Snapshot what is being sent; edits made while the request is in flight stay dirty.
    const sent = [...this.dirtyFields].map((k) => [k, this.current.fields[k]!] as const);
    const investigationsAt = this.investigationsAt;
    const investigations = this.current.investigations;
    const diagnosesAt = this.diagnosesAt;
    const diagnoses = this.current.diagnoses;
    const rxAt = this.rxAt;
    const rxLines = this.current.rxLines;
    const followUpDirty = this.followUpDirty;
    const followUp = this.current.followUp;

    const input: VisitDraftInput = { patientId: this.current.patientId };
    if (sent.length) {
      input.fields = sent.map(([k, f]) => ({
        ...splitKey(k),
        value: f.value,
        source: f.source,
        confirmed: f.confirmed,
        clientUpdatedAt: f.updatedAt,
      }));
    }
    if (investigationsAt) {
      input.investigations = investigations;
      input.investigationsClientUpdatedAt = investigationsAt;
    }
    if (diagnosesAt) {
      input.diagnoses = diagnoses;
      input.diagnosesClientUpdatedAt = diagnosesAt;
    }
    if (rxAt) {
      input.rxLines = rxLines;
      input.rxClientUpdatedAt = rxAt;
    }
    if (followUpDirty) input.followUp = followUp;

    this.set({ status: 'saving', unsaved: this.pendingCount() });
    try {
      await this.api.saveDraft(this.current.visitId, input);
      this.onServer = true;
      for (const [k, f] of sent) {
        if (this.current.fields[k]?.updatedAt === f.updatedAt) this.dirtyFields.delete(k);
      }
      if (this.investigationsAt === investigationsAt) this.investigationsAt = null;
      if (this.diagnosesAt === diagnosesAt) this.diagnosesAt = null;
      if (this.rxAt === rxAt) this.rxAt = null;
      if (followUpDirty && this.current.followUp === followUp) this.followUpDirty = false;
      this.set({ status: 'saved', lastSavedAt: this.now().toISOString(), unsaved: this.pendingCount() });
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'visit_signed') {
        this.onServer = true;
        this.set({ status: 'signed', unsaved: this.pendingCount() });
        return true;
      }
      const offline = e instanceof ApiError && e.code === 'network';
      this.set({ status: offline ? 'offline' : 'error', unsaved: this.pendingCount() });
      if (this.pendingCount() > 0) this.schedule(RETRY_MS);
      return false;
    }
  }

  private set(patch: Partial<DraftState>): void {
    this.current = { ...this.current, ...patch };
    for (const l of this.listeners) l(this.current);
  }
}

/** "Draft saved 10:45 am", "Saving…", "Offline · 3 changes will save when you’re back online". */
export function saveStatusLine(s: DraftState, time: (iso: string) => string): string {
  switch (s.status) {
    case 'saving':
      return 'Saving…';
    case 'saved':
      return s.lastSavedAt ? `Draft saved ${time(s.lastSavedAt)}` : 'Draft saved';
    case 'offline':
      return `Offline · ${s.unsaved} change${s.unsaved === 1 ? '' : 's'} will save when you’re back online`;
    case 'error':
      return 'Not saved yet · retrying';
    case 'signed':
      return 'This visit is signed and read-only';
    case 'editing':
      return 'Editing the signed note · saved as a new version when you tap Save';
    default:
      return 'Changes save automatically';
  }
}
