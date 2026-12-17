import { join } from 'node:path';
import * as fontkit from 'fontkit';
import PDFDocument from 'pdfkit';
import {
  BRAND_COLORS,
  IST_OFFSET_MS,
  LOGO,
  PRODUCT_NAME,
  shortDate,
  SPECIALTY,
  TAGLINE_SHORT,
  type SummaryDocument,
  type SummarySection,
} from '@swasthyaiq/shared';

/**
 * A4 consultation summary with the prescription (DIG-72, layout DIG-29). Server-rendered with
 * embedded, subset fonts: Noto Sans (Latin), Noto Sans Gujarati and Noto Sans Devanagari for the
 * instruction lines, Dancing Script for the auto-generated signature.
 */

const FONT_DIR = join(__dirname, '..', '..', 'assets', 'fonts');
const FONTS = {
  Sans: 'NotoSans-Regular.ttf',
  SansBold: 'NotoSans-Bold.ttf',
  Guj: 'NotoSansGujarati-Regular.ttf',
  Deva: 'NotoSansDevanagari-Regular.ttf',
  Sign: 'DancingScript-Bold.ttf',
} as const;
type FontName = keyof typeof FONTS;

const COLOR = {
  primary: '#0A4F96',
  primaryContainer: '#DCEAF9',
  text: '#1A1C20',
  muted: '#44474F',
  line: '#C4C6D0',
  watermark: '#9AA0AC',
};

const PAGE = { width: 595.28, height: 841.89, margin: 40, footer: 36 };
const BODY = 11.5;

export const WATERMARK = 'SAMPLE — not a valid prescription';
export const PROTOTYPE_NOTE = 'Prototype · synthetic data · not for clinical use';

export interface RenderOptions {
  /** DIG-73: the doctor reworded text for this printout only. */
  printCopyEdited?: boolean;
  /** DIG-104: the doctor chose the sections for this printout only. */
  sectionsChosen?: boolean;
}

type Pdf = InstanceType<typeof PDFDocument>;

/** Characters Noto Sans has no glyph for, swapped for ones it has. */
export function pdfSafe(text: string): string {
  return text.replace(/→/g, '–');
}

const GUJ = /[\u0A80-\u0AFF]/;
const DEVA = /[\u0900-\u097F]/;
/** Combining marks and zero-width (non-)joiners belong to the character before them. */
const ATTACHED = /^[\p{M}\u200C\u200D]$/u;

/**
 * Splits text into runs by script, so Gujarati and Devanagari get their own fonts. Marks and
 * joiners stay with the run before them: a run that starts with a mark crashes font shaping.
 */
export function scriptRuns(text: string, base: FontName): { font: FontName; text: string }[] {
  const out: { font: FontName; text: string }[] = [];
  for (const ch of text.normalize('NFC')) {
    const last = out[out.length - 1];
    const font: FontName = GUJ.test(ch) ? 'Guj' : DEVA.test(ch) ? 'Deva' : base;
    if (last && (last.font === font || ATTACHED.test(ch))) last.text += ch;
    else out.push({ font, text: ch });
  }
  return out.map((r) => ({ font: r.font, text: shapeable(r.font, r.text) }));
}

const fontkitFonts = new Map<FontName, fontkit.Font>();
function fontkitFont(name: FontName): fontkit.Font {
  let f = fontkitFonts.get(name);
  if (!f) {
    f = fontkit.openSync(join(FONT_DIR, FONTS[name])) as fontkit.Font;
    fontkitFonts.set(name, f);
  }
  return f;
}

/**
 * Text the font can shape. fontkit 1.9 throws on some mark sequences (e.g. a Gujarati vowel sign
 * after a non-Gujarati character); such marks are dropped so the PDF always renders (dev crash,
 * 29 Nov).
 */
export function shapeable(name: FontName, text: string): string {
  const ok = (t: string) => {
    try {
      fontkitFont(name).layout(t);
      return true;
    } catch {
      return false;
    }
  };
  if (ok(text)) return text;
  const noJoiners = text.replace(/[\u200C\u200D]/g, '');
  if (ok(noJoiners)) return noJoiners;
  // Keep marks that follow a letter of the run's own script; drop the rest.
  const kept = [...noJoiners]
    .filter(
      (ch, i, all) =>
        !/\p{M}/u.test(ch) || (i > 0 && /\p{L}/u.test(all[i - 1]!) && !/[a-z]/i.test(all[i - 1]!)),
    )
    .join('');
  return ok(kept) ? kept : kept.replace(/\p{M}/gu, '');
}

