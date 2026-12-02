import { describe, expect, it } from 'vitest';
import {
  createDiaperEvent,
  type RemoteBabyEvent,
} from '../domain/babyEvent';
import { softDeleteEvent, updateDiaperEvent } from '../domain/eventMutations';
import { createInMemoryEventStore } from '../storage';
import {
  fromSupabaseRow,
  migrateLocalEventsToAccount,
  resolveLwwConflict,
  runSyncCycle,
  toRemoteBabyEvent,
  toSupabaseRow,
  type RemoteSyncAdapter,
} from './syncEngine';

const REAL_BABY_ID = '11111111-1111-4111-8111-111111111111';
const CAREGIVER_A = '22222222-2222-4222-8222-222222222222';
const CAREGIVER_B = '33333333-3333-4333-8333-333333333333';

describe('syncEngine — migration, LWW conflict resolution, and offline-first sync (S7)', () => {
  it('migrates local pre-login babyId and createdBy to real account IDs (S7-T2)', async () => {
    const store = createInMemoryEventStore();
    const localDiaper = createDiaperEvent({
      diaperKind: 'pee',
      now: new Date('2026-11-30T10:00:00.000Z'),
    });
    await store.saveNewEvent(localDiaper);

    const migratedCount = await migrateLocalEventsToAccount(store, {
      babyId: REAL_BABY_ID,
      userId: CAREGIVER_A,
    });
    expect(migratedCount).toBe(1);

    const saved = await store.getEventById(localDiaper.id);
    expect(saved?.babyId).toBe(REAL_BABY_ID);
    expect(saved?.createdBy).toBe(CAREGIVER_A);
    expect(saved?.syncStatus).toBe('pending');
  });

  it('strips local-only syncStatus when mapping to Supabase rows and validates inbound rows', () => {
    const diaper = createDiaperEvent({
      diaperKind: 'both',
      babyId: REAL_BABY_ID,
      createdBy: CAREGIVER_A,
      now: new Date('2026-11-30T10:00:00.000Z'),
    });
    const remote = toRemoteBabyEvent(diaper);
    expect('syncStatus' in remote).toBe(false);

    const row = toSupabaseRow(remote);
    expect(row.baby_id).toBe(REAL_BABY_ID);
    expect(fromSupabaseRow(row)).toEqual(remote);

    // PostgreSQL timestamptz format (+00:00 and 6-digit microseconds) is normalized to Z.
    const pgFormattedRow = {
      ...row,
      started_at: '2026-11-30T10:00:00+00:00',
      created_at: '2026-11-30T10:00:00.000000+00:00',
      updated_at: '2026-11-30T10:00:00+00:00',
    };
    expect(fromSupabaseRow(pgFormattedRow)).toEqual(remote);

    // Malformed remote row is safely rejected.
    expect(fromSupabaseRow({ id: 'bad', type: 'unknown' })).toBeNull();
  });

  it('resolves LWW conflicts by updatedAt including edit vs soft-delete (S7-T3 / CA-3)', () => {
    const base = createDiaperEvent({
      diaperKind: 'pee',
      babyId: REAL_BABY_ID,
      createdBy: CAREGIVER_A,
      now: new Date('2026-11-30T10:00:00.000Z'),
    });

    const localEdited = updateDiaperEvent(base, {
      diaperKind: 'both',
      now: new Date('2026-11-30T10:05:00.000Z'),
    });
    const remoteDeleted = toRemoteBabyEvent(
      softDeleteEvent(base, new Date('2026-11-30T10:10:00.000Z')),
    );

    // Remote delete is newer (10:10 > 10:05) -> remote wins.
    const r1 = resolveLwwConflict(localEdited, remoteDeleted);
    expect(r1.winner).toBe('remote');
    expect(r1.event.deletedAt).toBe('2026-11-30T10:10:00.000Z');
    expect(r1.event.syncStatus).toBe('synced');

    // Local edit is newer (10:15 > 10:10) -> local wins and stays pending.
    const newerLocal = updateDiaperEvent(base, {
      diaperKind: 'poo',
      now: new Date('2026-11-30T10:15:00.000Z'),
    });
    const r2 = resolveLwwConflict(newerLocal, remoteDeleted);
    expect(r2.winner).toBe('local');
    expect(r2.event.deletedAt).toBeNull();
    expect(r2.event.syncStatus).toBe('pending');
  });

  it('pushes pending offline events and pulls caregiver B events without orphans (CA-2 / CA-4)', async () => {
    const store = createInMemoryEventStore();
    const offlineEvent = createDiaperEvent({
      diaperKind: 'pee',
      babyId: REAL_BABY_ID,
      createdBy: CAREGIVER_A,
      now: new Date('2026-11-30T11:00:00.000Z'),
    });
    await store.saveNewEvent(offlineEvent);

    const caregiverBEvent = toRemoteBabyEvent(
      createDiaperEvent({
        diaperKind: 'poo',
        babyId: REAL_BABY_ID,
        createdBy: CAREGIVER_B,
        now: new Date('2026-11-30T11:05:00.000Z'),
      }),
    );

    const serverDb = new Map<string, RemoteBabyEvent>([
      [caregiverBEvent.id, caregiverBEvent],
    ]);

    const adapter: RemoteSyncAdapter = {
      upsertEvents: async (events) => {
        for (const e of events) {
          serverDb.set(e.id, e);
        }
      },
      fetchEventsSince: async (_babyId, _sinceIso) =>
        Array.from(serverDb.values()),
    };

    const result = await runSyncCycle(store, adapter, {
      babyId: REAL_BABY_ID,
      lastSyncedAt: null,
    });

    expect(result.pushedCount).toBe(1);
    expect(result.pulledCount).toBe(1);
    expect(serverDb.has(offlineEvent.id)).toBe(true);

    const active = await store.listActiveEvents();
    expect(active.map((e) => e.id).sort()).toEqual(
      [offlineEvent.id, caregiverBEvent.id].sort(),
    );
    expect(active.every((e) => e.syncStatus === 'synced')).toBe(true);
  });
});
