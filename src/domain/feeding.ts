import {
  createBabyEvent,
  isActiveEvent,
  isEventOfType,
  validateBabyEvent,
  type BabyEvent,
  type BabyEventOf,
  type BottleMilkType,
  type BreastSide,
  type FeedingBottlePayload,
  type FeedingBreastPayload,
  type PumpingPayload,
  type PumpingSide,
  type TimeInterval,
} from './babyEvent';
import {
  computeElapsedMs,
  formatDurationCompact,
  formatTimerClock,
} from './sleep';
import {
  formatElapsedSince,
  isValidIsoUtcTimestamp,
  nowIsoUtc,
} from './time';

export const BREAST_SIDE_LABELS: Readonly<Record<BreastSide, string>> = {
  left: 'Izquierdo',
  right: 'Derecho',
};

export const BREAST_SIDE_SHORT_LABELS: Readonly<Record<BreastSide, string>> = {
  left: 'Izq',
  right: 'Der',
};

export const BOTTLE_MILK_LABELS: Readonly<Record<BottleMilkType, string>> = {
  breast_milk: 'Leche materna',
  formula: 'Fórmula',
  other: 'Otro',
};

export const PUMPING_SIDE_LABELS: Readonly<Record<PumpingSide, string>> = {
  left: 'Izquierdo',
  right: 'Derecho',
  both: 'Ambos',
};

export interface ActiveBreastTimer {
  readonly id: 'feeding_breast';
  readonly startedAt: string;
  readonly left: readonly TimeInterval[];
  readonly right: readonly TimeInterval[];
}

function isValidIntervalRecord(value: unknown): value is TimeInterval {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  if (!isValidIsoUtcTimestamp(rec['start'])) {
    return false;
  }
  const end = rec['end'];
  if (end !== null) {
    if (!isValidIsoUtcTimestamp(end)) {
      return false;
    }
    if (Date.parse(end) < Date.parse(rec['start'])) {
      return false;
    }
  }
  return true;
}

export function isValidActiveBreastTimer(
  input: unknown,
): input is ActiveBreastTimer {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return false;
  }
  const rec = input as Record<string, unknown>;
  if (
    rec['id'] !== 'feeding_breast' ||
    !isValidIsoUtcTimestamp(rec['startedAt'])
  ) {
    return false;
  }
  const left = rec['left'];
  const right = rec['right'];
  if (!Array.isArray(left) || !Array.isArray(right)) {
    return false;
  }
  return left.every(isValidIntervalRecord) && right.every(isValidIntervalRecord);
}

export function isSideRunning(intervals: readonly TimeInterval[]): boolean {
  const last = intervals[intervals.length - 1];
  return last !== undefined && last.end === null;
}

/**
 * Starts or resumes an independent timer on `side` ('left' | 'right').
 */
export function startOrResumeBreastSide(
  timer: ActiveBreastTimer | null,
  side: BreastSide,
  now: Date = new Date(),
): ActiveBreastTimer {
  const nowIso = nowIsoUtc(now);
  const current: ActiveBreastTimer = timer ?? {
    id: 'feeding_breast',
    startedAt: nowIso,
    left: [],
    right: [],
  };

  if (isSideRunning(current[side])) {
    return current;
  }

  const nextIntervals: readonly TimeInterval[] = [
    ...current[side],
    { start: nowIso, end: null },
  ];

  return side === 'left'
    ? { ...current, left: nextIntervals }
    : { ...current, right: nextIntervals };
}

/**
 * Pauses the currently running interval on `side`, clamping `end >= start`.
 */
export function pauseBreastSide(
  timer: ActiveBreastTimer,
  side: BreastSide,
  now: Date = new Date(),
): ActiveBreastTimer {
  const intervals = timer[side];
  if (!isSideRunning(intervals)) {
    return timer;
  }

  const nowIso = nowIsoUtc(now);
  const nextIntervals = intervals.map((item, idx) => {
    if (idx !== intervals.length - 1 || item.end !== null) {
      return item;
    }
    const endIso =
      Date.parse(nowIso) < Date.parse(item.start) ? item.start : nowIso;
    return { start: item.start, end: endIso };
  });

  return side === 'left'
    ? { ...timer, left: nextIntervals }
    : { ...timer, right: nextIntervals };
}

/**
 * Sums real elapsed duration across all intervals for a side, accounting for
 * pauses and surviving app close/screen lock (CA-1).
 */
export function sumIntervalsMs(
  intervals: readonly TimeInterval[],
  nowMs: number = Date.now(),
): number {
  let total = 0;
  for (const interval of intervals) {
    total += computeElapsedMs(
      interval.start,
      interval.end !== null ? interval.end : nowMs,
    );
  }
  return total;
}

/**
 * Determines the last breast side used according to the most recent interval
 * in the session (Sec. 3.1 of docs/spec.md).
 */
