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

export interface EventStore {
  /**
   * Persists a newly created local event, enforcing `deletedAt: null` and
   * `syncStatus: 'pending'` for immediate offline-first availability (CA-2).
   */
  saveNewEvent<T extends BabyEvent>(event: T): Promise<T>;

  /**
   * Upserts an existing or synchronized event after strict validation.
   */
  putEvent<T extends BabyEvent>(event: T): Promise<T>;

  /**
   * Reads a single validated event by UUID, or `null` if absent/invalid.
   */
  getEventById(id: string): Promise<BabyEvent | null>;

  /**
   * Lists all valid events (including soft-deleted ones), sorted newest-first
   * by `startedAt`.
   */
  listAllEvents(): Promise<BabyEvent[]>;

  /**
   * Lists only active events (`deletedAt === null`), sorted newest-first
   * by `startedAt`.
   */
  listActiveEvents(): Promise<BabyEvent[]>;

  /**
   * Lists active events of a specific `BabyEventType`, sorted newest-first
   * by `startedAt`.
   */
  listActiveEventsByType<T extends BabyEventType>(
    type: T,
  ): Promise<BabyEventOf<T>[]>;

  /**
   * Lists valid events matching a local `SyncStatus` (e.g. `'pending'`).
   */
  listEventsBySyncStatus(status: SyncStatus): Promise<BabyEvent[]>;

  /**
   * Clears all local events (used in tests and explicit secure sign-out).
   */
  clearAllEvents(): Promise<void>;

  /**
   * Reads the persisted active sleep timer (or null if none is running).
   */
  getActiveSleepTimer(): Promise<ActiveSleepTimer | null>;

  /**
   * Persists the active sleep timer so it survives app close/screen lock (CA-1).
   */
  saveActiveSleepTimer(timer: ActiveSleepTimer): Promise<ActiveSleepTimer>;

  /**
   * Removes the active sleep timer after finishing or discarding it.
   */
  clearActiveSleepTimer(): Promise<void>;

  /**
   * Reads the persisted active breastfeeding timer (or null if none).
   */
  getActiveBreastTimer(): Promise<ActiveBreastTimer | null>;

  /**
   * Persists the active breastfeeding timer (intervals per side, CA-1).
   */
  saveActiveBreastTimer(timer: ActiveBreastTimer): Promise<ActiveBreastTimer>;

  /**
   * Removes the active breastfeeding timer after finishing or discarding it.
   */
  clearActiveBreastTimer(): Promise<void>;

  /**
   * Upserts a validated BabyListItem (shopping / todo).
   */
  putListItem(item: BabyListItem): Promise<BabyListItem>;

  /**
   * Lists all valid list items (including soft-deleted ones).
   */
  listAllListItems(): Promise<BabyListItem[]>;

  /**
   * Lists only active list items (`deletedAt === null`), incomplete first.
   */
  listActiveListItems(): Promise<BabyListItem[]>;

  /**
   * Lists valid list items matching a local `SyncStatus`.
   */
  listListItemsBySyncStatus(status: SyncStatus): Promise<BabyListItem[]>;

  /**
   * Clears all local list items (used in tests and explicit secure sign-out).
   */
  clearAllListItems(): Promise<void>;

  /**
   * Upserts a validated BabyInventoryItem.
   */
  putInventoryItem(item: BabyInventoryItem): Promise<BabyInventoryItem>;

  /**
   * Lists all valid inventory items (including soft-deleted ones).
   */
  listAllInventoryItems(): Promise<BabyInventoryItem[]>;

  /**
   * Lists only active inventory items (`deletedAt === null`), low-stock first.
   */
  listActiveInventoryItems(): Promise<BabyInventoryItem[]>;

  /**
   * Lists valid inventory items matching a local `SyncStatus`.
   */
  listInventoryItemsBySyncStatus(
    status: SyncStatus,
  ): Promise<BabyInventoryItem[]>;

  /**
   * Clears all local inventory items (used in tests and secure sign-out).
   */
  clearAllInventoryItems(): Promise<void>;

