import {
  validateBabyEvent,
  type BabyEvent,
  type BabyEventOf,
  type DiaperKind,
  type DiaperPayload,
} from './babyEvent';
import { nowIsoUtc } from './time';

export interface UpdateDiaperEventPatch {
  readonly diaperKind?: DiaperKind;
  readonly startedAt?: string;
  readonly note?: string;
  readonly now?: Date;
}

/**
 * S3-T1: Updates an active diaper event while preserving immutable identity
 * fields, bumping `updatedAt` (ISO UTC), and marking `syncStatus: 'pending'`.
 */
export function updateDiaperEvent(
  event: BabyEventOf<'diaper'>,
  patch: UpdateDiaperEventPatch,
): BabyEventOf<'diaper'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }

  const nextKind = patch.diaperKind ?? event.payload.diaperKind;
  const rawNote = patch.note !== undefined ? patch.note : event.payload.note;
  const trimmedNote = rawNote?.trim();

  const nextPayload: DiaperPayload =
    trimmedNote && trimmedNote.length > 0
      ? { diaperKind: nextKind, note: trimmedNote }
      : { diaperKind: nextKind };

  const updated: BabyEventOf<'diaper'> = {
    ...event,
    startedAt: patch.startedAt ?? event.startedAt,
    payload: nextPayload,
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };

  validateBabyEvent(updated);
  return updated;
}

/**
 * S3-T2 (CA-3): Soft-deletes any event by stamping `deletedAt` and `updatedAt`
 * with the current ISO UTC timestamp and marking `syncStatus: 'pending'` for
 * LWW synchronization without leaving orphan records.
 */
export function softDeleteEvent<T extends BabyEvent>(
  event: T,
  now: Date = new Date(),
): T {
  const timestamp = nowIsoUtc(now);
  const deleted: T = {
    ...event,
    deletedAt: timestamp,
    updatedAt: timestamp,
    syncStatus: 'pending',
  };

  validateBabyEvent(deleted);
  return deleted;
}