export function getLastBreastSide(
  left: readonly TimeInterval[],
  right: readonly TimeInterval[],
): BreastSide | null {
  let bestSide: BreastSide | null = null;
  let bestRank = -Infinity;
  let bestStart = -Infinity;

  const inspect = (side: BreastSide, list: readonly TimeInterval[]) => {
    for (const item of list) {
      const startMs = Date.parse(item.start);
      // An active (open) interval is strictly more recent than closed ones.
      const rankMs = item.end === null ? Number.MAX_SAFE_INTEGER : Date.parse(item.end);
      if (rankMs > bestRank || (rankMs === bestRank && startMs > bestStart)) {
        bestSide = side;
        bestRank = rankMs;
        bestStart = startMs;
      }
    }
  };

  inspect('left', left);
  inspect('right', right);
  return bestSide;
}

function closeOpenIntervals(
  intervals: readonly TimeInterval[],
  endIso: string,
): TimeInterval[] {
  return intervals.map((item) => {
    if (item.end !== null) {
      return item;
    }
    const clampedEnd =
      Date.parse(endIso) < Date.parse(item.start) ? item.start : endIso;
    return { start: item.start, end: clampedEnd };
  });
}

export function finalizeBreastTimer(
  timer: ActiveBreastTimer,
  options: {
    readonly note?: string;
    readonly babyId?: string;
    readonly createdBy?: string;
    readonly now?: Date;
  } = {},
): BabyEventOf<'feeding_breast'> {
  const endIso = nowIsoUtc(options.now);
  const left = closeOpenIntervals(timer.left, endIso);
  const right = closeOpenIntervals(timer.right, endIso);

  const trimmedNote = options.note?.trim();
  const payload: FeedingBreastPayload =
    trimmedNote && trimmedNote.length > 0
      ? { left, right, note: trimmedNote }
      : { left, right };

  const endedAt =
    Date.parse(endIso) < Date.parse(timer.startedAt) ? timer.startedAt : endIso;

  return createBabyEvent({
    type: 'feeding_breast',
    startedAt: timer.startedAt,
    endedAt,
    payload,
    babyId: options.babyId,
    createdBy: options.createdBy,
    now: options.now,
  });
}

export function updateBreastEvent(
  event: BabyEventOf<'feeding_breast'>,
  patch: { readonly note?: string; readonly now?: Date },
): BabyEventOf<'feeding_breast'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }
  const trimmedNote = patch.note?.trim();
  const nextPayload: FeedingBreastPayload =
    trimmedNote && trimmedNote.length > 0
      ? { left: event.payload.left, right: event.payload.right, note: trimmedNote }
      : { left: event.payload.left, right: event.payload.right };

  const updated: BabyEventOf<'feeding_breast'> = {
    ...event,
    payload: nextPayload,
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };
  validateBabyEvent(updated);
  return updated;
}

/* ------------------------------------------------------------------ */
/*  Bottle & Pumping factories + edits (S5-T2)                        */
/* ------------------------------------------------------------------ */

export function createBottleEvent(input: {
  readonly amountMl: number;
  readonly milkType: BottleMilkType;
  readonly startedAt?: string;
  readonly note?: string;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly now?: Date;
}): BabyEventOf<'feeding_bottle'> {
  const trimmedNote = input.note?.trim();
  const payload: FeedingBottlePayload =
    trimmedNote && trimmedNote.length > 0
      ? { amountMl: input.amountMl, milkType: input.milkType, note: trimmedNote }
      : { amountMl: input.amountMl, milkType: input.milkType };

  return createBabyEvent({
    type: 'feeding_bottle',
    payload,
    startedAt: input.startedAt,
    babyId: input.babyId,
    createdBy: input.createdBy,
    now: input.now,
  });
}

export function updateBottleEvent(
  event: BabyEventOf<'feeding_bottle'>,
  patch: {
    readonly amountMl?: number;
    readonly milkType?: BottleMilkType;
    readonly startedAt?: string;
    readonly note?: string;
    readonly now?: Date;
  },
): BabyEventOf<'feeding_bottle'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }
  const amountMl = patch.amountMl ?? event.payload.amountMl;
  const milkType = patch.milkType ?? event.payload.milkType;
  const rawNote = patch.note !== undefined ? patch.note : event.payload.note;
  const trimmedNote = rawNote?.trim();

  const payload: FeedingBottlePayload =
    trimmedNote && trimmedNote.length > 0
      ? { amountMl, milkType, note: trimmedNote }
      : { amountMl, milkType };

  const updated: BabyEventOf<'feeding_bottle'> = {
    ...event,
    startedAt: patch.startedAt ?? event.startedAt,
    payload,
    updatedAt: nowIsoUtc(patch.now),
    syncStatus: 'pending',
  };
  validateBabyEvent(updated);
  return updated;
}

export function createPumpingEvent(input: {
  readonly amountMl?: number;
  readonly durationSec?: number;
  readonly side?: PumpingSide;
  readonly startedAt?: string;
  readonly note?: string;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly now?: Date;
}): BabyEventOf<'pumping'> {
  const trimmedNote = input.note?.trim();
  const payload: PumpingPayload = {
    ...(input.amountMl !== undefined ? { amountMl: input.amountMl } : {}),
    ...(input.durationSec !== undefined ? { durationSec: input.durationSec } : {}),
    ...(input.side !== undefined ? { side: input.side } : {}),
    ...(trimmedNote && trimmedNote.length > 0 ? { note: trimmedNote } : {}),
  };

  return createBabyEvent({
    type: 'pumping',
    payload,
    startedAt: input.startedAt,
    babyId: input.babyId,
    createdBy: input.createdBy,
    now: input.now,
  });
}

