import { describe, expect, it } from 'vitest';
import {
  createBabyEvent,
  createDiaperEvent,
  getActiveEventsForLocalDate,
} from './babyEvent';
import { getLastDiaperSummary } from './statusSummary';
import { formatLocalTimeHHMM, toLocalDateKey } from './time';

describe('statusSummary & daily timeline selectors (S2-T4 / CA-3)', () => {
  it('returns null when there are no active diaper events', () => {
    const deleted = {
      ...createDiaperEvent({
        diaperKind: 'pee',
        startedAt: '2026-11-30T10:00:00.000Z',
        now: new Date('2026-11-30T10:00:00.000Z'),
      }),
      deletedAt: '2026-11-30T10:05:00.000Z',
    };
    const note = createBabyEvent({
      type: 'note',
      payload: { text: 'Nota de prueba' },
      now: new Date('2026-11-30T10:10:00.000Z'),
    });

    expect(getLastDiaperSummary([], Date.parse('2026-11-30T10:30:00.000Z'))).toBeNull();
    expect(
      getLastDiaperSummary([deleted, note], Date.parse('2026-11-30T10:30:00.000Z')),
    ).toBeNull();
  });

  it('picks the most recent active diaper by startedAt and ignores soft-deleted newer ones', () => {
    const older = createDiaperEvent({
      diaperKind: 'pee',
      startedAt: '2026-11-30T10:00:00.000Z',
      now: new Date('2026-11-30T10:00:00.000Z'),
    });
    const latestActive = createDiaperEvent({
      diaperKind: 'both',
      startedAt: '2026-11-30T11:45:00.000Z',
      now: new Date('2026-11-30T11:45:00.000Z'),
    });
    const deletedNewer = {
      ...createDiaperEvent({
        diaperKind: 'poo',
        startedAt: '2026-11-30T11:55:00.000Z',
        now: new Date('2026-11-30T11:55:00.000Z'),
      }),
      deletedAt: '2026-11-30T11:56:00.000Z',
    };

    const nowMs = Date.parse('2026-11-30T12:00:00.000Z');
    const summary = getLastDiaperSummary([older, deletedNewer, latestActive], nowMs);

    expect(summary).not.toBeNull();
    expect(summary?.event.id).toBe(latestActive.id);
    expect(summary?.elapsedText).toBe('hace 15 min');
    expect(summary?.kindLabel).toBe('Pis y caca');
  });

  it('filters active events for today in local timezone and formats HH:mm', () => {
    const tz = 'America/Argentina/Buenos_Aires'; // UTC-3
    // 2026-11-29 23:30 local -> 2026-11-30T02:30:00.000Z
    const yesterdayLate = createDiaperEvent({
      diaperKind: 'pee',
      startedAt: '2026-11-30T02:30:00.000Z',
      now: new Date('2026-11-30T02:30:00.000Z'),
    });
    // 2026-11-30 08:15 local -> 2026-11-30T11:15:00.000Z
    const todayMorning = createDiaperEvent({
      diaperKind: 'poo',
      startedAt: '2026-11-30T11:15:00.000Z',
      now: new Date('2026-11-30T11:15:00.000Z'),
    });

    const todayKey = toLocalDateKey('2026-11-30T15:00:00.000Z', tz);
    expect(todayKey).toBe('2026-11-30');

    const todayEvents = getActiveEventsForLocalDate(
      [yesterdayLate, todayMorning],
      todayKey,
      tz,
    );
    expect(todayEvents.map((e) => e.id)).toEqual([todayMorning.id]);
    expect(formatLocalTimeHHMM(todayMorning.startedAt, tz)).toBe('08:15');
  });
});
