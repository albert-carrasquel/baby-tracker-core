import {
  LOCAL_DEFAULT_BABY_ID,
  LOCAL_DEFAULT_USER_ID,
  isValidBabyEvent,
  type BabyEvent,
  type RemoteBabyEvent,
} from '../domain/babyEvent';
import {
  isValidBabyCareMilestone,
  reconcileCareMilestoneLww,
  type BabyCareMilestone,
} from '../domain/careSchedule';
import {
  isValidBabyInventoryItem,
  reconcileInventoryItemLww,
  type BabyInventoryItem,
} from '../domain/inventory';
import {
  isValidBabyListItem,
  reconcileListItemLww,
  type BabyListItem,
} from '../domain/lists';
import { nowIsoUtc } from '../domain/time';
import type { EventStore } from '../storage';

export interface SupabaseBabyListItemRow {
  readonly id: string;
  readonly baby_id: string;
  readonly list_kind: string;
  readonly title: string;
  readonly note: string | null;
  readonly completed: boolean;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export type RemoteBabyListItem = Omit<BabyListItem, 'syncStatus'>;

export interface SupabaseBabyInventoryItemRow {
  readonly id: string;
  readonly baby_id: string;
  readonly name: string;
  readonly quantity: number;
  readonly unit: string | null;
  readonly low_threshold: number | null;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export type RemoteBabyInventoryItem = Omit<BabyInventoryItem, 'syncStatus'>;

export interface SupabaseBabyCareMilestoneRow {
  readonly id: string;
  readonly baby_id: string;
  readonly stage: string;
  readonly title: string;
  readonly completed: boolean;
  readonly completed_date: string | null;
  readonly note: string | null;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export type RemoteBabyCareMilestone = Omit<BabyCareMilestone, 'syncStatus'>;

export interface SupabaseBabyEventRow {
  readonly id: string;
  readonly baby_id: string;
  readonly type: string;
  readonly started_at: string;
  readonly ended_at: string | null;
  readonly payload: Record<string, unknown>;
  readonly created_by: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface RemoteSyncAdapter {
  upsertEvents(events: readonly RemoteBabyEvent[]): Promise<void>;
  fetchEventsSince(
    babyId: string,
    sinceIso: string | null,
  ): Promise<RemoteBabyEvent[]>;
  upsertListItems?(items: readonly RemoteBabyListItem[]): Promise<void>;
  fetchListItemsSince?(
    babyId: string,
    sinceIso: string | null,
  ): Promise<RemoteBabyListItem[]>;
  upsertInventoryItems?(
    items: readonly RemoteBabyInventoryItem[],
  ): Promise<void>;
  fetchInventoryItemsSince?(
    babyId: string,
    sinceIso: string | null,
  ): Promise<RemoteBabyInventoryItem[]>;
  upsertCareMilestones?(
    items: readonly RemoteBabyCareMilestone[],
  ): Promise<void>;
  fetchCareMilestonesSince?(
    babyId: string,
    sinceIso: string | null,
  ): Promise<RemoteBabyCareMilestone[]>;
}

export function toRemoteBabyCareMilestone(
  item: BabyCareMilestone,
): RemoteBabyCareMilestone {
  const { syncStatus: _localOnly, ...remote } = item;
  return remote;
}

export function toSupabaseCareMilestoneRow(
  item: RemoteBabyCareMilestone,
): SupabaseBabyCareMilestoneRow {
  return {
    id: item.id,
    baby_id: item.babyId,
    stage: item.stage,
    title: item.title,
    completed: item.completed,
    completed_date: item.completedDate,
    note: item.note,
    created_by: item.createdBy,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    deleted_at: item.deletedAt,
  };
}

export function fromSupabaseCareMilestoneRow(
  row: unknown,
): RemoteBabyCareMilestone | null {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    return null;
  }
  const r = row as Record<string, unknown>;
  const createdAt = normalizePgTimestamp(r['created_at']);
  const updatedAt = normalizePgTimestamp(r['updated_at']);
  const deletedAt =
    r['deleted_at'] === null || r['deleted_at'] === undefined
      ? null
      : normalizePgTimestamp(r['deleted_at']);

