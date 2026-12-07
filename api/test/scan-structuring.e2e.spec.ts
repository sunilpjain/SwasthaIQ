import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { FieldProposal, OcrEngine, OcrLine, Specialty, VisitScan } from '@swasthyaiq/shared';
import { StructureError, type NoteStructurer, type StructureResult } from '../src/dictation/note-structurer';
import type { NoteSource, StructuredNote } from '../src/dictation/structure-prompt';
import type { OcrReader, OcrResult } from '../src/scans/ocr-engine';
import { POOR_SCAN_CONFIDENCE_CAP } from '../src/scans/scan-text';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** DIG-64: a read scan is structured into proposals, reviewed beside the page. */

const ANSWER: StructuredNote = {
  fields: [
    { key: 'complaint.chief_complaint', value: 'Pain abdomen for 2 days', confidence: 0.95 },
    { key: 'plan.advice', value: 'Avoid spicy food', confidence: 0.92 },
  ],
  medicines: [
    {
      heard: 'Tab Pantoprazole 40',
      generic: 'pantoprazole',
      strength: '40 mg',
      form: 'Tablet',
      dose: '1',
      frequency: '1-0-0-0',
      timing: null,
      duration: '2 weeks',
      eye: null,
      confidence: 0.95,
    },
  ],
  investigations: [{ heard: 'LFT', name: 'LFT', confidence: 0.95 }],
  diagnoses: [],
  follow_up_days: 7,
};

class FakeStructurer implements NoteStructurer {
  available = true;
  calls: { text: string; specialty: Specialty; source: NoteSource | undefined }[] = [];
  fail = false;

  async structure(text: string, specialty: Specialty, source?: NoteSource): Promise<StructureResult> {
    this.calls.push({ text, specialty, source });
    if (this.fail) throw new StructureError('max_tokens');
    return {
      note: ANSWER,
      model: 'in.anthropic.claude-opus-5',
      inputTokens: 1500,
      outputTokens: 300,
      ms: 700,
    };
  }
}

/** One engine is enough here: the reading rule has its own tests (DIG-63). */
class FakeOcr implements OcrReader {
  readonly engine: OcrEngine = 'vision';
  constructor(public lines: OcrLine[]) {}

  async read(): Promise<OcrResult> {
    return { lines: this.lines, units: 1000, unitType: 'tokens', costInr: 0.5, model: 'vision', ms: 5 };
  }
}

const CLEAR: OcrLine[] = [
  { page: 1, text: 'c/o pain abdomen x 2 days', confidence: 0.95 },
  { page: 1, text: 'Tab Pantoprazole 40 1-0-0 x 2 wk', confidence: 0.9 },
  { page: 1, text: 'Inv LFT', confidence: 0.7 },
];
const POOR: OcrLine[] = [
  { page: 1, text: 'c/o pain abd x 2 d', confidence: 0.6 },
  { page: 1, text: 'Tab Pantoprazole 40', confidence: 0.55 },
];

const JPG = readFileSync(join(__dirname, 'fixtures', 'lab-reports', 'files', 'LR02.jpg'));

