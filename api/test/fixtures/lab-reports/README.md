# Synthetic lab report set (DIG-68)

Ten made-up lab reports for the seed patients. They're used to test lab upload (DIG-65), value extraction (DIG-66) and the confirmation screen (DIG-67) without real patient data. Every page says **SYNTHETIC TEST DOCUMENT**, and the patients, labs, sample numbers and pathologist are all fictitious.

| Report | Patient          | Layout | Format       | Panels                                          |
| ------ | ---------------- | ------ | ------------ | ----------------------------------------------- |
| LR01   | G3 Imran Shaikh  | A      | PDF          | LFT, lipids                                     |
| LR02   | G3 Imran Shaikh  | B      | photo        | LFT repeat (ALT trend)                          |
| LR03   | G6 Harish Mehta  | C      | PDF, 2 pages | amylase/lipase, diabetes, KFT                   |
| LR04   | E2 Nilesh Rana   | B      | photo        | diabetes, lipids, creatinine                    |
| LR05   | E1 Kantaben Shah | C      | PDF          | diabetes, KFT, urine routine                    |
| LR06   | G2 Meena Patel   | A      | PDF, 2 pages | CBC, LFT, PT/INR, viral markers                 |
| LR07   | G4 Jignesh Modi  | B      | PDF          | KFT and electrolytes, lipids, TSH, PSA          |
| LR08   | G1 Rakesh Desai  | C      | photo        | CBC, stool occult blood                         |
| LR09   | G5 Komal Joshi   | A      | photo        | CBC, TSH, urine routine                         |
| LR10   | E6 Ramesh Parmar | B      | PDF          | pre-op: sugar, Hb, PT/INR, viral markers, urine |

## Layouts

- **A, Sunrise Diagnostics:** a modern table with a separate H/L flag column. Ranges look like `0.3 - 1.2`.
- **B, Tapi Pathology Lab:** a serif letterhead with the flag beside the value (`64  H`). Ranges look like `0–45`.
- **C, Navkar Path Lab:** a dot-matrix printout with a Gujarati line in the letterhead. Out-of-range values are marked only with `*`, so the extractor has to work out H or L from the range.

## What it covers

- Every test in the standard list in `shared/src/labs/lab-tests.ts`: 42 tests across CBC, LFT, KFT, diabetes, lipids, TSH, amylase/lipase, viral markers, PT/INR, stool, urine and PSA.
- A few tests that aren't on the list (globulin, A/G ratio, VLDL, MCH, colour). They should come out as `OTHER` with the printed name kept.
- Abnormal values: high and low flags in every layout, plus abnormal qualitative results (positive occult blood, urine sugar `++`).
- Names printed in different ways (SGPT, `ALT/SGPT`, PP2BS, Australia antigen, and so on).
- One name that only the section heading decides: "Albumin" under URINE ROUTINE is urine protein (`needsContext`).
- Repeat tests for trends:
  - Imran's ALT: seed values 112 and 94, then LR01 81 and LR02 64.
  - Harish's HbA1c: seed values 8.9 and 8.1, then 7.6.
  - Nilesh's HbA1c: seed values 9.2 and 8.4, then 7.9.

## Files

- `reports.ts`: the definitions. This is the source of truth; edit this file, never the outputs.
- `answer-key.json`: the expected result per report. It has code, printed name, value, number, unit, range, flag, abnormal, page and section, plus the lab name and report date. It is generated, so don't edit it by hand.
- `files/`: the rendered reports. Reports with format PDF are files like `LR01.pdf`; photos are JPGs like `LR02.jpg`.

`api/test/lab-reports.spec.ts` checks the set against the acceptance criteria. It also checks that the answer key and the files match `reports.ts`.

## Regenerate

```bash
pnpm --filter api lab-reports
```

This needs poppler (`pdftoppm`) and Python 3 with Pillow for the photo versions (`brew install poppler`, `pip3 install pillow`). The output is deterministic, so re-running without changing `reports.ts` changes no files. Commit the regenerated files along with the change to `reports.ts`.

## Extraction benchmark (DIG-66)

```bash
pnpm --filter api lab-benchmark            # all reports
pnpm --filter api lab-benchmark LR02,LR08  # some
```

This reads each report with the real Bedrock reader (Claude Opus 5, India-only profile) and scores the result against `answer-key.json`. It needs AWS credentials for ap-south-1 and costs about ₹3 per report.

**30 Nov 2026:** 103/103 rows fully right (value, unit, range, flag, abnormal), no extra rows, 10/10 dates and lab names. About 7 s per report, ₹33 for the set. These reports are clean and synthetic, so real reports will score lower; the confidence checks and the doctor's confirmation (DIG-67) cover that.
