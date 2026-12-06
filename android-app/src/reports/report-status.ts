import {
  reportErrorMessage,
  shortDate,
  type PatientReport,
  type UploadKind,
  type VisitScan,
} from '@swasthyaiq/shared';
import { istTime } from '../queue/queue-view';
import type { QueuedUpload } from './upload-queue';

/** DIG-65: what the Reports card says about each report. */

export const KIND_LABEL: Record<UploadKind, string> = {
  lab_report: 'Lab report',
  narrative_report: 'Other report',
  scan: 'Scanned pages',
};

export type Tone = 'normal' | 'busy' | 'attention' | 'error';

export interface StatusLine {
  title: string;
  line: string;
  tone: Tone;
}

const pages = (n: number | null) => (n && n > 1 ? ` · ${n} pages` : '');

/** A report still on the phone. */
export function queuedLine(u: QueuedUpload): StatusLine {
  const title = `${KIND_LABEL[u.kind]}${pages(u.files.length)}`;
  switch (u.state) {
    case 'uploading':
      return { title, line: 'Uploading…', tone: 'busy' };
    case 'offline':
      return { title, line: 'Waiting for a connection · saved on this phone', tone: 'busy' };
    case 'failed':
      return { title, line: `Not uploaded: ${u.message ?? 'refused by the server'}`, tone: 'error' };
    default:
      return { title, line: 'Waiting to upload', tone: 'busy' };
  }
}

/** DIG-62: scanned pages on the server, kept with the visit; their text is not read yet. */
export function scanLine(s: VisitScan): StatusLine {
  const n = s.pages ?? 1;
  return {
    title: `${KIND_LABEL.scan} · ${n} page${n === 1 ? '' : 's'}`,
    line: `Saved with this visit at ${istTime(s.createdAt)}`,
    tone: 'normal',
  };
}

/** A report on the server. */
export function reportLine(r: PatientReport): StatusLine {
  const date = r.reportDate ?? r.lab?.reportDate ?? null;
  const name = r.kind === 'narrative_report' && r.reportType ? r.reportType : KIND_LABEL[r.kind];
  const title = `${name}${date ? ` · ${shortDate(date, true)}` : ''}${pages(r.pages)}`;
  if (r.status === 'processing') return { title, line: 'Reading the report…', tone: 'busy' };
  if (r.status === 'failed') return { title, line: reportErrorMessage(r.errorCode), tone: 'error' };
  if (r.kind === 'narrative_report') return { title, line: r.summary ?? 'No summary', tone: 'normal' };
  const values = r.lab?.values ?? [];
  const blocks = r.lab?.textBlocks ?? [];
  if (!values.length && blocks.length) {
    const lab = r.lab?.labName ? `${r.lab.labName} · ` : '';
    const what = `${lab}Read as text: ${blocks.map((b) => b.title).join(', ')}`;
    return r.lab?.confirmed
      ? { title, line: `${what} · confirmed`, tone: 'normal' }
      : { title, line: `${what} · not yet confirmed`, tone: 'attention' };
  }
  if (!values.length) return { title, line: 'No test values found on this report', tone: 'attention' };
  const out = values.filter((v) => v.abnormal).length;
  const by = r.lab?.labName ? `${r.lab.labName} · ` : '';
  const counts = `${values.length} value${values.length === 1 ? '' : 's'} read${out ? ` · ${out} outside range` : ''}`;
  return r.lab?.confirmed
    ? { title, line: `${by}${counts} · confirmed`, tone: 'normal' }
    : { title, line: `${by}${counts} · not yet confirmed`, tone: 'attention' };
}

/** True while the card should keep checking for the result. */
export function anyReading(reports: PatientReport[]): boolean {
  return reports.some((r) => r.status === 'processing');
}
