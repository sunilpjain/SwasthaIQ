import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  BODY_SITE_LABEL,
  BODY_SITES,
  INTIMATE_PHOTO_REMINDER,
  PHOTO_EYES,
  PHOTO_SIDE_LABEL,
  PHOTO_SIDES,
  PHOTO_TYPE_LABEL,
  SPECIALTY,
  type BodySite,
  type PhotoEye,
  type PhotoSide,
  type PhotoType,
  type Specialty,
  type VisitPhoto,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import Chip, { Chips, chipStyles } from '../consult/Chip';
import Card, { cardStyles } from '../patient/Card';
import { pickPhotos, takePhoto } from '../reports/pick';
import { saveReportFile } from '../reports/report-files';
import { queuedLine } from '../reports/report-status';
import { onReportUploaded, reportUploads } from '../reports/reports';
import { Row } from '../reports/ReportsCard';
import type { PickedFile } from '../reports/upload-queue';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { photoLine, photoTitle } from './photo-label';

/**
 * DIG-94: photos on a visit instead of drawing: fundus, slit-lamp, a photo of a paper sketch, or
 * other. The doctor picks the type (and eye) first, then takes a photo or chooses from the
 * gallery. Photos are queued on the phone first (so they work without a signal), then kept with
 * the visit. Thumbnails open full screen; the other doctor sees them in the visit history.
 */

/** Photos opened this run, by id (files in the app's cache, deleted on sign-out). */
const loaded = new Map<string, Promise<string>>();
export function photoUri(id: string): Promise<string> {
  let p = loaded.get(id);
  if (!p) {
    p = api
      .reportFile(id)
      .then((bytes) => saveReportFile(bytes, id))
      .then((f) => f.uri);
    p.catch(() => loaded.delete(id));
    loaded.set(id, p);
  }
  return p;
}

const queuedPhotos = (patientId: string, visitId: string) =>
  reportUploads.pending(patientId).filter((u) => u.kind === 'photo' && u.visitId === visitId);

