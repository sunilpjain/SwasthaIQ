import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Dictation, FieldProposal, Specialty, VisitDetail } from '@swasthyaiq/shared';
import request from 'supertest';
import WebSocket from 'ws';
import { StructureError, type NoteStructurer, type StructureResult } from '../src/dictation/note-structurer';
import type { StructuredNote } from '../src/dictation/structure-prompt';
import type { SpeechEngine, SpeechSession } from '../src/dictation/speech-engine';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** DIG-59: a stopped dictation becomes proposals; accepting them fills the note and its lists. */

const ANSWER: StructuredNote = {
  fields: [
    {
      key: 'complaint.chief_complaint',
      value: 'Burning epigastric pain for 3 months, worse after meals. No vomiting.',
      confidence: 0.95,
    },
    { key: 'gastro.per_abdomen', value: 'Epigastric tenderness, soft', confidence: 0.92 },
    { key: 'plan.plan', value: 'Laparoscopic cholecystectomy after USG', confidence: 0.9 },
  ],
  medicines: [
    {
      heard: 'pantoprazole 40',
      generic: 'pantoprazole',
      strength: '40 mg',
      form: 'Tablet',
      dose: null,
      frequency: null,
      timing: null,
      duration: '4 weeks',
      eye: null,
      confidence: 0.95,
    },
  ],
  investigations: [{ heard: 'USG abdomen', name: 'USG abdomen', confidence: 0.95 }],
  diagnoses: [
    {
      label: 'Gastro-oesophageal reflux disease',
      icd10_code: 'K21.9',
      certainty: 'final',
      eye: null,
      confidence: 0.9,
    },
  ],
  follow_up_days: 14,
};

class FakeStructurer implements NoteStructurer {
  available = true;
  calls: { transcript: string; specialty: Specialty }[] = [];
  fail = false;

  async structure(transcript: string, specialty: Specialty): Promise<StructureResult> {
    this.calls.push({ transcript, specialty });
    if (this.fail) throw new StructureError('max_tokens');
    return {
      note: ANSWER,
      model: 'in.anthropic.claude-opus-5',
      inputTokens: 2000,
      outputTokens: 400,
      ms: 900,
    };
  }
}

/** Every chunk is one final segment. */
class OneWordEngine implements SpeechEngine {
  readonly name = 'fake';
  readonly available = true;
  open(cb: Parameters<SpeechEngine['open']>[0]): Promise<SpeechSession> {
    return Promise.resolve({
      send: () => cb.final('pet mein jalan', 'hi-IN'),
      finish: async () => undefined,
      abort: () => undefined,
    });
  }
}

