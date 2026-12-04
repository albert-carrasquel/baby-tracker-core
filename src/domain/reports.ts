import {
  getActiveEventsForLocalDate,
  type BabyEvent,
  type BabyEventType,
} from './babyEvent';
import { sumIntervalsMs } from './feeding';
import { computeElapsedMs, formatDurationCompact } from './sleep';
import { formatLocalTimeHHMM } from './time';

export type ReportCategory = 'all' | 'feeding' | 'sleep' | 'diaper' | 'health';
export type EventReportCategory = Exclude<ReportCategory, 'all'>;

export const REPORT_CATEGORY_LABELS: Readonly<Record<ReportCategory, string>> = {
  all: 'Todos',
  feeding: 'Tomas',
  sleep: 'Sueño',
  diaper: 'Pañales',
  health: 'Salud',
};

export const REPORT_CATEGORIES: readonly ReportCategory[] = [
  'all',
  'feeding',
  'sleep',
  'diaper',
  'health',
];

export function getEventReportCategory(
  type: BabyEventType,
): EventReportCategory {
  if (
    type === 'feeding_breast' ||
    type === 'feeding_bottle' ||
    type === 'pumping'
  ) {
    return 'feeding';
  }
  if (type === 'sleep') {
    return 'sleep';
  }
  if (type === 'diaper') {
    return 'diaper';
  }
  return 'health';
}

const DATE_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Shifts a 'YYYY-MM-DD' calendar key by `deltaDays` using UTC calendar math
 * so DST transitions never skip or duplicate a day.
 */
