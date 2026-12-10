import type { BabyEvent } from './babyEvent';
import { getGrowthHistory } from './health';
import {
  formatDateKeyLabel,
  getDailyReport,
  getWeeklyReport,
  type DailyReportSummary,
  type WeeklyReportSummary,
} from './reports';
import { formatDurationCompact } from './sleep';
import { toLocalDateKey } from './time';

export const BIRTH_DATE_STORAGE_KEY = 'baby-tracker-birth-date';
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidBirthDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_REGEX.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

export function readStoredBirthDate(storage?: Storage): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(BIRTH_DATE_STORAGE_KEY);
    return isValidBirthDateKey(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function persistBirthDate(
  storage: Storage | undefined,
  birthDateKey: string | null,
): void {
  if (!storage) return;
  try {
    if (birthDateKey === null || !isValidBirthDateKey(birthDateKey)) {
      storage.removeItem(BIRTH_DATE_STORAGE_KEY);
    } else {
      storage.setItem(BIRTH_DATE_STORAGE_KEY, birthDateKey);
    }
  } catch {
    // Ignore restricted storage.
  }
}

/**
 * Formats the baby's exact age in concise Spanish from `birthDateKey` to `todayKey`.
 */
export function formatBabyAge(
  birthDateKey: string,
  todayKey: string,
): string | null {
  if (!isValidBirthDateKey(birthDateKey) || !isValidBirthDateKey(todayKey)) {
    return null;
  }
  const [by, bm, bd] = birthDateKey.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const [ty, tm, td] = todayKey.split('-').map(Number) as [
    number,
    number,
    number,
  ];

  const birthMs = Date.UTC(by, bm - 1, bd, 12, 0, 0);
  const todayMs = Date.UTC(ty, tm - 1, td, 12, 0, 0);
  const diffDays = Math.floor((todayMs - birthMs) / 86_400_000);

  if (diffDays < 0) {
    return null;
  }
  if (diffDays === 0) {
    return 'Recién nacido (0 días)';
  }
  if (diffDays < 14) {
    return diffDays === 1 ? '1 día' : `${diffDays} días`;
  }
  if (diffDays < 60) {
    const weeks = Math.floor(diffDays / 7);
    const remDays = diffDays % 7;
    if (remDays === 0) {
      return `${weeks} semanas`;
    }
    return `${weeks} sem. y ${remDays} ${remDays === 1 ? 'día' : 'días'}`;
  }

  let months = (ty - by) * 12 + (tm - bm);
  if (td < bd) {
    months -= 1;
  }
  const anchorMs = Date.UTC(by, bm - 1 + months, bd, 12, 0, 0);
  const extraDays = Math.max(0, Math.floor((todayMs - anchorMs) / 86_400_000));
  const extraWeeks = Math.floor(extraDays / 7);

  const monthLabel = months === 1 ? '1 mes' : `${months} meses`;
  if (extraWeeks > 0) {
    return `${monthLabel} y ${extraWeeks} ${extraWeeks === 1 ? 'sem.' : 'sem.'}`;
  }
  return monthLabel;
}

export interface PediatricReportInput {
  readonly events: readonly BabyEvent[];
  readonly mode: 'day' | 'week';
  readonly dateKey: string;
  readonly todayKey: string;
  readonly birthDateKey?: string | null;
  readonly timeZone?: string;
}

function formatDailyLines(summary: DailyReportSummary): string[] {
  const lines: string[] = [];
  const feedingParts: string[] = [`${summary.feeding.count} tomas`];
  if (summary.feeding.breastTotalMs > 0) {
    feedingParts.push(
      `pecho ${formatDurationCompact(summary.feeding.breastTotalMs)}`,
    );
  }
  if (summary.feeding.bottleTotalMl > 0) {
    feedingParts.push(`mamadera ${summary.feeding.bottleTotalMl} ml`);
  }
  lines.push(`• Alimentación: ${feedingParts.join(' · ')}`);

  const sleepText =
    summary.sleep.totalMs > 0
      ? `${formatDurationCompact(summary.sleep.totalMs)} (${summary.sleep.napCount} siesta(s), ${summary.sleep.nightCount} noct.)`
      : 'sin registros';
  lines.push(`• Sueño: ${sleepText}`);

  lines.push(
    `• Pañales: ${summary.diaper.total} (pis: ${summary.diaper.pee}, caca: ${summary.diaper.poo}, ambos: ${summary.diaper.both})`,
  );
  return lines;
}

function formatWeeklyLines(weekly: WeeklyReportSummary): string[] {
  const lines: string[] = [];
  const feedingParts: string[] = [
    `${weekly.totals.feedingCount} tomas (~${weekly.averages.feedingPerDay}/día)`,
  ];
  if (weekly.totals.bottleTotalMl > 0) {
    feedingParts.push(`~${weekly.averages.bottleMlPerDay} ml/día`);
  }
  lines.push(`• Alimentación: ${feedingParts.join(' · ')}`);

  const avgSleep =
    weekly.totals.sleepTotalMs > 0
      ? `~${formatDurationCompact(weekly.averages.sleepMsPerDay)}/día`
      : 'sin registros';
  lines.push(`• Sueño: ${avgSleep}`);

  lines.push(
    `• Pañales: ${weekly.totals.diaperTotal} (~${weekly.averages.diaperPerDay}/día)`,
  );
  return lines;
}

/**
 * Builds a concise plain-text pediatric summary ready to copy/paste into WhatsApp
 * or read at a doctor's appointment.
 */
export function buildPediatricTextReport(input: PediatricReportInput): string {
  const { events, mode, dateKey, todayKey, birthDateKey, timeZone } = input;
  const lines: string[] = ['📋 Resumen para pediatra'];

  const ageLabel = birthDateKey ? formatBabyAge(birthDateKey, todayKey) : null;
  if (ageLabel) {
    lines.push(`Edad: ${ageLabel}`);
  }

  if (mode === 'day') {
    const daily = getDailyReport(events, dateKey, 'all', timeZone);
    lines.push(`Período: ${formatDateKeyLabel(dateKey, todayKey)} (${dateKey})`);
    lines.push('');
    lines.push(...formatDailyLines(daily.summary));
  } else {
    const weekly = getWeeklyReport(events, todayKey, timeZone);
    lines.push(`Período: Últimos 7 días (${weekly.startDateKey} a ${weekly.endDateKey})`);
    lines.push('');
    lines.push(...formatWeeklyLines(weekly));
  }

  // Latest growth measurement
  const growth = getGrowthHistory(events);
  const latestGrowth = growth[0];
  if (latestGrowth) {
    const gParts: string[] = [];
    if (latestGrowth.payload.weightKg !== undefined) {
      gParts.push(`${latestGrowth.payload.weightKg} kg`);
    }
    if (latestGrowth.payload.heightCm !== undefined) {
      gParts.push(`${latestGrowth.payload.heightCm} cm`);
    }
    if (gParts.length > 0) {
      const gDate = toLocalDateKey(latestGrowth.startedAt, timeZone);
      lines.push('');
      lines.push(`• Último crecimiento (${gDate}): ${gParts.join(' · ')}`);
    }
  }

  // Recent notes (up to 5)
  const recentNotes = events
    .filter((e) => e.deletedAt === null && e.type === 'note')
    .slice(0, 5);
  if (recentNotes.length > 0) {
    lines.push('');
    lines.push('Notas recientes:');
    for (const note of recentNotes) {
      if (note.type === 'note') {
        const nDate = toLocalDateKey(note.startedAt, timeZone);
        lines.push(`- (${nDate}) ${note.payload.text}`);
      }
    }
  }

  return lines.join('\n');
}