describe('Dictation structuring (DIG-59)', () => {
  let t: TestApp;
  let structurer: FakeStructurer;
  let saiyam: string;
  let doctorId: string;
  const patientId = seedUuid('patient:G3');

  const http = () => request(t.app.getHttpServer());

  async function draftVisit(): Promise<string> {
    const id = randomUUID();
    await http()
      .put(`/visits/${id}`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ patientId })
      .expect(200);
    return id;
  }

  /** A stopped dictation waiting for structuring, as the relay leaves it. */
  async function stoppedDictation(
    visitId: string,
    texts = ['Pet mein jalan 3 mahine se.', 'Pantoprazole 40 chaar hafte.'],
  ) {
    const id = randomUUID();
    await t.db
      .insertInto('dictations')
      .values({
        id,
        visit_id: visitId,
        doctor_id: doctorId,
        engine: 'fake',
        status: 'stopped',
        audio_seconds: 12,
        structure_status: 'pending',
      })
      .execute();
    await t.db
      .insertInto('dictation_segments')
      .values(texts.map((text, i) => ({ dictation_id: id, seq: i + 1, text, language: 'hi-IN' })))
      .execute();
    return id;
  }

  async function structure(dictationId: string) {
    await t.jobs.send({ type: 'structure-dictation', dictationId });
    await t.jobs.idle();
  }

  const proposals = async (visitId: string) =>
    (await http().get(`/visits/${visitId}/proposals`).set('Authorization', `Bearer ${saiyam}`).expect(200))
      .body as FieldProposal[];

  const status = async (visitId: string, dictationId: string) =>
    (
      (await http().get(`/visits/${visitId}/dictations`).set('Authorization', `Bearer ${saiyam}`).expect(200))
        .body as Dictation[]
    ).find((d) => d.id === dictationId)?.structureStatus;

  beforeAll(async () => {
    structurer = new FakeStructurer();
    t = await startApp(0, { structurer, speech: new OneWordEngine() });
    saiyam = await t.tokenFor('saiyam');
    doctorId = (
      await t.db.selectFrom('users').select('id').where('username', '=', 'saiyam').executeTakeFirstOrThrow()
    ).id;
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('splits the transcript into field, diagnosis, test, Rx and follow-up proposals, once', async () => {
    const visitId = await draftVisit();
    const dictationId = await stoppedDictation(visitId);
    await structure(dictationId);

    expect(structurer.calls.at(-1)).toEqual({
      transcript: 'Pet mein jalan 3 mahine se. Pantoprazole 40 chaar hafte.',
      specialty: 'gastro',
    });
    expect(await status(visitId, dictationId)).toBe('done');
    const list = await proposals(visitId);
    expect(list.map((p) => [p.kind, `${p.section}.${p.key}`])).toEqual([
      ['field', 'complaint.chief_complaint'],
      ['field', 'gastro.per_abdomen'],
      ['field', 'plan.plan'],
      ['diagnosis', 'assessment.diagnosis'],
      ['investigation', 'plan.investigation'],
      ['rx_line', 'rx.medicine'],
      ['follow_up', 'plan.follow_up'],
    ]);
    expect(list.every((p) => p.source === 'dictated' && p.batchId === dictationId)).toBe(true);
    expect(list[5]?.payload).toMatchObject({
      kind: 'rx_line',
      line: { medicineId: 'pantoprazole-40-tab', duration: '4 weeks' },
    });

    // Usage for the cost dashboard: tokens, no text.
    const usage = await t.db
      .selectFrom('usage_events')
      .select(['units', 'unit_type', 'meta'])
      .where('event_type', '=', 'llm.structure')
      .execute();
    const mine = usage.find((u) => (u.meta as { dictationId?: string }).dictationId === dictationId);
    expect(mine).toMatchObject({ units: '2400', unit_type: 'tokens' });
    expect(JSON.stringify(mine?.meta)).not.toMatch(/jalan|pantoprazole/i);

    // A repeated job (queue retry) adds nothing.
    await t.db
      .updateTable('dictations')
      .set({ structure_status: 'pending' })
      .where('id', '=', dictationId)
      .execute();
    await structure(dictationId);
    expect(await proposals(visitId)).toHaveLength(7);
  });

  it('accepting writes fields and adds to the Rx, tests, diagnoses and follow-up', async () => {
    const visitId = await draftVisit();
    await structure(await stoppedDictation(visitId));
    const list = await proposals(visitId);

    const res = await http()
      .post(`/visits/${visitId}/proposals/decisions`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ decisions: list.filter((p) => p.key !== 'plan').map((p) => ({ id: p.id, action: 'accept' })) })
      .expect(200);
    const { visit, proposals: left } = res.body as { visit: VisitDetail; proposals: FieldProposal[] };
    expect(left.map((p) => p.key)).toEqual(['plan']);
    expect(visit.fields.find((f) => f.key === 'per_abdomen')).toMatchObject({
      value: 'Epigastric tenderness, soft',
      source: 'dictated',
      confirmed: true,
    });
    expect(visit.diagnoses).toEqual([
      expect.objectContaining({ kind: 'icd10', icd10Code: 'K21.9', role: 'primary', certainty: 'final' }),
    ]);
    expect(visit.investigations).toEqual([{ testName: 'USG abdomen', testCode: null }]);
    expect(visit.rxLines).toEqual([
      expect.objectContaining({
        medicineId: 'pantoprazole-40-tab',
        medicineGeneric: 'pantoprazole 40 mg',
        duration: '4 weeks',
      }),
    ]);
    expect(visit.followUp).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // A second dictation proposing the same test, diagnosis and medicine adds no duplicates.
    await structure(await stoppedDictation(visitId));
    const again = (await proposals(visitId)).filter((p) => p.kind !== 'field');
    const after = (
      await http()
        .post(`/visits/${visitId}/proposals/decisions`)
        .set('Authorization', `Bearer ${saiyam}`)
        .send({ decisions: again.map((p) => ({ id: p.id, action: 'accept' })) })
        .expect(200)
    ).body as { visit: VisitDetail };
    expect(after.visit.investigations).toHaveLength(1);
    expect(after.visit.diagnoses).toHaveLength(1);
    expect(after.visit.rxLines).toHaveLength(1);
  });

  it('takes list proposals only as proposed or rejected', async () => {
    const visitId = await draftVisit();
    await structure(await stoppedDictation(visitId));
    const rx = (await proposals(visitId)).find((p) => p.kind === 'rx_line')!;
    await http()
      .post(`/visits/${visitId}/proposals/decisions`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ decisions: [{ id: rx.id, action: 'edit', value: 'something else' }] })
      .expect(400);
    const res = await http()
      .post(`/visits/${visitId}/proposals/decisions`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ decisions: [{ id: rx.id, action: 'reject' }] })
      .expect(200);
    expect((res.body as { visit: VisitDetail }).visit.rxLines).toEqual([]);
  });

  it('marks a failed run, so the doctor uses the transcript', async () => {
    const visitId = await draftVisit();
    const dictationId = await stoppedDictation(visitId);
    structurer.fail = true;
    await structure(dictationId);
    structurer.fail = false;
    expect(await status(visitId, dictationId)).toBe('failed');
    expect(await proposals(visitId)).toEqual([]);
  });

  it('Stop over the socket queues the structuring', async () => {
    await t.app.listen(0, '127.0.0.1');
    const { port } = t.app.getHttpServer().address() as AddressInfo;
    const visitId = await draftVisit();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Authorization: `Bearer ${saiyam}` } });
    const got: { event: string; data: Record<string, unknown> }[] = [];
    const wait = (event: string) =>
      new Promise<{ event: string; data: Record<string, unknown> }>((resolve) => {
        const check = () => {
          const m = got.find((x) => x.event === event);
          if (m) resolve(m);
          else setTimeout(check, 20);
        };
        check();
      });
    ws.on('message', (raw) => got.push(JSON.parse(raw.toString()) as (typeof got)[number]));
    await wait('ready');
    ws.send(JSON.stringify({ event: 'dictation.start', data: { visitId } }));
    const started = await wait('dictation.started');
    ws.send(
      JSON.stringify({ event: 'dictation.audio', data: { audio: Buffer.alloc(3200).toString('base64') } }),
    );
    await wait('dictation.final');
    ws.send(JSON.stringify({ event: 'dictation.stop', data: {} }));
    await wait('dictation.stopped');
    ws.close();
    await t.jobs.idle();
    expect(await status(visitId, started.data.dictationId as string)).toBe('done');
    expect((await proposals(visitId)).length).toBeGreaterThan(0);
  });
});
