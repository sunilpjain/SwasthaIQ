import { secondsBetween, UsageQueue } from './usage-queue';

describe('usage queue (DIG-42)', () => {
  it('batches events with their time and sends them', async () => {
    const sent: unknown[] = [];
    const q = new UsageQueue(
      async (b) => sent.push(b),
      () => new Date('2026-11-29T05:00:00Z'),
    );
    q.track({ type: 'review.opened', visitId: 'v', seconds: 12 });
    q.track({ type: 'pdf.viewed', visitId: 'v', screen: 'summary' });
    await q.flush();
    expect(sent).toEqual([
      {
        events: [
          { type: 'review.opened', visitId: 'v', seconds: 12, at: '2026-11-29T05:00:00.000Z' },
          { type: 'pdf.viewed', visitId: 'v', screen: 'summary', at: '2026-11-29T05:00:00.000Z' },
        ],
      },
    ]);
    expect(q.pending).toBe(0);
  });

  it('retries a failed batch, then drops it after three tries', async () => {
    let calls = 0;
    const q = new UsageQueue(async () => {
      calls += 1;
      throw new Error('offline');
    });
    q.track({ type: 'app.error', code: 'X' });
    await q.flush();
    await q.flush();
    expect(q.pending).toBe(1);
    await q.flush();
    expect(q.pending).toBe(0);
    expect(calls).toBe(3);
  });

  it('measures seconds, never negative', () => {
    expect(secondsBetween(new Date(0), new Date(12_345))).toBe(12.3);
    expect(secondsBetween(new Date(10), new Date(0))).toBe(0);
  });
});
