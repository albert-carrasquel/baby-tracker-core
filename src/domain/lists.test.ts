import { describe, expect, it } from 'vitest';
import {
  MAX_LIST_TITLE_LENGTH,
  createBabyListItem,
  isValidBabyListItem,
  reconcileListItemLww,
  softDeleteListItem,
  sortListItems,
  toggleListItemCompleted,
  updateListItem,
} from './lists';

describe('lists domain', () => {
  it('creates and validates a shopping list item with trimmed fields', () => {
    const item = createBabyListItem({
      listKind: 'shopping',
      title: '  Pañales talle M  ',
      note: '  2 paquetes  ',
      now: new Date('2026-05-10T10:00:00.000Z'),
    });

    expect(item.listKind).toBe('shopping');
    expect(item.title).toBe('Pañales talle M');
    expect(item.note).toBe('2 paquetes');
    expect(item.completed).toBe(false);
    expect(item.deletedAt).toBeNull();
    expect(item.syncStatus).toBe('pending');
  });

  it('rejects empty titles, oversized titles, and dangerous keys', () => {
    expect(() =>
      createBabyListItem({ listKind: 'todo', title: '   ' }),
    ).toThrow();
    expect(() =>
      createBabyListItem({
        listKind: 'todo',
        title: 'a'.repeat(MAX_LIST_TITLE_LENGTH + 1),
      }),
    ).toThrow();

    const poisoned = JSON.parse(
      '{"id":"1","babyId":"b","listKind":"todo","title":"x","note":null,"completed":false,"createdBy":"u","createdAt":"2026-05-10T10:00:00.000Z","updatedAt":"2026-05-10T10:00:00.000Z","deletedAt":null,"syncStatus":"pending","__proto__":{"polluted":true}}',
    ) as unknown;
    expect(isValidBabyListItem(poisoned)).toBe(false);
  });

  it('toggles completed, edits, and soft-deletes updating updatedAt', () => {
    const base = createBabyListItem({
      listKind: 'todo',
      title: 'Pedir turno pediatra',
      now: new Date('2026-05-10T10:00:00.000Z'),
    });

    const toggled = toggleListItemCompleted(
      base,
      new Date('2026-05-10T11:00:00.000Z'),
    );
    expect(toggled.completed).toBe(true);
    expect(toggled.updatedAt).toBe('2026-05-10T11:00:00.000Z');

    const edited = updateListItem(
      toggled,
      { title: 'Turno pediatra lunes', note: 'Llevar carnet' },
      new Date('2026-05-10T12:00:00.000Z'),
    );
    expect(edited.title).toBe('Turno pediatra lunes');
    expect(edited.note).toBe('Llevar carnet');

    const deleted = softDeleteListItem(
      edited,
      new Date('2026-05-10T13:00:00.000Z'),
    );
    expect(deleted.deletedAt).toBe('2026-05-10T13:00:00.000Z');
    expect(deleted.updatedAt).toBe('2026-05-10T13:00:00.000Z');
  });

  it('resolves LWW conflicts by updatedAt and sorts incomplete items first', () => {
    const local = createBabyListItem({
      id: 'item-1',
      listKind: 'shopping',
      title: 'Fórmula',
      now: new Date('2026-05-10T10:00:00.000Z'),
    });
    const newerRemote = toggleListItemCompleted(
      local,
      new Date('2026-05-10T12:00:00.000Z'),
    );
    const lww = reconcileListItemLww(local, newerRemote);
    expect(lww.winner).toBe('remote');
    expect(lww.item.completed).toBe(true);
    expect(lww.item.syncStatus).toBe('synced');

    const incomplete = createBabyListItem({
      listKind: 'shopping',
      title: 'Toallitas',
      now: new Date('2026-05-10T09:00:00.000Z'),
    });
    const sorted = sortListItems([lww.item, incomplete]);
    expect(sorted[0]?.title).toBe('Toallitas');
    expect(sorted[1]?.title).toBe('Fórmula');
  });
});
