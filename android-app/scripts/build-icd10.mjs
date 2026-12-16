#!/usr/bin/env node
/**
 * Builds the ICD-10 list bundled in the app for the diagnosis picker (DIG-53).
 *
 * Source: CMS ICD-10-CM 2026, "Code Descriptions in Tabular Order"
 * (https://www.cms.gov/files/zip/2026-code-descriptions-tabular-order.zip, public domain).
 * Unzip it and pass icd10cm_order_2026.txt:
 *
 *   node android-app/scripts/build-icd10.mjs path/to/icd10cm_order_2026.txt
 *
 * Keeps billable codes only (complete codes a doctor can record) in groups: gastro, eye, urology
 * and skin (DIG-129), obstetrics and gynaecology, pain, orthopaedics, paediatrics and general
 * medicine (DIG-127), first in the picker for that specialty. Anything outside these is entered as Misc.
 * Writes android-app/src/consult/icd10/icd10-codes.json.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , source] = process.argv;
if (!source) {
  process.stderr.write('usage: node build-icd10.mjs path/to/icd10cm_order_2026.txt\n');
  process.exit(1);
}

// Category (first 3 characters) ranges, inclusive. A prefix longer than 3 picks a sub-group.
const GROUPS = {
  g: [
    ['K00', 'K95'],
    ['R10', 'R19'],
    ['C15', 'C26'],
    ['D12', 'D13'],
    ['D37', 'D37'],
    ['B15', 'B19'],
    ['I85', 'I85'],
  ],
  e: [
    ['H00', 'H59'],
    ['E103', 'E103'],
    ['E113', 'E113'],
    ['S05', 'S05'],
    ['T15', 'T15'],
    ['Q10', 'Q15'],
    ['C69', 'C69'],
  ],
  // DIG-129: urology. N18 (CKD) stays a co-morbidity; N40 (prostate) moves here.
  u: [
    ['N00', 'N17'],
    ['N19', 'N53'],
    ['R30', 'R39'],
    ['C61', 'C68'],
    ['D29', 'D30'],
    ['D40', 'D41'],
    ['Q53', 'Q64'],
    ['S37', 'S37'],
    ['T19', 'T19'],
  ],
  // DIG-129: dermatology, venereology and leprosy.
  d: [
    ['L00', 'L99'],
    ['B00', 'B09'],
    ['B35', 'B36'],
    ['B85', 'B89'],
    ['A30', 'A30'],
    ['A51', 'A53'],
    ['A60', 'A60'],
    ['A63', 'A63'],
    ['C43', 'C44'],
    ['D22', 'D23'],
    ['R21', 'R21'],
    ['R23', 'R23'],
    ['Q80', 'Q84'],
  ],
  // DIG-127: obstetrics and gynaecology.
  w: [
    ['O00', 'O9A'],
    ['N70', 'N98'],
    ['Z30', 'Z39'],
    ['C51', 'C58'],
    ['D25', 'D28'],
    ['E28', 'E28'],
  ],
  // DIG-127: pain medicine (spine pain, headache, neuralgia, chronic pain). Before ortho.
  p: [
    ['M50', 'M54'],
    ['M79', 'M79'],
    ['G43', 'G44'],
    ['G50', 'G59'],
    ['G89', 'G89'],
    ['R51', 'R52'],
  ],
  // DIG-127: orthopaedics. Injuries: common limb and spine fractures and sprains, first visit only
  // (7th character A), so the bundled list stays small.
  m: [
    ['M15', 'M25'],
    ['M40', 'M49'],
    ['M60', 'M77'],
    ['M80', 'M81'],
    ['Q65', 'Q79'],
    ...[
      'S12',
      'S22',
      'S32',
      'S42',
      'S43',
      'S52',
      'S53',
      'S62',
      'S63',
      'S72',
      'S73',
      'S82',
      'S83',
      'S92',
      'S93',
    ].map((c) => [c, c]),
  ],
  // DIG-127: paediatrics (newborn, congenital, common childhood infections, development, well child).
  c: [
    ['P00', 'P96'],
    ['Q00', 'Q99'],
    ['H65', 'H67'],
    ['J00', 'J22'],
    ['A00', 'A09'],
    ['E40', 'E46'],
    ['F80', 'F98'],
    ['R62', 'R62'],
    ['Z00', 'Z29'],
  ],
  // DIG-127: general medicine (was the co-morbidity group).
  n: [
    ['I00', 'I99'],
    ['J23', 'J99'],
    ['E00', 'E89'],
    ['A15', 'B99'],
    ['D50', 'D89'],
    ['F01', 'F79'],
    ['G00', 'G99'],
    ['N18', 'N18'],
    ['R50', 'R50'],
  ],
};

function inRange(code, [from, to]) {
  const head = code.slice(0, from.length);
  return head >= from && head <= to;
}

/** Ortho injuries (S) only at the first visit; later-encounter and sequela codes are left out. */
const keep = (g, code) => g !== 'm' || code[0] !== 'S' || (code.length === 7 && code[6] === 'A');

function groupOf(code) {
  // Eye first so diabetic retinopathy (E11.3x) is an eye code, not only general medicine; pain
  // before ortho so spine pain is a pain code. Each code is in one group.
  for (const g of ['e', 'g', 'u', 'd', 'w', 'p', 'm', 'c', 'n']) {
    if (GROUPS[g].some((r) => inRange(code, r))) return keep(g, code) ? g : null;
  }
  return null;
}

const codes = [];
for (const line of readFileSync(source, 'utf8').split(/\r?\n/)) {
  if (line.length < 78) continue;
  const raw = line.slice(6, 13).trim();
  const billable = line.slice(14, 15) === '1';
  const title = line.slice(77).trim();
  if (!billable) continue;
  const group = groupOf(raw);
  if (!group) continue;
  const code = raw.length > 3 ? `${raw.slice(0, 3)}.${raw.slice(3)}` : raw;
  codes.push([code, title, group]);
}

const out = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'consult',
  'icd10',
  'icd10-codes.json',
);
writeFileSync(out, JSON.stringify({ source: 'ICD-10-CM 2026 (CMS, public domain)', codes }) + '\n');
const counts = codes.reduce((a, [, , g]) => ({ ...a, [g]: (a[g] ?? 0) + 1 }), {});
process.stdout.write(`wrote ${codes.length} codes ${JSON.stringify(counts)}\n`);
