import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { effectivePickList, type PickListId, type PickOption } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import { PickListStore, type PickListSnapshot } from './pick-list-store';

/** DIG-107: the doctor's own lists, kept in the app's document folder (no patient data). */
const file = () => new File(Paths.document, 'pick-lists.json');

// The api is read on each call, not when this file loads: SessionProvider imports this file to
// clear the lists on sign-out.
export const pickListStore = new PickListStore(
  { pickLists: () => api.pickLists(), savePickList: (l, u) => api.savePickList(l, u) },
  {
    async load() {
      const f = file();
      if (!f.exists) return null;
      return JSON.parse(await f.text()) as PickListSnapshot;
    },
    async save(s) {
      const f = file();
      if (!f.exists) f.create();
      await f.write(JSON.stringify(s));
    },
    clear() {
      const f = file();
      if (f.exists) f.delete();
    },
  },
);

AppState.addEventListener('change', (s) => {
  if (s === 'active') void pickListStore.sync();
});

/** The options to show for a list: the built-ins with this doctor's changes. */
export function usePickList(list: PickListId, defaults: readonly PickOption[]): PickOption[] {
  useEffect(() => {
    void pickListStore.start();
  }, []);
  useSyncExternalStore(
    (cb) => pickListStore.subscribe(cb),
    () => pickListStore.snapshotVersion,
  );
  return effectivePickList(defaults, pickListStore.get(list));
}
