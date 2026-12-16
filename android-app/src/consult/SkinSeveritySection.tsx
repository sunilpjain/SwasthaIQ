import { Fragment } from 'react';
import { StyleSheet, Text } from 'react-native';
import {
  DLQI_ANSWERS,
  DLQI_QUESTIONS,
  dlqiResult,
  PASI_AREA,
  PASI_PARTS,
  PASI_REGIONS,
  PASI_SEVERITY,
  pasiKey,
  pasiResult,
  pasiText,
} from '@swasthyaiq/shared';
import Card from '../patient/Card';
import { colors, spacing, type } from '../theme/tokens';
import Chip, { Chips, chipStyles } from './Chip';
import type { DraftStore } from './draft-store';

interface Props {
  d: DraftStore;
  readOnly: boolean;
}

/**
 * DIG-134: PASI and DLQI for dermatology, one tap per answer (tap again to clear). Totals and bands
 * come from fixed code (shared/src/note/skin-severity.ts). Either score can be left out; a partly
 * filled one shows "incomplete". DLQI shows topic labels only: the doctor asks the official
 * questions (copyright note in skin-severity.ts).
 */
export default function SkinSeverityCard({ d, readOnly }: Props) {
  const pasi = pasiResult(d.state.fields);
  const dlqi = dlqiResult(d.state.fields);

  const row = (key: string, label: string, options: readonly string[]) => {
    const value = d.value(key);
    return (
      <Fragment key={key}>
        <Text style={chipStyles.chipLabel}>{label}</Text>
        <Chips>
          {options.map((o, i) => (
            <Chip
              key={o}
              label={`${i} ${o}`}
              selected={value === String(i)}
              disabled={readOnly}
              onPress={() => d.setField(key, value === String(i) ? '' : String(i))}
            />
          ))}
        </Chips>
      </Fragment>
    );
  };

  const pasiHead = !pasi
    ? 'PASI not scored'
    : pasi.total === null
      ? `PASI incomplete (${pasi.partial} region${pasi.partial === 1 ? '' : 's'} part-scored)`
      : `PASI ${pasiText(pasi.total)} / 72`;
  const dlqiHead = !dlqi
    ? 'DLQI not scored'
    : dlqi.total === null
      ? `DLQI incomplete (${dlqi.answered} of 10)`
      : `DLQI ${dlqi.total}/30 (${dlqi.band})`;

  return (
    <Card id="severity" title="Severity (PASI, DLQI)">
      <Text style={[styles.total, pasi?.total === null ? styles.amber : null]}>{pasiHead}</Text>
      <Text style={chipStyles.chipLabel}>
        Score only the affected regions; a blank region counts as clear.
      </Text>
      {PASI_REGIONS.map((r) => (
        <Fragment key={r.id}>
          <Text style={styles.region}>{r.label}</Text>
          {PASI_PARTS.map((p) => row(pasiKey(r.id, p.id), p.label, p.id === 'a' ? PASI_AREA : PASI_SEVERITY))}
        </Fragment>
      ))}
      <Text style={[styles.total, styles.gap, dlqi?.total === null ? styles.amber : null]}>{dlqiHead}</Text>
      <Text style={chipStyles.chipLabel}>Over the last week (ask the DLQI questions as printed)</Text>
      {DLQI_QUESTIONS.map((q, i) => row(q.key, `${i + 1}. ${q.short}`, DLQI_ANSWERS))}
    </Card>
  );
}

const styles = StyleSheet.create({
  total: { ...type.title, color: colors.onSurface, marginBottom: spacing.sm },
  gap: { marginTop: spacing.md },
  region: { ...type.title, color: colors.onSurface, marginTop: spacing.sm },
  amber: { color: colors.warning },
});
