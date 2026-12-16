import { Fragment, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  BODY_SITE_LABEL,
  BODY_SITES,
  DISTRIBUTIONS,
  emptyLesion,
  LESION_COLOURS,
  lesionIncomplete,
  lesionLine,
  LESIONS_FIELD,
  lesionsValue,
  lesionText,
  MORPHOLOGY,
  parseLesions,
  PHOTO_SIDE_LABEL,
  PHOTO_SIDES,
  type Lesion,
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

const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

/**
 * DIG-133: one or more skin lesions, a few taps each: morphology, colour and distribution
 * (several each), body site and side (the photo story's list), size in cm and a note. All are
 * one consult field, so they lock with the visit and dictation fills them unconfirmed.
 */
export default function LesionsCard({ d, readOnly }: Props) {
  const raw = d.value(LESIONS_FIELD);
  const saved = parseLesions(raw);
  // Blank lesions store nothing until a chip is tapped, so the card keeps them itself.
  const [blank, setBlank] = useState(() => (saved.length ? 0 : 1));
  const lesions = readOnly ? saved : [...saved, ...Array.from({ length: blank }, emptyLesion)];
  const source = d.state.fields[LESIONS_FIELD]?.source;
  const set = (next: Lesion[]) => {
    d.setField(LESIONS_FIELD, lesionsValue(next));
    setBlank(next.filter((l) => !lesionText(l)).length);
  };
  const patch = (i: number, p: Partial<Lesion>) => set(lesions.map((l, j) => (j === i ? { ...l, ...p } : l)));

  const many = <T extends string>(
    i: number,
    label: string,
    key: 'morphology' | 'colour' | 'distribution',
    list: readonly T[],
  ) => (
    <>
      <Text style={chipStyles.chipLabel}>{label}</Text>
      <Chips>
        {list.map((o) => (
          <Chip
            key={o}
            label={o}
            selected={(lesions[i]![key] as string[]).includes(o)}
            disabled={readOnly}
            onPress={() => patch(i, { [key]: toggle(lesions[i]![key] as string[], o) } as Partial<Lesion>)}
          />
        ))}
      </Chips>
    </>
  );

  return (
    <Card id="lesions" title="Lesions">
      {raw && source && source !== 'typed' ? <SourceBadge source={source} /> : null}
      {lesions.map((l, i) => (
        <Fragment key={i}>
          <View style={styles.head}>
            <Text style={styles.heading}>Lesion {i + 1}</Text>
            {!readOnly ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove lesion ${i + 1}`}
                onPress={() => set(lesions.filter((_, j) => j !== i))}
                style={styles.link}
              >
                <Text style={styles.linkText}>Remove</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.line}>{lesionLine(l) ?? 'Not described yet'}</Text>
          {lesionIncomplete(l) && !readOnly ? (
            <Text style={styles.hint}>Pick at least one morphology and the body site.</Text>
          ) : null}
          {!readOnly ? (
            <>
              {many(i, 'Morphology', 'morphology', MORPHOLOGY)}
              {many(i, 'Colour', 'colour', LESION_COLOURS)}
              {many(i, 'Distribution', 'distribution', DISTRIBUTIONS)}
              <Text style={chipStyles.chipLabel}>Body site</Text>
              <Chips>
                {BODY_SITES.map((s) => (
                  <Chip
                    key={s}
                    label={BODY_SITE_LABEL[s]}
                    selected={l.site === s}
                    onPress={() => patch(i, { site: l.site === s ? null : s })}
                  />
                ))}
              </Chips>
              <Text style={chipStyles.chipLabel}>Side</Text>
              <Chips>
                {PHOTO_SIDES.map((s) => (
                  <Chip
                    key={s}
                    label={PHOTO_SIDE_LABEL[s]}
                    selected={l.side === s}
                    onPress={() => patch(i, { side: l.side === s ? null : s })}
                  />
                ))}
              </Chips>
              <TypedPart
                label="Size (cm, optional)"
                value={l.size}
                tidy={tidySize}
                onCommit={(v) => patch(i, { size: v })}
                keyboardType="decimal-pad"
              />
              <TypedPart
                label="Note (optional)"
                value={l.note}
                tidy={tidyNote}
                onCommit={(v) => patch(i, { note: v })}
              />
            </>
          ) : null}
        </Fragment>
      ))}
      {!readOnly ? (
        <Pressable accessibilityRole="button" onPress={() => setBlank(blank + 1)} style={styles.link}>
          <Text style={styles.linkText}>+ Add lesion</Text>
        </Pressable>
      ) : null}
      {readOnly && !lesions.length ? <Text style={chipStyles.chipLabel}>No lesions recorded.</Text> : null}
    </Card>
  );
}

/** "3." while typing "3.5" is kept on screen; the stored line gets "3". */
const tidySize = (v: string) => v.replace(/[^\d.]/g, '').replace(/\.$/, '');
const tidyNote = (v: string) =>
  v
    .replace(/[·\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Size and note are saved inside the lesion line on every keystroke, which tidies them (no
 * trailing space, no half-typed decimal). The box keeps what the doctor typed until the stored
 * value changes for another reason, such as dictation.
 */
function TypedPart({
  label,
  value,
  tidy,
  onCommit,
  keyboardType,
}: {
  label: string;
  value: string;
  tidy: (v: string) => string;
  onCommit: (v: string) => void;
  keyboardType?: 'decimal-pad';
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText((t) => (tidy(t) === value ? t : value));
  }, [value, tidy]);
  return (
    <FieldBox
      label={label}
      value={text}
      onChange={(v) => {
        setText(v);
        onCommit(tidy(v));
      }}
      keyboardType={keyboardType}
      multiline={false}
    />
  );
}

const styles = StyleSheet.create({
  heading: { ...type.bodyStrong, color: colors.onSurface },
  head: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  line: { ...type.body, color: colors.onSurface },
  hint: { ...type.label, color: colors.warning, marginTop: 2 },
  link: { minHeight: MIN_TAP, justifyContent: 'center' },
  linkText: { ...type.labelLarge, color: colors.primary },
});
