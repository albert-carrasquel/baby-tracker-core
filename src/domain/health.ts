import {
  createBabyEvent,
  isActiveEvent,
  isEventOfType,
  validateBabyEvent,
  type BabyEvent,
  type BabyEventOf,
  type HealthGrowthPayload,
  type HealthMedPayload,
  type HealthTempPayload,
  type NotePayload,
} from './babyEvent';
import { nowIsoUtc } from './time';

/* ------------------------------------------------------------------ */
/*  Temperature (health_temp)                                         */
/* ------------------------------------------------------------------ */

export function createTempEvent(input: {
  readonly tempC: number;
  readonly startedAt?: string;
  readonly note?: string;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly now?: Date;
}): BabyEventOf<'health_temp'> {
  const trimmedNote = input.note?.trim();
  const payload: HealthTempPayload =
    trimmedNote && trimmedNote.length > 0
      ? { tempC: input.tempC, note: trimmedNote }
      : { tempC: input.tempC };

  return createBabyEvent({
    type: 'health_temp',
    payload,
    startedAt: input.startedAt,
    babyId: input.babyId,
    createdBy: input.createdBy,
    now: input.now,
  });
}

export function updateTempEvent(
  event: BabyEventOf<'health_temp'>,
  patch: {
    readonly tempC?: number;
    readonly startedAt?: string;
    readonly note?: string;
    readonly now?: Date;
  },
): BabyEventOf<'health_temp'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }
  const tempC = patch.tempC ?? event.payload.tempC;
  const rawNote = patch.note !== undefined ? patch.note : event.payload.note;
  const trimmedNote = rawNote?.trim();

  const payload: HealthTempPayload =
    trimmedNote && trimmedNote.length > 0
      ? { tempC, note: trimmedNote }
      : { tempC };

  const updated: BabyEventOf<'health_temp'> = {
    ...event,
    startedAt: patch.startedAt ?? event.startedAt,
    payload,
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };
  validateBabyEvent(updated);
  return updated;
}

/* ------------------------------------------------------------------ */
/*  Medication (health_med)                                           */
/* ------------------------------------------------------------------ */

export function createMedEvent(input: {
  readonly medName: string;
  readonly dose: string;
  readonly startedAt?: string;
  readonly note?: string;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly now?: Date;
}): BabyEventOf<'health_med'> {
  const medName = input.medName.trim();
  const dose = input.dose.trim();
  const trimmedNote = input.note?.trim();
  const payload: HealthMedPayload =
    trimmedNote && trimmedNote.length > 0
      ? { medName, dose, note: trimmedNote }
      : { medName, dose };

  return createBabyEvent({
    type: 'health_med',
    payload,
    startedAt: input.startedAt,
    babyId: input.babyId,
    createdBy: input.createdBy,
    now: input.now,
  });
}

export function updateMedEvent(
  event: BabyEventOf<'health_med'>,
  patch: {
    readonly medName?: string;
    readonly dose?: string;
    readonly startedAt?: string;
    readonly note?: string;
    readonly now?: Date;
  },
): BabyEventOf<'health_med'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }
  const medName = (patch.medName ?? event.payload.medName).trim();
  const dose = (patch.dose ?? event.payload.dose).trim();
  const rawNote = patch.note !== undefined ? patch.note : event.payload.note;
  const trimmedNote = rawNote?.trim();

  const payload: HealthMedPayload =
    trimmedNote && trimmedNote.length > 0
      ? { medName, dose, note: trimmedNote }
      : { medName, dose };

  const updated: BabyEventOf<'health_med'> = {
    ...event,
    startedAt: patch.startedAt ?? event.startedAt,
    payload,
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };
  validateBabyEvent(updated);
  return updated;
}

/* ------------------------------------------------------------------ */
/*  Growth (health_growth)                                            */
/* ------------------------------------------------------------------ */

export function createGrowthEvent(input: {
  readonly weightKg?: number;
  readonly heightCm?: number;
  readonly startedAt?: string;
  readonly note?: string;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly now?: Date;
}): BabyEventOf<'health_growth'> {
  const trimmedNote = input.note?.trim();
  const payload: HealthGrowthPayload = {
    ...(input.weightKg !== undefined ? { weightKg: input.weightKg } : {}),
    ...(input.heightCm !== undefined ? { heightCm: input.heightCm } : {}),
    ...(trimmedNote && trimmedNote.length > 0 ? { note: trimmedNote } : {}),
  };

  return createBabyEvent({
    type: 'health_growth',
    payload,
    startedAt: input.startedAt,
    babyId: input.babyId,
    createdBy: input.createdBy,
    now: input.now,
  });
}

export function updateGrowthEvent(
  event: BabyEventOf<'health_growth'>,
  patch: {
    readonly weightKg?: number;
    readonly heightCm?: number;
    readonly startedAt?: string;
    readonly note?: string;
    readonly now?: Date;
  },
): BabyEventOf<'health_growth'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }
  const weightKg =
    patch.weightKg !== undefined ? patch.weightKg : event.payload.weightKg;
  const heightCm =
    patch.heightCm !== undefined ? patch.heightCm : event.payload.heightCm;
  const rawNote = patch.note !== undefined ? patch.note : event.payload.note;
  const trimmedNote = rawNote?.trim();

  const payload: HealthGrowthPayload = {
    ...(weightKg !== undefined ? { weightKg } : {}),
    ...(heightCm !== undefined ? { heightCm } : {}),
    ...(trimmedNote && trimmedNote.length > 0 ? { note: trimmedNote } : {}),
  };

  const updated: BabyEventOf<'health_growth'> = {
    ...event,
    startedAt: patch.startedAt ?? event.startedAt,
    payload,
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };
  validateBabyEvent(updated);
  return updated;
}

/**
 * Returns active growth measurements sorted newest-first for simple
 * chronological tracking (no v2+ clinical charts).
 */
export function getGrowthHistory(
  events: readonly BabyEvent[],
): BabyEventOf<'health_growth'>[] {
  return events
    .filter(
      (event): event is BabyEventOf<'health_growth'> =>
        isActiveEvent(event) && isEventOfType(event, 'health_growth'),
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

/* ------------------------------------------------------------------ */
/*  Pediatric Note (note)                                             */
/* ------------------------------------------------------------------ */

export function createNoteEvent(input: {
  readonly text: string;
  readonly startedAt?: string;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly now?: Date;
}): BabyEventOf<'note'> {
  const payload: NotePayload = { text: input.text.trim() };
  return createBabyEvent({
    type: 'note',
    payload,
    startedAt: input.startedAt,
    babyId: input.babyId,
    createdBy: input.createdBy,
    now: input.now,
  });
}

export function updateNoteEvent(
  event: BabyEventOf<'note'>,
  patch: {
    readonly text?: string;
    readonly startedAt?: string;
    readonly now?: Date;
  },
): BabyEventOf<'note'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }
  const text = (patch.text ?? event.payload.text).trim();
  const updated: BabyEventOf<'note'> = {
    ...event,
    startedAt: patch.startedAt ?? event.startedAt,
    payload: { text },
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };
  validateBabyEvent(updated);
  return updated;
}
