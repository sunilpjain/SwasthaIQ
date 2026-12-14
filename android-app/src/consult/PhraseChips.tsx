import { appendPhrase, asOptions, hasPhrase, removePhrase, type PickListId } from '@swasthyaiq/shared';
import PickChips from '../pick-lists/PickChips';
import type { DraftStore } from './draft-store';

/**
 * A row of tap-to-add chips above a free-text field (DIG-99): a tap adds the phrase to the
 * field's text, and tapping a selected chip takes it back out (DIG-86), so a mistaken or double
 * tap never leaves the phrase twice. `onPick` runs only when a phrase is added.
 */
export default function PhraseChips({
  d,
  field,
  list,
  options,
  readOnly,
  label = 'Tap to add',
  isOn = hasPhrase,
  toggle = togglePhrase,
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
  /** Whether the phrase counts as already added (shown selected). */
  isOn?: (text: string, phrase: string) => boolean;
  /** What a tap does to the text. */
  toggle?: (text: string, phrase: string) => string;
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
      selected={(o) => isOn(text, o.phrase)}
      onPick={(o) => {
        const before = d.value(field);
        const wasOn = isOn(before, o.phrase);
        d.setField(field, toggle(before, o.phrase));
        if (!wasOn) onPick?.(o.phrase);
      }}
    />
  );
}

/** Adds the phrase, or takes it back out when it is already there (DIG-86). */
export function togglePhrase(text: string, phrase: string): string {
  return hasPhrase(text, phrase) ? removePhrase(text, phrase) : appendPhrase(text, phrase);
}