  putCareMilestone(item: BabyCareMilestone): Promise<BabyCareMilestone>;
  listAllCareMilestones(): Promise<BabyCareMilestone[]>;
  listActiveCareMilestones(): Promise<BabyCareMilestone[]>;
  listCareMilestonesBySyncStatus(
    status: SyncStatus,
  ): Promise<BabyCareMilestone[]>;
  clearAllCareMilestones(): Promise<void>;
}

export function sortEventsNewestFirst<T extends BabyEvent>(events: T[]): T[] {
  return events.sort((a, b) => {
    const diff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
    if (diff !== 0) {
      return diff;
    }
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

export function normalizeNewLocalEvent<T extends BabyEvent>(event: T): T {
  if (event.deletedAt !== null) {
    throw new Error('New local events must have deletedAt set to null.');
  }
  const normalized: T = {
    ...event,
    deletedAt: null,
    syncStatus: 'pending',
  };
  validateBabyEvent(normalized);
  return normalized;
}

/**
 * Lightweight in-memory EventStore implementation (useful as a deterministic
 * test double for pure UI flows).
 */
export function createInMemoryEventStore(
  initialEvents: readonly BabyEvent[] = [],
): EventStore {
  const records = new Map<string, BabyEvent>();
  const listRecords = new Map<string, BabyListItem>();
  const inventoryRecords = new Map<string, BabyInventoryItem>();
  const careRecords = new Map<string, BabyCareMilestone>();
  let activeSleepTimer: ActiveSleepTimer | null = null;
  let activeBreastTimer: ActiveBreastTimer | null = null;
  for (const item of initialEvents) {
    validateBabyEvent(item);
    records.set(item.id, structuredClone(item));
  }

  return {
    saveNewEvent<T extends BabyEvent>(event: T): Promise<T> {
      const normalized = normalizeNewLocalEvent(event);
      records.set(normalized.id, structuredClone(normalized));
      return Promise.resolve(structuredClone(normalized));
    },

    putEvent<T extends BabyEvent>(event: T): Promise<T> {
      validateBabyEvent(event);
      records.set(event.id, structuredClone(event));
      return Promise.resolve(structuredClone(event));
    },

    getEventById(id: string): Promise<BabyEvent | null> {
      const found = records.get(id);
      if (!found || !isValidBabyEvent(found)) {
        return Promise.resolve(null);
      }
      return Promise.resolve(structuredClone(found));
    },

    listAllEvents(): Promise<BabyEvent[]> {
      const valid: BabyEvent[] = [];
      for (const value of records.values()) {
        if (isValidBabyEvent(value)) {
          valid.push(structuredClone(value));
        }
      }
      return Promise.resolve(sortEventsNewestFirst(valid));
    },

    async listActiveEvents(): Promise<BabyEvent[]> {
      const all = await this.listAllEvents();
      return all.filter(isActiveEvent);
    },

    async listActiveEventsByType<T extends BabyEventType>(
      type: T,
    ): Promise<BabyEventOf<T>[]> {
      const active = await this.listActiveEvents();
      return active.filter((event) => isEventOfType(event, type));
    },

    async listEventsBySyncStatus(status: SyncStatus): Promise<BabyEvent[]> {
      const all = await this.listAllEvents();
      return all.filter((event) => event.syncStatus === status);
    },

    clearAllEvents(): Promise<void> {
      records.clear();
      return Promise.resolve();
    },

    getActiveSleepTimer(): Promise<ActiveSleepTimer | null> {
      return Promise.resolve(
        activeSleepTimer ? structuredClone(activeSleepTimer) : null,
      );
    },

    saveActiveSleepTimer(timer: ActiveSleepTimer): Promise<ActiveSleepTimer> {
      if (!isValidActiveSleepTimer(timer)) {
        throw new Error('Invalid ActiveSleepTimer.');
      }
      activeSleepTimer = structuredClone(timer);
      return Promise.resolve(structuredClone(timer));
    },

    clearActiveSleepTimer(): Promise<void> {
      activeSleepTimer = null;
      return Promise.resolve();
    },

    getActiveBreastTimer(): Promise<ActiveBreastTimer | null> {
      return Promise.resolve(
        activeBreastTimer ? structuredClone(activeBreastTimer) : null,
      );
    },

    saveActiveBreastTimer(
      timer: ActiveBreastTimer,
    ): Promise<ActiveBreastTimer> {
      if (!isValidActiveBreastTimer(timer)) {
        throw new Error('Invalid ActiveBreastTimer.');
      }
      activeBreastTimer = structuredClone(timer);
      return Promise.resolve(structuredClone(timer));
    },

    clearActiveBreastTimer(): Promise<void> {
      activeBreastTimer = null;
      return Promise.resolve();
    },

    putListItem(item: BabyListItem): Promise<BabyListItem> {
      validateBabyListItem(item);
      listRecords.set(item.id, structuredClone(item));
      return Promise.resolve(structuredClone(item));
    },

    listAllListItems(): Promise<BabyListItem[]> {
      const valid: BabyListItem[] = [];
      for (const value of listRecords.values()) {
        if (isValidBabyListItem(value)) {
          valid.push(structuredClone(value));
        }
      }
      return Promise.resolve(sortListItems(valid));
    },

    async listActiveListItems(): Promise<BabyListItem[]> {
      const all = await this.listAllListItems();
      return all.filter(isActiveListItem);
    },

    async listListItemsBySyncStatus(status: SyncStatus): Promise<BabyListItem[]> {
      const all = await this.listAllListItems();
      return all.filter((item) => item.syncStatus === status);
    },

    clearAllListItems(): Promise<void> {
      listRecords.clear();
      return Promise.resolve();
    },

    putInventoryItem(item: BabyInventoryItem): Promise<BabyInventoryItem> {
      validateBabyInventoryItem(item);
      inventoryRecords.set(item.id, structuredClone(item));
      return Promise.resolve(structuredClone(item));
    },

    listAllInventoryItems(): Promise<BabyInventoryItem[]> {
      const valid: BabyInventoryItem[] = [];
      for (const value of inventoryRecords.values()) {
        if (isValidBabyInventoryItem(value)) {
          valid.push(structuredClone(value));
        }
      }
      return Promise.resolve(sortInventoryItems(valid));
    },

    async listActiveInventoryItems(): Promise<BabyInventoryItem[]> {
      const all = await this.listAllInventoryItems();
      return all.filter(isActiveInventoryItem);
    },

    async listInventoryItemsBySyncStatus(
      status: SyncStatus,
    ): Promise<BabyInventoryItem[]> {
      const all = await this.listAllInventoryItems();
      return all.filter((item) => item.syncStatus === status);
    },

    clearAllInventoryItems(): Promise<void> {
      inventoryRecords.clear();
      return Promise.resolve();
    },

    putCareMilestone(item: BabyCareMilestone): Promise<BabyCareMilestone> {
      validateBabyCareMilestone(item);
      careRecords.set(item.id, structuredClone(item));
      return Promise.resolve(structuredClone(item));
    },

    listAllCareMilestones(): Promise<BabyCareMilestone[]> {
      const valid: BabyCareMilestone[] = [];
      for (const value of careRecords.values()) {
        if (isValidBabyCareMilestone(value)) {
          valid.push(structuredClone(value));
        }
      }
      return Promise.resolve(sortCareMilestones(valid));
    },

    async listActiveCareMilestones(): Promise<BabyCareMilestone[]> {
      const all = await this.listAllCareMilestones();
      return all.filter(isActiveCareMilestone);
    },

    async listCareMilestonesBySyncStatus(
      status: SyncStatus,
    ): Promise<BabyCareMilestone[]> {
      const all = await this.listAllCareMilestones();
      return all.filter((item) => item.syncStatus === status);
    },

    clearAllCareMilestones(): Promise<void> {
      careRecords.clear();
      return Promise.resolve();
    },
  };
}
