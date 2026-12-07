import {
  REPORT_MAX_BYTES,
  REPORT_MAX_PAGES,
  type PatientReport,
  type ReportMimeType,
  type PhotoEye,
  type PhotoType,
  type UploadKind,
  type VisitPhoto,
  type VisitScan,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';

/**
 * DIG-65: reports waiting to upload. A report is copied into the app's own storage and queued
 * first, so it survives no signal and an app restart; the queue then uploads in order. Each
 * upload carries its own id, so a retry after a lost response is stored once on the server.
 * The queue (files included) is wiped on sign-out.
 */

export interface PickedFile {
  uri: string;
  name: string;
  type: ReportMimeType;
  size: number;
}

/** waiting: not tried yet or will retry; offline: no connection; failed: the server refused it. */
export type UploadState = 'waiting' | 'uploading' | 'offline' | 'failed';

export interface QueuedUpload {
  clientUploadId: string;
  patientId: string;
  visitId: string | null;
  /** DIG-62: 'scan' = pages scanned in a consult, always with their visit. DIG-94: so is 'photo'. */
  kind: UploadKind;
  /** DIG-94: what the photo shows (kind 'photo' only). */
  photo?: { photoType: PhotoType; eye: PhotoEye | null };
  files: PickedFile[];
  createdAt: string;
  state: UploadState;
  /** Why it failed, for the doctor. */
  message: string | null;
  tries: number;
}

/** Where the queue and its files live (the app's document folder on the phone; memory in tests). */
export interface UploadStore {
  load(): Promise<QueuedUpload[]>;
  save(list: QueuedUpload[]): Promise<void>;
  /** Copies the picked files into the app's storage and returns the copies. */
  keep(id: string, files: PickedFile[]): Promise<PickedFile[]>;
  drop(id: string): Promise<void>;
  wipe(): Promise<void>;
}

/** What the server keeps: a report, a visit's scanned pages, or a photo on the visit. */
export type Uploaded = PatientReport | VisitScan | VisitPhoto;

export type SendUpload = (u: QueuedUpload) => Promise<Uploaded>;

/** A visit is created on its first draft save; until then the server doesn't know it (404). */
const VISIT_WAIT_TRIES = 5;

/** null when the files can be uploaded; otherwise the reason for the doctor. */
export function checkFiles(files: PickedFile[]): string | null {
  if (!files.length) return 'Nothing was picked.';
  const pdfs = files.filter((f) => f.type === 'application/pdf');
  if (pdfs.length && files.length > 1) return 'Add a PDF on its own.';
  if (files.length > REPORT_MAX_PAGES) return `A report can have at most ${REPORT_MAX_PAGES} photos.`;
  const bytes = files.reduce((n, f) => n + f.size, 0);
  if (bytes > REPORT_MAX_BYTES) return 'A report can be at most 10 MB. Use fewer or smaller photos.';
  return null;
}

export class ReportUploadQueue {
  private list: QueuedUpload[] = [];
  private ready: Promise<void> | null = null;
  private flushing: Promise<void> | null = null;
  private listeners = new Set<() => void>();

  constructor(
    private readonly store: UploadStore,
    private readonly send: SendUpload,
    private readonly newId: () => string,
    private readonly onUploaded: (r: Uploaded) => void = () => undefined,
  ) {}

  /** Loads what was queued before the app last closed. */
  init(): Promise<void> {
    this.ready ??= this.store.load().then((l) => {
      // An upload cut off by the app closing is simply tried again.
      this.list = l.map((u) => (u.state === 'uploading' ? { ...u, state: 'waiting' } : u));
      this.emit();
    });
    return this.ready;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Queued uploads, oldest first; one patient's when patientId is given. */
  pending(patientId?: string): QueuedUpload[] {
    return this.list.filter((u) => !patientId || u.patientId === patientId);
  }

  async add(input: {
    patientId: string;
    visitId: string | null;
    kind: UploadKind;
    files: PickedFile[];
    photo?: QueuedUpload['photo'];
  }): Promise<QueuedUpload> {
    if (input.kind === 'scan' && !input.visitId) throw new Error('Scanned pages belong to a visit.');
    if (input.kind === 'photo') {
      if (!input.visitId || !input.photo) throw new Error('A photo belongs to a visit and needs a type.');
      if (input.files.length !== 1) throw new Error('Add one photo at a time.');
      if (input.files[0]?.type === 'application/pdf') throw new Error('Photos must be JPG or PNG.');
    }
    const problem = checkFiles(input.files);
    if (problem) throw new Error(problem);
    await this.init();
    const id = this.newId();
    const files = await this.store.keep(id, input.files);
    const u: QueuedUpload = {
      clientUploadId: id,
      patientId: input.patientId,
      visitId: input.visitId,
      kind: input.kind,
      ...(input.photo ? { photo: input.photo } : {}),
      files,
      createdAt: new Date().toISOString(),
      state: 'waiting',
      message: null,
      tries: 0,
    };
    this.list = [...this.list, u];
    await this.persist();
    void this.flush();
    return u;
  }

  /** Uploads what is waiting, in order. Stops at the first sign of no connection. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  async retry(id: string): Promise<void> {
    this.update(id, { state: 'waiting', message: null });
    await this.persist();
    await this.flush();
  }

  async remove(id: string): Promise<void> {
    this.list = this.list.filter((u) => u.clientUploadId !== id);
    await this.store.drop(id);
    await this.persist();
  }

  /** Sign-out: forget every queued report and delete the copies. */
  async clear(): Promise<void> {
    this.list = [];
    await this.store.wipe();
    this.emit();
  }

  private async run(): Promise<void> {
    await this.init();
    for (const u of [...this.list]) {
      if (u.state === 'failed') continue;
      if (!this.list.some((x) => x.clientUploadId === u.clientUploadId)) continue; // removed meanwhile
      this.update(u.clientUploadId, { state: 'uploading' });
      try {
        const report = await this.send(this.get(u.clientUploadId) ?? u);
        this.list = this.list.filter((x) => x.clientUploadId !== u.clientUploadId);
        await this.store.drop(u.clientUploadId);
        await this.persist();
        this.onUploaded(report);
      } catch (err) {
        const stop = await this.handleError(u, err);
        await this.persist();
        if (stop) return;
      }
    }
  }

  /** Records what went wrong; true when the rest of the queue should wait too. */
  private async handleError(u: QueuedUpload, err: unknown): Promise<boolean> {
    const e = err instanceof ApiError ? err : new ApiError(0, 'network', 'Offline');
    const tries = u.tries + 1;
    if (e.status === 0) {
      this.update(u.clientUploadId, { state: 'offline', tries, message: null });
      return true;
    }
    if (e.status === 404 && u.visitId && e.code === 'not_found') {
      // The visit's first draft save hasn't reached the server yet; after a few tries, add the
      // report to the patient without the visit rather than lose it. Scanned pages have no home
      // but their visit, so they keep waiting for it.
      this.update(u.clientUploadId, {
        state: 'waiting',
        tries,
        visitId: tries >= VISIT_WAIT_TRIES && u.kind !== 'scan' && u.kind !== 'photo' ? null : u.visitId,
        message: null,
      });
      return false;
    }
    if (e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500) {
      this.update(u.clientUploadId, { state: 'waiting', tries, message: null });
      return true;
    }
    this.update(u.clientUploadId, { state: 'failed', tries, message: e.message });
    return false;
  }

  private get(id: string): QueuedUpload | undefined {
    return this.list.find((u) => u.clientUploadId === id);
  }

  private update(id: string, patch: Partial<QueuedUpload>): void {
    this.list = this.list.map((u) => (u.clientUploadId === id ? { ...u, ...patch } : u));
    this.emit();
  }

  private async persist(): Promise<void> {
    await this.store.save(this.list);
    this.emit();
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