function write(
  pdf: Pdf,
  text: string,
  o: { font?: FontName; size?: number; color?: string; x?: number; width?: number; gap?: number } = {},
): void {
  const runs = scriptRuns(pdfSafe(text), o.font ?? 'Sans');
  const x = o.x ?? PAGE.margin;
  const width = o.width ?? PAGE.width - PAGE.margin - x;
  pdf.fillColor(o.color ?? COLOR.text).fontSize(o.size ?? BODY);
  runs.forEach((r, i) => {
    pdf.font(r.font);
    const continued = i < runs.length - 1;
    if (i === 0) pdf.text(r.text, x, pdf.y, { width, continued, lineGap: 1.5 });
    else pdf.text(r.text, { continued, lineGap: 1.5 });
  });
  if (o.gap) pdf.moveDown(o.gap);
}

/**
 * The font to measure a line's height with: its own script's font when the line is all one
 * script, else Noto Sans. Laying out mixed text (e.g. "… · 1 drop · …" in Gujarati) in one Indic
 * font crashed fontkit on dev (29 Nov); the line itself is still drawn run by run.
 */
export function measureFont(text: string): FontName {
  const runs = scriptRuns(text, 'Sans');
  return runs.length === 1 ? runs[0]!.font : 'Sans';
}

function measure(pdf: Pdf, text: string, width: number, font: FontName = 'Sans', size = BODY): number {
  pdf.font(font).fontSize(size);
  return pdf.heightOfString(shapeable(font, pdfSafe(text)), { width, lineGap: 1.5 });
}

const bottom = () => PAGE.height - PAGE.margin - PAGE.footer;

function ensureRoom(pdf: Pdf, needed: number): void {
  if (pdf.y + needed > bottom()) pdf.addPage();
}

function istStamp(iso: string): string {
  const d = new Date(Date.parse(iso) + IST_OFFSET_MS);
  const h = d.getUTCHours();
  const time = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  return `${shortDate(d.toISOString(), true)}, ${time}`;
}

function header(pdf: Pdf, doc: SummaryDocument, label = 'CONSULTATION SUMMARY'): void {
  const m = PAGE.margin;
  // Placeholder logo: a filled circle with the initial.
  pdf.circle(m + 18, m + 18, 18).fill(COLOR.primary);
  pdf
    .font('SansBold')
    .fontSize(18)
    .fillColor('#FFFFFF')
    .text('A', m, m + 5, { width: 36, align: 'center' });
  pdf
    .font('SansBold')
    .fontSize(18)
    .fillColor(COLOR.primary)
    .text(doc.clinic, m + 46, m + 6);

  const right = PAGE.width - m - 260;
  pdf
    .font('SansBold')
    .fontSize(13)
    .fillColor(COLOR.text)
    .text(doc.doctor.name, right, m, { width: 260, align: 'right' });
  const sub = [doc.doctor.qualifications, doc.doctor.specialty ? SPECIALTY[doc.doctor.specialty].full : null]
    .filter(Boolean)
    .join(' · ');
  if (sub)
    pdf
      .font('Sans')
      .fontSize(10)
      .fillColor(COLOR.muted)
      .text(sub, right, pdf.y, { width: 260, align: 'right' });
  pdf.font('Sans').fontSize(8.5).fillColor(COLOR.muted).text(doc.doctor.registration, right, pdf.y, {
    width: 260,
    align: 'right',
  });

  const y = Math.max(pdf.y, m + 40) + 10;
  pdf
    .moveTo(m, y)
    .lineTo(PAGE.width - m, y)
    .lineWidth(1)
    .strokeColor(COLOR.primary)
    .stroke();

  // Patient row: name, age/sex, date. No token number (DIG-29).
  const barY = y + 8;
  pdf.roundedRect(m, barY, PAGE.width - 2 * m, 26, 4).fill(COLOR.primaryContainer);
  pdf.font('SansBold').fontSize(12).fillColor(COLOR.text);
  pdf.text(`${doc.patient.name} · ${doc.patient.ageSex} · ${doc.patient.date}`, m + 10, barY + 6, {
    width: PAGE.width - 2 * m - 20,
  });
  pdf
    .font('SansBold')
    .fontSize(10)
    .fillColor(COLOR.primary)
    .text(label, m + 10, barY + 8, {
      width: PAGE.width - 2 * m - 20,
      align: 'right',
    });
  pdf.y = barY + 40;
}

