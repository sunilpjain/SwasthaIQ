import { Fragment } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  MEDIAN_SULCUS,
  PROSTATE_CONSISTENCY,
  PROSTATE_NODULE,
  parseStones,
  STONE_LOCATIONS,
  STONE_SIDES,
  stonesValue,
  stoneWarning,
  URO_FIELD,
  URO_NUMBERS,
  uroWarning,
  type Stone,
} from '@swasthyaiq/shared';
import Card from '../patient/Card';
import { colors, MIN_TAP, spacing, type } from '../theme/tokens';
import Chip, { Chips, chipStyles } from './Chip';
import type { DraftStore } from './draft-store';
import FieldBox, { SourceBadge } from './FieldBox';

interface Props {
  d: DraftStore;
  readOnly: boolean;
}

/**
 * DIG-131: urology findings at this visit: prostate on DRE, uroflowmetry and stones (one row
 * each). PSA is not typed here: it comes from the uploaded lab reports. Values outside the usual
 * range show amber and only warn.
 */
export default function UrologyCard({ d, readOnly }: Props) {
  const choice = (key: string, label: string, options: readonly string[]) => {
    const value = d.value(key);
    const source = d.state.fields[key]?.source;
    return (
      <>
        <Text style={chipStyles.chipLabel}>{label}</Text>
        <Chips>
          {options.map((o) => (
            <Chip
              key={o}
              label={o}
              selected={value === o}
              disabled={readOnly}
              onPress={() => d.setField(key, value === o ? '' : o)}
            />
          ))}
        </Chips>
        {value && source && source !== 'typed' ? <SourceBadge source={source} /> : null}
      </>
    );
  };
  const number = (k: keyof typeof URO_NUMBERS) => {
    const s = URO_NUMBERS[k];
    const value = d.value(s.key);
    return (
      <FieldBox
        label={`${s.label} (${s.unit})`}
        value={value}
        source={d.state.fields[s.key]?.source}
        onChange={(v) => d.setField(s.key, v)}
        keyboardType="decimal-pad"
        multiline={false}
        editable={!readOnly}
        hint={uroWarning(s.key, value)}
      />
    );
  };

  const stonesRaw = d.value(URO_FIELD.stones);
  const stones = parseStones(stonesRaw);
  const stonesSource = d.state.fields[URO_FIELD.stones]?.source;
  // A dictated line that doesn't read as side · place · size stays as text for the doctor to fix.
  const unreadable = stones.some((s) => !s.side || !s.location);
  const setStones = (next: Stone[]) => d.setField(URO_FIELD.stones, stonesValue(next));
  const setStone = (i: number, patch: Partial<Stone>) =>
    setStones(stones.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  return (
    <Card id="uro" title="Urology findings">
      <Text style={styles.heading}>Prostate (DRE)</Text>
      {number('prostateSize')}
      {choice(URO_FIELD.consistency, 'Consistency', PROSTATE_CONSISTENCY)}
      {choice(URO_FIELD.nodule, 'Nodule', PROSTATE_NODULE)}
      {choice(URO_FIELD.medianSulcus, 'Median sulcus', MEDIAN_SULCUS)}

      <Text style={styles.heading}>Uroflowmetry</Text>
      {number('qmax')}
      {number('voided')}
      {number('pvr')}

      <Text style={styles.heading}>Stones</Text>
      {unreadable ? (
        <FieldBox
          label="Stones (one per line: Side · Location · size mm)"
          value={stonesRaw}
          source={stonesSource}
          onChange={(v) => d.setField(URO_FIELD.stones, v)}
          editable={!readOnly}
          hint="Write each stone as Side · Location · size mm"
        />
      ) : (
        <>
          {stonesRaw && stonesSource && stonesSource !== 'typed' ? (
            <SourceBadge source={stonesSource} />
          ) : null}
          {stones.map((s, i) => (
            <Fragment key={i}>
              <View style={styles.stoneHead}>
                <Text style={chipStyles.chipLabel}>Stone {i + 1}</Text>
                {!readOnly ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove stone ${i + 1}`}
                    onPress={() => setStones(stones.filter((_, j) => j !== i))}
                    style={styles.link}
                  >
                    <Text style={styles.linkText}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
              <Chips>
                {STONE_SIDES.map((o) => (
                  <Chip
                    key={o}
                    label={o}
                    selected={s.side === o}
                    disabled={readOnly}
                    onPress={() => setStone(i, { side: o })}
                  />
                ))}
              </Chips>
              <Chips>
                {STONE_LOCATIONS.map((o) => (
                  <Chip
                    key={o}
                    label={o}
                    selected={s.location === o}
                    disabled={readOnly}
                    onPress={() => setStone(i, { location: o })}
                  />
                ))}
              </Chips>
              <FieldBox
                label="Size (mm)"
                value={s.size}
                onChange={(v) => setStone(i, { size: v })}
                keyboardType="decimal-pad"
                multiline={false}
                editable={!readOnly}
                hint={stoneWarning(s)}
              />
            </Fragment>
          ))}
          {!readOnly ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setStones([...stones, { side: 'Right', location: 'Kidney', size: '' }])}
              style={styles.link}
            >
              <Text style={styles.linkText}>+ Add stone</Text>
            </Pressable>
          ) : null}
          {readOnly && !stones.length ? <Text style={chipStyles.chipLabel}>No stones recorded.</Text> : null}
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { ...type.bodyStrong, color: colors.onSurface, marginTop: spacing.md },
  stoneHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  link: { minHeight: MIN_TAP, justifyContent: 'center' },
  linkText: { ...type.labelLarge, color: colors.primary },
});