export function updatePumpingEvent(
  event: BabyEventOf<'pumping'>,
  patch: {
    readonly amountMl?: number;
    readonly durationSec?: number;
    readonly side?: PumpingSide;
    readonly startedAt?: string;
    readonly note?: string;
    readonly now?: Date;
  },
): BabyEventOf<'pumping'> {
  if (event.deletedAt !== null) {
    throw new Error('Cannot edit a soft-deleted event.');
  }
  const amountMl =
    patch.amountMl !== undefined ? patch.amountMl : event.payload.amountMl;
  const durationSec =
    patch.durationSec !== undefined
      ? patch.durationSec
      : event.payload.durationSec;
  const side = patch.side !== undefined ? patch.side : event.payload.side;
  const rawNote = patch.note !== undefined ? patch.note : event.payload.note;
  const trimmedNote = rawNote?.trim();

  const payload: PumpingPayload = {
    ...(amountMl !== undefined ? { amountMl } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(side !== undefined ? { side } : {}),
    ...(trimmedNote && trimmedNote.length > 0 ? { note: trimmedNote } : {}),
  };

  const updated: BabyEventOf<'pumping'> = {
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
/*  Unified "Última toma" & last breast side selectors (S5-T3)        */
/* ------------------------------------------------------------------ */

export function getLastUsedBreastSide(
  events: readonly BabyEvent[],
  activeTimer: ActiveBreastTimer | null = null,
): BreastSide | null {
  if (activeTimer !== null) {
    const activeSide = getLastBreastSide(activeTimer.left, activeTimer.right);
    if (activeSide !== null) {
      return activeSide;
    }
  }

  let latest: BabyEventOf<'feeding_breast'> | null = null;
  let latestStartMs = -Infinity;
  for (const event of events) {
    if (!isActiveEvent(event) || !isEventOfType(event, 'feeding_breast')) {
      continue;
    }
    const startMs = Date.parse(event.startedAt);
    if (startMs > latestStartMs) {
      latest = event;
      latestStartMs = startMs;
    }
  }

  if (latest === null) {
    return null;
  }
  return getLastBreastSide(latest.payload.left, latest.payload.right);
}

export type LastFeedingSummary =
  | { readonly state: 'none' }
  | {
      readonly state: 'active';
      readonly timer: ActiveBreastTimer;
      readonly elapsedText: string;
      readonly clockText: string;
      readonly lastSide: BreastSide | null;
      readonly detail: string;
    }
  | {
      readonly state: 'recent';
      readonly event: BabyEventOf<'feeding_breast'> | BabyEventOf<'feeding_bottle'>;
      readonly elapsedText: string;
      readonly detail: string;
    };

export function getLastFeedingSummary(
  events: readonly BabyEvent[],
  activeTimer: ActiveBreastTimer | null,
  nowMs: number = Date.now(),
): LastFeedingSummary {
  if (activeTimer !== null) {
    const totalMs =
      sumIntervalsMs(activeTimer.left, nowMs) +
      sumIntervalsMs(activeTimer.right, nowMs);
    const lastSide = getLastBreastSide(activeTimer.left, activeTimer.right);
    return {
      state: 'active',
      timer: activeTimer,
      elapsedText: formatDurationCompact(totalMs),
      clockText: formatTimerClock(totalMs),
      lastSide,
      detail: lastSide
        ? `Pecho ${BREAST_SIDE_SHORT_LABELS[lastSide]}`
        : 'Pecho',
    };
  }

  let latest:
    | BabyEventOf<'feeding_breast'>
    | BabyEventOf<'feeding_bottle'>
    | null = null;
  let latestStartMs = -Infinity;

  for (const event of events) {
    if (!isActiveEvent(event)) {
      continue;
    }
    if (
      !isEventOfType(event, 'feeding_breast') &&
      !isEventOfType(event, 'feeding_bottle')
    ) {
      continue;
    }
    const startMs = Date.parse(event.startedAt);
    if (startMs > latestStartMs) {
      latest = event;
      latestStartMs = startMs;
    }
  }

  if (latest === null) {
    return { state: 'none' };
  }

  const elapsedText = formatElapsedSince(latest.startedAt, nowMs);
  if (latest.type === 'feeding_bottle') {
    return {
      state: 'recent',
      event: latest,
      elapsedText,
      detail: `${latest.payload.amountMl} ml`,
    };
  }

  const lastSide = getLastBreastSide(latest.payload.left, latest.payload.right);
  return {
    state: 'recent',
    event: latest,
    elapsedText,
    detail: lastSide ? `Pecho ${BREAST_SIDE_SHORT_LABELS[lastSide]}` : 'Pecho',
  };
}