  const candidate = {
    id: r['id'],
    babyId: r['baby_id'],
    stage: r['stage'],
    title: r['title'],
    completed: r['completed'],
    completedDate: r['completed_date'] ?? null,
    note: r['note'] ?? null,
    createdBy: r['created_by'],
    createdAt,
    updatedAt,
    deletedAt,
    syncStatus: 'synced' as const,
  };

  if (!isValidBabyCareMilestone(candidate)) {
    return null;
  }
  return toRemoteBabyCareMilestone(candidate);
}

export function toRemoteBabyInventoryItem(
  item: BabyInventoryItem,
): RemoteBabyInventoryItem {
  const { syncStatus: _localOnly, ...remote } = item;
  return remote;
}

export function toSupabaseInventoryItemRow(
  item: RemoteBabyInventoryItem,
): SupabaseBabyInventoryItemRow {
  return {
    id: item.id,
    baby_id: item.babyId,
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    low_threshold: item.lowThreshold,
    created_by: item.createdBy,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    deleted_at: item.deletedAt,
  };
}

export function fromSupabaseInventoryItemRow(
  row: unknown,
): RemoteBabyInventoryItem | null {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    return null;
  }
  const r = row as Record<string, unknown>;
  const createdAt = normalizePgTimestamp(r['created_at']);
  const updatedAt = normalizePgTimestamp(r['updated_at']);
  const deletedAt =
    r['deleted_at'] === null || r['deleted_at'] === undefined
      ? null
      : normalizePgTimestamp(r['deleted_at']);

  const candidate = {
    id: r['id'],
    babyId: r['baby_id'],
    name: r['name'],
    quantity: r['quantity'],
    unit: r['unit'] ?? null,
    lowThreshold: r['low_threshold'] ?? null,
    createdBy: r['created_by'],
    createdAt,
    updatedAt,
    deletedAt,
    syncStatus: 'synced' as const,
  };

  if (!isValidBabyInventoryItem(candidate)) {
    return null;
  }
  return toRemoteBabyInventoryItem(candidate);
}

export function toRemoteBabyListItem(item: BabyListItem): RemoteBabyListItem {
  const { syncStatus: _localOnly, ...remote } = item;
  return remote;
}

export function toSupabaseListItemRow(
  item: RemoteBabyListItem,
): SupabaseBabyListItemRow {
  return {
    id: item.id,
    baby_id: item.babyId,
    list_kind: item.listKind,
    title: item.title,
    note: item.note,
    completed: item.completed,
    created_by: item.createdBy,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    deleted_at: item.deletedAt,
  };
}

export function fromSupabaseListItemRow(
  row: unknown,
): RemoteBabyListItem | null {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    return null;
  }
  const r = row as Record<string, unknown>;
  const createdAt = normalizePgTimestamp(r['created_at']);
  const updatedAt = normalizePgTimestamp(r['updated_at']);
  const deletedAt =
    r['deleted_at'] === null || r['deleted_at'] === undefined
      ? null
      : normalizePgTimestamp(r['deleted_at']);

  const candidate = {
    id: r['id'],
    babyId: r['baby_id'],
    listKind: r['list_kind'],
    title: r['title'],
    note: r['note'] ?? null,
    completed: r['completed'],
    createdBy: r['created_by'],
    createdAt,
    updatedAt,
    deletedAt,
    syncStatus: 'synced' as const,
  };

  if (!isValidBabyListItem(candidate)) {
    return null;
  }
  return toRemoteBabyListItem(candidate);
}

/**
 * Strips local-only `syncStatus` before sending an event to Supabase.
 */
export function toRemoteBabyEvent(event: BabyEvent): RemoteBabyEvent {
  const { syncStatus: _localOnly, ...remote } = event;
  return remote;
}

export function toSupabaseRow(event: RemoteBabyEvent): SupabaseBabyEventRow {
  return {
    id: event.id,
    baby_id: event.babyId,
    type: event.type,
    started_at: event.startedAt,
    ended_at: event.endedAt,
    payload: event.payload as unknown as Record<string, unknown>,
    created_by: event.createdBy,
    created_at: event.createdAt,
    updated_at: event.updatedAt,
    deleted_at: event.deletedAt,
  };
}

function normalizePgTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    return null;
  }
  return new Date(ms).toISOString();
}

