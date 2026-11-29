import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, MIN_TAP, spacing, type } from '../theme/tokens';

/**
 * Folding cards on long pages (DIG-103). A page wraps its cards in <Accordion screen=…>; a Card
 * with an id then opens and closes, and when closed shows its one-line summary with a ✓ (filled)
 * or a warning dot (needs attention). Which cards are open is kept per screen while the app runs.
 */

export interface CardInfo {
  id: string;
  /** What a closed card shows; null = "Not filled". */
  summary: string | null;
  attention: boolean;
  /** false for cards that can't be filled yet (no ✓, never "first empty"). */
  filled?: false;
}

interface AccordionValue {
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  setAll: (open: boolean) => void;
  info: (id: string) => CardInfo | undefined;
}

const AccordionContext = createContext<AccordionValue | null>(null);

/** Open cards per screen, for as long as the app runs. */
const remembered = new Map<string, Set<string>>();

export function useAccordion(): AccordionValue | null {
  return useContext(AccordionContext);
}

export function Accordion({
  screen,
  cards,
  initialOpen,
  children,
}: {
  /** e.g. "consult-history"; the open cards are remembered under it. */
  screen: string;
  cards: CardInfo[];
  /** Used the first time this screen is shown. */
  initialOpen: string[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState<Set<string>>(() => remembered.get(screen) ?? new Set(initialOpen));
  const save = useCallback(
    (next: Set<string>) => {
      remembered.set(screen, next);
      setOpen(next);
    },
    [screen],
  );
  const value = useMemo<AccordionValue>(
    () => ({
      isOpen: (id) => open.has(id),
      toggle: (id) => {
        const next = new Set(open);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        save(next);
      },
      setAll: (all) => save(all ? new Set(cards.map((c) => c.id)) : new Set()),
      info: (id) => cards.find((c) => c.id === id),
    }),
    [open, cards, save],
  );
  return <AccordionContext.Provider value={value}>{children}</AccordionContext.Provider>;
}

/** "Open all · Close all" above the cards. */
export function AccordionBar() {
  const a = useAccordion();
  if (!a) return null;
  return (
    <View style={styles.bar}>
      <Pressable style={styles.barButton} onPress={() => a.setAll(true)} accessibilityRole="button">
        <Text style={styles.barText}>Open all</Text>
      </Pressable>
      <Pressable style={styles.barButton} onPress={() => a.setAll(false)} accessibilityRole="button">
        <Text style={styles.barText}>Close all</Text>
      </Pressable>
    </View>
  );
}

/** Screen-reader label: "Vitals, filled, collapsed". */
export function cardLabel(title: string, info: CardInfo | undefined, open: boolean): string {
  const state = info?.attention
    ? 'needs attention'
    : info?.summary && info.filled !== false
      ? 'filled'
      : 'not filled';
  return `${title}, ${state}, ${open ? 'expanded' : 'collapsed'}`;
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  barButton: { minHeight: MIN_TAP, justifyContent: 'center', paddingHorizontal: spacing.sm },
  barText: { ...type.labelLarge, color: colors.primary },
});
