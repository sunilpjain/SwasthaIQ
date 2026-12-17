import { PROPOSAL_CONFIDENCE_REVIEW, type ProposalBatchInput } from '@swasthyaiq/shared';
import type { StructureFixture } from './structure-fixtures';

type Item = ProposalBatchInput['items'][number];

/** The date the saved answers' follow-ups are computed from, so the replay is stable. */
export const BENCHMARK_NOW = new Date('2026-12-05T05:00:00.000Z');

/**
 * DIG-59: what is wrong with the proposals for one scripted dictation (empty when all is well).
 * Used by the live benchmark and by the replay test of its saved answers.
 */
export function checkFixture(f: Pick<StructureFixture, 'expect'>, items: Item[]): string[] {
  const out: string[] = [];
  const fields = new Map(items.filter((i) => !i.payload).map((i) => [`${i.section}.${i.key}`, i.value]));

  for (const [key, patterns] of Object.entries(f.expect.fields)) {
    const value = fields.get(key);
    if (value === undefined) {
      out.push(`${key}: missing`);
      continue;
    }
    for (const p of patterns) {
      const re = new RegExp(p.source, p.flags.includes('i') ? p.flags : `${p.flags}i`);
      if (!re.test(value)) out.push(`${key}: expected ${p}`);
    }
  }
  for (const key of f.expect.absent ?? []) if (fields.has(key)) out.push(`${key}: should be empty`);

  const rx = items.filter((i) => i.payload?.kind === 'rx_line');
  const generic = (i: Item) => (i.payload?.kind === 'rx_line' ? i.payload.line.medicineGeneric : '');
  for (const m of f.expect.medicines ?? []) {
    // A pattern allows more than one fair name ("Iron folic acid" or "Ferrous salt with folic acid").
    const hit = (g: string) => (typeof m === 'string' ? g.startsWith(m) : new RegExp(m.source, 'i').test(g));
    if (!rx.some((i) => hit(generic(i)))) out.push(`medicine ${m}: missing`);
  }
  for (const m of f.expect.flaggedMedicines ?? []) {
    const line = rx.find((i) => generic(i).startsWith(m));
    if (line && line.confidence >= PROPOSAL_CONFIDENCE_REVIEW) out.push(`medicine ${m}: should be flagged`);
  }
  for (const [m, p] of Object.entries(f.expect.applyTo ?? {})) {
    const line = rx.find((i) => generic(i).startsWith(m));
    const where = line?.payload?.kind === 'rx_line' ? (line.payload.line.applyTo ?? '') : '';
    if (!new RegExp(p.source, 'i').test(where)) out.push(`medicine ${m}: apply to expected ${p}`);
  }

  const tests = items.flatMap((i) => (i.payload?.kind === 'investigation' ? [i.payload.order.testName] : []));
  for (const t of f.expect.investigations ?? []) {
    if (!tests.some((x) => x.toLowerCase() === t.toLowerCase()))
      out.push(`test ${t}: missing (got ${tests.join(', ') || 'none'})`);
  }

  const dx = items.flatMap((i) => (i.payload?.kind === 'diagnosis' ? [i.payload.diagnosis.label] : []));
  for (const d of f.expect.diagnoses ?? []) {
    if (!dx.some((x) => d.test(x))) out.push(`diagnosis ${d}: missing (got ${dx.join(', ') || 'none'})`);
  }

  const follow = items.find((i) => i.payload?.kind === 'follow_up');
  if (f.expect.followUpDays !== undefined && !follow) out.push('follow-up: missing');

  for (const p of f.expect.nowhere ?? []) {
    if (items.some((i) => p.test(i.value))) out.push(`should not appear: ${p}`);
  }
  return out;
}