export default function PhotosCard({
  patientId,
  visitId,
  specialty,
  canAdd,
  ensureVisit,
  hideWhenEmpty = false,
}: {
  patientId: string;
  visitId: string;
  specialty: Specialty;
  /** The visit's own doctor, in the consult. */
  canAdd: boolean;
  /** Saves a new draft first, so the server knows the visit before the photo arrives. */
  ensureVisit?: () => Promise<boolean>;
  hideWhenEmpty?: boolean;
}) {
  const router = useRouter();
  // DIG-94: eye consults start on Fundus; the others mostly photograph a paper sketch.
  const types = SPECIALTY[specialty].photoTypes;
  const eyeSide = SPECIALTY[specialty].layout === 'eye';
  const [photoType, setPhotoType] = useState<PhotoType>(types[0] ?? 'other');
  const [eye, setEye] = useState<PhotoEye | null>(null);
  // DIG-132: a clinical photo names its body site (required) and side.
  const [bodySite, setBodySite] = useState<BodySite | null>(null);
  const [side, setSide] = useState<PhotoSide | null>(null);
  const clinical = photoType === 'clinical';
  const needsSite = clinical && !bodySite;
  const [photos, setPhotos] = useState<VisitPhoto[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [queued, setQueued] = useState(() => queuedPhotos(patientId, visitId));

  useEffect(() => {
    setQueued(queuedPhotos(patientId, visitId));
    return reportUploads.subscribe(() => setQueued(queuedPhotos(patientId, visitId)));
  }, [patientId, visitId]);

  const refresh = useCallback(async () => {
    try {
      setPhotos(await api.visitPhotos(visitId));
      setLoadError(false);
    } catch (e) {
      // A visit not saved yet has none.
      if (e instanceof ApiError && e.status === 404) setPhotos([]);
      else setLoadError(true);
    }
  }, [visitId]);

  useEffect(() => {
    void refresh();
    return onReportUploaded((id) => {
      if (id === patientId) void refresh();
    });
  }, [patientId, refresh]);

  async function add(from: 'camera' | 'gallery') {
    if (needsSite) {
      Alert.alert('Pick the body site', 'A clinical photo needs its body site first.');
      return;
    }
    let files: PickedFile[] | null = null;
    try {
      if (from === 'camera') {
        const one = await takePhoto();
        files = one ? [one] : null;
      } else {
        files = await pickPhotos();
      }
    } catch (e) {
      const denied = (e as { code?: string }).code === 'camera_denied';
      Alert.alert(
        denied ? 'Camera not allowed' : 'Could not open the camera',
        denied
          ? 'Allow the camera for SwasthyaIQ in the phone settings, or choose a photo from the gallery.'
          : 'Try again, or choose a photo from the gallery.',
      );
      return;
    }
    if (!files?.length) return;
    await ensureVisit?.().catch(() => false);
    const photo = {
      photoType,
      eye: eyeSide ? eye : null,
      bodySite: clinical ? bodySite : null,
      side: clinical ? side : null,
    };
    try {
      // Each photo is its own upload, with the same type.
      for (const f of files) {
        await reportUploads.add({ patientId, visitId, kind: 'photo', files: [f], photo });
      }
    } catch (e) {
      Alert.alert('Photo not added', (e as Error).message);
    }
  }

  function remove(p: VisitPhoto) {
    Alert.alert('Remove this photo?', `${photoTitle(p)}. It is removed from this visit.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void api
            .removePhoto(p.id)
            .then(refresh)
            .catch((e: unknown) =>
              Alert.alert(
                'Not removed',
                e instanceof ApiError && e.code === 'network'
                  ? 'No connection. Try again when connected.'
                  : (e as Error).message,
              ),
            );
        },
      },
    ]);
  }

  const empty = !queued.length && !photos?.length;
  if (hideWhenEmpty && empty && !canAdd) return null;

  return (
    <Card id="photos" title="Photos">
      {canAdd ? (
        <>
          <Text style={chipStyles.chipLabel}>Type</Text>
          <Chips>
            {types.map((t) => (
              <Chip
                key={t}
                label={PHOTO_TYPE_LABEL[t]}
                selected={photoType === t}
                onPress={() => setPhotoType(t)}
              />
            ))}
          </Chips>
          {eyeSide ? (
            <>
              <Text style={chipStyles.chipLabel}>Eye (optional)</Text>
              <Chips>
                {PHOTO_EYES.map((e) => (
                  <Chip key={e} label={e} selected={eye === e} onPress={() => setEye(eye === e ? null : e)} />
                ))}
              </Chips>
            </>
          ) : null}
          {clinical ? (
            <>
              <Text style={chipStyles.chipLabel}>Body site (required)</Text>
              <Chips>
                {BODY_SITES.map((s) => (
                  <Chip
                    key={s}
                    label={BODY_SITE_LABEL[s]}
                    selected={bodySite === s}
                    onPress={() => setBodySite(bodySite === s ? null : s)}
                  />
                ))}
              </Chips>
              <Text style={chipStyles.chipLabel}>Side (optional)</Text>
              <Chips>
                {PHOTO_SIDES.map((s) => (
                  <Chip
                    key={s}
                    label={PHOTO_SIDE_LABEL[s]}
                    selected={side === s}
                    onPress={() => setSide(side === s ? null : s)}
                  />
                ))}
              </Chips>
            </>
          ) : null}
          {SPECIALTY[specialty].intimatePhotoReminder ? (
            <Text style={styles.reminder} accessibilityRole="alert">
              {INTIMATE_PHOTO_REMINDER}
            </Text>
          ) : null}
          <View style={styles.buttons}>
            <Pressable style={styles.btn} onPress={() => void add('camera')} accessibilityRole="button">
              <Text style={styles.btnText}>Take photo</Text>
            </Pressable>
            <Pressable style={styles.btn} onPress={() => void add('gallery')} accessibilityRole="button">
              <Text style={styles.btnText}>From gallery</Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {photos === null && !loadError ? <ActivityIndicator color={colors.primary} /> : null}
      {loadError ? <Text style={cardStyles.empty}>Photos could not be loaded.</Text> : null}
      {empty && photos !== null && !canAdd ? (
        <Text style={cardStyles.empty}>No photos in this visit.</Text>
      ) : null}

      {queued.map((u) => (
        <Row
          key={u.clientUploadId}
          s={{ ...queuedLine(u), title: u.photo ? photoTitle(u.photo) : 'Photo' }}
          actions={
            u.state === 'failed'
              ? [
                  { label: 'Remove', onPress: () => void reportUploads.remove(u.clientUploadId) },
                  { label: 'Try again', onPress: () => void reportUploads.retry(u.clientUploadId) },
                ]
              : []
          }
        />
      ))}

      {photos?.length ? (
        <View style={styles.grid}>
          {photos.map((p) => (
            <Thumb
              key={p.id}
              p={p}
              onOpen={() =>
                router.push({
                  pathname: '/photo',
                  params: { id: p.id, title: photoTitle(p), sub: photoLine(p) },
                })
              }
              onRemove={p.canRemove ? () => remove(p) : undefined}
            />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

/** A photo thumbnail; `line` replaces the time line under it (DIG-132: the visit date). */
export function Thumb({
  p,
  onOpen,
  onRemove,
  line,
  width,
}: {
  p: VisitPhoto;
  onOpen: () => void;
  onRemove?: () => void;
  line?: string;
  width?: number;
}) {
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    photoUri(p.id)
      .then((u) => live && setUri(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [p.id]);
  const title = photoTitle(p);
  return (
    <View style={width ? { width } : styles.thumbBox}>
      <Pressable
        onPress={onOpen}
        accessibilityRole="imagebutton"
        accessibilityLabel={`${title}. Open full screen`}
        style={styles.thumb}
      >
        {uri ? (
          <Image source={{ uri }} style={styles.thumbImage} resizeMode="cover" />
        ) : failed ? (
          <Text style={styles.thumbNote}>Not loaded</Text>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Pressable>
      <Text style={styles.thumbTitle} numberOfLines={1}>
        {title}
      </Text>
      <Text style={styles.thumbLine} numberOfLines={1}>
        {line ?? photoLine(p)}
      </Text>
      {onRemove ? (
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Remove ${title}`}>
          <Text style={styles.remove}>Remove</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  reminder: { ...type.label, color: colors.warning, marginTop: spacing.sm },
  btn: {
    flex: 1,
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.outline,
    backgroundColor: colors.surface,
  },
  btnText: { ...type.labelLarge, color: colors.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  thumbBox: { width: '31%' },
  thumb: {
    aspectRatio: 1,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImage: { width: '100%', height: '100%' },
  thumbNote: { ...type.label, color: colors.onSurfaceVariant },
  thumbTitle: { ...type.label, color: colors.onSurface, marginTop: 2 },
  thumbLine: { ...type.label, color: colors.onSurfaceVariant },
  remove: { ...type.label, color: colors.error, paddingVertical: 6 },
});
