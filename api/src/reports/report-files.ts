import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { REPORT_MAX_BYTES, REPORT_MAX_PAGES, type ReportMimeType } from '@swasthyaiq/shared';
import PDFDocument from 'pdfkit';

/**
 * DIG-65: checks an upload and turns it into the one file that is stored. A PDF is kept as it
 * is. Photos are kept as they are when there is one, and put into one PDF (a page each) when
 * there are several, so a report is always one file to view, store and read.
 */

export interface UploadPart {
  buffer: Buffer;
  size: number;
}

export interface StoredReportFile {
  body: Buffer;
  mimeType: ReportMimeType;
  pages: number;
}

/** The type from the file's first bytes; the name and declared type are not trusted. */
export function sniffType(buf: Buffer): ReportMimeType | null {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  return null;
}

/** Page count of a PDF (counts page objects; good enough for a display hint). */
export function pdfPageCount(buf: Buffer): number | null {
  const n = buf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;
  return n > 0 ? n : null;
}

const bad = (code: string, message: string) => new BadRequestException({ code, message });

function imagesToPdf(images: Buffer[]): Promise<Buffer> {
  const doc = new PDFDocument({ autoFirstPage: false, info: { Producer: 'SwasthyaIQ prototype' } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  for (const img of images) {
    doc.addPage({ size: 'A4', margin: 0 });
    doc.image(img, 0, 0, { fit: [doc.page.width, doc.page.height], align: 'center', valign: 'center' });
  }
  doc.end();
  return done;
}

export async function toStoredFile(parts: UploadPart[]): Promise<StoredReportFile> {
  if (!parts.length) throw bad('no_file', 'Add a photo or a PDF of the report');
  if (parts.length > REPORT_MAX_PAGES) {
    throw bad('too_many_pages', `A report can have at most ${REPORT_MAX_PAGES} photos`);
  }
  const total = parts.reduce((n, p) => n + p.size, 0);
  if (total > REPORT_MAX_BYTES) {
    throw new PayloadTooLargeException({ code: 'too_large', message: 'A report can be at most 10 MB' });
  }
  const types = parts.map((p) => sniffType(p.buffer));
  if (types.some((t) => t === null))
    throw bad('unsupported_file', 'Only JPG, PNG and PDF files can be added');

  if (types.includes('application/pdf')) {
    const [only] = parts;
    if (parts.length > 1 || !only) throw bad('pdf_with_others', 'Add a PDF on its own');
    return { body: only.buffer, mimeType: 'application/pdf', pages: pdfPageCount(only.buffer) ?? 1 };
  }
  const [first] = parts;
  const firstType = types[0];
  if (parts.length === 1 && first && firstType) return { body: first.buffer, mimeType: firstType, pages: 1 };
  return {
    body: await imagesToPdf(parts.map((p) => p.buffer)),
    mimeType: 'application/pdf',
    pages: parts.length,
  };
}
