import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import {
  COATINGS,
  EYE_SIDES,
  eyesWithLines,
  GLASSES_FIELD,
  GLASSES_ROWS,
  GLASSES_USES,
  glassesKey,
  glassesPrefill,
  glassesWarnings,
  LENS_TYPES,
  VALID_FOR,
} from '@swasthyaiq/shared';
import Card from '../patient/Card';
import { istTime } from '../queue/queue-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import Chip, { Chips, chipStyles } from './Chip';
import type { DraftStore } from './draft-store';
import {
  COVER_TEST_OPTIONS,
  DILATATION,
  EXAM_ROWS,
  EYE_FIELD,
  eyeKey,
  IOP_METHODS,
  normalFillFor,
  iopWarning,
  PURPOSES,
  SIDES,
  VISION_ROWS,
  type Side,
  type TableRow,
} from '@swasthyaiq/shared';
import FieldBox from './FieldBox';

/** Cards for Dr. Samradnyee's eye consult (DIG-52, hi-fi screen 4b). OD and OS side by side. */

interface Props {
  d: DraftStore;
  readOnly: boolean;
}

/** One-of chips stored as a single field; tapping the selected chip clears it. */
function SingleChoice({
  d,
  field,
  options,
  readOnly,
}: Props & { field: string; options: readonly string[] }) {
  const value = d.value(field);
  return (
    <Chips>
      {options.map((o) => (
        <Chip
          key={o}
          label={o}
          selected={value === o}
          disabled={readOnly}
          onPress={() => d.setField(field, value === o ? '' : o)}
        />
      ))}
    </Chips>
  );
}

export function PurposeCard({ d, readOnly }: Props) {
  return (
    <Card id="purpose" title="Purpose of visit">
      <SingleChoice d={d} field={EYE_FIELD.purpose} options={PURPOSES} readOnly={readOnly} />
    </Card>
  );
}

function Cell({
  value,
  onChange,
  placeholder,
  active,
  onFocus,
  readOnly,
  keyboardType,
  label,
  warn,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  active?: boolean;
  onFocus?: () => void;
  readOnly: boolean;
  keyboardType?: KeyboardTypeOptions;
  label: string;
  warn?: boolean;
}) {
  return (
    <TextInput
      style={[styles.cell, active && styles.cellActive, warn && { borderColor: colors.warning }]}
      value={value}
      onChangeText={onChange}
      onFocus={onFocus}
      placeholder={placeholder}
      placeholderTextColor={colors.onSurfaceVariant}
      editable={!readOnly}
      keyboardType={keyboardType}
      accessibilityLabel={label}
    />
  );
}

function TableHeader() {
  return (
    <View style={styles.row}>
      <View style={styles.rowLabel} />
      {SIDES.map((s) => (
        <Text key={s} style={styles.colHead}>
          {s}
        </Text>
      ))}
    </View>
  );
}

/** Vision & refraction: unaided, glasses, pinhole, near, refraction, add, BCVA for OD and OS. */
export function VisionCard({ d, readOnly }: Props) {
  return (
    <Card id="vision" title="Vision & refraction">
      <TableHeader />
      {VISION_ROWS.map((r) => (
        <View key={r.key} style={styles.row}>
          <Text style={styles.rowLabel}>{r.label}</Text>
          {SIDES.map((s) => (
            <Cell
              key={s}
              label={`${r.label} ${s}`}
              value={d.value(eyeKey(s, r.key))}
              onChange={(v) => d.setField(eyeKey(s, r.key), v)}
              placeholder={r.placeholder}
              readOnly={readOnly}
            />
          ))}
        </View>
      ))}
    </Card>
  );
}

