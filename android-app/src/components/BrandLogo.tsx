import { Image, StyleSheet, Text, View } from 'react-native';
import { PRODUCT_NAME, TAGLINE_SHORT } from '@swasthyaiq/shared';
import { colors, spacing, type } from '../theme/tokens';
// DIG-136: the S.iQ mark (logo F2), drawn from shared/src/brand.ts and saved at 600 × 312 px.
import LOGO from '../../assets/logo.png';

/** The S.iQ logo with the short tagline under it, for the sign-in and lock screens. */
export default function BrandLogo({ width = 168, tagline = true }: { width?: number; tagline?: boolean }) {
  return (
    <View style={styles.wrap}>
      <Image
        source={LOGO}
        style={{ width, height: (width * 104) / 200 }}
        resizeMode="contain"
        accessibilityRole="image"
        accessibilityLabel={`${PRODUCT_NAME} logo`}
      />
      {tagline ? <Text style={styles.tagline}>{TAGLINE_SHORT}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: spacing.xs },
  tagline: { ...type.body, color: colors.onSurfaceVariant, letterSpacing: 0.2 },
});
