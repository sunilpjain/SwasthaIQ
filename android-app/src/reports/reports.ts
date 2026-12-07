import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';
import { api } from '../auth/SessionProvider';
import { ReportUploadQueue, type PickedFile, type QueuedUpload, type UploadStore } from './upload-queue';

/**
 * DIG-65: the app's one report upload queue. Queued reports live in the app's own document
 * folder (not shared storage, not the cache the system may clear) until they are uploaded, and
 * are deleted on sign-out. File names carry the upload id only, never the patient's name.
 */

const root = () => new Directory(Paths.document, 'report-uploads');

function ensureDir(dir: Directory): Directory {
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

const EXT: Record<PickedFile['type'], string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export const fileUploadStore: UploadStore = {
  async load() {
    const f = new File(root(), 'queue.json');
    if (!f.exists) return [];
    try {
      return JSON.parse(await f.text()) as QueuedUpload[];
    } catch {
      return [];
    }
  },
  async save(list) {
    const f = new File(ensureDir(root()), 'queue.json');
    if (!f.exists) f.create();
    await f.write(JSON.stringify(list));
  },
  async keep(id, files) {
    const dir = ensureDir(new Directory(ensureDir(root()), id));
    const copies: PickedFile[] = [];
    for (const [i, f] of files.entries()) {
      const name = `${i + 1}.${EXT[f.type]}`;
      const dest = new File(dir, name);
      if (dest.exists) dest.delete();
      await new File(f.uri).copy(dest);
      copies.push({ ...f, uri: dest.uri, name });
    }
    return copies;
  },
  async drop(id) {
    const dir = new Directory(root(), id);
    if (dir.exists) dir.delete();
  },
  async wipe() {
    const dir = root();
    if (dir.exists) dir.delete();
  },
};

/** Reports (and scans) uploaded this run, so a card can show them before its next refresh. */
type UploadedListener = (patientId: string) => void;
const uploadedListeners = new Set<UploadedListener>();

export const reportUploads = new ReportUploadQueue(
  fileUploadStore,
  (u) => {
    // expo-file-system Files are Blob-like: Expo's fetch reads their bytes into the upload.
    const files = u.files.map((f) => ({ name: f.name, data: new File(f.uri) as unknown as Blob }));
    if (u.kind === 'photo') {
      // DIG-94: add() refuses a photo without its visit and type.
      if (!u.photo || !files[0]) throw new Error('A photo needs its type and file.');
      return api.uploadPhoto(u.visitId ?? '', {
        clientUploadId: u.clientUploadId,
        photoType: u.photo.photoType,
        eye: u.photo.eye,
        file: files[0],
      });
    }
    if (u.kind === 'scan') {
      // DIG-62: add() refuses a scan without its visit.
      return api.uploadScan(u.visitId ?? '', { clientUploadId: u.clientUploadId, files });
    }
    return api.uploadReport(u.patientId, {
      kind: u.kind,
      visitId: u.visitId,
      clientUploadId: u.clientUploadId,
      files,
    });
  },
  () => Crypto.randomUUID(),
  (r) => {
    for (const fn of uploadedListeners) fn(r.patientId);
  },
);

/** A report changed on the server (e.g. its values were confirmed): cards for the patient refresh. */
export function notifyReportsChanged(patientId: string): void {
  for (const fn of uploadedListeners) fn(patientId);
}

export function onReportUploaded(fn: UploadedListener): () => void {
  uploadedListeners.add(fn);
  return () => uploadedListeners.delete(fn);
}

const RETRY_MS = 30_000;
let timer: ReturnType<typeof setInterval> | null = null;

/** Loads the saved queue and keeps trying: every 30 s while something waits, and on return to the app. */
export function startReportUploads(): () => void {
  void reportUploads.init().then(() => reportUploads.flush());
  if (!timer) {
    timer = setInterval(() => {
      if (reportUploads.pending().some((u) => u.state !== 'failed')) void reportUploads.flush();
    }, RETRY_MS);
  }
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') void reportUploads.flush();
  });
  return () => {
    sub.remove();
    if (timer) clearInterval(timer);
    timer = null;
  };
}

/** Sign-out wipe: queued reports hold patient documents. */
export function clearReportUploads(): void {
  void reportUploads.clear().catch(() => undefined);
}
