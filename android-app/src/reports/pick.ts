import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import DocumentScanner, {
  ResponseType,
  ScanDocumentResponseStatus,
} from 'react-native-document-scanner-plugin';
import { REPORT_MAX_PAGES } from '@swasthyaiq/shared';
import type { PickedFile } from './upload-queue';

/**
 * DIG-65: the three ways to add a report. None needs a storage permission: the ML Kit document
 * scanner runs in Google Play services (no camera permission for the app), photos come from
 * Android's photo picker, and PDFs from the system file picker. null = the doctor cancelled.
 */

function sizeOf(uri: string, known?: number | null): number {
  if (known && known > 0) return known;
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

const imageType = (uri: string, mime?: string | null): PickedFile['type'] =>
  mime === 'image/png' || /\.png$/i.test(uri) ? 'image/png' : 'image/jpeg';

/** Camera with edge detection and crop; several pages in one go. */
export async function scanPages(): Promise<PickedFile[] | null> {
  const res = await DocumentScanner.scanDocument({
    maxNumDocuments: REPORT_MAX_PAGES,
    croppedImageQuality: 70,
    responseType: ResponseType.ImageFilePath,
  });
  if (res.status !== ScanDocumentResponseStatus.Success || !res.scannedImages?.length) return null;
  return res.scannedImages.map((path, i) => {
    const uri = path.startsWith('file://') ? path : `file://${path}`;
    return { uri, name: `scan-${i + 1}.jpg`, type: 'image/jpeg', size: sizeOf(uri) };
  });
}

/** Photos already on the phone (Android photo picker), up to 10. */
export async function pickPhotos(): Promise<PickedFile[] | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: true,
    selectionLimit: REPORT_MAX_PAGES,
    orderedSelection: true,
    quality: 0.8,
  });
  if (res.canceled || !res.assets.length) return null;
  return res.assets.map((a, i) => {
    const type = imageType(a.uri, a.mimeType);
    return {
      uri: a.uri,
      name: `photo-${i + 1}.${type === 'image/png' ? 'png' : 'jpg'}`,
      type,
      size: sizeOf(a.uri, a.fileSize),
    };
  });
}

/** One PDF from the system file picker (Downloads, WhatsApp documents, Drive…). */
export async function pickPdf(): Promise<PickedFile[] | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
    multiple: false,
  });
  const a = res.canceled ? null : res.assets[0];
  if (!a) return null;
  return [{ uri: a.uri, name: 'report.pdf', type: 'application/pdf', size: sizeOf(a.uri, a.size) }];
}
