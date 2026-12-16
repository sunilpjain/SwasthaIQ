import { Fragment } from 'react';
import { StyleSheet, Text } from 'react-native';
import {
  IPSS_FIELD,
  IPSS_HOW_OFTEN,
  IPSS_NOCTURIA,
  IPSS_QOL,
  IPSS_QUESTIONS,
  ipssLine,
  ipssResult,
} from '@swasthyaiq/shared';
import Card from '../patient/Card';
import { colors, spacing, type } from '../theme/tokens';
import Chip, { Chips, chipStyles } from './Chip';
import type { DraftStore } from './draft-store';
import { SourceBadge } from './FieldBox';

interface Props {
  d: DraftStore;
  readOnly: boolean;
}

/**
 * DIG-130: the IPSS for urology. Seven questions 0–5 and quality of life 0–6, one tap each (tap
 * again to clear). The total and band are worked out by fixed code (shared/src/note/ipss.ts); a
 * partly filled score shows "incomplete". A dictated total shows until the questions are answered.
 */
export default function IpssCard({ d, readOnly }: Props) {
  const result = ipssResult(d.state.fields);
  const line = ipssLine(d.state.fields);
  const saidTotal = d.value(IPSS_FIELD.total);
  const totalSource = d.state.fields[IPSS_FIELD.total]?.source;

  const row = (key: string, label: string, options: readonly string[]) => {
    const value = d.value(key);
    const source = d.state.fields[key]?.source;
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
        {source && source !== 'typed' ? <SourceBadge source={source} /> : null}
      </Fragment>
    );
  };

  return (
    <Card id="ipss" title="IPSS">
      <Text style={[styles.total, result?.severity === 'severe' ? styles.amber : null]}>
        {line ?? 'Not scored yet'}
      </Text>
      {saidTotal && result?.fromTotal ? (
        <>
          <Text style={chipStyles.chipLabel}>Total said in dictation: {saidTotal}</Text>
          {totalSource && totalSource !== 'typed' ? <SourceBadge source={totalSource} /> : null}
        </>
      ) : null}
      <Text style={chipStyles.chipLabel}>Over the last month, how often…</Text>
      {IPSS_QUESTIONS.map((q, i) =>
        row(q.key, `${i + 1}. ${q.text}`, i === 6 ? IPSS_NOCTURIA : IPSS_HOW_OFTEN),
      )}
      {row(
        IPSS_FIELD.qol,
        'Quality of life: if you had to live with this for the rest of your life',
        IPSS_QOL,
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  total: { ...type.title, color: colors.onSurface, marginBottom: spacing.sm },
  amber: { color: colors.warning },
});