/**
 * Maps a remote Supabase row into a strictly validated `RemoteBabyEvent`,
 * normalizing PostgreSQL `timestamptz` strings (`+00:00` / microseconds) into
 * canonical ISO UTC (`...Z`), and returning `null` if malformed.
 */
export function fromSupabaseRow(row: unknown): RemoteBabyEvent | null {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    return null;
  }
  const r = row as Record<string, unknown>;
  const startedAt = normalizePgTimestamp(r['started_at']);
  const endedAt =
    r['ended_at'] === null || r['ended_at'] === undefined
      ? null
      : normalizePgTimestamp(r['ended_at']);
  const createdAt = normalizePgTimestamp(r['created_at']);
  const updatedAt = normalizePgTimestamp(r['updated_at']);
  const deletedAt =
    r['deleted_at'] === null || r['deleted_at'] === undefined
      ? null
      : normalizePgTimestamp(r['deleted_at']);

  const candidate = {
    id: r['id'],
    babyId: r['baby_id'],
    type: r['type'],
    startedAt,
    endedAt,
    payload: r['payload'],
    createdBy: r['created_by'],
    createdAt,
    updatedAt,
    deletedAt,
    syncStatus: 'synced' as const,
  };

  if (!isValidBabyEvent(candidate)) {
    return null;
  }
  return toRemoteBabyEvent(candidate);
}

/**
 * S7-T2: Reassigns local pre-login records (`LOCAL_DEFAULT_BABY_ID` and/or
 * `LOCAL_DEFAULT_USER_ID`) to the real `babyId` and `userId` before syncing.
 */
export async function migrateLocalEventsToAccount(
  store: EventStore,
  account: { readonly babyId: string; readonly userId: string; readonly now?: Date },
): Promise<number> {
  const all = await store.listAllEvents();
  let migrated = 0;

  for (const event of all) {
    const needsBabyId = event.babyId === LOCAL_DEFAULT_BABY_ID;
    const needsUserId = event.createdBy === LOCAL_DEFAULT_USER_ID;
    if (!needsBabyId && !needsUserId) {
      continue;
    }

    const updated: BabyEvent = {
      ...event,
      babyId: needsBabyId ? account.babyId : event.babyId,
      createdBy: needsUserId ? account.userId : event.createdBy,
      updatedAt: account.now ? nowIsoUtc(account.now) : event.updatedAt,
      syncStatus: 'pending',
    };
    await store.putEvent(updated);
    migrated += 1;
  }

  const allListItems = await store.listAllListItems();
  for (const item of allListItems) {
    const needsBabyId = item.babyId === LOCAL_DEFAULT_BABY_ID;
    const needsUserId = item.createdBy === LOCAL_DEFAULT_USER_ID;
    if (!needsBabyId && !needsUserId) {
      continue;
    }
    await store.putListItem({
      ...item,
      babyId: needsBabyId ? account.babyId : item.babyId,
      createdBy: needsUserId ? account.userId : item.createdBy,
      updatedAt: nowIsoUtc(account.now),
      syncStatus: 'pending',
    });
    migrated += 1;
  }

  const allInventory = await store.listAllInventoryItems();
  for (const item of allInventory) {
    const needsBabyId = item.babyId === LOCAL_DEFAULT_BABY_ID;
    const needsUserId = item.createdBy === LOCAL_DEFAULT_USER_ID;
    if (!needsBabyId && !needsUserId) {
      continue;
    }
    await store.putInventoryItem({
      ...item,
      babyId: needsBabyId ? account.babyId : item.babyId,
      createdBy: needsUserId ? account.userId : item.createdBy,
      updatedAt: nowIsoUtc(account.now),
      syncStatus: 'pending',
    });
    migrated += 1;
  }

  const allCare = await store.listAllCareMilestones();
  for (const item of allCare) {
    const needsBabyId = item.babyId === LOCAL_DEFAULT_BABY_ID;
    const needsUserId = item.createdBy === LOCAL_DEFAULT_USER_ID;
    if (!needsBabyId && !needsUserId) {
      continue;
    }
    await store.putCareMilestone({
      ...item,
      babyId: needsBabyId ? account.babyId : item.babyId,
      createdBy: needsUserId ? account.userId : item.createdBy,
      updatedAt: nowIsoUtc(account.now),
      syncStatus: 'pending',
    });
    migrated += 1;
  }

  return migrated;
}

