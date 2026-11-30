/**
 * DIG-68: renders the synthetic lab report set and its answer key.
 *
 *   pnpm --filter api lab-reports
 *
 * Reads api/test/fixtures/lab-reports/reports.ts and writes, into that folder:
 *   files/LRnn.pdf          lab PDFs (layouts A, B and C)
 *   files/LRnn.jpg          phone photos of printed reports (via photo.py: poppler + Pillow)
 *   answer-key.json         expected values for the extraction benchmark (DIG-66)
 *
 * Output is deterministic (fixed dates and seeds), so re-running only changes files when the
 * definitions change. Everything rendered is synthetic.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import {
  buildAnswerKey,
  LAB_LAYOUTS,
  pageCount,
  reportFiles,
  SYNTHETIC_LAB_REPORTS,
  SYNTHETIC_NOTICE,
  type SyntheticLabReport,
  type SyntheticLabSection,
  type SyntheticLabValue,
} from '../../test/fixtures/lab-reports/reports';

const FIXTURE_DIR = join(__dirname, '..', '..', 'test', 'fixtures', 'lab-reports');
const FILES_DIR = join(FIXTURE_DIR, 'files');
const FONT_DIR = join(__dirname, '..', '..', 'assets', 'fonts');
const FIXED_DATE = new Date('2026-11-30T00:00:00Z');

const PAGE = { width: 595.28, height: 841.89, margin: 40 };
const RIGHT = PAGE.width - PAGE.margin;
const PATHOLOGIST = 'Dr. A. Sample, MD (Pathology) · fictitious signatory';

type Doc = PDFKit.PDFDocument;

// ------------------------------------------------------------------ helpers

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** "2026-11-10T08:35" → parts, read as printed local time (no zone conversion). */
function parts(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(iso);
  if (!m) throw new Error(`bad local time: ${iso}`);
  const [y, mo, day, hh, mm] = m.slice(1).map(Number) as [number, number, number, number, number];
  return { y, m: mo, day, hh, mm };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateA(iso: string): string {
  const p = parts(iso);
  return `${pad2(p.day)}-${MONTHS[p.m - 1]}-${p.y} ${pad2(p.hh)}:${pad2(p.mm)}`;
}

function dateB(iso: string): string {
  const p = parts(iso);
  const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${pad2(p.day)}/${pad2(p.m)}/${p.y} ${pad2(h12)}:${pad2(p.mm)} ${p.hh < 12 ? 'AM' : 'PM'}`;
}

function dateC(iso: string): string {
  const p = parts(iso);
  return `${pad2(p.day)}-${pad2(p.m)}-${p.y} ${pad2(p.hh)}:${pad2(p.mm)}`;
}

function sexWord(r: SyntheticLabReport): string {
  return r.sex === 'M' ? 'Male' : 'Female';
}

function newDoc(r: SyntheticLabReport): Doc {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: PAGE.margin, bottom: 20, left: PAGE.margin, right: PAGE.margin },
    bufferPages: true,
    autoFirstPage: true,
    info: {
      Title: `Synthetic lab report ${r.id}`,
      Author: `${LAB_LAYOUTS[r.layout].labName} (fictitious)`,
      Producer: 'SwasthyaIQ prototype · DIG-68 synthetic data',
      Creator: 'SwasthyaIQ prototype',
      CreationDate: FIXED_DATE,
      ModDate: FIXED_DATE,
    },
  });
  doc.registerFont('Guj', join(FONT_DIR, 'NotoSansGujarati-Regular.ttf'));
  return doc;
}

function toBuffer(doc: Doc): Promise<Buffer> {
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

/** Footer on every page: the synthetic notice and page x of y. */
function footers(doc: Doc, font: string, label: (page: number, total: number) => string): void {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const y = PAGE.height - 46;
    doc.moveTo(PAGE.margin, y).lineTo(RIGHT, y).lineWidth(0.5).strokeColor('#999999').stroke();
    doc
      .font(font)
      .fontSize(7.5)
      .fillColor('#555555')
      .text(SYNTHETIC_NOTICE, PAGE.margin, y + 6, { width: RIGHT - PAGE.margin - 80, lineBreak: false });
    doc.text(label(i + 1, range.count), RIGHT - 80, y + 6, { width: 80, align: 'right', lineBreak: false });
  }
}

/** Splits sections into pages (a section with newPage starts a new one). */
function pagesOf(r: SyntheticLabReport): SyntheticLabSection[][] {
  let current: SyntheticLabSection[] = [];
  const pages = [current];
  for (const s of r.sections) {
    if (s.newPage) pages.push((current = []));
    current.push(s);
  }
  return pages;
}

// ------------------------------------------------------------------ layout A: Sunrise Diagnostics

function layoutA(doc: Doc, r: SyntheticLabReport): void {
  const navy = '#163E6B';
  const pages = pagesOf(r);
  const cols = { test: 48, result: 268, flag: 338, unit: 378, ref: 458 };

  const header = () => {
    doc.rect(0, 0, PAGE.width, 74).fill(navy);
    doc
      .font('Helvetica-Bold')
      .fontSize(22)
      .fillColor('#FFFFFF')
      .text('SUNRISE', PAGE.margin, 18, { continued: true });
    doc.font('Helvetica').text(' DIAGNOSTICS');
    doc.fontSize(8.5).fillColor('#D6E2F0').text(LAB_LAYOUTS.A.tagline, PAGE.margin, 48);
    doc.fontSize(8.5).text('Pathology · Biochemistry · Serology', PAGE.margin, 48, {
      width: RIGHT - PAGE.margin,
      align: 'right',
    });

    const top = 88;
    doc
      .rect(PAGE.margin, top, RIGHT - PAGE.margin, 62)
      .lineWidth(0.7)
      .strokeColor('#8A9BB0')
      .stroke();
    const rows: [string, string, string, string][] = [
      ['Patient Name', r.patientName.toUpperCase(), 'Sample ID', r.sampleId],
      ['Age / Sex', `${r.ageYears} Y / ${sexWord(r)}`, 'Collected', dateA(r.collectedAt)],
      ['Referred By', r.referredBy, 'Reported', dateA(r.reportedAt)],
    ];
    rows.forEach(([a, b, c, d], i) => {
      const y = top + 8 + i * 17;
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#222222')
        .text(a, PAGE.margin + 8, y);
      doc.font('Helvetica').text(`: ${b}`, PAGE.margin + 82, y);
      doc.font('Helvetica-Bold').text(c, 330, y);
      doc.font('Helvetica').text(`: ${d}`, 390, y);
    });
    doc.y = top + 76;
  };

  const tableHead = () => {
    const y = doc.y;
    doc.rect(PAGE.margin, y - 4, RIGHT - PAGE.margin, 18).fill('#E4EBF3');
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111111');
    doc.text('Test', cols.test, y);
    doc.text('Result', cols.result, y);
    doc.text('Flag', cols.flag, y);
    doc.text('Unit', cols.unit, y);
    doc.text('Bio. Ref. Interval', cols.ref, y);
    doc.y = y + 20;
  };

  const row = (v: SyntheticLabValue) => {
    const y = doc.y;
    const bad = Boolean(v.flag || v.abnormal);
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#222222')
      .text(v.printedName, cols.test, y, { width: 210 });
    doc.font(bad ? 'Helvetica-Bold' : 'Helvetica').text(v.value, cols.result, y);
    if (v.flag)
      doc
        .font('Helvetica-Bold')
        .fillColor('#B00020')
        .text(v.flag, cols.flag + 6, y);
    doc.font('Helvetica').fillColor('#222222').text(v.unit, cols.unit, y);
    doc.text(v.ref, cols.ref, y);
    doc
      .moveTo(PAGE.margin, y + 14)
      .lineTo(RIGHT, y + 14)
      .lineWidth(0.3)
      .strokeColor('#D0D6DE')
      .stroke();
    doc.y = y + 19;
  };

  pages.forEach((sections, i) => {
    if (i > 0) doc.addPage();
    header();
    tableHead();
    for (const s of sections) {
      doc.moveDown(0.4);
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor(navy)
        .text(s.heading, PAGE.margin, doc.y, { underline: true });
      doc.moveDown(0.4);
      for (const v of s.values) row(v);
    }
  });

  doc.moveDown(1);
  if (r.remarks) {
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#222222')
      .text('Interpretation: ', PAGE.margin, doc.y, {
        continued: true,
      });
    doc.font('Helvetica').text(r.remarks);
  }
  doc.moveDown(2.5);
  doc
    .font('Helvetica-Oblique')
    .fontSize(9)
    .text(PATHOLOGIST, PAGE.margin, doc.y, {
      width: RIGHT - PAGE.margin,
      align: 'right',
    });
  doc.moveDown(1);
  doc
    .font('Helvetica')
    .fontSize(9)
    .text('*** End of Report ***', PAGE.margin, doc.y, {
      width: RIGHT - PAGE.margin,
      align: 'center',
    });
  footers(doc, 'Helvetica', (p, n) => `Page ${p} of ${n}`);
}

// ------------------------------------------------------------------ layout B: Tapi Pathology Lab

function layoutB(doc: Doc, r: SyntheticLabReport): void {
  const pages = pagesOf(r);
  const cols = { test: 44, value: 250, unit: 340, ref: 430 };
  const width = RIGHT - PAGE.margin;

  const header = () => {
    doc.font('Times-Bold').fontSize(24).fillColor('#5A1A1A').text('Tapi Pathology Lab', PAGE.margin, 34, {
      width,
      align: 'center',
    });
    doc
      .font('Times-Italic')
      .fontSize(10)
      .fillColor('#333333')
      .text(LAB_LAYOUTS.B.tagline, { width, align: 'center' });
    const y = doc.y + 6;
    doc.moveTo(PAGE.margin, y).lineTo(RIGHT, y).lineWidth(1.2).strokeColor('#5A1A1A').stroke();
    doc
      .moveTo(PAGE.margin, y + 3)
      .lineTo(RIGHT, y + 3)
      .lineWidth(0.4)
      .stroke();
    doc.y = y + 12;

    const salutation = r.sex === 'M' ? 'Mr.' : 'Mrs.';
    const lines: [string, string, string, string][] = [
      ['Name', `${salutation} ${r.patientName}`, 'Lab No.', r.sampleId],
      ['Age/Sex', `${r.ageYears} Yrs / ${sexWord(r)}`, 'Sample Coll.', dateB(r.collectedAt)],
      ['Ref. Dr.', r.referredBy, 'Report Date', dateB(r.reportedAt)],
    ];
    for (const [a, b, c, d] of lines) {
      const yy = doc.y;
      doc.font('Times-Bold').fontSize(10.5).fillColor('#111111').text(`${a}`, PAGE.margin, yy);
      doc.font('Times-Roman').text(`:  ${b}`, PAGE.margin + 56, yy);
      doc.font('Times-Bold').text(c, 340, yy);
      doc.font('Times-Roman').text(`:  ${d}`, 410, yy);
      doc.y = yy + 15;
    }
    const y2 = doc.y + 4;
    doc.moveTo(PAGE.margin, y2).lineTo(RIGHT, y2).lineWidth(0.6).strokeColor('#5A1A1A').stroke();
    doc.y = y2 + 8;

    const yh = doc.y;
    doc.font('Times-Bold').fontSize(10.5);
    doc.text('INVESTIGATION', cols.test, yh);
    doc.text('RESULT', cols.value, yh);
    doc.text('UNITS', cols.unit, yh);
    doc.text('REF. INTERVAL', cols.ref, yh, { width: RIGHT - cols.ref });
    const y3 = yh + 15;
    doc.moveTo(PAGE.margin, y3).lineTo(RIGHT, y3).lineWidth(0.4).stroke();
    doc.y = y3 + 8;
  };

  pages.forEach((sections, i) => {
    if (i > 0) doc.addPage();
    header();
    for (const s of sections) {
      doc.font('Times-Bold').fontSize(11.5).fillColor('#5A1A1A').text(s.heading, PAGE.margin, doc.y, {
        width,
        align: 'center',
      });
      doc.moveDown(0.5);
      for (const v of s.values) {
        const y = doc.y;
        doc
          .font('Times-Roman')
          .fontSize(11)
          .fillColor('#111111')
          .text(v.printedName, cols.test, y, { width: 200 });
        const shown = v.flag ? `${v.value}  ${v.flag}` : v.value;
        doc.font(v.flag || v.abnormal ? 'Times-Bold' : 'Times-Roman').text(shown, cols.value, y);
        doc.font('Times-Roman').text(v.unit, cols.unit, y);
        doc.text(v.ref, cols.ref, y);
        doc.y = y + 17;
      }
      doc.moveDown(0.6);
    }
  });

  if (r.remarks) {
    doc.moveDown(0.5);
    doc
      .font('Times-Italic')
      .fontSize(10.5)
      .fillColor('#111111')
      .text(`Note: ${r.remarks}`, PAGE.margin, doc.y, {
        width,
      });
  }
  doc.moveDown(2.5);
  const y = doc.y;
  doc.font('Times-Roman').fontSize(10).text('Checked by: Lab technician (sample)', PAGE.margin, y);
  doc.text(PATHOLOGIST, 300, y, { width: RIGHT - 300, align: 'right' });
  footers(doc, 'Times-Roman', (p, n) => `Page ${p}/${n}`);
}

// ------------------------------------------------------------------ layout C: Navkar Path Lab (dot-matrix)

function layoutC(doc: Doc, r: SyntheticLabReport): void {
  const pages = pagesOf(r);
  const size = 9.6;
  const dash = '-'.repeat(84);
  const padR = (s: string, n: number) =>
    s.length >= n ? `${s.slice(0, n - 1)} ` : s + ' '.repeat(n - s.length);
  const mono = (text: string, bold = false) => {
    doc
      .font(bold ? 'Courier-Bold' : 'Courier')
      .fontSize(size)
      .fillColor('#262626')
      .text(text, PAGE.margin, doc.y, { lineBreak: false });
    doc.y += size + 3.4;
  };

  const header = () => {
    doc.y = PAGE.margin;
    doc.font('Courier-Bold').fontSize(16).fillColor('#1F1F1F').text('NAVKAR PATH LAB', PAGE.margin, doc.y);
    doc.font('Guj').fontSize(11).fillColor('#1F1F1F').text('નવકાર પેથ લેબ', PAGE.margin, doc.y);
    doc.y += 2;
    mono(LAB_LAYOUTS.C.tagline);
    mono(dash);
    mono(`PATIENT : ${padR(r.patientName.toUpperCase(), 30)}LAB NO  : ${r.sampleId}`);
    mono(`AGE/SEX : ${padR(`${r.ageYears}Y/${r.sex}`, 30)}COLL.   : ${dateC(r.collectedAt)}`);
    mono(`REF BY  : ${padR(r.referredBy.toUpperCase(), 30)}REPORTED: ${dateC(r.reportedAt)}`);
    mono(dash);
    mono(`${padR('TEST', 34)}${padR('RESULT', 14)}${padR('UNIT', 12)}NORMAL RANGE`, true);
    mono(dash);
  };

  pages.forEach((sections, i) => {
    if (i > 0) doc.addPage();
    header();
    for (const s of sections) {
      doc.y += 4;
      mono(`** ${s.heading} **`, true);
      for (const v of s.values) {
        const result = v.flag || v.abnormal ? `${v.value} *` : v.value;
        mono(`${padR(v.printedName, 34)}${padR(result, 14)}${padR(v.unit, 12)}${v.ref}`);
      }
    }
    mono(dash);
  });
  if (r.remarks) mono(r.remarks);
  doc.y += 30;
  mono(`${' '.repeat(44)}${'PATHOLOGIST (SAMPLE)'}`);
  mono(`${' '.repeat(44)}Dr. A. Sample, MD (fictitious)`);
  footers(doc, 'Courier', (p, n) => `PAGE ${p} OF ${n}`);
}

// ------------------------------------------------------------------ main

async function renderPdf(r: SyntheticLabReport): Promise<Buffer> {
  const doc = newDoc(r);
  const done = toBuffer(doc);
  if (r.layout === 'A') layoutA(doc, r);
  else if (r.layout === 'B') layoutB(doc, r);
  else layoutC(doc, r);
  const pages = doc.bufferedPageRange().count;
  if (pages !== pageCount(r)) throw new Error(`${r.id}: rendered ${pages} pages, expected ${pageCount(r)}`);
  doc.end();
  return done;
}

async function main(): Promise<void> {
  rmSync(FILES_DIR, { recursive: true, force: true });
  mkdirSync(FILES_DIR, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), 'dig68-'));
  try {
    for (const r of SYNTHETIC_LAB_REPORTS) {
      const pdf = await renderPdf(r);
      if (r.format === 'pdf') {
        writeFileSync(join(FILES_DIR, `${r.id}.pdf`), pdf);
      } else {
        const src = join(work, `${r.id}.pdf`);
        writeFileSync(src, pdf);
        const outs = reportFiles(r).map((f) => join(FILES_DIR, f));
        execFileSync('python3', [join(__dirname, 'photo.py'), src, r.id, ...outs], { stdio: 'inherit' });
      }
      console.log(`${r.id}  layout ${r.layout}  ${reportFiles(r).join(', ')}`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  writeFileSync(join(FIXTURE_DIR, 'answer-key.json'), `${JSON.stringify(buildAnswerKey(), null, 2)}\n`);
  console.log('answer-key.json written');
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
