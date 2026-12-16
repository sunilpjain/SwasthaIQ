import { Text } from 'react-native';
import {
  PAIN_CHARACTERS,
  PAIN_FIELD,
  PAIN_SCORES,
  PAIN_SIDES,
  PAIN_SITES,
  PAIN_WORSE_WITH,
  painScoreWarning,
  parseList,
  toggleListItem,
} from '@swasthyaiq/shared';
import Card from '../patient/Card';
import Chip, { Chips, chipStyles } from './Chip';
import type { DraftStore } from './draft-store';
import FieldBox, { SourceBadge } from './FieldBox';

interface Props {
  d: DraftStore;
  readOnly: boolean;
}

/**
 * DIG-123: pain at this visit, for Orthopaedics, Pain Clinic and General Medicine. One tap per
 * score (tap again to clear); side, site, kind and "worse with" are optional chips. The site box
 * stays editable for anything the chips don't have.
 */
export default function PainCard({ d, readOnly }: Props) {
  const score = d.value(PAIN_FIELD.score);
  const side = d.value(PAIN_FIELD.side);
  const site = d.value(PAIN_FIELD.site);
  const warning = painScoreWarning(score);
  const source = d.state.fields[PAIN_FIELD.score]?.source;

  const listChips = (key: string, label: string, options: readonly string[]) => {
    const picked = parseList(d.value(key));
    return (
      <>
        <Text style={chipStyles.chipLabel}>{label}</Text>
        <Chips>
          {options.map((o) => (
            <Chip
              key={o}
              label={o}
              selected={picked.includes(o)}
              disabled={readOnly}
              onPress={() => d.setField(key, toggleListItem(d.value(key), o))}
            />
          ))}
        </Chips>
      </>
    );
  };

  return (
    <Card id="pain" title="Pain">
      <Text style={chipStyles.chipLabel}>Pain score (0 = none, 10 = worst)</Text>
      <Chips>
        {PAIN_SCORES.map((s) => (
          <Chip
            key={s}
            label={s}
            selected={score === s}
            disabled={readOnly}
            onPress={() => d.setField(PAIN_FIELD.score, score === s ? '' : s)}
          />
        ))}
      </Chips>
      {source && source !== 'typed' ? <SourceBadge source={source} /> : null}
      {warning ? <Text style={chipStyles.chipLabel}>{warning}</Text> : null}

      <Text style={chipStyles.chipLabel}>Side</Text>
      <Chips>
        {PAIN_SIDES.map((s) => (
          <Chip
            key={s}
            label={s}
            selected={side === s}
            disabled={readOnly}
            onPress={() => d.setField(PAIN_FIELD.side, side === s ? '' : s)}
          />
        ))}
      </Chips>

      {listChips(PAIN_FIELD.site, 'Site', PAIN_SITES)}
      <FieldBox
        label="Site"
        value={site}
        source={d.state.fields[PAIN_FIELD.site]?.source}
        onChange={(v) => d.setField(PAIN_FIELD.site, v)}
        placeholder="e.g. Knee, Lower back radiating to left leg"
        multiline={false}
        editable={!readOnly}
      />
      {listChips(PAIN_FIELD.character, 'Kind of pain', PAIN_CHARACTERS)}
      {listChips(PAIN_FIELD.worseWith, 'Worse with', PAIN_WORSE_WITH)}
    </Card>
  );
}
