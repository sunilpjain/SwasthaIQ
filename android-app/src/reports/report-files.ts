import { Directory, File, Paths } from 'expo-file-system';

/**
 * DIG-65: report files opened for viewing. Kept in the app's cache only (the system may clear
 * it) and deleted on sign-out; names carry the report id, never the patient's name.
 */
const folder = () => {
  const dir = new Directory(Paths.cache, 'reports');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
};

export async function saveReportFile(
  bytes: Uint8Array,
  reportId: string,
): Promise<{ uri: string; isPdf: boolean }> {
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const file = new File(folder(), `report-${reportId}.${isPdf ? 'pdf' : isPng ? 'png' : 'jpg'}`);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  return { uri: file.uri, isPdf };
}

export function clearReportFiles(): void {
  const dir = new Directory(Paths.cache, 'reports');
  if (dir.exists) dir.delete();
}
