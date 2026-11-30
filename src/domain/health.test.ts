import { describe, expect, it } from 'vitest';
import { softDeleteEvent } from './eventMutations';
import {
  createGrowthEvent,
  createMedEvent,
  createNoteEvent,
  createTempEvent,
  getGrowthHistory,
  updateGrowthEvent,
  updateMedEvent,
  updateNoteEvent,
  updateTempEvent,
} from './health';

describe('health, growth, and notes domain (S6-T1 / S6-T2)', () => {
  it('creates and updates temperature and medication events (S6-T1)', () => {
    const temp = createTempEvent({
      tempC: 37.2,
      startedAt: '2026-11-30T14:00:00.000Z',
      now: new Date('2026-11-30T14:00:00.000Z'),
    });
    const updatedTemp = updateTempEvent(temp, {
      tempC: 36.7,
      note: 'control 1h despues',
      now: new Date('2026-11-30T15:00:00.000Z'),
    });
    expect(updatedTemp.payload).toEqual({
      tempC: 36.7,
      note: 'control 1h despues',
    });

    const med = createMedEvent({
      medName: '  Vitamina D  ',
      dose: '  400 UI  ',
      startedAt: '2026-11-30T14:10:00.000Z',
      now: new Date('2026-11-30T14:10:00.000Z'),
    });
    expect(med.payload).toEqual({ medName: 'Vitamina D', dose: '400 UI' });

    const updatedMed = updateMedEvent(med, {
      dose: '2 gotas',
      now: new Date('2026-11-30T14:15:00.000Z'),
    });
    expect(updatedMed.payload).toEqual({ medName: 'Vitamina D', dose: '2 gotas' });
  });

  it('tracks growth history chronologically, supports edits, and excludes soft-deleted items (S6-T2)', () => {
    const g1 = createGrowthEvent({
      weightKg: 3.8,
      heightCm: 52,
      startedAt: '2026-11-10T12:00:00.000Z',
      now: new Date('2026-11-10T12:00:00.000Z'),
    });
    const g2 = createGrowthEvent({
      weightKg: 4.35,
      heightCm: 54.5,
      startedAt: '2026-11-28T12:00:00.000Z',
      now: new Date('2026-11-28T12:00:00.000Z'),
    });
    const g2Edited = updateGrowthEvent(g2, {
      weightKg: 4.4,
      now: new Date('2026-11-28T12:05:00.000Z'),
    });

    const history = getGrowthHistory([g1, g2Edited]);
    expect(history.map((e) => e.id)).toEqual([g2.id, g1.id]);
    expect(history[0]?.payload.weightKg).toBe(4.4);

    const deletedG2 = softDeleteEvent(g2Edited, new Date('2026-11-30T15:00:00.000Z'));
    expect(getGrowthHistory([g1, deletedG2]).map((e) => e.id)).toEqual([g1.id]);
  });

  it('creates and edits pediatric notes and rejects invalid payloads', () => {
    const note = createNoteEvent({
      text: '  Preguntar por vacuna de los 2 meses  ',
      now: new Date('2026-11-30T14:00:00.000Z'),
    });
    expect(note.payload.text).toBe('Preguntar por vacuna de los 2 meses');

    const edited = updateNoteEvent(note, {
      text: 'Llevar carnet de vacunas',
      now: new Date('2026-11-30T14:05:00.000Z'),
    });
    expect(edited.payload.text).toBe('Llevar carnet de vacunas');

    expect(() => createTempEvent({ tempC: 50 })).toThrow();
    expect(() => createMedEvent({ medName: '', dose: '1 ml' })).toThrow();
    expect(() => createGrowthEvent({})).toThrow();
    expect(() => createNoteEvent({ text: '   ' })).toThrow();
  });
});
