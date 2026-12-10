import type { PickListCustom, PickListId, PickListUpdate } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { PickListStore, type PickListSnapshot, type PickListStorage } from './pick-list-store';

class FakeApi {
  online = true;
  /** A server without the DIG-107 routes yet answers 404. */
  missing = false;
  refuse = false;
  server = new Map<PickListId, PickListCustom>();
  saves = 0;
  async pickLists() {
    if (!this.online) throw new ApiError(0, 'network', 'offline');
    if (this.missing) throw new ApiError(404, 'not_found', 'Cannot GET');
    return [...this.server.values()];
  }
  async savePickList(list: PickListId, u: PickListUpdate) {
    if (!this.online) throw new ApiError(0, 'network', 'offline');
    if (this.missing) throw new ApiError(404, 'not_found', 'Cannot PUT');
    if (this.refuse) throw new ApiError(400, 'invalid_body', 'bad');
    this.saves += 1;
    const cur = this.server.get(list);
    if (!cur || cur.updatedAt <= u.updatedAt) this.server.set(list, { list, ...u });
    return this.server.get(list)!;
  }
}

class MemoryStorage implements PickListStorage {
  snap: PickListSnapshot | null = null;
  async load() {
    return this.snap;
  }
  async save(s: PickListSnapshot) {
    this.snap = JSON.parse(JSON.stringify(s)) as PickListSnapshot;
  }
  clear() {
    this.snap = null;
  }
}

const change = { hidden: ['Nausea'], added: ['Bloating'], order: [] };
let clock = 0;
const now = () => new Date(Date.UTC(2026, 11, 10, 9, clock++));

describe('own tap-to-add lists on the phone (DIG-107)', () => {
  it('saves a change on the server and keeps it on the phone', async () => {
    const api = new FakeApi();
    const storage = new MemoryStorage();
    const s = new PickListStore(api, storage, now);
    await s.start();
    await s.set('complaints', change);
    expect(s.get('complaints')).toMatchObject({ added: ['Bloating'] });
    expect(s.isPending('complaints')).toBe(false);
    expect(api.server.get('complaints')).toMatchObject({ hidden: ['Nausea'] });
    expect(storage.snap?.pending).toEqual([]);
  });

  it('keeps an offline change pending and sends it when back online', async () => {
    const api = new FakeApi();
    api.online = false;
    const storage = new MemoryStorage();
    const s = new PickListStore(api, storage, now);
    await s.start();
    await s.set('duration', { hidden: [], added: ['10 days'], order: [] });
    expect(s.isPending('duration')).toBe(true);
    expect(storage.snap?.pending).toEqual(['duration']);

    // The app restarts offline: the change is still there.
    const again = new PickListStore(api, storage, now);
    await again.start();
    expect(again.get('duration')).toMatchObject({ added: ['10 days'] });
    api.online = true;
    await again.sync();
    expect(again.isPending('duration')).toBe(false);
    expect(api.server.get('duration')).toMatchObject({ added: ['10 days'] });
  });

  it('takes the server’s newer list from another phone, and drops what was restored elsewhere', async () => {
    const api = new FakeApi();
    const s = new PickListStore(api, new MemoryStorage(), now);
    await s.start();
    await s.set('rx_timing', { hidden: [], added: ['at bedtime'], order: [] });
    api.server.set('rx_timing', {
      list: 'rx_timing',
      hidden: [],
      added: ['with milk'],
      order: [],
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
    await s.sync();
    expect(s.get('rx_timing')).toMatchObject({ added: ['with milk'] });
    api.server.clear();
    await s.sync();
    expect(s.get('rx_timing')).toBeNull();
  });

  it('clears everything on sign-out', async () => {
    const storage = new MemoryStorage();
    const s = new PickListStore(new FakeApi(), storage, now);
    await s.start();
    await s.set('allergies', { hidden: [], added: ['Latex'], order: [] });
    s.clear();
    expect(s.get('allergies')).toBeNull();
    expect(storage.snap).toBeNull();
  });

  it('keeps changes while the server does not have the lists yet (404), then sends them', async () => {
    const api = new FakeApi();
    api.missing = true;
    const s = new PickListStore(api, new MemoryStorage(), now);
    await s.start();
    await s.set('complaints', change);
    expect(s.isPending('complaints')).toBe(true);
    expect(s.get('complaints')).toMatchObject({ added: ['Bloating'] });
    api.missing = false;
    await s.sync();
    expect(s.isPending('complaints')).toBe(false);
    expect(api.server.get('complaints')).toMatchObject({ added: ['Bloating'] });
  });

  it('drops only a change the server refuses as invalid', async () => {
    const api = new FakeApi();
    const s = new PickListStore(api, new MemoryStorage(), now);
    await s.start();
    api.refuse = true;
    await s.set('duration', { hidden: [], added: ['x'], order: [] });
    expect(s.isPending('duration')).toBe(false);
    expect(s.get('duration')).toBeNull();
  });
});
