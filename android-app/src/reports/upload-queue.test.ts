import type { PatientReport } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import {
  checkFiles,
  ReportUploadQueue,
  type PickedFile,
  type QueuedUpload,
  type UploadStore,
} from './upload-queue';

const jpg = (size = 1000, n = 1): PickedFile => ({
  uri: `file:///picked/${n}.jpg`,
  name: `${n}.jpg`,
  type: 'image/jpeg',
  size,
});
const pdf: PickedFile = { uri: 'file:///picked/r.pdf', name: 'r.pdf', type: 'application/pdf', size: 5000 };

function memoryStore(initial: QueuedUpload[] = []) {
  let saved = initial;
  const kept = new Map<string, PickedFile[]>();
  const store: UploadStore & { saved: () => QueuedUpload[]; kept: typeof kept } = {
    load: async () => saved,
    save: async (l) => {
      saved = l;
    },
    keep: async (id, files) => {
      const copies = files.map((f, i) => ({ ...f, uri: `file:///app/uploads/${id}/${i}` }));
      kept.set(id, copies);
      return copies;
    },
    drop: async (id) => {
      kept.delete(id);
    },
    wipe: async () => {
      kept.clear();
      saved = [];
    },
    saved: () => saved,
    kept,
  };
  return store;
}

const report = { id: 'r1' } as PatientReport;
let n = 0;
const ids = () => `id-${++n}`;

