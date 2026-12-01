import { describe, expect, it } from 'vitest';
import { createDiaperEvent, type RemoteBabyEvent } from './babyEvent';
import { softDeleteEvent } from './eventMutations';
import {
  finalizeBreastTimer,
  getLastFeedingSummary,
  pauseBreastSide,
  startOrResumeBreastSide,
  sumIntervalsMs,
} from './feeding';
import { createTempEvent } from './health';
import {
  computeElapsedMs,
  createActiveSleepTimer,
  finalizeSleepTimer,
  getSleepStatusSummary,
} from './sleep';
import { getLastDiaperSummary } from './statusSummary';
import { persistTheme, readStoredTheme, toggleThemeMode } from './theme';
import { createInMemoryEventStore } from '../storage';
import { runSyncCycle, type RemoteSyncAdapter } from '../sync';

const BABY_ID = '11111111-1111-4111-8111-111111111111';
const CAREGIVER_1 = '22222222-2222-4222-8222-222222222222';
const CAREGIVER_2 = '33333333-3333-4333-8333-333333333333';

describe('MVP Acceptance Criteria CA-1 through CA-5 (S8-T1)', () => {
  it('CA-1: sleep and dual breast timers compute real duration by timestamps across app close', () => {
    const sleepTimer = createActiveSleepTimer(
      'nap',
      new Date('2026-12-01T10:00:00.000Z'),
    );
    expect(
      computeElapsedMs(sleepTimer.startedAt, '2026-12-01T11:15:00.000Z'),
    ).toBe(75 * 60_000);

    let breast = startOrResumeBreastSide(
      null,
      'left',
      new Date('2026-12-01T12:00:00.000Z'),
    );
    breast = pauseBreastSide(breast, 'left', new Date('2026-12-01T12:05:00.000Z'));
    breast = startOrResumeBreastSide(
      breast,
      'left',
      new Date('2026-12-01T12:10:00.000Z'),
    );
    const finalized = finalizeBreastTimer(breast, {
      now: new Date('2026-12-01T12:15:00.000Z'),
    });
    expect(sumIntervalsMs(finalized.payload.left)).toBe(10 * 60_000);
  });

  it('CA-2 & CA-4: offline writes sync on reconnect and two caregivers share the same babyId', async () => {
    const server = new Map<string, RemoteBabyEvent>();
    const adapter: RemoteSyncAdapter = {
      upsertEvents: async (events) => {
        for (const e of events) server.set(e.id, e);
      },
      fetchEventsSince: async () => Array.from(server.values()),
    };

    const phone1 = createInMemoryEventStore();
    const phone2 = createInMemoryEventStore();

    // Caregiver 1 records diaper & temp offline.
    const d1 = await phone1.saveNewEvent(
      createDiaperEvent({
        diaperKind: 'pee',
        babyId: BABY_ID,
        createdBy: CAREGIVER_1,
        now: new Date('2026-12-01T12:00:00.000Z'),
      }),
    );
    const t1 = await phone1.saveNewEvent(
      createTempEvent({
        tempC: 36.6,
        babyId: BABY_ID,
        createdBy: CAREGIVER_1,
        now: new Date('2026-12-01T12:05:00.000Z'),
      }),
    );
    expect(d1.syncStatus).toBe('pending');
    expect(t1.syncStatus).toBe('pending');

    // Caregiver 2 records sleep offline.
    const sleepTimer = createActiveSleepTimer(
      'nap',
      new Date('2026-12-01T11:00:00.000Z'),
    );
    const s2 = await phone2.saveNewEvent(
      finalizeSleepTimer(sleepTimer, {
        endedAt: '2026-12-01T11:45:00.000Z',
        babyId: BABY_ID,
        createdBy: CAREGIVER_2,
        now: new Date('2026-12-01T11:45:00.000Z'),
      }),
    );

    // Both reconnect and sync.
    await runSyncCycle(phone1, adapter, { babyId: BABY_ID, lastSyncedAt: null });
    await runSyncCycle(phone2, adapter, { babyId: BABY_ID, lastSyncedAt: null });
    await runSyncCycle(phone1, adapter, { babyId: BABY_ID, lastSyncedAt: null });

    const ids1 = (await phone1.listActiveEvents()).map((e) => e.id).sort();
    const ids2 = (await phone2.listActiveEvents()).map((e) => e.id).sort();
    expect(ids1).toEqual([d1.id, s2.id, t1.id].sort());
    expect(ids2).toEqual(ids1);
  });

  it('CA-3: soft-deleting an event updates history and recalculates all status cards without orphans', async () => {
    const store = createInMemoryEventStore();
    const nowMs = Date.parse('2026-12-01T13:00:00.000Z');
    const diaper = await store.saveNewEvent(
      createDiaperEvent({
        diaperKind: 'both',
        startedAt: '2026-12-01T12:40:00.000Z',
        now: new Date('2026-12-01T12:40:00.000Z'),
      }),
    );

    expect(
      getLastDiaperSummary(await store.listActiveEvents(), nowMs)?.elapsedText,
    ).toBe('hace 20 min');

    await store.putEvent(softDeleteEvent(diaper, new Date(nowMs)));
    const active = await store.listActiveEvents();
    expect(active).toEqual([]);
    expect(getLastDiaperSummary(active, nowMs)).toBeNull();
    expect(getLastFeedingSummary(active, null, nowMs).state).toBe('none');
    expect(getSleepStatusSummary(active, null, nowMs).state).toBe('none');
  });

  it('CA-5: Night Mode toggles immediately and persists across reloads', () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };

    const initial = readStoredTheme(storage, false);
    expect(initial).toBe('light');

    const next = toggleThemeMode(initial);
    persistTheme(storage, next);
    expect(readStoredTheme(storage, false)).toBe('night');
  });
});
