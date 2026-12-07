import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { requireOptionalNativeModule } from 'expo';
import { REPORT_MAX_PAGES } from '@swasthyaiq/shared';
import type { PickedFile } from './upload-queue';

/**
 * DIG-65: the three ways to add a report. None needs a storage permission: the ML Kit document
 * scanner (modules/doc-scanner) runs in Google Play services (no camera permission for the app), photos come from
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

/**
 * The local native module (modules/doc-scanner, DIG-62): Google's ML Kit document scanner.
 * Optional, so an older APK without it says "update the app" instead of crashing.
 */
interface DocScannerNative {
  /** JPEG file URIs of the pages, or null when the doctor cancelled. */
  scan(pageLimit: number): Promise<string[] | null>;
}
const scanner = requireOptionalNativeModule<DocScannerNative>('DocScanner');

/**
 * Why the scanner did not open, for the doctor. The scanner lives in Google Play services: on
 * first use the phone downloads it, and until then it refuses to start. No patient data here.
 */
export function scannerProblem(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (code === 'ERR_NO_MODULE') {
    return 'This version of the app has no scanner. Install the latest app build, or add photos under Reports.';
  }
  if (code === 'ERR_DOWNLOADING' || /download|waiting for/i.test(msg)) {
    return 'Google Play services is still installing the document scanner. Keep the phone online, wait a minute and try again.';
  }
  if (/play services|google play/i.test(msg)) {
    return 'The document scanner needs Google Play services to be updated. Update it from the Play Store and try again.';
  }
  // Expo wraps native errors as "Call to function 'X' has been rejected. → Caused by: …": keep
  // the cause, which names what failed (class and method only; no patient data).
  const cause = msg
    .replace(/^Call to function .*? has been rejected\.?\s*(→\s*)?(Caused by:?\s*)?/s, '')
    .trim();
  return `The scanner did not start${cause ? ` (${cause.slice(0, 600)})` : ''}. Try again, or add photos under Reports.`;
}

/** Camera with edge detection and crop; several pages in one go. null = cancelled. */
export async function scanPages(): Promise<PickedFile[] | null> {
  if (!scanner) throw Object.assign(new Error('No scanner in this app build'), { code: 'ERR_NO_MODULE' });
  const pages = await scanner.scan(REPORT_MAX_PAGES);
  if (!pages?.length) return null;
  return pages.map((path, i) => {
    const uri = path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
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

/**
 * DIG-94: one photo from the camera (asks for the camera permission the first time). null = the
 * doctor cancelled; throws 'camera_denied' when the permission was refused.
 */
export async function takePhoto(): Promise<PickedFile | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) throw Object.assign(new Error('Camera permission refused'), { code: 'camera_denied' });
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
  const a = res.canceled ? null : res.assets[0];
  if (!a) return null;
  const type = imageType(a.uri, a.mimeType);
  return {
    uri: a.uri,
    name: `photo.${type === 'image/png' ? 'png' : 'jpg'}`,
    type,
    size: sizeOf(a.uri, a.fileSize),
  };
}