describe('report upload queue (DIG-65)', () => {
  beforeEach(() => {
    n = 0;
  });

  it('checks size, page count and mixing a PDF with photos', () => {
    expect(checkFiles([jpg()])).toBeNull();
    expect(checkFiles([pdf])).toBeNull();
    expect(checkFiles([])).toMatch(/Nothing/);
    expect(checkFiles([pdf, jpg()])).toMatch(/PDF on its own/);
    expect(checkFiles(Array.from({ length: 11 }, (_, i) => jpg(100, i)))).toMatch(/at most 10 photos/);
    expect(checkFiles([jpg(6 * 1024 * 1024, 1), jpg(5 * 1024 * 1024, 2)])).toMatch(/10 MB/);
  });

  it('copies the files, uploads them with the upload id and forgets them once stored', async () => {
    const store = memoryStore();
    const send = jest.fn().mockResolvedValue(report);
    const uploaded = jest.fn();
    const q = new ReportUploadQueue(store, send, ids, uploaded);
    const u = await q.add({ patientId: 'p1', visitId: 'v1', kind: 'lab_report', files: [jpg()] });
    expect(store.kept.get('id-1')?.[0]?.uri).toBe('file:///app/uploads/id-1/0');
    await q.flush();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ clientUploadId: u.clientUploadId, visitId: 'v1' }),
    );
    expect(uploaded).toHaveBeenCalledWith(report);
    expect(q.pending()).toEqual([]);
    expect(store.saved()).toEqual([]);
    expect(store.kept.size).toBe(0);
  });

  it('keeps reports queued while offline, survives a restart and uploads in order later', async () => {
    const store = memoryStore();
    const offline = jest.fn().mockRejectedValue(new ApiError(0, 'network', 'Offline'));
    const q1 = new ReportUploadQueue(store, offline, ids);
    await q1.add({ patientId: 'p1', visitId: null, kind: 'lab_report', files: [jpg()] });
    await q1.add({ patientId: 'p1', visitId: null, kind: 'narrative_report', files: [pdf] });
    await q1.flush();
    // Each attempt stops at the first upload: with no signal there is no point going on.
    expect(offline.mock.calls.map(([u]) => (u as QueuedUpload).clientUploadId)).toEqual(['id-1', 'id-1']);
    expect(q1.pending().map((u) => u.state)).toEqual(['offline', 'waiting']);

    // App restarts with the connection back.
    const sent: string[] = [];
    const q2 = new ReportUploadQueue(store, async (u) => (sent.push(u.clientUploadId), report), ids);
    await q2.init();
    expect(q2.pending('p1')).toHaveLength(2);
    await q2.flush();
    expect(sent).toEqual(['id-1', 'id-2']);
    expect(q2.pending()).toEqual([]);
  });

  it('marks a refused upload failed with the reason, and carries on with the rest', async () => {
    const store = memoryStore();
    const send = jest
      .fn()
      .mockRejectedValueOnce(
        new ApiError(403, 'not_your_patient', 'This patient is booked with another doctor'),
      )
      .mockResolvedValue(report);
    const q = new ReportUploadQueue(store, send, ids);
    await q.add({ patientId: 'p1', visitId: null, kind: 'lab_report', files: [jpg()] });
    await q.flush();
    await q.add({ patientId: 'p2', visitId: null, kind: 'lab_report', files: [jpg()] });
    await q.flush();
    expect(q.pending()).toEqual([
      expect.objectContaining({
        clientUploadId: 'id-1',
        state: 'failed',
        message: 'This patient is booked with another doctor',
      }),
    ]);
    await q.remove('id-1');
    expect(q.pending()).toEqual([]);
    expect(store.kept.size).toBe(0);
  });

  it('waits for a new visit to reach the server, then adds the report to the patient alone', async () => {
    const store = memoryStore();
    const visitIds: (string | null)[] = [];
    const send = jest.fn(async (u: QueuedUpload) => {
      visitIds.push(u.visitId);
      if (u.visitId) throw new ApiError(404, 'not_found', 'Visit not found');
      return report;
    });
    const q = new ReportUploadQueue(store, send, ids);
    await q.add({ patientId: 'p1', visitId: 'v-new', kind: 'lab_report', files: [jpg()] });
    for (let i = 0; i < 6 && q.pending().length; i++) await q.flush();
    expect(visitIds).toEqual(['v-new', 'v-new', 'v-new', 'v-new', 'v-new', null]);
    expect(q.pending()).toEqual([]);
  });

  it('keeps scanned pages with their visit: waits for it however long, never sends them without it', async () => {
    const store = memoryStore();
    let arrived = false;
    const visitIds: (string | null)[] = [];
    const send = jest.fn(async (u: QueuedUpload) => {
      visitIds.push(u.visitId);
      if (!arrived) throw new ApiError(404, 'not_found', 'Visit not found');
      return report;
    });
    const q = new ReportUploadQueue(store, send, ids);
    await expect(q.add({ patientId: 'p1', visitId: null, kind: 'scan', files: [jpg()] })).rejects.toThrow(
      /belong to a visit/,
    );
    await q.add({ patientId: 'p1', visitId: 'v-new', kind: 'scan', files: [jpg(1000, 1), jpg(1000, 2)] });
    for (let i = 0; i < 8; i++) await q.flush();
    expect(q.pending()).toEqual([
      expect.objectContaining({ kind: 'scan', visitId: 'v-new', state: 'waiting' }),
    ]);
    arrived = true;
    await q.flush();
    expect(visitIds.every((v) => v === 'v-new')).toBe(true);
    expect(q.pending()).toEqual([]);
  });

  it('keeps a photo with its visit and type, one at a time, and waits offline (DIG-94)', async () => {
    const store = memoryStore();
    let online = false;
    const sent: QueuedUpload[] = [];
    const send = jest.fn(async (u: QueuedUpload) => {
      if (!online) throw new ApiError(0, 'network', 'Offline');
      sent.push(u);
      return report;
    });
    const q = new ReportUploadQueue(store, send, ids);
    const photo = { photoType: 'fundus' as const, eye: 'OD' as const };
    await expect(
      q.add({ patientId: 'p1', visitId: null, kind: 'photo', files: [jpg()], photo }),
    ).rejects.toThrow(/belongs to a visit/);
    await expect(q.add({ patientId: 'p1', visitId: 'v1', kind: 'photo', files: [jpg()] })).rejects.toThrow(
      /needs a type/,
    );
    await expect(
      q.add({ patientId: 'p1', visitId: 'v1', kind: 'photo', files: [jpg(1000, 1), jpg(1000, 2)], photo }),
    ).rejects.toThrow(/one photo at a time/);
    await expect(
      q.add({ patientId: 'p1', visitId: 'v1', kind: 'photo', files: [pdf], photo }),
    ).rejects.toThrow(/JPG or PNG/);

    await q.add({ patientId: 'p1', visitId: 'v1', kind: 'photo', files: [jpg()], photo });
    await q.flush();
    expect(q.pending()).toEqual([expect.objectContaining({ kind: 'photo', state: 'offline', photo })]);
    online = true;
    await q.flush();
    expect(sent).toEqual([expect.objectContaining({ kind: 'photo', visitId: 'v1', photo })]);
    expect(q.pending()).toEqual([]);
  });

  it('retries on server errors without failing the report, and on request', async () => {
    const store = memoryStore();
    const send = jest
      .fn()
      .mockRejectedValueOnce(new ApiError(503, 'http_503', 'Unavailable'))
      .mockResolvedValue(report);
    const q = new ReportUploadQueue(store, send, ids);
    await q.add({ patientId: 'p1', visitId: null, kind: 'lab_report', files: [jpg()] });
    await q.flush();
    expect(q.pending()[0]?.state).toBe('waiting');
    await q.retry('id-1');
    expect(q.pending()).toEqual([]);
  });

  it('refuses files it cannot upload before queuing anything', async () => {
    const store = memoryStore();
    const q = new ReportUploadQueue(store, jest.fn(), ids);
    await expect(
      q.add({ patientId: 'p1', visitId: null, kind: 'lab_report', files: [pdf, jpg()] }),
    ).rejects.toThrow(/PDF on its own/);
    expect(store.kept.size).toBe(0);
  });

  it('wipes queued reports and their copies on sign-out', async () => {
    const store = memoryStore();
    const q = new ReportUploadQueue(store, jest.fn().mockRejectedValue(new ApiError(0, 'network', 'x')), ids);
    await q.add({ patientId: 'p1', visitId: null, kind: 'lab_report', files: [jpg()] });
    await q.flush();
    await q.clear();
    expect(q.pending()).toEqual([]);
    expect(store.saved()).toEqual([]);
    expect(store.kept.size).toBe(0);
  });

  it('tells listeners when the queue changes, and treats an interrupted upload as waiting', async () => {
    const store = memoryStore([
      {
        clientUploadId: 'old',
        patientId: 'p1',
        visitId: null,
        kind: 'lab_report',
        files: [jpg()],
        createdAt: '2026-11-30T10:00:00Z',
        state: 'uploading',
        message: null,
        tries: 0,
      },
    ]);
    const q = new ReportUploadQueue(store, jest.fn().mockResolvedValue(report), ids);
    const seen = jest.fn();
    q.subscribe(seen);
    await q.init();
    expect(q.pending()[0]?.state).toBe('waiting');
    await q.flush();
    expect(seen).toHaveBeenCalled();
    expect(q.pending()).toEqual([]);
  });
});