function sectionTitle(pdf: Pdf, title: string): void {
  ensureRoom(pdf, 44);
  pdf.font('SansBold').fontSize(10).fillColor(COLOR.primary).text(title.toUpperCase(), PAGE.margin, pdf.y, {
    characterSpacing: 0.4,
  });
  pdf.moveDown(0.2);
}

function textSection(pdf: Pdf, s: SummarySection): void {
  if (!s.lines.length) return;
  sectionTitle(pdf, s.title);
  for (const line of s.lines) {
    ensureRoom(pdf, measure(pdf, line, PAGE.width - 2 * PAGE.margin - 12) + 2);
    pdf.font('Sans').fontSize(BODY).fillColor(COLOR.text).text('•', PAGE.margin, pdf.y, { continued: false });
    pdf.moveUp();
    write(pdf, line, { x: PAGE.margin + 12 });
  }
  pdf.moveDown(0.6);
}

function medicationSection(pdf: Pdf, s: SummarySection): void {
  const meds = s.medicines ?? [];
  if (!meds.length) return;
  sectionTitle(pdf, s.title);
  const m = PAGE.margin;
  const drugW = 205;
  const instX = m + drugW + 14;
  const instW = PAGE.width - m - instX;
  pdf.font('SansBold').fontSize(8.5).fillColor(COLOR.muted);
  pdf.text('DRUG (GENERIC · STRENGTH · FORM)', m, pdf.y, { width: drugW });
  pdf.moveUp();
  pdf.text('PATIENT INSTRUCTION', instX, pdf.y, { width: instW });
  pdf.moveDown(0.2);

  meds.forEach((med, i) => {
    const drug = `${i + 1}. ${med.drug}`;
    const extra = [med.taper ? `Taper: ${med.taper}` : null, med.local].filter(Boolean) as string[];
    const hDrug = measure(pdf, drug, drugW, 'SansBold', 12);
    const hInst =
      measure(pdf, med.instruction, instW) +
      extra.reduce((h, t) => h + measure(pdf, t, instW, measureFont(t)), 0);
    ensureRoom(pdf, Math.max(hDrug, hInst) + 10);
    const top = pdf.y;
    pdf
      .moveTo(m, top)
      .lineTo(PAGE.width - m, top)
      .lineWidth(0.5)
      .strokeColor(COLOR.line)
      .stroke();
    pdf.y = top + 4;
    write(pdf, drug, { font: 'SansBold', size: 12, x: m, width: drugW });
    const afterDrug = pdf.y;
    pdf.y = top + 4;
    write(pdf, med.instruction, { x: instX, width: instW });
    for (const t of extra) write(pdf, t, { x: instX, width: instW, color: COLOR.muted });
    pdf.y = Math.max(afterDrug, pdf.y) + 4;
  });
  pdf
    .font('Sans')
    .fontSize(8.5)
    .fillColor(COLOR.muted)
    .text('Generic names only. Frequency is morning-noon-evening-night.', m, pdf.y);
  pdf.moveDown(0.8);
}

function signature(pdf: Pdf, doc: SummaryDocument): void {
  ensureRoom(pdf, 110);
  sectionTitle(pdf, 'Consultant');
  const x = PAGE.width - PAGE.margin - 290;
  const y = pdf.y;
  pdf
    .font('Sign')
    .fontSize(26)
    .fillColor(COLOR.primary)
    .text(doc.doctor.name, x, y, { width: 290, align: 'center' });
  pdf
    .moveTo(x + 20, pdf.y + 2)
    .lineTo(x + 270, pdf.y + 2)
    .lineWidth(0.5)
    .strokeColor(COLOR.line)
    .stroke();
  pdf.moveDown(0.3);
  const lines = [
    doc.doctor.name,
    doc.doctor.qualifications,
    doc.doctor.registration,
    doc.signedAt ? `Signed ${istStamp(doc.signedAt)}` : 'Draft — not signed',
  ].filter(Boolean) as string[];
  for (const l of lines) {
    pdf.font('Sans').fontSize(9).fillColor(COLOR.muted).text(l, x, pdf.y, { width: 290, align: 'center' });
  }
  pdf
    .font('Sans')
    .fontSize(8)
    .fillColor(COLOR.muted)
    .text('Auto-generated signature for the prototype.', PAGE.margin, y + 10, {
      width: x - PAGE.margin - 10,
    });
}

