import request from 'supertest';
import type { FieldProposal, VisitDetail } from '@swasthyaiq/shared';
import { seedUuid } from '../src/seed/seed';
import { ProposalsService } from '../src/visits/proposals.service';
import { startApp, type TestApp } from './helpers';

/** DIG-55: reviewing values proposed by dictation or scanning before they enter the note. */
describe('proposal review (DIG-55)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let proposals: ProposalsService;
  const http = () => request(t.app.getHttpServer());
  const auth = (tok: string) => ({ Authorization: `Bearer ${tok}` });
  const G3 = seedUuid('patient:G3');
  const V = 'e1b2c3d4-0000-4000-8000-000000000055';
  const T0 = '2026-11-30T04:00:00.000Z';

  const field = (v: VisitDetail, key: string) => v.fields.find((f) => `${f.section}.${f.key}` === key);
  const pending = async () =>
    (await http().get(`/visits/${V}/proposals`).set(auth(saiyam)).expect(200)).body as FieldProposal[];
  const decide = (tok: string, decisions: object[]) =>
    http().post(`/visits/${V}/proposals/decisions`).set(auth(tok)).send({ decisions });

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
    proposals = t.app.get(ProposalsService);
    await http()
      .put(`/visits/${V}`)
      .set(auth(saiyam))
      .send({
        patientId: G3,
        fields: [
          {
            section: 'complaint',
            key: 'chief_complaint',
            value: 'Burning after meals',
            source: 'typed',
            confirmed: true,
            clientUpdatedAt: T0,
          },
        ],
        diagnoses: [{ kind: 'icd10', icd10Code: 'K21.0', label: 'GERD' }],
        diagnosesClientUpdatedAt: T0,
      })
      .expect(200);
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('keeps proposals out of the note and lists them with the current value', async () => {
    await proposals.add(V, {
      source: 'dictated',
      items: [
        {
          section: 'complaint',
          key: 'chief_complaint',
          value: 'Epigastric burning for 2 weeks',
          confidence: 0.94,
        },
        { section: 'plan', key: 'advice', value: 'Avoid spicy food; small frequent meals', confidence: 0.92 },
        {
          section: 'assessment',
          key: 'assessment',
          value: 'GERD, likely',
          confidence: 0.6,
          alternatives: ['Gastritis', 'GERD'],
        },
      ],
    });
    const list = await pending();
    expect(list.map((p) => [p.key, p.current, p.source])).toEqual([
      ['chief_complaint', 'Burning after meals', 'dictated'],
      ['advice', null, 'dictated'],
      ['assessment', null, 'dictated'],
    ]);
    const v = (await http().get(`/visits/${V}`).set(auth(saiyam)).expect(200)).body as VisitDetail;
    expect(field(v, 'plan.advice')).toBeUndefined();
    expect(field(v, 'complaint.chief_complaint')?.value).toBe('Burning after meals');
  });

  it('does not sign while proposals wait', async () => {
    const res = await http().post(`/visits/${V}/sign`).set(auth(saiyam)).send({}).expect(422);
    expect(res.body.problems).toEqual([{ code: 'proposals_pending', count: 3 }]);
  });

  it('accepts, accepts an alternative and edits; values enter the note confirmed, with the source', async () => {
    const [complaint, advice, assessment] = await pending();
    const res = await decide(saiyam, [
      { id: advice?.id, action: 'accept' },
      { id: assessment?.id, action: 'accept', value: 'Gastritis' },
      { id: complaint?.id, action: 'edit', value: 'Epigastric burning for 2 weeks, worse at night' },
    ]).expect(200);
    const { proposals: left, visit } = res.body as { proposals: FieldProposal[]; visit: VisitDetail };
    expect(left).toEqual([]);
    expect(field(visit, 'plan.advice')).toMatchObject({
      value: 'Avoid spicy food; small frequent meals',
      source: 'dictated',
      confirmed: true,
    });
    expect(field(visit, 'assessment.assessment')?.value).toBe('Gastritis');
    expect(field(visit, 'complaint.chief_complaint')).toMatchObject({
      value: 'Epigastric burning for 2 weeks, worse at night',
      source: 'dictated',
      confirmed: true,
    });

    const events = await t.db
      .selectFrom('usage_events')
      .select(['event_type', 'meta'])
      .where('event_type', 'like', 'field.%')
      .orderBy('id')
      .execute();
    expect(events.map((e) => e.event_type)).toEqual(['field.accepted', 'field.accepted', 'field.edited']);
    expect(events[1]?.meta).toMatchObject({
      field: 'assessment.assessment',
      alternative: true,
      confidence: 0.6,
    });
    expect(events[2]?.meta).toMatchObject({ field: 'complaint.chief_complaint', replaced: true });
    // Keys and numbers only: no note text in the metrics.
    expect(JSON.stringify(events)).not.toMatch(/burning|spicy|Gastritis/i);

    // A retried request changes nothing.
    await decide(saiyam, [{ id: advice?.id, action: 'reject' }]).expect(200);
    const again = (await http().get(`/visits/${V}`).set(auth(saiyam)).expect(200)).body as VisitDetail;
    expect(field(again, 'plan.advice')?.value).toBe('Avoid spicy food; small frequent meals');
  });

  it('leaves the note alone on reject, from a scan too', async () => {
    await proposals.add(V, {
      source: 'scanned',
      items: [{ section: 'plan', key: 'advice', value: 'Walk daily', confidence: 0.99 }],
    });
    const [p] = await pending();
    expect(p).toMatchObject({ source: 'scanned', current: 'Avoid spicy food; small frequent meals' });
    const res = await decide(saiyam, [{ id: p?.id, action: 'reject' }]).expect(200);
    expect(field((res.body as { visit: VisitDetail }).visit, 'plan.advice')?.value).toBe(
      'Avoid spicy food; small frequent meals',
    );
  });

  it('refuses decisions it cannot take', async () => {
    await proposals.add(V, {
      source: 'dictated',
      items: [
        {
          section: 'plan',
          key: 'plan',
          value: 'Review in 2 weeks',
          confidence: 0.9,
          alternatives: ['Review in 1 week'],
        },
      ],
    });
    const [p] = await pending();
    expect((await decide(samradnyee, [{ id: p?.id, action: 'accept' }]).expect(403)).body.code).toBe(
      'not_your_visit',
    );
    expect(
      (await decide(saiyam, [{ id: p?.id, action: 'accept', value: 'Review in 3 days' }]).expect(400)).body
        .code,
    ).toBe('invalid_value');
    expect((await decide(saiyam, [{ id: p?.id, action: 'edit' }]).expect(400)).body.code).toBe(
      'invalid_input',
    );
    expect((await decide(saiyam, [{ id: p?.id, action: 'maybe' }]).expect(400)).body.code).toBe(
      'invalid_input',
    );
    await decide(saiyam, [{ id: seedUuid('nothing'), action: 'reject' }]).expect(404);
    await http().get(`/visits/${V}/proposals`).set(auth(samradnyee)).expect(403);
    await expect(
      proposals.add(V, {
        source: 'dictated',
        items: [{ section: 'Plan!', key: 'x', value: 'y', confidence: 0.5 }],
      }),
    ).rejects.toThrow(/field names/);
    await expect(
      proposals.add(V, {
        source: 'dictated',
        items: [{ section: 'plan', key: 'x', value: 'y', confidence: 2 }],
      }),
    ).rejects.toThrow(/confidence/);
    await decide(saiyam, [{ id: p?.id, action: 'accept', value: 'Review in 1 week' }]).expect(200);
  });

  it('signs once every proposal is decided, and takes no more proposals after', async () => {
    await http().post(`/visits/${V}/sign`).set(auth(saiyam)).send({}).expect(200);
    await expect(
      proposals.add(V, {
        source: 'dictated',
        items: [{ section: 'plan', key: 'advice', value: 'x', confidence: 1 }],
      }),
    ).rejects.toThrow(/signed/);
    expect(await pending()).toEqual([]);
    // A visit not saved yet simply has none.
    const none = await http()
      .get(`/visits/${seedUuid('visit:not-yet')}/proposals`)
      .set(auth(saiyam))
      .expect(200);
    expect(none.body).toEqual([]);
  });
});
