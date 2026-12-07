import {
  LOCAL_DEFAULT_BABY_ID,
  LOCAL_DEFAULT_USER_ID,
  MAX_ID_LENGTH,
  SYNC_STATUSES,
  generateEventId,
  type SyncStatus,
} from './babyEvent';
import { isValidIsoUtcTimestamp, nowIsoUtc } from './time';

export const LIST_KINDS = ['shopping', 'todo'] as const;
export type ListKind = (typeof LIST_KINDS)[number];

export const LIST_KIND_LABELS: Readonly<Record<ListKind, string>> = {
  shopping: 'Compras',
  todo: 'Pendientes',
};

export const MAX_LIST_TITLE_LENGTH = 160;
export const MAX_LIST_NOTE_LENGTH = 240;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface BabyListItem {
  readonly id: string;
  readonly babyId: string;
  readonly listKind: ListKind;
  readonly title: string;
  readonly note: string | null;
  readonly completed: boolean;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
  readonly syncStatus: SyncStatus;
}

export interface CreateBabyListItemInput {
  readonly id?: string;
  readonly babyId?: string;
  readonly listKind: ListKind;
  readonly title: string;
  readonly note?: string | null;
  readonly completed?: boolean;
  readonly createdBy?: string;
  readonly now?: Date;
}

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

export function validateBabyListItem(value: unknown): BabyListItem {
  if (!isPlainRecord(value)) {
    throw new Error('BabyListItem must be a plain object.');
  }
  assertSafeKeys(value);

  const id = assertNonEmptyId(value['id'], 'id');
  const babyId = assertNonEmptyId(value['babyId'], 'babyId');
  const createdBy = assertNonEmptyId(value['createdBy'], 'createdBy');

  const listKind = value['listKind'];
  if (
    typeof listKind !== 'string' ||
    !(LIST_KINDS as readonly string[]).includes(listKind)
  ) {
    throw new Error('Invalid listKind.');
  }

  const title = value['title'];
  if (
    typeof title !== 'string' ||
    title.trim().length === 0 ||
    title.length > MAX_LIST_TITLE_LENGTH
  ) {
    throw new Error('Invalid title.');
  }

  const note = value['note'];
  if (
    note !== null &&
    (typeof note !== 'string' || note.length > MAX_LIST_NOTE_LENGTH)
  ) {
    throw new Error('Invalid note.');
  }

  const completed = value['completed'];
  if (typeof completed !== 'boolean') {
    throw new Error('Invalid completed flag.');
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
    listKind: listKind as ListKind,
    title,
    note,
    completed,
    createdBy,
    createdAt,
    updatedAt,
    deletedAt,
    syncStatus: syncStatus as SyncStatus,
  };
}

export function isValidBabyListItem(value: unknown): value is BabyListItem {
  try {
    validateBabyListItem(value);
    return true;
  } catch {
    return false;
  }
}

export function isActiveListItem(item: BabyListItem): boolean {
  return item.deletedAt === null;
}

export function createBabyListItem(
  input: CreateBabyListItemInput,
): BabyListItem {
  const timestamp = nowIsoUtc(input.now ?? new Date());
  const trimmedTitle = input.title.trim();
  const trimmedNote =
    input.note !== undefined && input.note !== null && input.note.trim().length > 0
      ? input.note.trim()
      : null;

  return validateBabyListItem({
    id: input.id ?? generateEventId(),
    babyId: input.babyId ?? LOCAL_DEFAULT_BABY_ID,
    listKind: input.listKind,
    title: trimmedTitle,
    note: trimmedNote,
    completed: input.completed ?? false,
    createdBy: input.createdBy ?? LOCAL_DEFAULT_USER_ID,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    syncStatus: 'pending',
  });
}

export function toggleListItemCompleted(
  item: BabyListItem,
  now: Date = new Date(),
): BabyListItem {
  const timestamp = nowIsoUtc(now);
  return validateBabyListItem({
    ...item,
    completed: !item.completed,
    updatedAt: timestamp,
    syncStatus: 'pending',
  });
}

export function updateListItem(
  item: BabyListItem,
  patch: { readonly title?: string; readonly note?: string | null },
  now: Date = new Date(),
): BabyListItem {
  const timestamp = nowIsoUtc(now);
  const nextTitle =
    patch.title !== undefined ? patch.title.trim() : item.title;
  const nextNote =
    patch.note !== undefined
      ? patch.note !== null && patch.note.trim().length > 0
        ? patch.note.trim()
        : null
      : item.note;

  return validateBabyListItem({
    ...item,
    title: nextTitle,
    note: nextNote,
    updatedAt: timestamp,
    syncStatus: 'pending',
  });
}

export function softDeleteListItem(
  item: BabyListItem,
  now: Date = new Date(),
): BabyListItem {
  const timestamp = nowIsoUtc(now);
  return validateBabyListItem({
    ...item,
    deletedAt: timestamp,
    updatedAt: timestamp,
    syncStatus: 'pending',
  });
}

/**
 * Reconciles a local and remote BabyListItem using Last-Write-Wins on `updatedAt`.
 */
export function reconcileListItemLww(
  local: BabyListItem | null,
  remote: BabyListItem,
): { readonly winner: 'local' | 'remote'; readonly item: BabyListItem } {
  if (local === null) {
    return { winner: 'remote', item: { ...remote, syncStatus: 'synced' } };
  }
  const localMs = Date.parse(local.updatedAt);
  const remoteMs = Date.parse(remote.updatedAt);
  if (remoteMs >= localMs) {
    return { winner: 'remote', item: { ...remote, syncStatus: 'synced' } };
  }
  return { winner: 'local', item: local };
}

/**
 * Orders active items with incomplete items first, then newest-first by `createdAt`.
 */
export function sortListItems(items: readonly BabyListItem[]): BabyListItem[] {
  return [...items].sort((a, b) => {
    if (a.completed !== b.completed) {
      return a.completed ? 1 : -1;
    }
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}
