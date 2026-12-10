import { describe, expect, it } from 'vitest';
import {
  adjustInventoryQuantity,
  createBabyInventoryItem,
  isLowStock,
  isValidBabyInventoryItem,
  reconcileInventoryItemLww,
  softDeleteInventoryItem,
  sortInventoryItems,
  updateInventoryItem,
} from './inventory';

describe('inventory domain', () => {
  it('creates and validates an inventory item with trimmed fields', () => {
    const item = createBabyInventoryItem({
      name: '  Pañales Talle M  ',
      quantity: 3,
      unit: ' paq. ',
      lowThreshold: 1,
      now: new Date('2026-05-10T10:00:00.000Z'),
    });

    expect(item.name).toBe('Pañales Talle M');
    expect(item.quantity).toBe(3);
    expect(item.unit).toBe('paq.');
    expect(item.lowThreshold).toBe(1);
    expect(isLowStock(item)).toBe(false);
  });

  it('clamps quantity on decrement and flags low stock', () => {
    const base = createBabyInventoryItem({
      name: 'Fórmula',
      quantity: 1,
      unit: 'latas',
      lowThreshold: 1,
    });
    expect(isLowStock(base)).toBe(true);

    const zero = adjustInventoryQuantity(base, -5);
    expect(zero.quantity).toBe(0);
    expect(isLowStock(zero)).toBe(true);

    const restocked = adjustInventoryQuantity(zero, 2);
    expect(restocked.quantity).toBe(2);
    expect(isLowStock(restocked)).toBe(false);
  });

  it('rejects negative quantities, empty names, and dangerous keys', () => {
    expect(() =>
      createBabyInventoryItem({ name: '  ', quantity: 1 }),
    ).toThrow();
    expect(() =>
      createBabyInventoryItem({ name: 'Toallitas', quantity: -1 }),
    ).toThrow();

    const poisoned = JSON.parse(
      '{"id":"1","babyId":"b","name":"x","quantity":1,"unit":null,"lowThreshold":null,"createdBy":"u","createdAt":"2026-05-10T10:00:00.000Z","updatedAt":"2026-05-10T10:00:00.000Z","deletedAt":null,"syncStatus":"pending","__proto__":{"polluted":true}}',
    ) as unknown;
    expect(isValidBabyInventoryItem(poisoned)).toBe(false);
  });

  it('edits, soft-deletes, resolves LWW, and sorts low-stock items first', () => {
    const local = createBabyInventoryItem({
      id: 'inv-1',
      name: 'Toallitas',
      quantity: 4,
      lowThreshold: 1,
      now: new Date('2026-05-10T10:00:00.000Z'),
    });
    const remote = updateInventoryItem(
      local,
      { quantity: 1 },
      new Date('2026-05-10T11:00:00.000Z'),
    );
    const merged = reconcileInventoryItemLww(local, remote);
    expect(merged.winner).toBe('remote');
    expect(merged.item.quantity).toBe(1);

    const deleted = softDeleteInventoryItem(
      merged.item,
      new Date('2026-05-10T12:00:00.000Z'),
    );
    expect(deleted.deletedAt).toBe('2026-05-10T12:00:00.000Z');

    const okItem = createBabyInventoryItem({
      name: 'Algodón',
      quantity: 5,
      lowThreshold: 1,
    });
    const sorted = sortInventoryItems([okItem, merged.item]);
    expect(sorted[0]?.name).toBe('Toallitas');
    expect(sorted[1]?.name).toBe('Algodón');
  });
});