/**
 * S7-T3: Last-Write-Wins (LWW) conflict resolution comparing ISO UTC
 * `updatedAt` over the same `id` (covering both edits and `deletedAt`).
 */
export function resolveLwwConflict(
  local: BabyEvent | null,
  remote: RemoteBabyEvent,
): { readonly winner: 'local' | 'remote'; readonly event: BabyEvent } {
  const remoteAsSynced: BabyEvent = {
    ...remote,
    syncStatus: 'synced',
  };

  if (local === null) {
    return { winner: 'remote', event: remoteAsSynced };
  }

  const localUpdatedMs = Date.parse(local.updatedAt);
  const remoteUpdatedMs = Date.parse(remote.updatedAt);

  if (
    remoteUpdatedMs > localUpdatedMs ||
    (remoteUpdatedMs === localUpdatedMs && local.syncStatus !== 'synced')
  ) {
    return { winner: 'remote', event: remoteAsSynced };
  }

  return { winner: 'local', event: local };
}

export interface SyncCycleResult {
  readonly pushedCount: number;
  readonly pulledCount: number;
  readonly nextLastSyncedAt: string;
}

/**
 * Executes a full offline-first push + incremental pull LWW sync cycle.
 */
export async function runSyncCycle(
  store: EventStore,
  remote: RemoteSyncAdapter,
  options: {
    readonly babyId: string;
    readonly lastSyncedAt: string | null;
    readonly now?: Date;
  },
): Promise<SyncCycleResult> {
  const pending = await store.listEventsBySyncStatus('pending');
  const errored = await store.listEventsBySyncStatus('error');
  const toPush = [...pending, ...errored].filter(
    (e) => e.babyId === options.babyId,
  );

  let pushedCount = 0;
  if (toPush.length > 0) {
    try {
      await remote.upsertEvents(toPush.map(toRemoteBabyEvent));
      for (const item of toPush) {
        await store.putEvent({ ...item, syncStatus: 'synced' });
      }
      pushedCount = toPush.length;
    } catch (err) {
      for (const item of toPush) {
        await store.putEvent({ ...item, syncStatus: 'error' });
      }
      throw err;
    }
  }

  const remoteEvents = await remote.fetchEventsSince(
    options.babyId,
    options.lastSyncedAt,
  );

  let pulledCount = 0;
  let maxRemoteUpdatedAt = options.lastSyncedAt;

  for (const remoteEvent of remoteEvents) {
    const local = await store.getEventById(remoteEvent.id);
    const resolution = resolveLwwConflict(local, remoteEvent);
    if (resolution.winner === 'remote') {
      await store.putEvent(resolution.event);
      pulledCount += 1;
    }
    if (
      maxRemoteUpdatedAt === null ||
      Date.parse(remoteEvent.updatedAt) > Date.parse(maxRemoteUpdatedAt)
    ) {
      maxRemoteUpdatedAt = remoteEvent.updatedAt;
    }
  }

  // Sync shared list items (Slice 10) when supported by the remote adapter.
  if (remote.upsertListItems && remote.fetchListItemsSince) {
    const pendingLists = await store.listListItemsBySyncStatus('pending');
    const erroredLists = await store.listListItemsBySyncStatus('error');
    const toPushLists = [...pendingLists, ...erroredLists];

    if (toPushLists.length > 0) {
      try {
        await remote.upsertListItems(toPushLists.map(toRemoteBabyListItem));
        for (const item of toPushLists) {
          await store.putListItem({ ...item, syncStatus: 'synced' });
        }
        pushedCount += toPushLists.length;
      } catch (err) {
        for (const item of toPushLists) {
          await store.putListItem({ ...item, syncStatus: 'error' });
        }
        throw err;
      }
    }

    const remoteLists = await remote.fetchListItemsSince(
      options.babyId,
      options.lastSyncedAt,
    );
    const localLists = await store.listAllListItems();
    const localListMap = new Map(localLists.map((item) => [item.id, item]));

    for (const remoteItem of remoteLists) {
      if (
        maxRemoteUpdatedAt === null ||
        Date.parse(remoteItem.updatedAt) > Date.parse(maxRemoteUpdatedAt)
      ) {
        maxRemoteUpdatedAt = remoteItem.updatedAt;
      }
      const localItem = localListMap.get(remoteItem.id) ?? null;
      const merged = reconcileListItemLww(localItem, {
        ...remoteItem,
        syncStatus: 'synced',
      });
      if (merged.winner === 'remote') {
        await store.putListItem(merged.item);
        pulledCount += 1;
      }
    }
  }

  // Sync inventory items (Slice 11) when supported by the remote adapter.
  if (remote.upsertInventoryItems && remote.fetchInventoryItemsSince) {
    const pendingInv = await store.listInventoryItemsBySyncStatus('pending');
    const erroredInv = await store.listInventoryItemsBySyncStatus('error');
    const toPushInv = [...pendingInv, ...erroredInv];

    if (toPushInv.length > 0) {
      try {
        await remote.upsertInventoryItems(
          toPushInv.map(toRemoteBabyInventoryItem),
        );
        for (const item of toPushInv) {
          await store.putInventoryItem({ ...item, syncStatus: 'synced' });
        }
        pushedCount += toPushInv.length;
      } catch (err) {
        for (const item of toPushInv) {
          await store.putInventoryItem({ ...item, syncStatus: 'error' });
        }
        throw err;
      }
    }

    const remoteInv = await remote.fetchInventoryItemsSince(
      options.babyId,
      options.lastSyncedAt,
    );
    const localInv = await store.listAllInventoryItems();
    const localInvMap = new Map(localInv.map((item) => [item.id, item]));

    for (const remoteItem of remoteInv) {
      if (
        maxRemoteUpdatedAt === null ||
        Date.parse(remoteItem.updatedAt) > Date.parse(maxRemoteUpdatedAt)
      ) {
        maxRemoteUpdatedAt = remoteItem.updatedAt;
      }
      const localItem = localInvMap.get(remoteItem.id) ?? null;
      const merged = reconcileInventoryItemLww(localItem, {
        ...remoteItem,
        syncStatus: 'synced',
      });
      if (merged.winner === 'remote') {
        await store.putInventoryItem(merged.item);
        pulledCount += 1;
      }
    }
  }

  // Sync care milestones (Slice 13) when supported by the remote adapter.
  if (remote.upsertCareMilestones && remote.fetchCareMilestonesSince) {
    const pendingCare = await store.listCareMilestonesBySyncStatus('pending');
    const erroredCare = await store.listCareMilestonesBySyncStatus('error');
    const toPushCare = [...pendingCare, ...erroredCare];

    if (toPushCare.length > 0) {
      try {
        await remote.upsertCareMilestones(
          toPushCare.map(toRemoteBabyCareMilestone),
        );
        for (const item of toPushCare) {
          await store.putCareMilestone({ ...item, syncStatus: 'synced' });
        }
        pushedCount += toPushCare.length;
      } catch (err) {
        for (const item of toPushCare) {
          await store.putCareMilestone({ ...item, syncStatus: 'error' });
        }
        throw err;
      }
    }

    const remoteCare = await remote.fetchCareMilestonesSince(
      options.babyId,
      options.lastSyncedAt,
    );
    const localCare = await store.listAllCareMilestones();
    const localCareMap = new Map(localCare.map((item) => [item.id, item]));

    for (const remoteItem of remoteCare) {
      if (
        maxRemoteUpdatedAt === null ||
        Date.parse(remoteItem.updatedAt) > Date.parse(maxRemoteUpdatedAt)
      ) {
        maxRemoteUpdatedAt = remoteItem.updatedAt;
      }
      const localItem = localCareMap.get(remoteItem.id) ?? null;
      const merged = reconcileCareMilestoneLww(localItem, {
        ...remoteItem,
        syncStatus: 'synced',
      });
      if (merged.winner === 'remote') {
        await store.putCareMilestone(merged.item);
        pulledCount += 1;
      }
    }
  }

  return {
    pushedCount,
    pulledCount,
    nextLastSyncedAt: maxRemoteUpdatedAt ?? nowIsoUtc(options.now),
  };
}
