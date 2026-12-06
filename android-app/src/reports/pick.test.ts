import { scannerProblem, scanPages } from './pick';

const mockScan = jest.fn();
jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) =>
    name === 'DocScanner' ? { scan: (n: number) => mockScan(n) } : null,
}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-file-system', () => ({
  File: class {
    size = 2048;
  },
}));

describe('scanner errors (DIG-62)', () => {
  it('explains the first-use download of the scanner', () => {
    expect(
      scannerProblem(new Error('Waiting for the document scanner module to be downloaded. Please wait.')),
    ).toMatch(/still installing/);
  });

  it('explains a coded download error and an app build without the scanner', () => {
    const coded = (code: string) => Object.assign(new Error('x'), { code });
    expect(scannerProblem(coded('ERR_DOWNLOADING'))).toMatch(/still installing/);
    expect(scannerProblem(coded('ERR_NO_MODULE'))).toMatch(/latest app build/);
  });

  it('returns the pages as JPEG files, and null when cancelled', async () => {
    mockScan.mockResolvedValueOnce(['file:///cache/a.jpg', '/cache/b.jpg']);
    expect(await scanPages()).toEqual([
      { uri: 'file:///cache/a.jpg', name: 'scan-1.jpg', type: 'image/jpeg', size: 2048 },
      { uri: 'file:///cache/b.jpg', name: 'scan-2.jpg', type: 'image/jpeg', size: 2048 },
    ]);
    expect(mockScan).toHaveBeenCalledWith(10);
    mockScan.mockResolvedValueOnce(null);
    expect(await scanPages()).toBeNull();
  });

  it('shows any other reason as given, cut short', () => {
    expect(scannerProblem(new Error('Activity is null'))).toBe(
      'The scanner did not start (Activity is null). Try again, or add photos under Reports.',
    );
    expect(scannerProblem(undefined)).toBe(
      'The scanner did not start. Try again, or add photos under Reports.',
    );
    expect(scannerProblem(new Error('x'.repeat(900))).length).toBeLessThan(700);
    expect(
      scannerProblem(
        new Error(
          "Call to function 'DocScanner.scan' has been rejected.\n→ Caused by: java.lang.NullPointerException: Attempt to invoke virtual method 'a.b()' on a null object reference",
        ),
      ),
    ).toBe(
      "The scanner did not start (java.lang.NullPointerException: Attempt to invoke virtual method 'a.b()' on a null object reference). Try again, or add photos under Reports.",
    );
  });
});
