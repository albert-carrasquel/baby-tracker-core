import { describe, expect, it } from 'vitest';
import {
  createBabyCareMilestone,
  isFeedingOverdue,
  isValidBabyCareMilestone,
  reconcileCareMilestoneLww,
  softDeleteCareMilestone,
  sortCareMilestones,
  toggleCareMilestone,
  updateCareMilestone,
} from './careSchedule';

describe('careSchedule domain', () => {
  it('detects feeding overdue only when threshold is reached', () => {
    const start = '2026-05-10T10:00:00.000Z';
    const twoHoursLater = Date.parse('2026-05-10T12:00:00.000Z');
    const threeHoursLater = Date.parse('2026-05-10T13:00:00.000Z');

    expect(isFeedingOverdue(start, threeHoursLater, null)).toBe(false);
    expect(isFeedingOverdue(start, twoHoursLater, 3)).toBe(false);
    expect(isFeedingOverdue(start, threeHoursLater, 3)).toBe(true);
    expect(isFeedingOverdue(null, threeHoursLater, 3)).toBe(false);
  });

  it('creates, toggles with date, edits, soft-deletes, and resolves LWW', () => {
    const base = createBabyCareMilestone({
      stage: '2 meses',
      title: 'Vacunas de los 2 meses',
      now: new Date('2026-05-10T10:00:00.000Z'),
    });
    expect(base.completed).toBe(false);
    expect(base.completedDate).toBeNull();

    const done = toggleCareMilestone(
      base,
      '2026-05-10',
      new Date('2026-05-10T11:00:00.000Z'),
    );
    expect(done.completed).toBe(true);
    expect(done.completedDate).toBe('2026-05-10');

    const edited = updateCareMilestone(
      done,
      { note: 'Sin fiebre posterior' },
      new Date('2026-05-10T12:00:00.000Z'),
    );
    expect(edited.note).toBe('Sin fiebre posterior');

    const lww = reconcileCareMilestoneLww(base, edited);
    expect(lww.winner).toBe('remote');
    expect(lww.item.completed).toBe(true);

    const deleted = softDeleteCareMilestone(
      edited,
      new Date('2026-05-10T13:00:00.000Z'),
    );
    expect(deleted.deletedAt).toBe('2026-05-10T13:00:00.000Z');

    const pending = createBabyCareMilestone({
      stage: '4 meses',
      title: 'Control 4 meses',
    });
    const sorted = sortCareMilestones([done, pending]);
    expect(sorted[0]?.stage).toBe('4 meses');
    expect(sorted[1]?.stage).toBe('2 meses');
  });

  it('rejects dangerous keys in milestone deserialization', () => {
    const poisoned = JSON.parse(
      '{"id":"1","babyId":"b","stage":"1m","title":"x","completed":false,"completedDate":null,"note":null,"createdBy":"u","createdAt":"2026-05-10T10:00:00.000Z","updatedAt":"2026-05-10T10:00:00.000Z","deletedAt":null,"syncStatus":"pending","__proto__":{"polluted":true}}',
    ) as unknown;
    expect(isValidBabyCareMilestone(poisoned)).toBe(false);
  });
});
