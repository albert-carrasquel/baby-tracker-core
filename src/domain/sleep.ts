import {
  createBabyEvent,
  isActiveEvent,
  isEventOfType,
  validateBabyEvent,
  type BabyEvent,
  type BabyEventOf,
  type SleepKind,
  type SleepPayload,
} from './babyEvent';
import {
  formatElapsedSince,
  isValidIsoUtcTimestamp,
  nowIsoUtc,
} from './time';

export const SLEEP_KIND_LABELS: Readonly<Record<SleepKind, string>> = {
  nap: 'Siesta',
  night: 'Nocturno',
};

export const SLEEP_KIND_ICONS: Readonly<Record<SleepKind, string>> = {
  nap: '🌤️',
  night: '🌙',
};

export interface ActiveSleepTimer {
  readonly id: 'sleep';
  readonly startedAt: string;
  readonly kind: SleepKind;
}

export function isValidActiveSleepTimer(
  input: unknown,
): input is ActiveSleepTimer {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return false;
  }
  const rec = input as Record<string, unknown>;
  return (
    rec['id'] === 'sleep' &&
    isValidIsoUtcTimestamp(rec['startedAt']) &&
    (rec['kind'] === 'nap' || rec['kind'] === 'night')
  );
}

export function createActiveSleepTimer(
  kind: SleepKind,
  now: Date = new Date(),
): ActiveSleepTimer {
  return {
    id: 'sleep',
    startedAt: nowIsoUtc(now),
    kind,
  };
}

/**
 * Computes real elapsed duration in ms strictly by timestamp difference
 * (`end - start`), surviving app close or screen lock (CA-1).
 */
export function computeElapsedMs(
  startedAtIso: string,
  endedAtOrNowMs: string | number,
): number {
  const startMs = Date.parse(startedAtIso);
  const endMs =
    typeof endedAtOrNowMs === 'number'
      ? endedAtOrNowMs
      : Date.parse(endedAtOrNowMs);

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new Error('Invalid timestamps passed to computeElapsedMs.');
  }
  return Math.max(0, endMs - startMs);
}

/**
 * Formats a duration in compact Spanish (e.g. "< 1 min", "45 min", "1 h 20 min", "8 h").
 */
export function formatDurationCompact(durationMs: number): string {
  const safeMs = Math.max(0, durationMs);
  const totalMinutes = Math.floor(safeMs / 60_000);
  if (totalMinutes < 1) {
    return '< 1 min';
  }
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  return remMinutes === 0 ? `${hours} h` : `${hours} h ${remMinutes} min`;
}

/**
 * Formats a live running timer as MM:SS or H:MM:SS.
 */
export function formatTimerClock(durationMs: number): string {
  const totalSeconds = Math.floor(Math.max(0, durationMs) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export interface CreateSleepEventInput {
  readonly kind: SleepKind;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly note?: string;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly now?: Date;
}

export function createSleepEvent(
  input: CreateSleepEventInput,
): BabyEventOf<'sleep'> {
  const trimmedNote = input.note?.trim();
  const payload: SleepPayload =
    trimmedNote && trimmedNote.length > 0
      ? { kind: input.kind, note: trimmedNote }
      : { kind: input.kind };

  return createBabyEvent({
    type: 'sleep',
    payload,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    babyId: input.babyId,
    createdBy: input.createdBy,
    now: input.now,
  });
}

export function finalizeSleepTimer(
  timer: ActiveSleepTimer,
  options: {
    readonly endedAt?: string;
    readonly note?: string;
    readonly babyId?: string;
    readonly createdBy?: string;
    readonly now?: Date;
  } = {},
): BabyEventOf<'sleep'> {
  const endedAt = options.endedAt ?? nowIsoUtc(options.now);
  return createSleepEvent({
    kind: timer.kind,
    startedAt: timer.startedAt,
    endedAt,
    note: options.note,
    babyId: options.babyId,
    createdBy: options.createdBy,
    now: options.now,
  });
}

export interface UpdateSleepEventPatch {
  readonly kind?: SleepKind;
  readonly startedAt?: string;
  readonly endedAt?: string;
  readonly note?: string;
  readonly now?: Date;
}

export function updateSleepEvent(
  event: BabyEventOf<'sleep'>,
  patch: UpdateSleepEventPatch,
): BabyEventOf<'sleep'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }

  const nextKind = patch.kind ?? event.payload.kind;
  const rawNote = patch.note !== undefined ? patch.note : event.payload.note;
  const trimmedNote = rawNote?.trim();

  const nextPayload: SleepPayload =
    trimmedNote && trimmedNote.length > 0
      ? { kind: nextKind, note: trimmedNote }
      : { kind: nextKind };

  const updated: BabyEventOf<'sleep'> = {
    ...event,
    startedAt: patch.startedAt ?? event.startedAt,
    endedAt: patch.endedAt ?? event.endedAt,
    payload: nextPayload,
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };

  validateBabyEvent(updated);
  return updated;
}

export type SleepStatusSummary =
  | { readonly state: 'none' }
  | {
      readonly state: 'sleeping';
      readonly timer: ActiveSleepTimer;
      readonly elapsedText: string;
      readonly clockText: string;
      readonly kindLabel: string;
    }
  | {
      readonly state: 'awake';
      readonly lastSleep: BabyEventOf<'sleep'>;
      readonly wakeElapsedText: string;
      readonly lastSleepDurationText: string;
      readonly kindLabel: string;
    };

/**
 * Computes current sleep/wake status for the home card:
 * - If a sleep timer is active: returns live sleeping duration.
 * - Otherwise: finds the most recent active completed sleep by `endedAt`
 *   (wake-up time) and computes current wake window + last sleep duration.
 */
export function getSleepStatusSummary(
  events: readonly BabyEvent[],
  activeTimer: ActiveSleepTimer | null,
  nowMs: number = Date.now(),
): SleepStatusSummary {
  if (activeTimer !== null) {
    const elapsedMs = computeElapsedMs(activeTimer.startedAt, nowMs);
    return {
      state: 'sleeping',
      timer: activeTimer,
      elapsedText: formatDurationCompact(elapsedMs),
      clockText: formatTimerClock(elapsedMs),
      kindLabel: SLEEP_KIND_LABELS[activeTimer.kind],
    };
  }

  let latestCompleted: BabyEventOf<'sleep'> | null = null;
  let latestEndMs = -Infinity;

  for (const event of events) {
    if (!isActiveEvent(event) || !isEventOfType(event, 'sleep')) {
      continue;
    }
    if (event.endedAt === null) {
      continue;
    }
    const endMs = Date.parse(event.endedAt);
    if (endMs > latestEndMs) {
      latestCompleted = event;
      latestEndMs = endMs;
    }
  }

  if (latestCompleted === null || latestCompleted.endedAt === null) {
    return { state: 'none' };
  }

  const sleepDurationMs = computeElapsedMs(
    latestCompleted.startedAt,
    latestCompleted.endedAt,
  );

  return {
    state: 'awake',
    lastSleep: latestCompleted,
    wakeElapsedText: formatElapsedSince(latestCompleted.endedAt, nowMs),
    lastSleepDurationText: formatDurationCompact(sleepDurationMs),
    kindLabel: SLEEP_KIND_LABELS[latestCompleted.payload.kind],
  };
}
