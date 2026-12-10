import {
  isActiveEvent,
  isEventOfType,
  isValidBabyEvent,
  validateBabyEvent,
  type BabyEvent,
  type BabyEventOf,
  type BabyEventType,
  type SyncStatus,
} from '../domain/babyEvent';
import {
  isValidActiveBreastTimer,
  type ActiveBreastTimer,
} from '../domain/feeding';
import {
  isActiveCareMilestone,
  isValidBabyCareMilestone,
  sortCareMilestones,
  validateBabyCareMilestone,
  type BabyCareMilestone,
} from '../domain/careSchedule';
import {
  isActiveInventoryItem,
  isValidBabyInventoryItem,
  sortInventoryItems,
  validateBabyInventoryItem,
  type BabyInventoryItem,
} from '../domain/inventory';
import {
  isActiveListItem,
  isValidBabyListItem,
  sortListItems,
  validateBabyListItem,
  type BabyListItem,
} from '../domain/lists';
import {
  isValidActiveSleepTimer,
  type ActiveSleepTimer,
} from '../domain/sleep';
import {
  normalizeNewLocalEvent,
  sortEventsNewestFirst,
  type EventStore,
} from './eventStore';

export const LOCAL_DB_NAME = 'baby-tracker-core-db';
export const LOCAL_DB_VERSION = 6;
export const EVENTS_STORE_NAME = 'events';
export const ACTIVE_TIMERS_STORE_NAME = 'active_timers';
export const LIST_ITEMS_STORE_NAME = 'list_items';
export const INVENTORY_ITEMS_STORE_NAME = 'inventory_items';
export const CARE_MILESTONES_STORE_NAME = 'care_milestones';

export const EVENT_INDEX_STARTED_AT = 'by_startedAt';
export const EVENT_INDEX_TYPE = 'by_type';
export const EVENT_INDEX_SYNC_STATUS = 'by_syncStatus';
export const EVENT_INDEX_UPDATED_AT = 'by_updatedAt';

export interface IndexedDbEventStoreOptions {
  readonly idbFactory?: IDBFactory;
  readonly dbName?: string;
}

function openEventsDatabase(
  idbFactory: IDBFactory,
  dbName: string,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = idbFactory.open(dbName, LOCAL_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(EVENTS_STORE_NAME)) {
        const store = db.createObjectStore(EVENTS_STORE_NAME, {
          keyPath: 'id',
        });
        store.createIndex(EVENT_INDEX_STARTED_AT, 'startedAt', {
          unique: false,
        });
        store.createIndex(EVENT_INDEX_TYPE, 'type', {
          unique: false,
        });
        store.createIndex(EVENT_INDEX_SYNC_STATUS, 'syncStatus', {
          unique: false,
        });
        store.createIndex(EVENT_INDEX_UPDATED_AT, 'updatedAt', {
          unique: false,
        });
      }
      if (!db.objectStoreNames.contains(ACTIVE_TIMERS_STORE_NAME)) {
        db.createObjectStore(ACTIVE_TIMERS_STORE_NAME, {
          keyPath: 'id',
        });
      }
      if (!db.objectStoreNames.contains(LIST_ITEMS_STORE_NAME)) {
        db.createObjectStore(LIST_ITEMS_STORE_NAME, {
          keyPath: 'id',
        });
      }
      if (!db.objectStoreNames.contains(INVENTORY_ITEMS_STORE_NAME)) {
        db.createObjectStore(INVENTORY_ITEMS_STORE_NAME, {
          keyPath: 'id',
        });
      }
      if (!db.objectStoreNames.contains(CARE_MILESTONES_STORE_NAME)) {
        db.createObjectStore(CARE_MILESTONES_STORE_NAME, {
          keyPath: 'id',
        });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };

    request.onerror = () => {
      reject(
        request.error ?? new Error(`Failed to open IndexedDB "${dbName}".`),
      );
    };

    request.onblocked = () => {
      reject(new Error(`IndexedDB "${dbName}" upgrade is blocked.`));
    };
  });
}

function filterValidEvents(rawRecords: readonly unknown[]): BabyEvent[] {
  const valid: BabyEvent[] = [];
  for (const item of rawRecords) {
    if (isValidBabyEvent(item)) {
      valid.push(item);
    }
  }
  return sortEventsNewestFirst(valid);
}

/**
 * Native browser IndexedDB EventStore with zero third-party dependencies.
 * Guarantees write durability by awaiting `transaction.oncomplete` and
 * validates every record on both write and read.
 */
