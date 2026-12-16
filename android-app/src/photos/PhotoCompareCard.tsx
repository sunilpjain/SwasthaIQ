import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import {
  BODY_SITE_LABEL,
  comparePhotos,
  photoSites,
  shortDate,
  type BodySite,
  type PatientPhoto,
} from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Chip, { Chips, chipStyles } from '../consult/Chip';
import Card, { cardStyles } from '../patient/Card';
import { spacing } from '../theme/tokens';
import { photoTitle } from './photo-label';
import { Thumb } from './PhotosCard';

/**
 * DIG-132: compare one body site across visits. Pick a site (those with clinical photos, most
 * photographed first); its photos show side by side, oldest visit first, each with its visit date.
 */
export default function PhotoCompareCard({ patientId }: { patientId: string }) {
  const router = useRouter();
  const [photos, setPhotos] = useState<PatientPhoto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [site, setSite] = useState<BodySite | null>(null);

  useEffect(() => {
    let live = true;
    api
      .patientPhotos(patientId)
      .then((p) => {
        if (!live) return;
        setPhotos(p);
        setSite((s) => s ?? photoSites(p)[0]?.site ?? null);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [patientId]);

  const sites = photos ? photoSites(photos) : [];
  const shown = photos && site ? comparePhotos(photos, site) : [];

  return (
    <Card id="photo-compare" title="Clinical photos">
      {photos === null && !failed ? <ActivityIndicator /> : null}
      {failed ? <Text style={cardStyles.empty}>Photos could not be loaded.</Text> : null}
      {photos && !sites.length ? <Text style={cardStyles.empty}>No clinical photos yet.</Text> : null}
      {sites.length ? (
        <>
          <Text style={chipStyles.chipLabel}>Body site</Text>
          <Chips>
            {sites.map((s) => (
              <Chip
                key={s.site}
                label={`${BODY_SITE_LABEL[s.site]} (${s.visits})`}
                selected={site === s.site}
                onPress={() => setSite(s.site)}
              />
            ))}
          </Chips>
          <Text style={chipStyles.chipLabel}>Oldest to newest</Text>
          <ScrollView horizontal contentContainerStyle={styles.row} accessibilityLabel="Photos side by side">
            {shown.map((p) => (
              <Thumb
                key={p.id}
                p={p}
                width={140}
                line={shortDate(p.visitDate)}
                onOpen={() =>
                  router.push({
                    pathname: '/photo',
                    params: { id: p.id, title: photoTitle(p), sub: shortDate(p.visitDate) },
                  })
                }
              />
            ))}
          </ScrollView>
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { gap: spacing.sm, paddingVertical: spacing.xs },
});
