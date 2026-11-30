import { describe, expect, it } from 'vitest';
import { softDeleteEvent } from './eventMutations';
import {
  createBottleEvent,
  createPumpingEvent,
  finalizeBreastTimer,
  getLastBreastSide,
  getLastFeedingSummary,
  getLastUsedBreastSide,
  pauseBreastSide,
  startOrResumeBreastSide,
  sumIntervalsMs,
  updateBottleEvent,
  updatePumpingEvent,
} from './feeding';

describe('feeding domain — dual breast intervals, bottle, pumping, and Ultima toma (S5)', () => {
  it('calculates real duration with pauses across independent left/right sides and detects last side (S5-T1 / CA-1)', () => {
    // Left: 10:00 -> 10:06 (6 min), paused 4 min, resumed 10:10 -> 10:14 (4 min) = 10 min total
    // Right: 10:07 -> 10:12 (5 min)
    let timer = startOrResumeBreastSide(null, 'left', new Date('2026-11-30T10:00:00.000Z'));
    timer = pauseBreastSide(timer, 'left', new Date('2026-11-30T10:06:00.000Z'));
    timer = startOrResumeBreastSide(timer, 'right', new Date('2026-11-30T10:07:00.000Z'));
    timer = startOrResumeBreastSide(timer, 'left', new Date('2026-11-30T10:10:00.000Z'));
    timer = pauseBreastSide(timer, 'right', new Date('2026-11-30T10:12:00.000Z'));

    // At 10:14, left is still running (open interval) -> last side is 'left'.
    const checkMs = Date.parse('2026-11-30T10:14:00.000Z');
    expect(sumIntervalsMs(timer.left, checkMs)).toBe(10 * 60_000);
    expect(sumIntervalsMs(timer.right, checkMs)).toBe(5 * 60_000);
    expect(getLastBreastSide(timer.left, timer.right)).toBe('left');

    const finalized = finalizeBreastTimer(timer, {
      note: 'buena prendida',
      now: new Date(checkMs),
    });
    expect(finalized.startedAt).toBe('2026-11-30T10:00:00.000Z');
    expect(finalized.endedAt).toBe('2026-11-30T10:14:00.000Z');
    expect(sumIntervalsMs(finalized.payload.left)).toBe(10 * 60_000);
    expect(sumIntervalsMs(finalized.payload.right)).toBe(5 * 60_000);
    expect(getLastUsedBreastSide([finalized])).toBe('left');
  });

  it('creates and updates bottle and pumping events (S5-T2)', () => {
    const bottle = createBottleEvent({
      amountMl: 90,
      milkType: 'formula',
      startedAt: '2026-11-30T12:00:00.000Z',
      now: new Date('2026-11-30T12:00:00.000Z'),
    });
    const updatedBottle = updateBottleEvent(bottle, {
      amountMl: 120,
      milkType: 'breast_milk',
      now: new Date('2026-11-30T12:05:00.000Z'),
    });
    expect(updatedBottle.payload).toEqual({
      amountMl: 120,
      milkType: 'breast_milk',
    });

    const pump = createPumpingEvent({
      amountMl: 70,
      durationSec: 900,
      side: 'both',
      startedAt: '2026-11-30T12:30:00.000Z',
      now: new Date('2026-11-30T12:30:00.000Z'),
    });
    const updatedPump = updatePumpingEvent(pump, {
      amountMl: 85,
      now: new Date('2026-11-30T12:35:00.000Z'),
    });
    expect(updatedPump.payload).toEqual({
      amountMl: 85,
      durationSec: 900,
      side: 'both',
    });
  });

  it('unifies Ultima toma across breast and bottle, ignoring pumping and deleted events (S5-T3 / CA-3)', () => {
    let t = startOrResumeBreastSide(null, 'right', new Date('2026-11-30T11:00:00.000Z'));
    const breast = finalizeBreastTimer(t, { now: new Date('2026-11-30T11:12:00.000Z') });

    const bottle = createBottleEvent({
      amountMl: 110,
      milkType: 'formula',
      startedAt: '2026-11-30T13:30:00.000Z',
      now: new Date('2026-11-30T13:30:00.000Z'),
    });
    const pump = createPumpingEvent({
      amountMl: 60,
      startedAt: '2026-11-30T13:50:00.000Z',
      now: new Date('2026-11-30T13:50:00.000Z'),
    });

    const nowMs = Date.parse('2026-11-30T14:00:00.000Z');
    const summary1 = getLastFeedingSummary([breast, bottle, pump], null, nowMs);
    expect(summary1.state).toBe('recent');
    if (summary1.state === 'recent') {
      expect(summary1.event.id).toBe(bottle.id);
      expect(summary1.elapsedText).toBe('hace 30 min');
      expect(summary1.detail).toBe('110 ml');
    }

    // Soft-deleting the bottle falls back immediately to the breast feeding.
    const deletedBottle = softDeleteEvent(bottle, new Date(nowMs));
    const summary2 = getLastFeedingSummary(
      [breast, deletedBottle, pump],
      null,
      nowMs,
    );
    expect(summary2.state).toBe('recent');
    if (summary2.state === 'recent') {
      expect(summary2.event.id).toBe(breast.id);
      expect(summary2.elapsedText).toBe('hace 3 h');
      expect(summary2.detail).toBe('Pecho Der');
    }
  });
});
