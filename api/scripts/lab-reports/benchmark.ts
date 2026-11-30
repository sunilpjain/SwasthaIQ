/**
 * DIG-66: reads the synthetic lab report set (DIG-68) with the real Bedrock reader and scores the
 * result against the answer key.
 *
 *   pnpm --filter api lab-benchmark [LR01,LR03]
 *
 * Needs AWS credentials for ap-south-1 with Bedrock access. Synthetic data only. Prints scores,
 * token counts and cost; writes scripts/lab-reports/out/benchmark.json (gitignored).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normaliseLabRead } from '../../src/labs/lab-normalise';
import { BedrockLabReader, type LabFile } from '../../src/labs/lab-reader';
import { tokenCostInr } from '../../src/usage/ai-cost';
import type { AnswerKeyReport } from '../../test/fixtures/lab-reports/reports';
import { scoreReport, type ReportScore } from '../../test/fixtures/lab-reports/score';

const DIR = join(__dirname, '..', '..', 'test', 'fixtures', 'lab-reports');
const OUT = join(__dirname, 'out');

function load(r: AnswerKeyReport): LabFile {
  const read = (f: string) => readFileSync(join(DIR, 'files', f));
  if (r.format === 'pdf') return { kind: 'pdf', data: read(r.files[0] ?? '') };
  return { kind: 'images', pages: r.files.map((f) => ({ data: read(f), mediaType: 'image/jpeg' as const })) };
}

const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : '-');

async function main(): Promise<void> {
  const only = process.argv[2]?.split(',');
  const key = JSON.parse(readFileSync(join(DIR, 'answer-key.json'), 'utf8')) as AnswerKeyReport[];
  const reader = new BedrockLabReader('ap-south-1');
  const results: (ReportScore & {
    ms: number;
    inputTokens: number;
    outputTokens: number;
    costInr: number;
  })[] = [];

  for (const r of key.filter((k) => !only || only.includes(k.id))) {
    const read = await reader.read(load(r));
    const score = scoreReport(r, normaliseLabRead(read.raw));
    const costInr = tokenCostInr(read.model, read.inputTokens, read.outputTokens);
    results.push({
      ...score,
      ms: read.ms,
      inputTokens: read.inputTokens,
      outputTokens: read.outputTokens,
      costInr,
    });
    console.log(
      `${r.id} ${r.layout} ${r.format.padEnd(5)} rows ${score.rowsAllRight}/${score.expected} all right` +
        ` · found ${score.found} · extra ${score.extra.length} · date ${score.reportDate ? 'ok' : 'WRONG'}` +
        ` · ${(read.ms / 1000).toFixed(1)} s · ${read.inputTokens}/${read.outputTokens} tok · ₹${costInr}`,
    );
    for (const m of score.misses)
      console.log(`   ${m.key} ${m.field}: expected "${m.expected}" got "${m.actual}"`);
    for (const k of score.missing) console.log(`   missing ${k}`);
    for (const k of score.extra) console.log(`   extra ${k}`);
  }

  const sum = (f: (s: (typeof results)[number]) => number) => results.reduce((a, s) => a + f(s), 0);
  const expected = sum((s) => s.expected);
  console.log('\nTotals');
  console.log(
    `  rows found        ${sum((s) => s.found)}/${expected} (${pct(
      sum((s) => s.found),
      expected,
    )})`,
  );
  console.log(
    `  rows all right    ${sum((s) => s.rowsAllRight)}/${expected} (${pct(
      sum((s) => s.rowsAllRight),
      expected,
    )})`,
  );
  for (const f of ['value', 'unit', 'ref', 'flag', 'abnormal'] as const) {
    console.log(
      `  ${f.padEnd(17)} ${pct(
        sum((s) => s.correct[f]),
        sum((s) => s.found),
      )}`,
    );
  }
  console.log(`  extra rows        ${sum((s) => s.extra.length)}`);
  console.log(`  report dates      ${results.filter((s) => s.reportDate).length}/${results.length}`);
  console.log(`  lab names         ${results.filter((s) => s.labName).length}/${results.length}`);
  console.log(
    `  cost              ₹${sum((s) => s.costInr).toFixed(2)} · avg ${(sum((s) => s.ms) / results.length / 1000).toFixed(1)} s`,
  );

  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'benchmark.json'), `${JSON.stringify(results, null, 2)}\n`);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
