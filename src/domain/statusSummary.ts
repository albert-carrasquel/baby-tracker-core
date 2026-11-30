import {
  isActiveEvent,
  isEventOfType,
  type BabyEvent,
  type BabyEventOf,
  type BabyEventType,
  type DiaperKind,
} from './babyEvent';
import { formatElapsedSince } from './time';

export const DIAPER_KIND_LABELS: Readonly<Record<DiaperKind, string>> = {
  pee: 'Pis',
  poo: 'Caca',
  both: 'Pis y caca',
};

export const DIAPER_KIND_ICONS: Readonly<Record<DiaperKind, string>> = {
  pee: '💧',
  poo: '💩',
  both: '💧💩',
};

export interface LastDiaperSummary {
  readonly event: BabyEventOf<'diaper'>;
  readonly elapsedText: string;
  readonly kindLabel: string;
}

/**
 * Returns the most recent active (non-deleted) event of a given type, ordered
 * by `startedAt` (tie-breaking by `createdAt`).
 */
export function getLatestActiveEventByType<T extends BabyEventType>(
  events: readonly BabyEvent[],
  type: T,
): BabyEventOf<T> | null {
  let latest: BabyEventOf<T> | null = null;
  let latestStartMs = -Infinity;
  let latestCreatedMs = -Infinity;

  for (const event of events) {
    if (!isActiveEvent(event) || !isEventOfType(event, type)) {
      continue;
    }
    const startMs = Date.parse(event.startedAt);
    const createdMs = Date.parse(event.createdAt);
    if (
      startMs > latestStartMs ||
      (startMs === latestStartMs && createdMs > latestCreatedMs)
    ) {
      latest = event;
      latestStartMs = startMs;
      latestCreatedMs = createdMs;
    }
  }

  return latest;
}

/**
 * Computes the live "Último pañal" card summary from active events.
 */
export function getLastDiaperSummary(
  events: readonly BabyEvent[],
  nowMs: number = Date.now(),
): LastDiaperSummary | null {
  const latest = getLatestActiveEventByType(events, 'diaper');
  if (latest === null) {
    return null;
  }

  return {
    event: latest,
    elapsedText: formatElapsedSince(latest.startedAt, nowMs),
    kindLabel: DIAPER_KIND_LABELS[latest.payload.diaperKind],
  };
}
