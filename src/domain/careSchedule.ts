import {
  LOCAL_DEFAULT_BABY_ID,
  LOCAL_DEFAULT_USER_ID,
  MAX_ID_LENGTH,
  SYNC_STATUSES,
  generateEventId,
  type SyncStatus,
} from './babyEvent';
import { isValidBirthDateKey } from './pediatricReport';
import { isValidIsoUtcTimestamp, nowIsoUtc } from './time';

export const FEEDING_ALERT_HOURS_KEY = 'baby-tracker-feeding-alert-hours';
export const FEEDING_ALERT_OPTIONS: readonly (number | null)[] = [
  null,
  2,
  3,
  4,
];

export const MAX_CARE_STAGE_LENGTH = 40;
export const MAX_CARE_TITLE_LENGTH = 160;
export const MAX_CARE_NOTE_LENGTH = 240;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function readFeedingAlertHours(storage?: Storage): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(FEEDING_ALERT_HOURS_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 12) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function persistFeedingAlertHours(
  storage: Storage | undefined,
  hours: number | null,
): void {
  if (!storage) return;
  try {
    if (hours === null || !Number.isFinite(hours) || hours < 1 || hours > 12) {
      storage.removeItem(FEEDING_ALERT_HOURS_KEY);
    } else {
      storage.setItem(FEEDING_ALERT_HOURS_KEY, String(hours));
    }
  } catch {
    // Ignore restricted storage.
  }
}

/**
 * Returns true when a soft visual highlight should be shown on the "Última toma"
 * status card because elapsed time has reached or exceeded `thresholdHours`.
 */
export function isFeedingOverdue(
  lastFeedingStartedAtIso: string | null,
  nowMs: number,
  thresholdHours: number | null,
): boolean {
  if (
    thresholdHours === null ||
    lastFeedingStartedAtIso === null ||
    !Number.isFinite(nowMs)
  ) {
    return false;
  }
  const startMs = Date.parse(lastFeedingStartedAtIso);
  if (!Number.isFinite(startMs)) {
    return false;
  }
  return nowMs - startMs >= thresholdHours * 3_600_000;
}

export interface BabyCareMilestone {
  readonly id: string;
  readonly babyId: string;
  readonly stage: string;
  readonly title: string;
  readonly completed: boolean;
  readonly completedDate: string | null;
  readonly note: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
  readonly syncStatus: SyncStatus;
}

export interface CreateCareMilestoneInput {
  readonly id?: string;
  readonly babyId?: string;
  readonly stage: string;
  readonly title: string;
  readonly completed?: boolean;
  readonly completedDate?: string | null;
  readonly note?: string | null;
  readonly createdBy?: string;
  readonly now?: Date;
}

export const DEFAULT_CARE_TEMPLATE: readonly {
  readonly stage: string;
  readonly title: string;
}[] = [
  { stage: 'Recién nacido', title: 'Control pediátrico inicial + vacunas RN' },
  { stage: '1 mes', title: 'Control pediátrico del 1° mes' },
  { stage: '2 meses', title: 'Control + vacunas de los 2 meses' },
  { stage: '4 meses', title: 'Control + vacunas de los 4 meses' },
  { stage: '6 meses', title: 'Control + vacunas de los 6 meses' },
  { stage: '12 meses', title: 'Control + vacunas del año' },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function assertSafeKeys(obj: Record<string, unknown>): void {
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      throw new Error(`Dangerous key "${key}" is not allowed.`);
    }
  }
}

function assertNonEmptyId(value: unknown, fieldName: string): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.length > MAX_ID_LENGTH
  ) {
    throw new Error(`Invalid ${fieldName}.`);
  }
  return value;
}

export function validateBabyCareMilestone(value: unknown): BabyCareMilestone {
  if (!isPlainRecord(value)) {
    throw new Error('BabyCareMilestone must be a plain object.');
  }
  assertSafeKeys(value);

  const id = assertNonEmptyId(value['id'], 'id');
  const babyId = assertNonEmptyId(value['babyId'], 'babyId');
  const createdBy = assertNonEmptyId(value['createdBy'], 'createdBy');

  const stage = value['stage'];
  if (
    typeof stage !== 'string' ||
    stage.trim().length === 0 ||
    stage.length > MAX_CARE_STAGE_LENGTH
  ) {
    throw new Error('Invalid stage.');
  }

  const title = value['title'];
  if (
    typeof title !== 'string' ||
    title.trim().length === 0 ||
    title.length > MAX_CARE_TITLE_LENGTH
  ) {
    throw new Error('Invalid title.');
  }

  const completed = value['completed'];
  if (typeof completed !== 'boolean') {
    throw new Error('Invalid completed flag.');
  }

  const completedDate = value['completedDate'];
  if (completedDate !== null && !isValidBirthDateKey(completedDate)) {
    throw new Error('Invalid completedDate.');
  }

  const note = value['note'];
  if (
    note !== null &&
    (typeof note !== 'string' || note.length > MAX_CARE_NOTE_LENGTH)
  ) {
    throw new Error('Invalid note.');
  }

  const createdAt = value['createdAt'];
  const updatedAt = value['updatedAt'];
  const deletedAt = value['deletedAt'];
  if (!isValidIsoUtcTimestamp(createdAt)) {
    throw new Error('Invalid createdAt.');
  }
  if (!isValidIsoUtcTimestamp(updatedAt)) {
    throw new Error('Invalid updatedAt.');
  }
  if (deletedAt !== null && !isValidIsoUtcTimestamp(deletedAt)) {
    throw new Error('Invalid deletedAt.');
  }

  const syncStatus = value['syncStatus'];
  if (
    typeof syncStatus !== 'string' ||
    !(SYNC_STATUSES as readonly string[]).includes(syncStatus)
  ) {
    throw new Error('Invalid syncStatus.');
  }

  return {
    id,
    babyId,
    stage,
    title,
    completed,
    completedDate,
    note,
    createdBy,
    createdAt,
    updatedAt,
    deletedAt,
    syncStatus: syncStatus as SyncStatus,
  };
}

