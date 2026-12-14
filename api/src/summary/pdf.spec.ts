import type { SummaryDocument } from '@swasthyaiq/shared';
import { lineFromMedicine, localInstruction, type Medicine } from '@swasthyaiq/shared';
import { measureFont, pdfSafe, renderSummaryPdf, scriptRuns, shapeable } from './pdf';
import { applyPrintCopy, effectiveHidden, PrintCopyMismatch, withoutSections } from './summary-document';

const doc: SummaryDocument = {
  visitId: 'v',
  version: 1,
  status: 'signed',
  clinic: 'Arihant Clinic',
  doctor: {
    name: 'Dr. Test',
    qualifications: 'MS',
    specialty: 'eye',
    registration: 'Reg. No. 00000 (sample)',
  },
  patient: { name: 'Test Patient', ageSex: '40 F', date: '28 Nov 2026' },
  sections: [
    { id: 'advice', title: 'Advice', lines: ['Rest'] },
    {
      id: 'medication-order',
      title: 'Medication order',
      lines: [],
      medicines: [
        {
          id: 'm1',
          drug: 'Timolol 0.5% · Eye drops · OU',
          instruction: '1 drop · 1-0-0-1 · 3 months · 28 Nov → 25 Feb 2027',
          taper: null,
          local: 'बंने डोळ्यांत · सकाळी, रात्री',
          localLanguage: 'mr',
        },
      ],
    },
  ],
  signedAt: '2026-11-28T05:00:00Z',
};

describe('A4 PDF (DIG-72)', () => {
  it('splits mixed-script text into font runs', () => {
    expect(scriptRuns('સવારે, रात्री · 1', 'Sans')).toEqual([
      { font: 'Guj', text: 'સવારે' },
      { font: 'Sans', text: ', ' },
      { font: 'Deva', text: 'रात्री' },
      { font: 'Sans', text: ' · 1' },
    ]);
    expect(pdfSafe('28 Nov → 11 Dec')).toBe('28 Nov – 11 Dec');
  });

  it('renders a small PDF, with or without print-copy edits', async () => {
    const plain = await renderSummaryPdf(doc);
    const edited = await renderSummaryPdf(doc, { printCopyEdited: true });
    for (const b of [plain, edited]) {
      expect(b.subarray(0, 5).toString()).toBe('%PDF-');
      expect(b.length).toBeLessThan(300_000);
    }
    expect(Buffer.compare(plain, edited)).not.toBe(0);
  });

  it('applies print-copy edits to a copy, and refuses a stale version or unknown parts', () => {
    const out = applyPrintCopy(doc, {
      version: 1,
      sections: [{ id: 'advice', lines: ['  Rest your eyes ', ''] }],
      medicines: [{ id: 'm1', instruction: 'One drop morning and night', local: ' ' }],
    });
    expect(out.sections[0]?.lines).toEqual(['Rest your eyes']);
    expect(out.sections[1]?.medicines?.[0]).toMatchObject({
      instruction: 'One drop morning and night',
      local: null,
      localLanguage: null,
    });
    expect(doc.sections[0]?.lines).toEqual(['Rest']); // the original is untouched
    expect(() => applyPrintCopy(doc, { version: 2, sections: [] })).toThrow(PrintCopyMismatch);
    expect(() => applyPrintCopy(doc, { version: 1, sections: [{ id: 'x', lines: [] }] })).toThrow(
      PrintCopyMismatch,
    );
    expect(() =>
      applyPrintCopy(doc, {
        version: 1,
        sections: [],
        medicines: [{ id: 'x', instruction: '', local: null }],
      }),
    ).toThrow(PrintCopyMismatch);
  });

  it('never hides a required section, and drops only known optional ones (DIG-104)', () => {
    const d = {
      ...doc,
      sections: doc.sections.map((s) => (s.id === 'medication-order' ? { ...s, required: true } : s)),
    };
    expect(effectiveHidden(d, ['advice', 'medication-order', 'unknown'])).toEqual(['advice']);
    expect(withoutSections(d, ['advice']).sections.map((s) => s.id)).toEqual(['medication-order']);
    expect(withoutSections(d, [])).toBe(d);
  });

  it('never crashes on marks fontkit can’t place (dev crash, 29 Nov)', async () => {
    // A Gujarati vowel sign after a space, a joiner from an Android keyboard, a stray mark first.
    // The line that crashed dev: generated for an eye drop, OD, four times a day, with meals.
    const drop: Medicine = {
      id: 'x',
      specialty: 'eye',
      generic: 'carboxymethylcellulose',
      strength: '0.5%',
      form: 'Eye drops',
      route: 'eye',
      therapeuticClass: 'lubricant',
      allergyClasses: [],
      pregnancyRule: 'safe',
      defaults: { dose: '1 drop', frequency: '1-1-1-1', timing: 'with meals', duration: '1 week' },
    };
    const devLine = localInstruction({ ...lineFromMedicine(drop, 'l'), eye: 'RE' }, 'gu');
    expect(devLine).toBe('જમણી આંખમાં · સવારે, બપોરે, સાંજે, રાત્રે · 1 drop · જમવા સાથે · 1 અઠવાડિયા સુધી');
    expect(measureFont(devLine)).toBe('Sans');
    expect(measureFont('સવારે')).toBe('Guj');
    const hard = [devLine, 'સવારે ે દિવસ', 'ક\u200D્ષ', '\u0ABEસવાર', 'a\u0A82 b', 'ज़रूरत · हफ़्ते', 'Dr. A·B'];
    expect(scriptRuns('ક\u200D્ષ', 'Sans')).toHaveLength(1); // the joiner stays with its run
    expect(scriptRuns('a\u0A82', 'Sans')).toEqual([{ font: 'Sans', text: 'a\u0A82' }]);
    expect(shapeable('Guj', 'aં')).not.toContain('ં');
    const d = {
      ...doc,
      sections: [
        { id: 'advice', title: 'Advice', lines: hard },
        {
          id: 'medication-order',
          title: 'Medication order',
          lines: [],
          medicines: hard.map((t, i) => ({
            id: `m${i}`,
            drug: `Drug ${i}`,
            instruction: t,
            taper: null,
            local: t,
            localLanguage: 'gu' as const,
          })),
        },
      ],
    };
    const b = await renderSummaryPdf(d);
    expect(b.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