export function IopCard({ d, readOnly }: Props) {
  const time = d.value(EYE_FIELD.iopTime);
  return (
    <Card id="iop" title="IOP">
      <Text style={chipStyles.chipLabel}>Method</Text>
      <SingleChoice d={d} field={EYE_FIELD.iopMethod} options={IOP_METHODS} readOnly={readOnly} />
      <TableHeader />
      <View style={styles.row}>
        <Text style={styles.rowLabel}>IOP mmHg</Text>
        {SIDES.map((s) => {
          const key = eyeKey(s, 'iop');
          const value = d.value(key);
          const warning = iopWarning(value);
          return (
            <View key={s} style={{ flex: 1 }}>
              <Cell
                label={`IOP ${s} in mmHg`}
                value={value}
                onChange={(v) => {
                  d.setField(key, v);
                  // Time of measurement defaults to when the first value is typed.
                  if (v && !time) d.setField(EYE_FIELD.iopTime, istTime(new Date().toISOString()));
                }}
                keyboardType="number-pad"
                readOnly={readOnly}
                warn={!!warning}
              />
              {warning ? <Text style={styles.warning}>{warning}</Text> : null}
            </View>
          );
        })}
      </View>
      <View style={styles.row}>
        <Text style={styles.rowLabel}>Time</Text>
        <Cell
          label="Time of IOP measurement"
          value={time}
          onChange={(v) => d.setField(EYE_FIELD.iopTime, v)}
          placeholder="10:38 am"
          readOnly={readOnly}
        />
        <View style={{ flex: 1 }} />
      </View>
    </Card>
  );
}

/**
 * Examination per eye. Tap a cell, then an option below fills it for that row; typing works too.
 * Cover test is one value for both eyes.
 */
