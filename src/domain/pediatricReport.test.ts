import { describe, expect, it } from 'vitest';
import { createBabyEvent, type BabyEvent } from './babyEvent';
import {
  buildPediatricTextReport,
  formatBabyAge,
  isValidBirthDateKey,
} from './pediatricReport';

describe('pediatricReport domain', () => {
  it('validates birth date keys and formats exact baby age', () => {
    expect(isValidBirthDateKey('2026-05-01')).toBe(true);
    expect(isValidBirthDateKey('2026-02-30')).toBe(false);
    expect(formatBabyAge('2026-05-10', '2026-05-10')).toBe(
      'Recién nacido (0 días)',
    );
    expect(formatBabyAge('2026-05-05', '2026-05-10')).toBe('5 días');
    expect(formatBabyAge('2026-04-15', '2026-05-10')).toBe('3 sem. y 4 días');
    expect(formatBabyAge('2026-02-10', '2026-05-10')).toBe('3 meses');
    expect(formatBabyAge('2026-05-12', '2026-05-10')).toBeNull();
  });

  it('builds a clean WhatsApp-ready pediatric summary with growth and notes', () => {
    const events: BabyEvent[] = [
      createBabyEvent({
        type: 'feeding_bottle',
        startedAt: '2026-05-10T10:00:00.000Z',
        payload: { amountMl: 120, milkType: 'formula' },
      }),
      createBabyEvent({
        type: 'diaper',
        startedAt: '2026-05-10T11:00:00.000Z',
        payload: { diaperKind: 'both' },
      }),
      createBabyEvent({
        type: 'health_growth',
        startedAt: '2026-05-09T12:00:00.000Z',
        payload: { weightKg: 3.8, heightCm: 52 },
      }),
      createBabyEvent({
        type: 'note',
        startedAt: '2026-05-10T12:00:00.000Z',
        payload: { text: 'Consultar por vitamina D' },
      }),
    ];

    const text = buildPediatricTextReport({
      events,
      mode: 'day',
      dateKey: '2026-05-10',
      todayKey: '2026-05-10',
      birthDateKey: '2026-04-15',
      timeZone: 'UTC',
    });

    expect(text).toContain('Edad: 3 sem. y 4 días');
    expect(text).toContain('1 tomas');
    expect(text).toContain('120 ml');
    expect(text).toContain('3.8 kg · 52 cm');
    expect(text).toContain('Consultar por vitamina D');
  });
});
