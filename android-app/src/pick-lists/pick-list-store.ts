import type { PickListCustom, PickListId, PickListUpdate } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';

export interface PickListApi {
  pickLists(): Promise<PickListCustom[]>;
  savePickList(list: PickListId, u: PickListUpdate): Promise<PickListCustom>;
}

export interface PickListSnapshot {
  lists: PickListCustom[];
  /** Lists changed on this phone and not yet saved on the server. */
  pending: PickListId[];
}

export interface PickListStorage {
  load(): Promise<PickListSnapshot | null>;
  save(s: PickListSnapshot): Promise<void>;
  clear(): void;
}

/**
 * DIG-107: the doctor's own tap-to-add lists on this phone. Kept between app starts so they work
 * offline; a change is saved on the phone first and sent when there is a connection. The server
 * keeps the newest change, and the phone takes what the server answers.
 */
export class PickListStore {
  private lists = new Map<PickListId, PickListCustom>();
  private pending = new Set<PickListId>();
  private listeners = new Set<() => void>();
  private started: Promise<void> | null = null;
  private syncing: Promise<void> | null = null;
  private version = 0;

  constructor(
    private readonly api: PickListApi,
    private readonly storage: PickListStorage,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Changes each time a list changes (for useSyncExternalStore). */
  get snapshotVersion(): number {
    return this.version;
  }

  get(list: PickListId): PickListCustom | null {
    return this.lists.get(list) ?? null;
  }

  isPending(list: PickListId): boolean {
    return this.pending.has(list);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Loads the phone's copy once, then syncs with the server. */
  start(): Promise<void> {
    this.started ??= (async () => {
      const saved = await this.storage.load().catch(() => null);
      if (saved) {
        for (const c of saved.lists) this.lists.set(c.list, c);
        for (const p of saved.pending) this.pending.add(p);
        this.changed();
      }
      await this.sync();
    })();
    return this.started;
  }

  /** The doctor's change to one list; saved on the phone now and on the server when it can. */
  async set(list: PickListId, change: Omit<PickListUpdate, 'updatedAt'>): Promise<void> {
    this.lists.set(list, { list, ...change, updatedAt: this.now().toISOString() });
    this.pending.add(list);
    this.changed();
    await this.persist();
    await this.sync();
  }

  /** Sends what is pending, then reads the server's lists. Offline: keeps everything as is. */
  sync(): Promise<void> {
    this.syncing ??= this.doSync().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  /** Sign-out: these are one doctor's lists. */
  clear(): void {
    this.lists.clear();
    this.pending.clear();
    this.started = null;
    this.storage.clear();
    this.changed();
  }

  private async doSync(): Promise<void> {
    try {
      for (const list of [...this.pending]) {
        const c = this.lists.get(list);
        if (!c) {
          this.pending.delete(list);
          continue;
        }
        let stored: PickListCustom | null = null;
        try {
          stored = await this.api.savePickList(list, {
            hidden: c.hidden,
            added: c.added,
            order: c.order,
            updatedAt: c.updatedAt,
          });
        } catch (e) {
          // Only a change the server refuses as invalid is dropped (so it can't block the
          // others); anything else (offline, server not updated yet, busy) waits for the next sync.
          if (!(e instanceof ApiError && e.status === 400)) throw e;
          this.lists.delete(list);
          this.pending.delete(list);
          continue;
        }
        // Another change on this phone while this one was in flight stays pending.
        if (this.lists.get(list)?.updatedAt === c.updatedAt) {
          this.lists.set(list, stored);
          this.pending.delete(list);
        }
      }
      const server = await this.api.pickLists();
      const fromServer = new Set(server.map((c) => c.list));
      for (const c of server) if (!this.pending.has(c.list)) this.lists.set(c.list, c);
      for (const list of [...this.lists.keys()])
        if (!fromServer.has(list) && !this.pending.has(list)) this.lists.delete(list);
    } catch {
      // Offline, or the server can't take it yet: everything stays as it is on the phone.
    }
    this.changed();
    await this.persist();
  }

  private async persist(): Promise<void> {
    await this.storage
      .save({ lists: [...this.lists.values()], pending: [...this.pending] })
      .catch(() => undefined);
  }

  private changed(): void {
    this.version += 1;
    for (const l of this.listeners) l();
  }
}