export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid date key "${dateKey}".`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  const y = String(utcDate.getUTCFullYear());
  const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utcDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a 'YYYY-MM-DD' date key into a short Spanish label ("Hoy", "Ayer",
 * or "jue 3 dic").
 */
export function formatDateKeyLabel(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) {
    return 'Hoy';
  }
  if (dateKey === shiftLocalDateKey(todayKey, -1)) {
    return 'Ayer';
  }
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    return dateKey;
  }
  const utcDate = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0),
  );
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(utcDate);
}

/**
 * Formats a positive interval between two consecutive events of the same
 * category (e.g. "+3 h 15 min", "+45 min", "+<1 min").
 */
export function formatEventInterval(diffMs: number): string {
  if (!Number.isFinite(diffMs) || diffMs < 0) {
    return '+0 min';
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 1) {
    return '+<1 min';
  }
  return `+${formatDurationCompact(diffMs)}`;
}

export interface DailyReportSummary {
  readonly dateKey: string;
  readonly totalEvents: number;
  readonly feeding: {
    readonly count: number;
    readonly breastCount: number;
    readonly breastTotalMs: number;
    readonly bottleCount: number;
    readonly bottleTotalMl: number;
    readonly pumpingCount: number;
    readonly pumpingTotalMl: number;
  };
  readonly sleep: {
    readonly count: number;
    readonly totalMs: number;
    readonly napCount: number;
    readonly napMs: number;
    readonly nightCount: number;
    readonly nightMs: number;
  };
  readonly diaper: {
    readonly total: number;
    readonly pee: number;
    readonly poo: number;
    readonly both: number;
  };
  readonly health: {
    readonly total: number;
    readonly tempCount: number;
    readonly medCount: number;
    readonly growthCount: number;
    readonly noteCount: number;
  };
}

export interface ReportEventWithInterval {
  readonly event: BabyEvent;
  readonly category: EventReportCategory;
  readonly timeLabel: string;
  readonly intervalSincePrevMs: number | null;
  readonly intervalLabel: string | null;
}

export interface DailyReport {
  readonly dateKey: string;
  readonly category: ReportCategory;
  readonly summary: DailyReportSummary;
  /** Chronological (oldest-first) HH:mm times of the filtered events. */
  readonly timeSlots: readonly string[];
  /** Newest-first detailed items with interval from the previous event of the same category. */
  readonly items: readonly ReportEventWithInterval[];
}

export function computeDailySummary(
  events: readonly BabyEvent[],
  dateKey: string,
  timeZone?: string,
): DailyReportSummary {
  const dayEvents = getActiveEventsForLocalDate(events, dateKey, timeZone);

  let breastCount = 0;
  let breastTotalMs = 0;
  let bottleCount = 0;
  let bottleTotalMl = 0;
  let pumpingCount = 0;
  let pumpingTotalMl = 0;

  let sleepCount = 0;
  let sleepTotalMs = 0;
  let napCount = 0;
  let napMs = 0;
  let nightCount = 0;
  let nightMs = 0;

  let diaperPee = 0;
  let diaperPoo = 0;
  let diaperBoth = 0;

  let tempCount = 0;
  let medCount = 0;
  let growthCount = 0;
  let noteCount = 0;

  for (const event of dayEvents) {
    switch (event.type) {
      case 'feeding_breast': {
        breastCount += 1;
        breastTotalMs +=
          sumIntervalsMs(event.payload.left) +
          sumIntervalsMs(event.payload.right);
        break;
      }
      case 'feeding_bottle': {
        bottleCount += 1;
        bottleTotalMl += event.payload.amountMl;
        break;
      }
      case 'pumping': {
        pumpingCount += 1;
        if (event.payload.amountMl !== undefined) {
          pumpingTotalMl += event.payload.amountMl;
        }
        break;
      }
      case 'sleep': {
        sleepCount += 1;
        const durationMs =
          event.endedAt !== null
            ? computeElapsedMs(event.startedAt, event.endedAt)
            : 0;
        sleepTotalMs += durationMs;
        if (event.payload.kind === 'nap') {
          napCount += 1;
          napMs += durationMs;
        } else {
          nightCount += 1;
          nightMs += durationMs;
        }
        break;
      }
      case 'diaper': {
        if (event.payload.diaperKind === 'pee') {
          diaperPee += 1;
        } else if (event.payload.diaperKind === 'poo') {
          diaperPoo += 1;
        } else {
          diaperBoth += 1;
        }
        break;
      }
      case 'health_temp': {
        tempCount += 1;
        break;
      }
      case 'health_med': {
        medCount += 1;
        break;
      }
      case 'health_growth': {
        growthCount += 1;
        break;
      }
      case 'note': {
        noteCount += 1;
        break;
      }
    }
  }

  return {
    dateKey,
    totalEvents: dayEvents.length,
    feeding: {
      count: breastCount + bottleCount,
      breastCount,
      breastTotalMs,
      bottleCount,
      bottleTotalMl,
      pumpingCount,
      pumpingTotalMl,
    },
    sleep: {
      count: sleepCount,
      totalMs: sleepTotalMs,
      napCount,
      napMs,
      nightCount,
      nightMs,
    },
    diaper: {
      total: diaperPee + diaperPoo + diaperBoth,
      pee: diaperPee,
      poo: diaperPoo,
      both: diaperBoth,
    },
    health: {
      total: tempCount + medCount + growthCount + noteCount,
      tempCount,
      medCount,
      growthCount,
      noteCount,
    },
  };
}

/**
 * Builds the full daily report including category-filtered time slots and
 * consecutive intervals between events of the same category.
 */
export function getDailyReport(
  events: readonly BabyEvent[],
  dateKey: string,
  category: ReportCategory = 'all',
  timeZone?: string,
): DailyReport {
  const dayEvents = getActiveEventsForLocalDate(events, dateKey, timeZone);
  const summary = computeDailySummary(dayEvents, dateKey, timeZone);

  const filtered =
    category === 'all'
      ? dayEvents
      : dayEvents.filter(
          (event) => getEventReportCategory(event.type) === category,
        );

  // Sort oldest-first to compute intervals since the previous event of the same category.
  const ascending = [...filtered].sort((a, b) => {
    const diff = Date.parse(a.startedAt) - Date.parse(b.startedAt);
    if (diff !== 0) {
      return diff;
    }
    return Date.parse(a.createdAt) - Date.parse(b.createdAt);
  });

  const lastStartByCategory = new Map<EventReportCategory, number>();
  const enrichedAscending: ReportEventWithInterval[] = [];
  const timeSlots: string[] = [];

  for (const event of ascending) {
    const eventCategory = getEventReportCategory(event.type);
    const startMs = Date.parse(event.startedAt);
    const prevStartMs = lastStartByCategory.get(eventCategory);
    const intervalSincePrevMs =
      prevStartMs !== undefined ? Math.max(0, startMs - prevStartMs) : null;
    lastStartByCategory.set(eventCategory, startMs);

    const timeLabel = formatLocalTimeHHMM(event.startedAt, timeZone);
    timeSlots.push(timeLabel);

    enrichedAscending.push({
      event,
      category: eventCategory,
      timeLabel,
      intervalSincePrevMs,
      intervalLabel:
        intervalSincePrevMs !== null
          ? formatEventInterval(intervalSincePrevMs)
          : null,
    });
  }

  return {
    dateKey,
    category,
    summary,
    timeSlots,
    items: [...enrichedAscending].reverse(),
  };
}

export interface WeeklyReportSummary {
  readonly startDateKey: string;
  readonly endDateKey: string;
  /** 7 daily summaries ordered newest-first (endDateKey down to startDateKey). */
  readonly days: readonly DailyReportSummary[];
  readonly totals: {
    readonly feedingCount: number;
    readonly breastTotalMs: number;
    readonly bottleTotalMl: number;
    readonly sleepTotalMs: number;
    readonly diaperTotal: number;
    readonly healthTotal: number;
  };
  readonly averages: {
    readonly feedingPerDay: number;
    readonly bottleMlPerDay: number;
    readonly sleepMsPerDay: number;
    readonly diaperPerDay: number;
  };
}

export function getWeeklyReport(
  events: readonly BabyEvent[],
  endDateKey: string,
  timeZone?: string,
): WeeklyReportSummary {
  const days: DailyReportSummary[] = [];
  const startDateKey = shiftLocalDateKey(endDateKey, -6);

  let feedingCount = 0;
  let breastTotalMs = 0;
  let bottleTotalMl = 0;
  let sleepTotalMs = 0;
  let diaperTotal = 0;
  let healthTotal = 0;

  for (let offset = 0; offset < 7; offset += 1) {
    const dateKey = shiftLocalDateKey(endDateKey, -offset);
    const daily = computeDailySummary(events, dateKey, timeZone);
    days.push(daily);

    feedingCount += daily.feeding.count;
    breastTotalMs += daily.feeding.breastTotalMs;
    bottleTotalMl += daily.feeding.bottleTotalMl;
    sleepTotalMs += daily.sleep.totalMs;
    diaperTotal += daily.diaper.total;
    healthTotal += daily.health.total;
  }

  return {
    startDateKey,
    endDateKey,
    days,
    totals: {
      feedingCount,
      breastTotalMs,
      bottleTotalMl,
      sleepTotalMs,
      diaperTotal,
      healthTotal,
    },
    averages: {
      feedingPerDay: Math.round((feedingCount / 7) * 10) / 10,
      bottleMlPerDay: Math.round(bottleTotalMl / 7),
      sleepMsPerDay: Math.round(sleepTotalMs / 7),
      diaperPerDay: Math.round((diaperTotal / 7) * 10) / 10,
    },
  };
}