export class IndexedDbEventStore implements EventStore {
  private readonly idbFactory: IDBFactory;
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  public constructor(options: IndexedDbEventStoreOptions = {}) {
    const factory = options.idbFactory ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error('Native IndexedDB is unavailable in this environment.');
    }
    this.idbFactory = factory;
    this.dbName = options.dbName ?? LOCAL_DB_NAME;
  }

  private getDb(): Promise<IDBDatabase> {
    if (this.dbPromise === null) {
      this.dbPromise = openEventsDatabase(this.idbFactory, this.dbName).catch(
        (err: unknown) => {
          this.dbPromise = null;
          throw err;
        },
      );
    }
    return this.dbPromise;
  }

  public async close(): Promise<void> {
    if (this.dbPromise !== null) {
      const db = await this.dbPromise;
      db.close();
      this.dbPromise = null;
    }
  }

  public async saveNewEvent<T extends BabyEvent>(event: T): Promise<T> {
    const normalized = normalizeNewLocalEvent(event);
    await this.writeRecord(normalized);
    return normalized;
  }

  public async putEvent<T extends BabyEvent>(event: T): Promise<T> {
    validateBabyEvent(event);
    await this.writeRecord(event);
    return event;
  }

  private async writeRecord(event: BabyEvent): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVENTS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(EVENTS_STORE_NAME);
      const request = store.put(event);

      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB put request failed.'));
      };
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB write transaction failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB write transaction aborted.'));
      };
    });
  }

  public async getEventById(id: string): Promise<BabyEvent | null> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVENTS_STORE_NAME, 'readonly');
      const store = tx.objectStore(EVENTS_STORE_NAME);
      const request = store.get(id);

      request.onsuccess = () => {
        const result: unknown = request.result;
        resolve(isValidBabyEvent(result) ? result : null);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB get request failed.'));
      };
    });
  }

  public async listAllEvents(): Promise<BabyEvent[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVENTS_STORE_NAME, 'readonly');
      const store = tx.objectStore(EVENTS_STORE_NAME);
      const request = store.getAll();

      request.onsuccess = () => {
        const rows = Array.isArray(request.result) ? request.result : [];
        resolve(filterValidEvents(rows));
      };
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB getAll request failed.'));
      };
    });
  }

  public async listActiveEvents(): Promise<BabyEvent[]> {
    const all = await this.listAllEvents();
    return all.filter(isActiveEvent);
  }

  public async listActiveEventsByType<T extends BabyEventType>(
    type: T,
  ): Promise<BabyEventOf<T>[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVENTS_STORE_NAME, 'readonly');
      const store = tx.objectStore(EVENTS_STORE_NAME);
      const index = store.index(EVENT_INDEX_TYPE);
      const request = index.getAll(type);

      request.onsuccess = () => {
        const rows = Array.isArray(request.result) ? request.result : [];
        const valid = filterValidEvents(rows).filter(
          (event): event is BabyEventOf<T> =>
            isActiveEvent(event) && isEventOfType(event, type),
        );
        resolve(valid);
      };
      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB type index query failed.'),
        );
      };
    });
  }

  public async listEventsBySyncStatus(
    status: SyncStatus,
  ): Promise<BabyEvent[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVENTS_STORE_NAME, 'readonly');
      const store = tx.objectStore(EVENTS_STORE_NAME);
      const index = store.index(EVENT_INDEX_SYNC_STATUS);
      const request = index.getAll(status);

      request.onsuccess = () => {
        const rows = Array.isArray(request.result) ? request.result : [];
        resolve(filterValidEvents(rows));
      };
      request.onerror = () => {
        reject(
          request.error ??
            new Error('IndexedDB syncStatus index query failed.'),
        );
      };
    });
  }

  public async clearAllEvents(): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EVENTS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(EVENTS_STORE_NAME);
      const request = store.clear();

      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB clear request failed.'));
      };
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB clear transaction failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB clear transaction aborted.'));
      };
    });
  }

  public async getActiveSleepTimer(): Promise<ActiveSleepTimer | null> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains(ACTIVE_TIMERS_STORE_NAME)) {
      return null;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ACTIVE_TIMERS_STORE_NAME, 'readonly');
      const store = tx.objectStore(ACTIVE_TIMERS_STORE_NAME);
      const request = store.get('sleep');

      request.onsuccess = () => {
        const result: unknown = request.result;
        resolve(isValidActiveSleepTimer(result) ? result : null);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB timer get failed.'));
      };
    });
  }

  public async saveActiveSleepTimer(
    timer: ActiveSleepTimer,
  ): Promise<ActiveSleepTimer> {
    if (!isValidActiveSleepTimer(timer)) {
      throw new Error('Invalid ActiveSleepTimer.');
    }
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ACTIVE_TIMERS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ACTIVE_TIMERS_STORE_NAME);
      const request = store.put(timer);

      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB timer put failed.'));
      };
      tx.oncomplete = () => {
        resolve(timer);
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB timer transaction failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB timer transaction aborted.'));
      };
    });
  }

  public async clearActiveSleepTimer(): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ACTIVE_TIMERS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ACTIVE_TIMERS_STORE_NAME);
      const request = store.delete('sleep');

      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB timer delete failed.'));
      };
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB timer delete tx failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB timer delete tx aborted.'));
      };
    });
  }

  public async getActiveBreastTimer(): Promise<ActiveBreastTimer | null> {
    const db = await this.getDb();
    if (!db.objectStoreNames.contains(ACTIVE_TIMERS_STORE_NAME)) {
      return null;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ACTIVE_TIMERS_STORE_NAME, 'readonly');
      const store = tx.objectStore(ACTIVE_TIMERS_STORE_NAME);
      const request = store.get('feeding_breast');

      request.onsuccess = () => {
        const result: unknown = request.result;
        resolve(isValidActiveBreastTimer(result) ? result : null);
      };
      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB breast timer get failed.'),
        );
      };
    });
  }

  public async saveActiveBreastTimer(
    timer: ActiveBreastTimer,
  ): Promise<ActiveBreastTimer> {
    if (!isValidActiveBreastTimer(timer)) {
      throw new Error('Invalid ActiveBreastTimer.');
    }
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ACTIVE_TIMERS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ACTIVE_TIMERS_STORE_NAME);
      const request = store.put(timer);

      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB breast timer put failed.'),
        );
      };
      tx.oncomplete = () => {
        resolve(timer);
      };
      tx.onerror = () => {
        reject(
          tx.error ?? new Error('IndexedDB breast timer transaction failed.'),
        );
      };
      tx.onabort = () => {
        reject(
          tx.error ?? new Error('IndexedDB breast timer transaction aborted.'),
        );
      };
    });
  }

  public async clearActiveBreastTimer(): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ACTIVE_TIMERS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(ACTIVE_TIMERS_STORE_NAME);
      const request = store.delete('feeding_breast');

      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB breast timer delete failed.'),
        );
      };
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(
          tx.error ?? new Error('IndexedDB breast timer delete tx failed.'),
        );
      };
      tx.onabort = () => {
        reject(
          tx.error ?? new Error('IndexedDB breast timer delete tx aborted.'),
        );
      };
    });
  }

  public async putListItem(item: BabyListItem): Promise<BabyListItem> {
    validateBabyListItem(item);
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LIST_ITEMS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LIST_ITEMS_STORE_NAME);
      const request = store.put(item);

      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB list item put failed.'));
      };
      tx.oncomplete = () => {
        resolve(item);
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB list item tx failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB list item tx aborted.'));
      };
    });
  }

  public async listAllListItems(): Promise<BabyListItem[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LIST_ITEMS_STORE_NAME, 'readonly');
      const store = tx.objectStore(LIST_ITEMS_STORE_NAME);
      const request = store.getAll();

      request.onsuccess = () => {
        const raw = Array.isArray(request.result) ? request.result : [];
        const valid: BabyListItem[] = [];
        for (const entry of raw) {
          if (isValidBabyListItem(entry)) {
            valid.push(entry);
          }
        }
        resolve(sortListItems(valid));
      };
      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB list items getAll failed.'),
        );
      };
    });
  }

  public async listActiveListItems(): Promise<BabyListItem[]> {
    const all = await this.listAllListItems();
    return all.filter(isActiveListItem);
  }

  public async listListItemsBySyncStatus(
    status: SyncStatus,
  ): Promise<BabyListItem[]> {
    const all = await this.listAllListItems();
    return all.filter((item) => item.syncStatus === status);
  }

  public async clearAllListItems(): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LIST_ITEMS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LIST_ITEMS_STORE_NAME);
      const request = store.clear();

      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB list items clear failed.'),
        );
      };
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB list items clear tx failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB list items clear tx aborted.'));
      };
    });
  }

  public async putInventoryItem(
    item: BabyInventoryItem,
  ): Promise<BabyInventoryItem> {
    validateBabyInventoryItem(item);
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(INVENTORY_ITEMS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(INVENTORY_ITEMS_STORE_NAME);
      const request = store.put(item);

      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB inventory item put failed.'),
        );
      };
      tx.oncomplete = () => {
        resolve(item);
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB inventory item tx failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB inventory item tx aborted.'));
      };
    });
  }

  public async listAllInventoryItems(): Promise<BabyInventoryItem[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(INVENTORY_ITEMS_STORE_NAME, 'readonly');
      const store = tx.objectStore(INVENTORY_ITEMS_STORE_NAME);
      const request = store.getAll();

      request.onsuccess = () => {
        const raw = Array.isArray(request.result) ? request.result : [];
        const valid: BabyInventoryItem[] = [];
        for (const entry of raw) {
          if (isValidBabyInventoryItem(entry)) {
            valid.push(entry);
          }
        }
        resolve(sortInventoryItems(valid));
      };
      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB inventory getAll failed.'),
        );
      };
    });
  }

  public async listActiveInventoryItems(): Promise<BabyInventoryItem[]> {
    const all = await this.listAllInventoryItems();
    return all.filter(isActiveInventoryItem);
  }

  public async listInventoryItemsBySyncStatus(
    status: SyncStatus,
  ): Promise<BabyInventoryItem[]> {
    const all = await this.listAllInventoryItems();
    return all.filter((item) => item.syncStatus === status);
  }

  public async clearAllInventoryItems(): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(INVENTORY_ITEMS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(INVENTORY_ITEMS_STORE_NAME);
      const request = store.clear();

      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB inventory clear failed.'));
      };
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB inventory clear tx failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB inventory clear tx aborted.'));
      };
    });
  }

  public async putCareMilestone(
    item: BabyCareMilestone,
  ): Promise<BabyCareMilestone> {
    validateBabyCareMilestone(item);
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CARE_MILESTONES_STORE_NAME, 'readwrite');
      const store = tx.objectStore(CARE_MILESTONES_STORE_NAME);
      const request = store.put(item);

      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB care milestone put failed.'),
        );
      };
      tx.oncomplete = () => {
        resolve(item);
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error('IndexedDB care milestone tx failed.'));
      };
      tx.onabort = () => {
        reject(tx.error ?? new Error('IndexedDB care milestone tx aborted.'));
      };
    });
  }

  public async listAllCareMilestones(): Promise<BabyCareMilestone[]> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CARE_MILESTONES_STORE_NAME, 'readonly');
      const store = tx.objectStore(CARE_MILESTONES_STORE_NAME);
      const request = store.getAll();

      request.onsuccess = () => {
        const raw = Array.isArray(request.result) ? request.result : [];
        const valid: BabyCareMilestone[] = [];
        for (const entry of raw) {
          if (isValidBabyCareMilestone(entry)) {
            valid.push(entry);
          }
        }
        resolve(sortCareMilestones(valid));
      };
      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB care milestones getAll failed.'),
        );
      };
    });
  }

  public async listActiveCareMilestones(): Promise<BabyCareMilestone[]> {
    const all = await this.listAllCareMilestones();
    return all.filter(isActiveCareMilestone);
  }

  public async listCareMilestonesBySyncStatus(
    status: SyncStatus,
  ): Promise<BabyCareMilestone[]> {
    const all = await this.listAllCareMilestones();
    return all.filter((item) => item.syncStatus === status);
  }

  public async clearAllCareMilestones(): Promise<void> {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CARE_MILESTONES_STORE_NAME, 'readwrite');
      const store = tx.objectStore(CARE_MILESTONES_STORE_NAME);
      const request = store.clear();

      request.onerror = () => {
        reject(
          request.error ?? new Error('IndexedDB care milestones clear failed.'),
        );
      };
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(
          tx.error ?? new Error('IndexedDB care milestones clear tx failed.'),
        );
      };
      tx.onabort = () => {
        reject(
          tx.error ?? new Error('IndexedDB care milestones clear tx aborted.'),
        );
      };
    });
  }
}

export function createIndexedDbEventStore(
  options?: IndexedDbEventStoreOptions,
): IndexedDbEventStore {
  return new IndexedDbEventStore(options);
}
