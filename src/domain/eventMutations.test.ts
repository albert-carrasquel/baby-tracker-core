import { describe, expect, it } from 'vitest';
import {
  createDiaperEvent,
  getActiveEventsForLocalDate,
} from './babyEvent';
import { softDeleteEvent, updateDiaperEvent } from './eventMutations';
import { getLastDiaperSummary } from './statusSummary';
import { createInMemoryEventStore } from '../storage/eventStore';

describe('eventMutations — edit, soft-delete, and CA-3 recalculation (S3-T1 / S3-T2)', () => {
  it('updates diaper fields, bumps updatedAt, preserves immutable identity, and recalculates elapsed time', () => {
    const original = createDiaperEvent({
      diaperKind: 'pee',
      startedAt: '2026-11-30T11:50:00.000Z',
      note: 'nota inicial',
      now: new Date('2026-11-30T11:50:00.000Z'),
    });

    const editNow = new Date('2026-11-30T12:00:00.000Z');
    const updated = updateDiaperEvent(
      { ...original, syncStatus: 'synced' },
      {
        diaperKind: 'both',
        startedAt: '2026-11-30T11:30:00.000Z',
        note: '  editada  ',
        now: editNow,
      },
    );

    expect(updated.id).toBe(original.id);
    expect(updated.babyId).toBe(original.babyId);
    expect(updated.createdBy).toBe(original.createdBy);
    expect(updated.createdAt).toBe(original.createdAt);
    expect(updated.deletedAt).toBeNull();
    expect(updated.updatedAt).toBe('2026-11-30T12:00:00.000Z');
    expect(updated.syncStatus).toBe('pending');
    expect(updated.payload).toEqual({ diaperKind: 'both', note: 'editada' });

    const summary = getLastDiaperSummary([updated], editNow.getTime());
    expect(summary?.elapsedText).toBe('hace 30 min');
    expect(summary?.kindLabel).toBe('Pis y caca');
  });

  it('clears optional note when updated with empty whitespace', () => {
    const original = createDiaperEvent({
      diaperKind: 'poo',
      note: 'algo',
      now: new Date('2026-11-30T11:00:00.000Z'),
    });

    const updated = updateDiaperEvent(original, {
      note: '   ',
      now: new Date('2026-11-30T11:05:00.000Z'),
    });
    expect(updated.payload).toEqual({ diaperKind: 'poo' });
  });

  it('soft-deletes with matching deletedAt & updatedAt and recalculates status without orphans (CA-3)', async () => {
    const store = createInMemoryEventStore();
    const tz = 'America/Argentina/Buenos_Aires';

    const first = createDiaperEvent({
      diaperKind: 'pee',
      startedAt: '2026-11-30T13:00:00.000Z',
      now: new Date('2026-11-30T13:00:00.000Z'),
    });
    const second = createDiaperEvent({
      diaperKind: 'poo',
      startedAt: '2026-11-30T14:40:00.000Z',
      now: new Date('2026-11-30T14:40:00.000Z'),
    });

    await store.saveNewEvent(first);
    await store.saveNewEvent(second);

    const deleteAt = new Date('2026-11-30T15:00:00.000Z');
    const deletedSecond = softDeleteEvent(
      { ...second, syncStatus: 'synced' },
      deleteAt,
    );

    expect(deletedSecond.deletedAt).toBe('2026-11-30T15:00:00.000Z');
    expect(deletedSecond.updatedAt).toBe('2026-11-30T15:00:00.000Z');
    expect(deletedSecond.syncStatus).toBe('pending');

    await store.putEvent(deletedSecond);

    // Active list & status summary immediately fall back to `first`.
    const active = await store.listActiveEvents();
    expect(active.map((e) => e.id)).toEqual([first.id]);
    expect(
      getActiveEventsForLocalDate(active, '2026-11-30', tz).map((e) => e.id),
    ).toEqual([first.id]);

    const summaryAfterFirstDelete = getLastDiaperSummary(
      active,
      deleteAt.getTime(),
    );
    expect(summaryAfterFirstDelete?.event.id).toBe(first.id);
    expect(summaryAfterFirstDelete?.elapsedText).toBe('hace 2 h');
    expect(summaryAfterFirstDelete?.kindLabel).toBe('Pis');

    // Soft-deleted record remains in pending queue for LWW sync.
    const pending = await store.listEventsBySyncStatus('pending');
    expect(pending.map((e) => e.id)).toContain(second.id);

    // Deleting the remaining event leaves empty state with zero orphans.
    await store.putEvent(softDeleteEvent(first, new Date('2026-11-30T15:01:00.000Z')));
    const remaining = await store.listActiveEvents();
    expect(remaining).toEqual([]);
    expect(getLastDiaperSummary(remaining, deleteAt.getTime())).toBeNull();
  });

  it('refuses to edit an already soft-deleted event', () => {
    const original = createDiaperEvent({
      diaperKind: 'pee',
      now: new Date('2026-11-30T11:00:00.000Z'),
    });
    const deleted = softDeleteEvent(original, new Date('2026-11-30T11:05:00.000Z'));

    expect(() =>
      updateDiaperEvent(deleted, { diaperKind: 'poo' }),
    ).toThrow(/soft-deleted/);
  });
});