/** DIG-136: the S.iQ mark, drawn from the shared vector data, with its top-left at (x, y). */
function drawLogo(pdf: Pdf, x: number, y: number, height: number): number {
  const k = height / LOGO.height;
  pdf.save();
  pdf.translate(x, y).scale(k);
  pdf.path(LOGO.s).fill(BRAND_COLORS.ink);
  pdf.path(LOGO.star).fill(BRAND_COLORS.saffron);
  const i = LOGO.iStem;
  pdf.roundedRect(i.x, i.y, i.width, i.height, i.radius).fill(BRAND_COLORS.teal);
  for (const b of LOGO.crossBars)
    pdf.roundedRect(b.x, b.y, b.width, b.height, b.radius).fill(BRAND_COLORS.teal);
  const r = LOGO.ring;
  pdf.lineCap('round').lineJoin('round');
  pdf.circle(r.cx, r.cy, r.r).lineWidth(r.stroke).stroke(BRAND_COLORS.teal);
  pdf.path(LOGO.tail).lineWidth(r.stroke).stroke(BRAND_COLORS.teal);
  pdf.path(LOGO.pulse).lineWidth(LOGO.pulseStroke).stroke(BRAND_COLORS.saffron);
  pdf.restore();
  pdf.lineCap('butt').lineJoin('miter');
  return height * (LOGO.width / LOGO.height);
}

/** DIG-136: "S.iQ  SwasthyaIQ · Diagnose. Dictate. Prescribe." centred under the footer line. */
function brandLine(pdf: Pdf, y: number): void {
  const label = `${PRODUCT_NAME} · ${TAGLINE_SHORT}`;
  pdf.font('Sans').fontSize(7);
  const markH = 8;
  const markW = markH * (LOGO.width / LOGO.height);
  const gap = 4;
  const total = markW + gap + pdf.widthOfString(label);
  const x = (PAGE.width - total) / 2;
  drawLogo(pdf, x, y - 1, markH);
  pdf.fillColor(COLOR.muted).text(label, x + markW + gap, y, { lineBreak: false });
}

function decoratePages(pdf: Pdf, doc: SummaryDocument, o: RenderOptions): void {
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    pdf.switchToPage(i);
    // Drawing below the bottom margin must not start a new page.
    const margins = { ...pdf.page.margins };
    pdf.page.margins = { ...margins, bottom: 0 };
    // Watermark on every page.
    pdf.save();
    pdf.rotate(-35, { origin: [PAGE.width / 2, PAGE.height / 2] });
    pdf.font('SansBold').fontSize(34).fillColor(COLOR.watermark).fillOpacity(0.18);
    pdf.text(WATERMARK, -150, PAGE.height / 2 - 20, {
      width: PAGE.width + 300,
      align: 'center',
      lineBreak: false,
    });
    pdf.restore();
    pdf.fillOpacity(1);

    const y = PAGE.height - PAGE.margin - 14;
    const left = [
      doc.status === 'signed' ? `Version ${doc.version}` : 'Draft — not signed',
      o.printCopyEdited ? 'print copy edited' : null,
      o.sectionsChosen ? 'sections chosen for this print' : null,
    ]
      .filter(Boolean)
      .join(' · ');
    const w = PAGE.width - 2 * PAGE.margin;
    pdf
      .moveTo(PAGE.margin, y - 6)
      .lineTo(PAGE.width - PAGE.margin, y - 6)
      .lineWidth(0.5)
      .strokeColor(COLOR.line)
      .stroke();
    pdf.font('Sans').fontSize(8).fillColor(COLOR.muted);
    pdf.text(left, PAGE.margin, y, { width: w, align: 'left', lineBreak: false });
    pdf.text(PROTOTYPE_NOTE, PAGE.margin, y, { width: w, align: 'center', lineBreak: false });
    pdf.text(`Page ${i - range.start + 1} of ${range.count}`, PAGE.margin, y, {
      width: w,
      align: 'right',
      lineBreak: false,
    });
    brandLine(pdf, y + 12);
    pdf.page.margins = margins;
  }
}

