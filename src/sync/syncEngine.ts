import {
  LOCAL_DEFAULT_BABY_ID,
  LOCAL_DEFAULT_USER_ID,
  isValidBabyEvent,
  type BabyEvent,
  type RemoteBabyEvent,
} from '../domain/babyEvent';
import { nowIsoUtc } from '../domain/time';
import type { EventStore } from '../storage';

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

  return {
    pushedCount,
    pulledCount,
    nextLastSyncedAt: maxRemoteUpdatedAt ?? nowIsoUtc(options.now),
  };
}