export function isValidBabyCareMilestone(
  value: unknown,
): value is BabyCareMilestone {
  try {
    validateBabyCareMilestone(value);
    return true;
  } catch {
    return false;
  }
}

export function isActiveCareMilestone(item: BabyCareMilestone): boolean {
  return item.deletedAt === null;
}

export function createBabyCareMilestone(
  input: CreateCareMilestoneInput,
): BabyCareMilestone {
  const timestamp = nowIsoUtc(input.now ?? new Date());
  const trimmedNote =
    input.note !== undefined &&
    input.note !== null &&
    input.note.trim().length > 0
      ? input.note.trim()
      : null;

  return validateBabyCareMilestone({
    id: input.id ?? generateEventId(),
    babyId: input.babyId ?? LOCAL_DEFAULT_BABY_ID,
    stage: input.stage.trim(),
    title: input.title.trim(),
    completed: input.completed ?? false,
    completedDate: input.completedDate ?? null,
    note: trimmedNote,
    createdBy: input.createdBy ?? LOCAL_DEFAULT_USER_ID,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    syncStatus: 'pending',
  });
}

export function toggleCareMilestone(
  item: BabyCareMilestone,
  todayKey: string,
  now: Date = new Date(),
): BabyCareMilestone {
  const nextCompleted = !item.completed;
  return validateBabyCareMilestone({
    ...item,
    completed: nextCompleted,
    completedDate: nextCompleted ? item.completedDate ?? todayKey : null,
    updatedAt: nowIsoUtc(now),
    syncStatus: 'pending',
  });
}

export function updateCareMilestone(
  item: BabyCareMilestone,
  patch: {
    readonly stage?: string;
    readonly title?: string;
    readonly completedDate?: string | null;
    readonly note?: string | null;
  },
  now: Date = new Date(),
): BabyCareMilestone {
  const nextNote =
    patch.note !== undefined
      ? patch.note !== null && patch.note.trim().length > 0
        ? patch.note.trim()
        : null
      : item.note;

  return validateBabyCareMilestone({
    ...item,
    stage: patch.stage !== undefined ? patch.stage.trim() : item.stage,
    title: patch.title !== undefined ? patch.title.trim() : item.title,
    completedDate:
      patch.completedDate !== undefined
        ? patch.completedDate
        : item.completedDate,
    note: nextNote,
    updatedAt: nowIsoUtc(now),
    syncStatus: 'pending',
  });
}

export function softDeleteCareMilestone(
  item: BabyCareMilestone,
  now: Date = new Date(),
): BabyCareMilestone {
  const timestamp = nowIsoUtc(now);
  return validateBabyCareMilestone({
    ...item,
    deletedAt: timestamp,
    updatedAt: timestamp,
    syncStatus: 'pending',
  });
}

export function reconcileCareMilestoneLww(
  local: BabyCareMilestone | null,
  remote: BabyCareMilestone,
): { readonly winner: 'local' | 'remote'; readonly item: BabyCareMilestone } {
  if (local === null) {
    return { winner: 'remote', item: { ...remote, syncStatus: 'synced' } };
  }
  if (Date.parse(remote.updatedAt) >= Date.parse(local.updatedAt)) {
    return { winner: 'remote', item: { ...remote, syncStatus: 'synced' } };
  }
  return { winner: 'local', item: local };
}

/**
 * Orders active milestones with pending items first, then chronologically by creation.
 */
export function sortCareMilestones(
  items: readonly BabyCareMilestone[],
): BabyCareMilestone[] {
  return [...items].sort((a, b) => {
    if (a.completed !== b.completed) {
      return a.completed ? 1 : -1;
    }
    return Date.parse(a.createdAt) - Date.parse(b.createdAt);
  });
}