/** Renders the summary to a PDF buffer. */
/** DIG-105: a table section (the glasses prescription): header row, OD / OS rows, then details. */
function tableSection(pdf: Pdf, s: SummarySection, big = false): void {
  const t = s.table!;
  sectionTitle(pdf, s.title);
  const m = PAGE.margin;
  const width = PAGE.width - 2 * m;
  const first = big ? 70 : 60;
  const col = (width - first) / (t.head.length - 1);
  const rowH = big ? 30 : 24;
  const size = big ? 14 : 11.5;
  ensureRoom(pdf, rowH * (t.rows.length + 1) + 10);
  let y = pdf.y;
  const xs = t.head.map((_, i) => (i === 0 ? m : m + first + (i - 1) * col));
  const ws = t.head.map((_, i) => (i === 0 ? first : col));
  pdf.rect(m, y, width, rowH).fill(COLOR.primaryContainer);
  t.head.forEach((h, i) => {
    pdf
      .font('SansBold')
      .fontSize(size - 2)
      .fillColor(COLOR.primary);
    pdf.text(h, xs[i]!, y + (rowH - size) / 2, { width: ws[i]!, align: 'center', lineBreak: false });
  });
  y += rowH;
  for (const row of t.rows) {
    row.forEach((c, i) => {
      pdf
        .font(i === 0 ? 'SansBold' : 'Sans')
        .fontSize(size)
        .fillColor(COLOR.text);
      pdf.text(pdfSafe(c), xs[i]!, y + (rowH - size) / 2 - 1, {
        width: ws[i]!,
        align: 'center',
        lineBreak: false,
      });
    });
    y += rowH;
    pdf
      .moveTo(m, y)
      .lineTo(m + width, y)
      .lineWidth(0.5)
      .strokeColor(COLOR.line)
      .stroke();
  }
  pdf
    .rect(m, y - rowH * (t.rows.length + 1), width, rowH * (t.rows.length + 1))
    .lineWidth(0.8)
    .strokeColor(COLOR.line)
    .stroke();
  pdf.y = y + 6;
  for (const line of s.lines) write(pdf, line, { size: big ? 12.5 : BODY, gap: 0.1 });
  pdf.moveDown(0.6);
}

function newPdf(title: string, doc: SummaryDocument) {
  const pdf = new PDFDocument({
    size: 'A4',
    margins: { top: PAGE.margin, bottom: PAGE.margin + PAGE.footer, left: PAGE.margin, right: PAGE.margin },
    bufferPages: true,
    info: { Title: title, Author: doc.clinic, Producer: 'SwasthyaIQ prototype' },
  });
  for (const [name, file] of Object.entries(FONTS)) pdf.registerFont(name, join(FONT_DIR, file));
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  return { pdf, done };
}

/** Renders the summary to a PDF buffer. */
export function renderSummaryPdf(doc: SummaryDocument, o: RenderOptions = {}): Promise<Buffer> {
  const { pdf, done } = newPdf('Consultation summary (sample)', doc);
  header(pdf, doc);
  for (const s of doc.sections) {
    if (s.medicines) medicationSection(pdf, s);
    else if (s.table) tableSection(pdf, s);
    else textSection(pdf, s);
  }
  signature(pdf, doc);
  decoratePages(pdf, doc, o);
  pdf.end();
  return done;
}

/**
 * DIG-105: the one-page spectacle prescription the patient takes to the optician. Null when the
 * visit has no glasses prescription.
 */
export function renderGlassesPdf(doc: SummaryDocument): Promise<Buffer> | null {
  const g = doc.sections.find((s) => s.table);
  if (!g) return null;
  const { pdf, done } = newPdf('Spectacle prescription (sample)', doc);
  header(pdf, doc, 'SPECTACLE PRESCRIPTION');
  tableSection(pdf, { ...g, title: 'Glasses prescription' }, true);
  pdf
    .font('Sans')
    .fontSize(9)
    .fillColor(COLOR.muted)
    .text(
      'SPH, CYL and ADD in dioptres; AXIS in degrees. Near: distance correction plus ADD.',
      PAGE.margin,
      pdf.y,
    );
  pdf.moveDown(1);
  signature(pdf, doc);
  decoratePages(pdf, doc, {});
  pdf.end();
  return done;
}
