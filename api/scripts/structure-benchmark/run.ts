/**
 * DIG-59 benchmark: the ten scripted dictations through the real structurer on Bedrock
 * (Opus 5, India-only profile), checked against what each note must contain. Synthetic text only.
 *
 *   pnpm --filter api structure-benchmark             # all ten
 *   pnpm --filter api structure-benchmark eye-hi      # ids starting with "eye-hi"
 *   pnpm --filter api structure-benchmark --scans     # DIG-64: the six scanned notes (or --scans eye)
 *
 * Needs AWS credentials for ap-south-1. Saves the answers to src/dictation/structure-answers.json,
 * which the replay test (structure-fixtures.spec.ts) checks on every run; scanned notes go to
 * src/scans/scan-answers.json (scan-fixtures.spec.ts). Commit them after a change to the prompt.
 * About ₹2–3 per fixture.
 */
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BedrockNoteStructurer } from '../../src/dictation/note-structurer';
import { BENCHMARK_NOW, checkFixture } from '../../src/dictation/structure-check';
import { STRUCTURE_FIXTURES } from '../../src/dictation/structure-fixtures';
import { proposalsFromStructure } from '../../src/dictation/structure-map';
import type { NoteSource, StructuredNote } from '../../src/dictation/structure-prompt';
import { SCAN_FIXTURES } from '../../src/scans/scan-fixtures';
import { scanNoteText } from '../../src/scans/scan-text';
import { MEDICINES } from '../../src/medicines/catalogue';
import { tokenCostInr } from '../../src/usage/ai-cost';

const SRC = join(__dirname, '..', '..', 'src');

async function main(): Promise<void> {
  const scans = process.argv.includes('--scans');
  const only = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const ANSWERS = join(SRC, scans ? 'scans/scan-answers.json' : 'dictation/structure-answers.json');
  const source: NoteSource = scans ? 'scan' : 'dictation';
  const fixtures = scans
    ? SCAN_FIXTURES.map((f) => ({ ...f, text: scanNoteText(f.lines) }))
    : STRUCTURE_FIXTURES.map((f) => ({ ...f, text: f.transcript }));
  const structurer = new BedrockNoteStructurer('ap-south-1');
  const saved = (existsSync(ANSWERS) ? JSON.parse(readFileSync(ANSWERS, 'utf8')) : {}) as Record<
    string,
    StructuredNote
  >;
  const rows: string[] = [];
  let failed = 0;
  for (const f of fixtures.filter((x) => !only || x.id.startsWith(only))) {
    const out = await structurer.structure(f.text, f.specialty, source);
    saved[f.id] = out.note;
    const items = proposalsFromStructure(out.note, f.specialty, MEDICINES, BENCHMARK_NOW);
    const problems = checkFixture(f, items);
    if (problems.length) failed += 1;
    const flagged = items.filter((i) => i.confidence < 0.85).length;
    rows.push(
      `| ${f.id} | ${items.length} | ${flagged} | ${(out.ms / 1000).toFixed(1)} s | ` +
        `₹${tokenCostInr(out.model, out.inputTokens, out.outputTokens).toFixed(2)} | ${problems.join('; ') || 'ok'} |`,
    );
    console.log(`\n## ${f.id}`);
    for (const i of items) console.log(`- ${i.section}.${i.key} (${i.confidence}): ${i.value}`);
  }
  writeFileSync(ANSWERS, `${JSON.stringify(saved, null, 2)}\n`);
  console.log('\n| Fixture | Proposals | Amber | Time | Cost | Check |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  for (const r of rows) console.log(r);
  if (failed) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error((err as Error).message);
  process.exit(1);
});