describe('scan structuring (DIG-64)', () => {
  let t: TestApp;
  let saiyam: string;
  const structurer = new FakeStructurer();
  const ocr = new FakeOcr(CLEAR);
  const G3 = seedUuid('patient:G3');
  const http = () => request(t.app.getHttpServer());

  async function draftVisit(): Promise<string> {
    const id = randomUUID();
    await http()
      .put(`/visits/${id}`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ patientId: G3 })
      .expect(200);
    return id;
  }

  async function scan(visitId: string): Promise<string> {
    const res = await http()
      .post(`/visits/${visitId}/scans`)
      .set('Authorization', `Bearer ${saiyam}`)
      .attach('files', JPG, 'page.jpg')
      .expect(201);
    await t.jobs.idle(); // read, then structured
    return (res.body as VisitScan).id;
  }

  const listScans = async (visitId: string) =>
    (await http().get(`/visits/${visitId}/scans`).set('Authorization', `Bearer ${saiyam}`).expect(200))
      .body as VisitScan[];
  const proposals = async (visitId: string) =>
    (await http().get(`/visits/${visitId}/proposals`).set('Authorization', `Bearer ${saiyam}`).expect(200))
      .body as FieldProposal[];

  beforeAll(async () => {
    t = await startApp(0, { structurer, ocrReaders: [ocr] });
    saiyam = await t.tokenFor('saiyam');
  });

  beforeEach(async () => {
    await t.jobs.idle();
    structurer.calls = [];
    structurer.fail = false;
    ocr.lines = CLEAR;
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('turns the lines read into scanned proposals tied to the page, once', async () => {
    const visitId = await draftVisit();
    const scanId = await scan(visitId);

    expect(structurer.calls).toEqual([
      {
        text: 'c/o pain abdomen x 2 days\nTab Pantoprazole 40 1-0-0 x 2 wk\n[unclear] Inv LFT',
        specialty: 'gastro',
        source: 'scan',
      },
    ]);
    expect((await listScans(visitId))[0]).toMatchObject({
      id: scanId,
      status: 'ready',
      structureStatus: 'done',
    });

    const reading = await http()
      .get(`/scans/${scanId}/reading`)
      .set('Authorization', `Bearer ${saiyam}`)
      .expect(200);
    expect(reading.body).toMatchObject({ scanId, structureStatus: 'done' });

    const list = await proposals(visitId);
    expect(list.map((p) => [p.kind, `${p.section}.${p.key}`])).toEqual([
      ['field', 'complaint.chief_complaint'],
      ['field', 'plan.advice'],
      ['investigation', 'plan.investigation'],
      ['rx_line', 'rx.medicine'],
      ['follow_up', 'plan.follow_up'],
    ]);
    expect(
      list.every((p) => p.source === 'scanned' && p.attachmentId === scanId && p.batchId === scanId),
    ).toBe(true);
    expect(list[3]?.payload).toMatchObject({ kind: 'rx_line', line: { medicineId: 'pantoprazole-40-tab' } });

    // Usage for the cost dashboard: tokens and ids, no page text.
    const usage = await t.db
      .selectFrom('usage_events')
      .select(['units', 'unit_type', 'meta'])
      .where('event_type', '=', 'llm.structure')
      .execute();
    const mine = usage.find((u) => (u.meta as { scanId?: string }).scanId === scanId);
    expect(mine).toMatchObject({ units: '1800', unit_type: 'tokens' });
    expect(JSON.stringify(mine?.meta)).not.toMatch(/pain|pantoprazole/i);

    // A repeated job (queue retry) adds nothing.
    await t.db
      .updateTable('attachments')
      .set({ structure_status: 'pending' })
      .where('id', '=', scanId)
      .execute();
    await t.jobs.send({ type: 'structure-scan', attachmentId: scanId });
    await t.jobs.idle();
    expect(await proposals(visitId)).toHaveLength(5);
  });

  it('keeps every value amber when the page was hard to read', async () => {
    ocr.lines = POOR;
    const visitId = await draftVisit();
    await scan(visitId);
    const list = await proposals(visitId);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((p) => p.confidence <= POOR_SCAN_CONFIDENCE_CAP)).toBe(true);
  });

  it('leaves the lines read for the doctor when structuring fails', async () => {
    structurer.fail = true;
    const visitId = await draftVisit();
    const scanId = await scan(visitId);
    expect((await listScans(visitId))[0]).toMatchObject({
      id: scanId,
      status: 'ready',
      lines: 3,
      structureStatus: 'failed',
    });
    expect(await proposals(visitId)).toEqual([]);
  });

  it('proposes nothing for a visit signed before the job ran', async () => {
    const visitId = await draftVisit();
    const scanId = await scan(visitId);
    await t.db.deleteFrom('field_proposals').where('visit_id', '=', visitId).execute();
    await t.db
      .updateTable('attachments')
      .set({ structure_status: 'pending' })
      .where('id', '=', scanId)
      .execute();
    await t.db
      .updateTable('visits')
      .set({ status: 'signed', signed_at: new Date() })
      .where('id', '=', visitId)
      .execute();
    structurer.calls = [];

    await t.jobs.send({ type: 'structure-scan', attachmentId: scanId });
    await t.jobs.idle();
    expect(structurer.calls).toEqual([]);
    expect((await listScans(visitId))[0]?.structureStatus).toBeNull();
    const left = await t.db
      .selectFrom('field_proposals')
      .select('id')
      .where('visit_id', '=', visitId)
      .execute();
    expect(left).toEqual([]);
  });
});
