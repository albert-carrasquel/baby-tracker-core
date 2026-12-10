import {
  LOCAL_DEFAULT_BABY_ID,
  LOCAL_DEFAULT_USER_ID,
  MAX_ID_LENGTH,
  SYNC_STATUSES,
  generateEventId,
  type SyncStatus,
} from './babyEvent';
import { isValidIsoUtcTimestamp, nowIsoUtc } from './time';

export const MAX_INVENTORY_NAME_LENGTH = 120;
export const MAX_INVENTORY_UNIT_LENGTH = 24;
export const INVENTORY_QTY_MIN = 0;
export const INVENTORY_QTY_MAX = 9999;

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface BabyInventoryItem {
  readonly id: string;
  readonly babyId: string;
  readonly name: string;
  readonly quantity: number;
  readonly unit: string | null;
  readonly lowThreshold: number | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
  readonly syncStatus: SyncStatus;
}

export interface CreateInventoryItemInput {
  readonly id?: string;
  readonly babyId?: string;
  readonly name: string;
  readonly quantity: number;
  readonly unit?: string | null;
  readonly lowThreshold?: number | null;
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

function isValidQuantity(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= INVENTORY_QTY_MIN &&
    value <= INVENTORY_QTY_MAX
  );
}

export function validateBabyInventoryItem(value: unknown): BabyInventoryItem {
  if (!isPlainRecord(value)) {
    throw new Error('BabyInventoryItem must be a plain object.');
  }
  assertSafeKeys(value);

  const id = assertNonEmptyId(value['id'], 'id');
  const babyId = assertNonEmptyId(value['babyId'], 'babyId');
  const createdBy = assertNonEmptyId(value['createdBy'], 'createdBy');

  const name = value['name'];
  if (
    typeof name !== 'string' ||
    name.trim().length === 0 ||
    name.length > MAX_INVENTORY_NAME_LENGTH
  ) {
    throw new Error('Invalid name.');
  }

  const quantity = value['quantity'];
  if (!isValidQuantity(quantity)) {
    throw new Error('Invalid quantity.');
  }

  const unit = value['unit'];
  if (
    unit !== null &&
    (typeof unit !== 'string' || unit.length > MAX_INVENTORY_UNIT_LENGTH)
  ) {
    throw new Error('Invalid unit.');
  }

  const lowThreshold = value['lowThreshold'];
  if (lowThreshold !== null && !isValidQuantity(lowThreshold)) {
    throw new Error('Invalid lowThreshold.');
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
    name,
    quantity,
    unit,
    lowThreshold,
    createdBy,
    createdAt,
    updatedAt,
    deletedAt,
    syncStatus: syncStatus as SyncStatus,
  };
}

export function isValidBabyInventoryItem(
  value: unknown,
): value is BabyInventoryItem {
  try {
    validateBabyInventoryItem(value);
    return true;
  } catch {
    return false;
  }
}

export function isActiveInventoryItem(item: BabyInventoryItem): boolean {
  return item.deletedAt === null;
}

export function isLowStock(item: BabyInventoryItem): boolean {
  if (item.quantity === 0) {
    return true;
  }
  return item.lowThreshold !== null && item.quantity <= item.lowThreshold;
}

export function createBabyInventoryItem(
  input: CreateInventoryItemInput,
): BabyInventoryItem {
  const timestamp = nowIsoUtc(input.now ?? new Date());
  const trimmedUnit =
    input.unit !== undefined &&
    input.unit !== null &&
    input.unit.trim().length > 0
      ? input.unit.trim()
      : null;

  return validateBabyInventoryItem({
    id: input.id ?? generateEventId(),
    babyId: input.babyId ?? LOCAL_DEFAULT_BABY_ID,
    name: input.name.trim(),
    quantity: input.quantity,
    unit: trimmedUnit,
    lowThreshold: input.lowThreshold ?? null,
    createdBy: input.createdBy ?? LOCAL_DEFAULT_USER_ID,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    syncStatus: 'pending',
  });
}

export function adjustInventoryQuantity(
  item: BabyInventoryItem,
  delta: number,
  now: Date = new Date(),
): BabyInventoryItem {
  const nextQuantity = Math.max(
    INVENTORY_QTY_MIN,
    Math.min(INVENTORY_QTY_MAX, item.quantity + delta),
  );
  return validateBabyInventoryItem({
    ...item,
    quantity: nextQuantity,
    updatedAt: nowIsoUtc(now),
    syncStatus: 'pending',
  });
}

export function updateInventoryItem(
  item: BabyInventoryItem,
  patch: {
    readonly name?: string;
    readonly quantity?: number;
    readonly unit?: string | null;
    readonly lowThreshold?: number | null;
  },
  now: Date = new Date(),
): BabyInventoryItem {
  const nextUnit =
    patch.unit !== undefined
      ? patch.unit !== null && patch.unit.trim().length > 0
        ? patch.unit.trim()
        : null
      : item.unit;

  return validateBabyInventoryItem({
    ...item,
    name: patch.name !== undefined ? patch.name.trim() : item.name,
    quantity: patch.quantity !== undefined ? patch.quantity : item.quantity,
    unit: nextUnit,
    lowThreshold:
      patch.lowThreshold !== undefined ? patch.lowThreshold : item.lowThreshold,
    updatedAt: nowIsoUtc(now),
    syncStatus: 'pending',
  });
}

export function softDeleteInventoryItem(
  item: BabyInventoryItem,
  now: Date = new Date(),
): BabyInventoryItem {
  const timestamp = nowIsoUtc(now);
  return validateBabyInventoryItem({
    ...item,
    deletedAt: timestamp,
    updatedAt: timestamp,
    syncStatus: 'pending',
  });
}

export function reconcileInventoryItemLww(
  local: BabyInventoryItem | null,
  remote: BabyInventoryItem,
): { readonly winner: 'local' | 'remote'; readonly item: BabyInventoryItem } {
  if (local === null) {
    return { winner: 'remote', item: { ...remote, syncStatus: 'synced' } };
  }
  if (Date.parse(remote.updatedAt) >= Date.parse(local.updatedAt)) {
    return { winner: 'remote', item: { ...remote, syncStatus: 'synced' } };
  }
  return { winner: 'local', item: local };
}

/**
 * Orders active inventory items with low-stock items first, then alphabetically.
 */
export function sortInventoryItems(
  items: readonly BabyInventoryItem[],
): BabyInventoryItem[] {
  return [...items].sort((a, b) => {
    const aLow = isLowStock(a);
    const bLow = isLowStock(b);
    if (aLow !== bLow) {
      return aLow ? -1 : 1;
    }
    return a.name.localeCompare(b.name, 'es');
  });
}
