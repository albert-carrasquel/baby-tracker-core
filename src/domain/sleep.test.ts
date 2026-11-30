import { describe, expect, it } from 'vitest';
import { softDeleteEvent } from './eventMutations';
import {
  computeElapsedMs,
  createActiveSleepTimer,
  createSleepEvent,
  finalizeSleepTimer,
  formatDurationCompact,
  formatTimerClock,
  getSleepStatusSummary,
  isValidActiveSleepTimer,
  updateSleepEvent,
} from './sleep';

describe('sleep domain — persistent timer, manual entry, and wake window (S4-T1 / S4-T2)', () => {
  it('calculates real duration by timestamp difference surviving app close (CA-1)', () => {
    const startedAt = new Date('2026-11-30T13:00:00.000Z');
    const timer = createActiveSleepTimer('nap', startedAt);
    expect(isValidActiveSleepTimer(timer)).toBe(true);

    // Simulate reopening 1 h 25 min 30 s later.
    const reopenedMs = Date.parse('2026-11-30T14:25:30.000Z');
    const elapsedMs = computeElapsedMs(timer.startedAt, reopenedMs);

    expect(elapsedMs).toBe((85 * 60 + 30) * 1000);
    expect(formatDurationCompact(elapsedMs)).toBe('1 h 25 min');
    expect(formatTimerClock(elapsedMs)).toBe('1:25:30');

    const status = getSleepStatusSummary([], timer, reopenedMs);
    expect(status.state).toBe('sleeping');
    if (status.state === 'sleeping') {
      expect(status.elapsedText).toBe('1 h 25 min');
      expect(status.clockText).toBe('1:25:30');
      expect(status.kindLabel).toBe('Siesta');
    }

    const finished = finalizeSleepTimer(timer, {
      endedAt: '2026-11-30T14:25:30.000Z',
      note: 'siesta tranquila',
      now: new Date(reopenedMs),
    });
    expect(finished.type).toBe('sleep');
    expect(finished.startedAt).toBe('2026-11-30T13:00:00.000Z');
    expect(finished.endedAt).toBe('2026-11-30T14:25:30.000Z');
    expect(finished.payload).toEqual({ kind: 'nap', note: 'siesta tranquila' });
    expect(finished.syncStatus).toBe('pending');
  });

  it('computes wake window and last sleep duration, recalculating on edit and soft-delete (CA-3)', () => {
    const morningNap = createSleepEvent({
      kind: 'nap',
      startedAt: '2026-11-30T11:00:00.000Z',
      endedAt: '2026-11-30T12:00:00.000Z',
      now: new Date('2026-11-30T12:00:00.000Z'),
    });
    const afternoonNap = createSleepEvent({
      kind: 'nap',
      startedAt: '2026-11-30T14:00:00.000Z',
      endedAt: '2026-11-30T15:30:00.000Z',
      now: new Date('2026-11-30T15:30:00.000Z'),
    });

    const nowMs = Date.parse('2026-11-30T16:15:00.000Z');
    const summary = getSleepStatusSummary([morningNap, afternoonNap], null, nowMs);
    expect(summary.state).toBe('awake');
    if (summary.state === 'awake') {
      expect(summary.wakeElapsedText).toBe('hace 45 min');
      expect(summary.lastSleepDurationText).toBe('1 h 30 min');
    }

    // Editing endedAt immediately updates both wake window and last sleep duration.
    const edited = updateSleepEvent(afternoonNap, {
      endedAt: '2026-11-30T15:00:00.000Z',
      kind: 'night',
      now: new Date(nowMs),
    });
    const afterEdit = getSleepStatusSummary([morningNap, edited], null, nowMs);
    expect(afterEdit.state).toBe('awake');
    if (afterEdit.state === 'awake') {
      expect(afterEdit.wakeElapsedText).toBe('hace 1 h 15 min');
      expect(afterEdit.lastSleepDurationText).toBe('1 h');
      expect(afterEdit.kindLabel).toBe('Nocturno');
    }

    // Soft-deleting the latest sleep falls back to morningNap.
    const deletedAfternoon = softDeleteEvent(edited, new Date(nowMs));
    const afterDelete = getSleepStatusSummary(
      [morningNap, deletedAfternoon],
      null,
      nowMs,
    );
    expect(afterDelete.state).toBe('awake');
    if (afterDelete.state === 'awake') {
      expect(afterDelete.lastSleep.id).toBe(morningNap.id);
      expect(afterDelete.wakeElapsedText).toBe('hace 4 h 15 min');
      expect(afterDelete.lastSleepDurationText).toBe('1 h');
    }
  });

  it('rejects invalid sleep ranges where endedAt is earlier than startedAt', () => {
    expect(() =>
      createSleepEvent({
        kind: 'nap',
        startedAt: '2026-11-30T14:00:00.000Z',
        endedAt: '2026-11-30T13:30:00.000Z',
      }),
    ).toThrow();
  });
});
