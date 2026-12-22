import { Text } from 'react-native';
import Card from '../patient/Card';
import PickChips from '../pick-lists/PickChips';
import { togglePhrase } from './PhraseChips';
import Chip, { Chips, chipStyles } from './Chip';
import type { DraftStore } from './draft-store';
import FieldBox from './FieldBox';
import {
  ALARM_FEATURES,
  FIELD,
  FINDING_CHIPS,
  GASTRO_FIELD,
  hasPhrase,
  NO_ALARM_FEATURES,
  parseList,
  PLAN_TYPES,
  SYSTEMS_NAD_CHIP,
  TENDERNESS_CHIPS,
  toggleListItem,
} from '@swasthyaiq/shared';

interface Props {
  d: DraftStore;
  readOnly: boolean;
}

/**
 * Systemic examination for gastro (DIG-51, DIG-135): CVS, RS and CNS, then P/A with its tap-to-add
 * chips (they write into the free-text box, editable afterwards) and alarm features, then Other.
 */
export function GastroExamCard({ d, readOnly }: Props) {
  const pa = d.value(GASTRO_FIELD.perAbdomen);
  const alarms = parseList(d.value(GASTRO_FIELD.alarmFeatures));
  const emptySystems = [FIELD.cvs, FIELD.rs, FIELD.cns].filter((k) => !d.value(k).trim());
  const box = (key: string, label: string, placeholder = 'NAD') => (
    <FieldBox
      label={label}
      value={d.value(key)}
      source={d.state.fields[key]?.source}
      onChange={(v) => d.setField(key, v)}
      placeholder={placeholder}
      editable={!readOnly}
    />
  );
  // DIG-86: tapping a selected chip takes its phrase back out.
  const add = (phrase: string) => d.setField(GASTRO_FIELD.perAbdomen, togglePhrase(pa, phrase));

  return (
    <Card id="pa" title="Systemic examination">
      {/* Visits recorded before DIG-135 kept CVS, RS and CNS in one box. */}
      {d.value(GASTRO_FIELD.otherSystems)
        ? box(GASTRO_FIELD.otherSystems, 'Other systems (earlier entry)')
        : null}
      {!readOnly && emptySystems.length > 0 ? (
        <Chips>
          <Chip
            label={SYSTEMS_NAD_CHIP}
            selected={false}
            onPress={() => emptySystems.forEach((k) => d.setField(k, 'NAD'))}
          />
        </Chips>
      ) : null}
      {box(FIELD.cvs, 'CVS')}
      {box(FIELD.rs, 'RS')}
      {box(FIELD.cns, 'CNS')}
      <PickChips
        list="pa_tenderness"
        defaults={TENDERNESS_CHIPS}
        label="P/A tenderness"
        readOnly={readOnly}
        selected={(o) => hasPhrase(pa, o.phrase)}
        onPick={(o) => add(o.phrase)}
      />
      <PickChips
        list="pa_findings"
        defaults={FINDING_CHIPS}
        label="P/A findings"
        readOnly={readOnly}
        selected={(o) => hasPhrase(pa, o.phrase)}
        onPick={(o) => add(o.phrase)}
      />
      {box(
        GASTRO_FIELD.perAbdomen,
        'P/A',
        'e.g. Soft, mild epigastric tenderness, no organomegaly, bowel sounds normal',
      )}
      <Text style={chipStyles.chipLabel}>Alarm features</Text>
      <Chips>
        {[...ALARM_FEATURES, NO_ALARM_FEATURES].map((a) => (
          <Chip
            key={a}
            label={a}
            selected={alarms.includes(a)}
            disabled={readOnly}
            onPress={() =>
              d.setField(
                GASTRO_FIELD.alarmFeatures,
                toggleListItem(d.value(GASTRO_FIELD.alarmFeatures), a, NO_ALARM_FEATURES),
              )
            }
          />
        ))}
      </Chips>
      {box(FIELD.systemicOther, 'Other')}
    </Card>
  );
}

/** Plan type chips: medical, surgery, or referral for OGD / colonoscopy (no endoscopy at the clinic). */
export function GastroPlanChips({ d, readOnly }: Props) {
  const types = parseList(d.value(GASTRO_FIELD.planType));
  return (
    <>
      <Text style={chipStyles.chipLabel}>Plan</Text>
      <Chips>
        {PLAN_TYPES.map((t) => (
          <Chip
            key={t}
            label={t}
            selected={types.includes(t)}
            disabled={readOnly}
            onPress={() =>
              d.setField(GASTRO_FIELD.planType, toggleListItem(d.value(GASTRO_FIELD.planType), t))
            }
          />
        ))}
      </Chips>
    </>
  );
}
