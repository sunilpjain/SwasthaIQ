import request from 'supertest';
import type { PatientDetail, PatientPhoto, QueueEntry, Trend } from '@swasthyaiq/shared';
import { doseRows, pregnancyRxWarning, severitySummaryLine } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seed, seedUuid } from '../src/seed/seed';
import { MEDICINES } from '../src/medicines/catalogue';

const id = (token: string) => seedUuid(`patient:${token}`);

/** DIG-118: what each new doctor finds on day one. Synthetic patients only. */
describe('sample patients for the new specialties (DIG-118)', () => {
  let t: TestApp;
  const tokens: Record<string, string> = {};
  const http = () => request(t.app.getHttpServer());
  const get = (who: string, path: string) => http().get(path).set('Authorization', `Bearer ${tokens[who]}`);
  const detail = async (who: string, token: string) =>
    (await get(who, `/patients/${id(token)}`).expect(200)).body as PatientDetail;

  beforeAll(async () => {
    t = await startApp();
    for (const u of [
      'stuti',
      'ayesha',
      'rohan',
      'ashit',
      'maithili',
      'omkar',
      'varsha',
      'shreesha',
      'mugdha',
    ]) {
      tokens[u] = await t.tokenFor(u);
    }
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it.each([
    ['stuti', 'M'],
    ['ayesha', 'C'],
    ['rohan', 'O'],
    ['ashit', 'P'],
    ['maithili', 'W'],
    ['omkar', 'U'],
    ['varsha', 'D'],
  ])('%s has five own patients first, with the specialty prefix %s', async (who, prefix) => {
    const q = (await get(who, '/queue').expect(200)).body as QueueEntry[];
    expect(q.slice(0, 5).map((e) => e.patient.token)).toEqual([1, 2, 3, 4, 5].map((n) => `${prefix}${n}`));
    expect(q.slice(0, 5).every((e) => e.isMine)).toBe(true);
  });

  it('DIG-138: shreesha has her own five dermatology patients, D6 to D10, with the same histories', async () => {
    const q = (await get('shreesha', '/queue').expect(200)).body as QueueEntry[];
    expect(q.slice(0, 5).map((e) => e.patient.token)).toEqual(['D6', 'D7', 'D8', 'D9', 'D10']);
    expect(q.slice(0, 5).every((e) => e.isMine)).toBe(true);
    const copy = await detail('shreesha', 'D6');
    const orig = await detail('varsha', 'D1');
    expect(copy.patient.fullName).not.toBe(orig.patient.fullName);
    expect(copy.visits.map((v) => v.diagnosis)).toEqual(orig.visits.map((v) => v.diagnosis));
    // Varsha's own queue is unchanged.
    const vq = (await get('varsha', '/queue').expect(200)).body as QueueEntry[];
    expect(vq.slice(0, 5).map((e) => e.patient.token)).toEqual(['D1', 'D2', 'D3', 'D4', 'D5']);
  });

  it('DIG-139: mugdha has her own five gynaecology patients, W6 to W10, with the same histories', async () => {
    const q = (await get('mugdha', '/queue').expect(200)).body as QueueEntry[];
    expect(q.slice(0, 5).map((e) => e.patient.token)).toEqual(['W6', 'W7', 'W8', 'W9', 'W10']);
    expect(q.slice(0, 5).every((e) => e.isMine)).toBe(true);
    const copy = await detail('mugdha', 'W7');
    const orig = await detail('maithili', 'W2');
    expect(copy.patient.fullName).not.toBe(orig.patient.fullName);
    expect(copy.visits.map((v) => v.diagnosis)).toEqual(orig.visits.map((v) => v.diagnosis));
    expect(copy.pregnancy?.state).toBe('pregnant');
    expect((await detail('mugdha', 'W9')).pregnancy?.state).toBe('breastfeeding');
    // Maithili's own queue is unchanged.
    const mq = (await get('maithili', '/queue').expect(200)).body as QueueEntry[];
    expect(mq.slice(0, 5).map((e) => e.patient.token)).toEqual(['W1', 'W2', 'W3', 'W4', 'W5']);
  });

  it('paediatrics: an infant, a toddler and a school-age child with growth, vaccines and milestones', async () => {
    const infant = await detail('ayesha', 'C1');
    expect(infant.patient.dateOfBirth).toBe('2026-06-10');
    expect(infant.growth.map((g) => g.weightKg)).toEqual([4.6, 6.1, 7.2]);
    expect(infant.immunisations.map((r) => r.doseId)).toEqual(
      expect.arrayContaining(['dtp-3', 'pcv-3', 'hib-3']),
    );
    expect(infant.development.map((d) => d.milestoneId)).toEqual(
      expect.arrayContaining(['gm_neck', 'gm_roll']),
    );
    // Every dose due by 14 weeks is recorded: nothing overdue before the 6-month doses.
    const rows = doseRows({ dateOfBirth: '2026-06-10', sex: 'M' }, infant.immunisations, '2026-11-01');
    expect(rows.filter((r) => r.status === 'overdue')).toEqual([]);

    const toddler = await detail('ayesha', 'C2');
    expect(toddler.growth.at(-1)).toMatchObject({ heightCm: 86, lengthCm: null });
    expect(toddler.development.find((d) => d.milestoneId === 'ln_sentence')?.value).toBe('no');
    const school = await detail('ayesha', 'C3');
    expect(school.patient.ageYears).toBe(8);
    expect(school.immunisations.length).toBeGreaterThan(20);
  });

  it('gynaecology: pregnant in the first and third trimesters, and one breastfeeding', async () => {
    const first = await detail('maithili', 'W1');
    expect(first.pregnancy).toMatchObject({
      state: 'pregnant',
      pregnancy: { gravida: 1, edd: '2027-07-29' },
    });
    const third = await detail('maithili', 'W2');
    expect(third.pregnancy).toMatchObject({
      state: 'pregnant',
      pregnancy: { gravida: 2, para: 1, caesareanDeliveries: 1, edd: '2027-01-27' },
    });
    expect(third.visits.length).toBe(6);
    expect((await detail('maithili', 'W4')).pregnancy?.state).toBe('breastfeeding');
  });

  it('one patient seen by two specialties: W2 also by General Medicine, D2 also by Gynaecology', async () => {
    const w2 = await detail('stuti', 'W2');
    expect(new Set(w2.visits.map((v) => v.doctorName))).toEqual(
      new Set(['Dr. Maithili Nerlekar', 'Dr. Stuti Shah']),
    );
    // The dermatologist sees the pregnancy, and isotretinoin is flagged for her.
    const d2 = await detail('varsha', 'D2');
    expect(d2.pregnancy?.state).toBe('pregnant');
    const iso = MEDICINES.find((m) => m.generic === 'isotretinoin')!;
    expect(iso.pregnancyRule).toBeTruthy();
    expect(pregnancyRxWarning(iso.pregnancyRule!, { state: 'pregnant', weeks: 5 })?.level).toBe('avoid');
  });

  it('orthopaedics: knee replacement recovery over several visits; pain clinic: pain trending down', async () => {
    const o1 = await detail('rohan', 'O1');
    expect(o1.recovery?.plan).toMatchObject({ template: 'tkr', side: 'right' });
    const reached = o1.recovery!.milestones.filter((m) => m.reachedOn).map((m) => m.id);
    expect(reached).toEqual(['tkr_walker', 'tkr_stairs', 'tkr_stick', 'tkr_rom90', 'tkr_fwb']);
    expect(o1.recovery).toMatchObject({ rom: '0–100', weightBearing: 'Full' });
    const pain = (await get('ashit', `/patients/${id('P1')}/trends/PAIN`).expect(200)).body as Trend;
    expect(pain.points.map((p) => p.value)).toEqual([8, 6, 4, 3]);
  });

  it('general medicine: diabetes and blood pressure trends', async () => {
    const hba1c = (await get('stuti', `/patients/${id('M1')}/trends/HBA1C`).expect(200)).body as Trend;
    expect(hba1c.points.map((p) => p.value)).toEqual([9.4, 7.6]);
    const d = await detail('stuti', 'M1');
    expect(d.visits).toHaveLength(3);
  });

  it('urology: BPH with IPSS, PSA and flow over visits; a ureteric stone with side, size and pain', async () => {
    const u1 = await detail('omkar', 'U1');
    expect(u1.ipss).toMatchObject({ total: 8, previous: 12 });
    expect(u1.urology).toMatchObject({
      psa: { value: 2.1, previous: 3.4 },
      qmax: { value: 14 },
      pvr: { value: 40 },
    });
    const u2 = await detail('omkar', 'U2');
    expect(u2.urology?.stones?.lines).toEqual(['Right · Lower ureter · 5 mm']);
    expect(u2.pain).toMatchObject({ score: 1, previous: 8 });
  });

  it('dermatology: psoriasis with PASI and DLQI falling, lesions and synthetic photos by body site', async () => {
    const d1 = await detail('varsha', 'D1');
    expect(severitySummaryLine(d1.skinSeverity!)).toBe('PASI 2.7 (was 10.5) · DLQI 4 (small effect, was 9)');
    const arm = (await get('varsha', `/patients/${id('D1')}/photos?site=arm`).expect(200))
      .body as PatientPhoto[];
    expect(arm.map((p) => [p.visitDate, p.side, p.addedAfterSigning])).toEqual([
      ['2026-09-14', 'left', false],
      ['2026-12-07', 'left', false],
    ]);
    const file = await http()
      .get(`/reports/${arm[1]!.id}/file`)
      .set('Authorization', `Bearer ${tokens.varsha}`)
      .buffer(true)
      .expect(200);
    expect((file.body as Buffer).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff])); // a JPEG
  });

  it('stays idempotent: a second run adds nothing and keeps the photos', async () => {
    const before = await t.db.selectFrom('attachments').select('id').where('kind', '=', 'photo').execute();
    expect(await seed(t.db, t.files)).toEqual({ users: 13, patients: 60, visitsCreated: 0 });
    const after = await t.db.selectFrom('attachments').select('id').where('kind', '=', 'photo').execute();
    expect(after).toHaveLength(before.length);
    const counts = await Promise.all(
      (['pregnancies', 'recovery_plans', 'immunisations'] as const).map(async (tbl) =>
        Number(
          (
            await t.db
              .selectFrom(tbl)
              .select((eb) => eb.fn.countAll().as('n'))
              .executeTakeFirstOrThrow()
          ).n,
        ),
      ),
    );
    expect(counts).toEqual([8, 2, expect.any(Number)]); // copies: D7 (DIG-138); W6, W7, W9 (DIG-139)
  });
});
