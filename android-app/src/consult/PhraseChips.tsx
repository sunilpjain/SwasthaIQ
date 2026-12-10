import { appendPhrase, asOptions, hasPhrase, type PickListId } from '@swasthyaiq/shared';
import PickChips from '../pick-lists/PickChips';
import type { DraftStore } from './draft-store';

/**
 * A row of tap-to-add chips above a free-text field (DIG-99): each tap adds the phrase to the
 * field's text; chips whose phrase is already in the text show as selected. `onPick` runs after.
 */
export default function PhraseChips({
  d,
  field,
  list,
  options,
  readOnly,
  label = 'Tap to add',
  join = appendPhrase,
  onPick,
}: {
  d: DraftStore;
  field: string;
  /** DIG-107: the doctor's own version of this list. */
  list: PickListId;
  /** The built-in options. */
  options: readonly string[];
  readOnly: boolean;
  label?: string;
  join?: (text: string, phrase: string) => string;
  onPick?: (phrase: string) => void;
}) {
  const text = d.value(field);
  return (
    <PickChips
      list={list}
      defaults={asOptions(options)}
      label={label}
      readOnly={readOnly}
      hideWhenReadOnly
      selected={(o) => hasPhrase(text, o.phrase)}
      onPick={(o) => {
        d.setField(field, join(d.value(field), o.phrase));
        onPick?.(o.phrase);
      }}
    />
  );
}