export function ExamCard({ d, readOnly }: Props) {
  const [active, setActive] = useState<{ row: TableRow; side: Side | null } | null>(null);
  const activeKey = active ? (active.side ? eyeKey(active.side, active.row.key) : EYE_FIELD.coverTest) : null;
  const options = active ? (active.side ? (active.row.options ?? []) : COVER_TEST_OPTIONS) : [];
  const rows = [...EXAM_ROWS.slice(0, 2), { key: 'cover_test', label: 'Cover test' }, ...EXAM_ROWS.slice(2)];

  return (
    <Card id="exam" title="Examination — per eye">
      {!readOnly ? (
        <View style={styles.normals}>
          {SIDES.map((side) => {
            const fill = normalFillFor(side, (k) => d.value(k));
            return (
              <Pressable
                key={side}
                style={[styles.normal, fill.length === 0 && { opacity: 0.5 }]}
                disabled={fill.length === 0}
                onPress={() => fill.forEach(([k, v]) => d.setField(k, v))}
                accessibilityRole="button"
                accessibilityLabel={`${side} all normal: fills ${fill.length} empty rows`}
              >
                <Text style={styles.normalText}>{side} all normal</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <TableHeader />
      {rows.map((r) =>
        r.key === 'cover_test' ? (
          <View key={r.key} style={styles.row}>
            <Text style={styles.rowLabel}>{r.label}</Text>
            <Cell
              label="Cover test, both eyes"
              value={d.value(EYE_FIELD.coverTest)}
              onChange={(v) => d.setField(EYE_FIELD.coverTest, v)}
              onFocus={() => setActive({ row: r, side: null })}
              active={activeKey === EYE_FIELD.coverTest}
              readOnly={readOnly}
            />
            <View style={{ flex: 1 }} />
          </View>
        ) : (
          <View key={r.key} style={styles.row}>
            <Text style={styles.rowLabel}>{r.label}</Text>
            {SIDES.map((s) => {
              const key = eyeKey(s, r.key);
              return (
                <Cell
                  key={s}
                  label={`${r.label} ${s}`}
                  value={d.value(key)}
                  onChange={(v) => d.setField(key, v)}
                  onFocus={() => setActive({ row: r, side: s })}
                  active={activeKey === key}
                  readOnly={readOnly}
                />
              );
            })}
          </View>
        ),
      )}
      {!readOnly ? (
        <>
          <Text style={chipStyles.chipLabel}>
            {active
              ? `${active.row.label}${active.side ? ` · ${active.side}` : ''}: tap an option`
              : 'Tap a cell, then an option'}
          </Text>
          <Chips>
            {options.map((o) => (
              <Chip
                key={o}
                label={o}
                selected={!!activeKey && d.value(activeKey) === o}
                onPress={() => activeKey && d.setField(activeKey, o)}
              />
            ))}
          </Chips>
        </>
      ) : null}
      <FieldBox
        label="Examination notes"
        value={d.value(EYE_FIELD.examNotes)}
        source={d.state.fields[EYE_FIELD.examNotes]?.source}
        onChange={(v) => d.setField(EYE_FIELD.examNotes, v)}
        placeholder="e.g. OD disc cupping CDR 0.6, no RAPD. OS nuclear cataract NS2."
        editable={!readOnly}
      />
    </Card>
  );
}

export function DilatationCard({ d, readOnly }: Props) {
  const value = d.value(EYE_FIELD.dilatation);
  return (
    <Card id="dilatation" title="Dilatation">
      <SingleChoice d={d} field={EYE_FIELD.dilatation} options={DILATATION} readOnly={readOnly} />
      {value && value !== 'Not required' ? (
        <FieldBox
          label="Drug used"
          value={d.value(EYE_FIELD.dilatationDrug)}
          source={d.state.fields[EYE_FIELD.dilatationDrug]?.source}
          onChange={(v) => d.setField(EYE_FIELD.dilatationDrug, v)}
          placeholder="e.g. Tropicamide + phenylephrine × 3"
          multiline={false}
          editable={!readOnly}
        />
      ) : null}
    </Card>
  );
}

export function PhotosCard() {
  return (
    <Card id="photos" title="Photos">
      <Text style={styles.note}>
        Fundus and slit-lamp photos, or a photo of a paper sketch, arrive with DIG-94 (photo attachments).
      </Text>
    </Card>
  );
}

export function SurgeryCard({ d, readOnly }: Props) {
  return (
    <Card id="surgery" title="Surgery plan">
      <Text style={chipStyles.chipLabel}>Eye</Text>
      <SingleChoice d={d} field={EYE_FIELD.surgeryEye} options={EYE_SIDES} readOnly={readOnly} />
      <FieldBox
        label="IOL"
        value={d.value(EYE_FIELD.surgeryIol)}
        source={d.state.fields[EYE_FIELD.surgeryIol]?.source}
        onChange={(v) => d.setField(EYE_FIELD.surgeryIol, v)}
        placeholder="e.g. Monofocal, power TBD"
        multiline={false}
        editable={!readOnly}
      />
    </Card>
  );
}

/** "OD / OS / OU" chips above the complaint box: each tap starts a complaint line for that eye. */
export function EyeTagChips({
  onTag,
  readOnly,
  complaint,
}: {
  onTag: (eye: (typeof EYE_SIDES)[number]) => void;
  readOnly: boolean;
  /** DIG-101: the complaint text, so an eye that already has a line shows as selected. */
  complaint: string;
}) {
  const tagged = eyesWithLines(complaint);
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={chipStyles.chipLabel}>Eye · tap to start a line for that eye</Text>
      <Chips>
        {EYE_SIDES.map((e) => (
          <Chip key={e} label={e} selected={tagged.has(e)} disabled={readOnly} onPress={() => onTag(e)} />
        ))}
      </Chips>
    </View>
  );
}

/** A chip row that stores one choice (or several, comma-separated) in a field. */
function ChoiceChips({
  d,
  field,
  options,
  readOnly,
  label,
  multi = false,
}: Props & { field: string; options: readonly string[]; label: string; multi?: boolean }) {
  const value = d.value(field);
  const chosen = value
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={chipStyles.chipLabel}>{label}</Text>
      <Chips>
        {options.map((o) => {
          const on = chosen.includes(o);
          return (
            <Chip
              key={o}
              label={o}
              selected={on}
              disabled={readOnly}
              onPress={() =>
                d.setField(
                  field,
                  multi ? (on ? chosen.filter((x) => x !== o) : [...chosen, o]).join(', ') : on ? '' : o,
                )
              }
            />
          );
        })}
      </Chips>
    </View>
  );
}

/**
 * DIG-105: glasses (spectacle) prescription. Per eye: distance SPH / CYL / AXIS / VA, ADD and near
 * VA; PD, lens type, use, coatings and validity. "Fill from refraction" copies what the vision
 * card holds into empty cells. Checks only warn.
 */
export function GlassesCard({ d, readOnly }: Props) {
  const fields = d.state.fields;
  const prefill = glassesPrefill(fields);
  const warnings = glassesWarnings(fields);
  return (
    <Card id="glasses" title="Glasses prescription">
      {!readOnly && Object.keys(prefill).length ? (
        <Pressable
          style={styles.normal}
          onPress={() => {
            for (const [k, v] of Object.entries(prefill)) d.setField(k, v);
          }}
          accessibilityRole="button"
        >
          <Text style={styles.normalText}>Fill from refraction ({Object.keys(prefill).length} values)</Text>
        </Pressable>
      ) : null}
      <TableHeader />
      {GLASSES_ROWS.map((r) => (
        <View key={r.key} style={styles.row}>
          <Text style={styles.rowLabel}>{r.label}</Text>
          {SIDES.map((s) => (
            <Cell
              key={s}
              label={`${r.label} ${s}`}
              value={d.value(glassesKey(s, r.key))}
              onChange={(v) => d.setField(glassesKey(s, r.key), v)}
              placeholder={r.placeholder}
              readOnly={readOnly}
              keyboardType={/va$/.test(r.key) ? 'default' : 'numbers-and-punctuation'}
              warn={warnings.some((w) => w.startsWith(s) && w.includes(r.label.split(' ').pop()!))}
            />
          ))}
        </View>
      ))}
      <View style={styles.row}>
        <Text style={styles.rowLabel}>PD (mm)</Text>
        <Cell
          label="PD in millimetres"
          value={d.value(GLASSES_FIELD.pd)}
          onChange={(v) => d.setField(GLASSES_FIELD.pd, v)}
          placeholder="62"
          readOnly={readOnly}
          keyboardType="number-pad"
        />
        <View style={{ flex: 1 }} />
      </View>
      <ChoiceChips
        d={d}
        readOnly={readOnly}
        field={GLASSES_FIELD.lensType}
        options={LENS_TYPES}
        label="Lens"
      />
      <ChoiceChips d={d} readOnly={readOnly} field={GLASSES_FIELD.use} options={GLASSES_USES} label="Use" />
      <ChoiceChips
        d={d}
        readOnly={readOnly}
        field={GLASSES_FIELD.coatings}
        options={COATINGS}
        label="Coatings (optional)"
        multi
      />
      <ChoiceChips
        d={d}
        readOnly={readOnly}
        field={GLASSES_FIELD.validFor}
        options={VALID_FOR}
        label="Valid for"
      />
      <TextInput
        style={[styles.cell, { textAlign: 'left' }]}
        value={d.value(GLASSES_FIELD.remarks)}
        onChangeText={(v) => d.setField(GLASSES_FIELD.remarks, v)}
        placeholder="Remarks for the optician (optional)"
        placeholderTextColor={colors.onSurfaceVariant}
        editable={!readOnly}
        accessibilityLabel="Remarks for the optician"
      />
      {warnings.map((w) => (
        <Text key={w} style={styles.warning}>
          ⚠ {w} You can still print it.
        </Text>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rowLabel: { ...type.label, color: colors.onSurfaceVariant, width: 92 },
  colHead: { ...type.labelLarge, color: colors.onSurface, flex: 1, textAlign: 'center' },
  cell: {
    ...type.body,
    flex: 1,
    minHeight: MIN_TAP,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    color: colors.onSurface,
  },
  cellActive: { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.primaryContainer },
  warning: { ...type.caption, color: colors.warning },
  note: { ...type.body, color: colors.onSurfaceVariant },
  normals: { flexDirection: 'row', gap: spacing.sm },
  normal: {
    flex: 1,
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  normalText: { ...type.labelLarge, color: colors.primary },
});
