import { describe, expect, it } from 'vitest';
import { createBabyEvent, type BabyEvent } from './babyEvent';
import {
  computeDailySummary,
  formatDateKeyLabel,
  formatEventInterval,
  getDailyReport,
  getWeeklyReport,
  shiftLocalDateKey,
} from './reports';

function makeBottle(startedAt: string, amountMl: number): BabyEvent {
  return createBabyEvent({
    type: 'feeding_bottle',
    startedAt,
    payload: { amountMl, milkType: 'formula' },
  });
}

function makeDiaper(
  startedAt: string,
  diaperKind: 'pee' | 'poo' | 'both',
): BabyEvent {
  return createBabyEvent({
    type: 'diaper',
    startedAt,
    payload: { diaperKind },
  });
}

function makeSleep(
  startedAt: string,
  endedAt: string,
  kind: 'nap' | 'night',
): BabyEvent {
  return createBabyEvent({
    type: 'sleep',
    startedAt,
    endedAt,
    payload: { kind },
  });
}

describe('reports domain', () => {
  it('shifts calendar date keys across month and year boundaries', () => {
    expect(shiftLocalDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftLocalDateKey('2026-01-01', -1)).toBe('2025-12-31');
    expect(shiftLocalDateKey('2026-05-10', -6)).toBe('2026-05-04');
  });

  it('formats Hoy, Ayer and past dates cleanly', () => {
    expect(formatDateKeyLabel('2026-05-10', '2026-05-10')).toBe('Hoy');
    expect(formatDateKeyLabel('2026-05-09', '2026-05-10')).toBe('Ayer');
    expect(formatDateKeyLabel('2026-05-05', '2026-05-10')).toContain('5');
  });

  it('formats consecutive event intervals', () => {
    expect(formatEventInterval(20_000)).toBe('+<1 min');
    expect(formatEventInterval(45 * 60_000)).toBe('+45 min');
    expect(formatEventInterval(195 * 60_000)).toBe('+3 h 15 min');
  });

  it('computes daily summary totals and excludes soft-deleted events', () => {
    const deletedBottle: BabyEvent = {
      ...makeBottle('2026-05-09T18:00:00.000Z', 180),
      deletedAt: '2026-05-09T18:05:00.000Z',
    };
    const events: BabyEvent[] = [
      makeBottle('2026-05-09T10:00:00.000Z', 120),
      makeBottle('2026-05-09T13:15:00.000Z', 150),
      deletedBottle,
      makeDiaper('2026-05-09T11:00:00.000Z', 'pee'),
      makeDiaper('2026-05-09T14:00:00.000Z', 'both'),
      makeSleep(
        '2026-05-09T15:00:00.000Z',
        '2026-05-09T16:30:00.000Z',
        'nap',
      ),
      createBabyEvent({
        type: 'note',
        startedAt: '2026-05-09T17:00:00.000Z',
        payload: { text: 'Buen ánimo' },
      }),
    ];

    const summary = computeDailySummary(events, '2026-05-09', 'UTC');
    expect(summary.totalEvents).toBe(6);
    expect(summary.feeding.count).toBe(2);
    expect(summary.feeding.bottleTotalMl).toBe(270);
    expect(summary.diaper.total).toBe(2);
    expect(summary.diaper.pee).toBe(1);
    expect(summary.diaper.both).toBe(1);
    expect(summary.sleep.napCount).toBe(1);
    expect(summary.sleep.napMs).toBe(90 * 60_000);
    expect(summary.health.noteCount).toBe(1);
  });

  it('computes chronological timeSlots and per-category intervals', () => {
    const events: BabyEvent[] = [
      makeBottle('2026-05-09T07:10:00.000Z', 120),
      makeDiaper('2026-05-09T08:00:00.000Z', 'pee'),
      makeBottle('2026-05-09T10:25:00.000Z', 120),
      makeDiaper('2026-05-09T11:30:00.000Z', 'poo'),
      makeBottle('2026-05-09T13:40:00.000Z', 150),
    ];

    const feedingReport = getDailyReport(
      events,
      '2026-05-09',
      'feeding',
      'UTC',
    );

    expect(feedingReport.timeSlots).toEqual(['07:10', '10:25', '13:40']);
    expect(feedingReport.items).toHaveLength(3);
    // Newest-first in items: 13:40 (+3 h 15 min), 10:25 (+3 h 15 min), 07:10 (null)
    expect(feedingReport.items[0]?.timeLabel).toBe('13:40');
    expect(feedingReport.items[0]?.intervalLabel).toBe('+3 h 15 min');
    expect(feedingReport.items[1]?.timeLabel).toBe('10:25');
    expect(feedingReport.items[1]?.intervalLabel).toBe('+3 h 15 min');
    expect(feedingReport.items[2]?.timeLabel).toBe('07:10');
    expect(feedingReport.items[2]?.intervalLabel).toBeNull();

    // In 'all' mode, intervals are still computed per category independently.
    const allReport = getDailyReport(events, '2026-05-09', 'all', 'UTC');
    const secondDiaper = allReport.items.find(
      (item) => item.event.type === 'diaper' && item.timeLabel === '11:30',
    );
    expect(secondDiaper?.intervalLabel).toBe('+3 h 30 min');
  });

  it('aggregates 7-day weekly totals and daily averages', () => {
    const events: BabyEvent[] = [
      makeBottle('2026-05-10T10:00:00.000Z', 140),
      makeBottle('2026-05-09T10:00:00.000Z', 140),
      makeDiaper('2026-05-08T10:00:00.000Z', 'pee'),
      makeDiaper('2026-05-04T10:00:00.000Z', 'poo'),
      // Outside the 7-day window (8 days before 2026-05-10)
      makeBottle('2026-05-03T10:00:00.000Z', 200),
    ];

    const weekly = getWeeklyReport(events, '2026-05-10', 'UTC');
    expect(weekly.startDateKey).toBe('2026-05-04');
    expect(weekly.endDateKey).toBe('2026-05-10');
    expect(weekly.days).toHaveLength(7);
    expect(weekly.totals.feedingCount).toBe(2);
    expect(weekly.totals.bottleTotalMl).toBe(280);
    expect(weekly.totals.diaperTotal).toBe(2);
    expect(weekly.averages.bottleMlPerDay).toBe(40);
  });
});
