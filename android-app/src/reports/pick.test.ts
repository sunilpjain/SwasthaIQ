import { scannerProblem } from './pick';

jest.mock('react-native-document-scanner-plugin', () => ({
  __esModule: true,
  default: { scanDocument: jest.fn() },
  ResponseType: { ImageFilePath: 'imageFilePath' },
  ScanDocumentResponseStatus: { Success: 'success' },
}));

describe('scanner errors (DIG-62)', () => {
  it('explains the first-use download of the scanner', () => {
    expect(
      scannerProblem(new Error('Waiting for the document scanner module to be downloaded. Please wait.')),
    ).toMatch(/still installing/);
  });

  it('shows any other reason as given, cut short', () => {
    expect(scannerProblem(new Error('Activity is null'))).toBe(
      'The scanner did not start (Activity is null). Try again, or add photos under Reports.',
    );
    expect(scannerProblem(undefined)).toBe(
      'The scanner did not start. Try again, or add photos under Reports.',
    );
    expect(scannerProblem(new Error('x'.repeat(400))).length).toBeLessThan(260);
  });
});
