import {
  gestation,
  gestationText,
  pregnancyEdd,
  shortDate,
  type Pregnancy,
  type PregnancyInput,
  type PregnancyRisk,
} from '@swasthyaiq/shared';
import { isoFromTyped } from '../consult/recovery-view';

/** The pregnancy form as typed: dates as DD/MM/YYYY, counts as text. */
export interface PregnancyForm {
  lmp: string;
  scanEdd: string;
  gravida: string;
  para: string;
  living: string;
  abortions: string;
  normalDeliveries: string;
  caesareanDeliveries: string;
  riskFlags: PregnancyRisk[];
  riskOther: string;
}

export const COUNT_FIELDS = [
  ['gravida', 'G'],
  ['para', 'P'],
  ['living', 'L'],
  ['abortions', 'A'],
] as const;

const typed = (iso: string | null) =>
  iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';

export function emptyForm(): PregnancyForm {
  return {
    lmp: '',
    scanEdd: '',
    gravida: '1',
    para: '0',
    living: '0',
    abortions: '0',
    normalDeliveries: '0',
    caesareanDeliveries: '0',
    riskFlags: [],
    riskOther: '',
  };
}

export function formFrom(p: Pregnancy): PregnancyForm {
  return {
    lmp: typed(p.lmp),
    scanEdd: typed(p.scanEdd),
    gravida: String(p.gravida),
    para: String(p.para),
    living: String(p.living),
    abortions: String(p.abortions),
    normalDeliveries: String(p.normalDeliveries),
    caesareanDeliveries: String(p.caesareanDeliveries),
    riskFlags: p.riskFlags,
    riskOther: p.riskOther ?? '',
  };
}

const num = (s: string) => (/^\d{1,2}$/.test(s.trim()) ? Number(s.trim()) : null);

/** The API body, or the first thing to fix ("LMP as DD/MM/YYYY"). The server checks again. */
export function inputFrom(f: PregnancyForm): { input: PregnancyInput } | { problem: string } {
  const lmp = f.lmp.trim() ? isoFromTyped(f.lmp) : null;
  if (f.lmp.trim() && !lmp) return { problem: 'LMP as DD/MM/YYYY' };
  const scanEdd = f.scanEdd.trim() ? isoFromTyped(f.scanEdd) : null;
  if (f.scanEdd.trim() && !scanEdd) return { problem: 'Scan EDD as DD/MM/YYYY' };
  if (!lmp && !scanEdd) return { problem: 'Enter the LMP or a scan EDD' };
  const counts = {
    gravida: num(f.gravida),
    para: num(f.para),
    living: num(f.living),
    abortions: num(f.abortions),
    normalDeliveries: num(f.normalDeliveries),
    caesareanDeliveries: num(f.caesareanDeliveries),
  };
  if (Object.values(counts).some((n) => n === null)) return { problem: 'Counts as whole numbers' };
  if (counts.gravida! < 1) return { problem: 'Gravida is at least 1 (this pregnancy)' };
  return {
    input: {
      lmp,
      scanEdd,
      gravida: counts.gravida!,
      para: counts.para!,
      living: counts.living!,
      abortions: counts.abortions!,
      normalDeliveries: counts.normalDeliveries!,
      caesareanDeliveries: counts.caesareanDeliveries!,
      riskFlags: f.riskFlags,
      riskOther: f.riskFlags.includes('Other') ? f.riskOther.trim() || null : null,
    },
  };
}

/** "EDD 12 Mar 2027 · 24 w 3 d today" as the dates are typed; null until one is valid. */
export function datingPreview(f: Pick<PregnancyForm, 'lmp' | 'scanEdd'>, today: string): string | null {
  const dates = { lmp: isoFromTyped(f.lmp), scanEdd: isoFromTyped(f.scanEdd) };
  const edd = pregnancyEdd(dates);
  if (!edd) return null;
  const g = gestation(dates, today);
  return `EDD ${shortDate(edd, true)}${g ? ` · ${gestationText(g)} today` : ''}${dates.scanEdd ? ' (scan)' : ''}`;
}
