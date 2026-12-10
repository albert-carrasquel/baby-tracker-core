import { useEffect, useState, type FormEvent } from 'react';
import {
  INVENTORY_QTY_MAX,
  MAX_INVENTORY_NAME_LENGTH,
  MAX_INVENTORY_UNIT_LENGTH,
  adjustInventoryQuantity,
  createBabyInventoryItem,
  isLowStock,
  softDeleteInventoryItem,
  updateInventoryItem,
  type BabyInventoryItem,
} from '../domain/inventory';
import { createBabyListItem } from '../domain/lists';
import type { EventStore } from '../storage';

interface InventorySheetProps {
  readonly store: EventStore;
  readonly items: readonly BabyInventoryItem[];
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly onChanged: (toastMessage?: string) => Promise<void>;
  readonly onClose: () => void;
}

export function InventorySheet({
  store,
  items,
  babyId,
  createdBy,
  onChanged,
  onClose,
}: InventorySheetProps) {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('');
  const [lowThreshold, setLowThreshold] = useState('1');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editQuantity, setEditQuantity] = useState('0');
  const [editUnit, setEditUnit] = useState('');
  const [editLow, setEditLow] = useState('');

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const parseNonNegInt = (raw: string, fallback: number | null): number | null => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return fallback;
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > INVENTORY_QTY_MAX) {
      return fallback;
    }
    return parsed;
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || name.trim().length === 0) return;
    const qty = parseNonNegInt(quantity, 1) ?? 1;
    const low = parseNonNegInt(lowThreshold, null);
    setBusy(true);
    try {
      const item = createBabyInventoryItem({
        babyId,
        createdBy,
        name,
        quantity: qty,
        unit: unit.trim().length > 0 ? unit : null,
        lowThreshold: low,
      });
      await store.putInventoryItem(item);
      setName('');
      setQuantity('1');
      setUnit('');
      setLowThreshold('1');
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleAdjust = async (item: BabyInventoryItem, delta: number) => {
    if (busy) return;
    setBusy(true);
    try {
      await store.putInventoryItem(adjustInventoryQuantity(item, delta));
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleAddToShopping = async (item: BabyInventoryItem) => {
    if (busy) return;
    setBusy(true);
    try {
      const shoppingItem = createBabyListItem({
        babyId,
        createdBy,
        listKind: 'shopping',
        title: item.name,
        note: item.unit
          ? `Quedan ${item.quantity} ${item.unit}`
          : `Quedan ${item.quantity}`,
      });
      await store.putListItem(shoppingItem);
      await onChanged(`"${item.name}" agregado a Compras`);
    } finally {
      setBusy(false);
    }
  };

  const handleStartEdit = (item: BabyInventoryItem) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditQuantity(String(item.quantity));
    setEditUnit(item.unit ?? '');
    setEditLow(item.lowThreshold !== null ? String(item.lowThreshold) : '');
  };

  const handleSaveEdit = async (item: BabyInventoryItem) => {
    if (busy || editName.trim().length === 0) return;
    const qty = parseNonNegInt(editQuantity, item.quantity) ?? item.quantity;
    const low = parseNonNegInt(editLow, null);
    setBusy(true);
    try {
      await store.putInventoryItem(
        updateInventoryItem(item, {
          name: editName,
          quantity: qty,
          unit: editUnit.trim().length > 0 ? editUnit : null,
          lowThreshold: low,
        }),
      );
      setEditingId(null);
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: BabyInventoryItem) => {
    if (busy) return;
    setBusy(true);
    try {
      await store.putInventoryItem(softDeleteInventoryItem(item));
      if (editingId === item.id) {
        setEditingId(null);
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const lowCount = items.filter(isLowStock).length;

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet history-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inventory-sheet-title"
      >
        <div className="sheet__header">
          <h2 id="inventory-sheet-title" className="sheet__title">
            📦 Stock
          </h2>
          <button
            type="button"
            className="sheet__close"
            aria-label="Cerrar"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <form className="lists-add-form" onSubmit={(e) => void handleAdd(e)}>
          <input
            type="text"
            className="lists-input"
            placeholder="Ej. Pañales Talle M, Fórmula, Toallitas..."
            maxLength={MAX_INVENTORY_NAME_LENGTH}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Nombre del consumible"
          />
          <div className="inventory-form-row">
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={INVENTORY_QTY_MAX}
              className="lists-input lists-input--sm inventory-num-input"
              placeholder="Cant."
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              aria-label="Cantidad inicial"
            />
            <input
              type="text"
              className="lists-input lists-input--sm"
              placeholder="Unidad (paq., latas)"
              maxLength={MAX_INVENTORY_UNIT_LENGTH}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              aria-label="Unidad opcional"
            />
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={INVENTORY_QTY_MAX}
              className="lists-input lists-input--sm inventory-num-input"
              placeholder="Mín."
              title="Avisar cuando quede igual o menos"
              value={lowThreshold}
              onChange={(e) => setLowThreshold(e.target.value)}
              aria-label="Umbral de stock bajo"
            />
            <button
              type="submit"
              className="lists-add-btn"
              disabled={busy || name.trim().length === 0}
            >
              Agregar
            </button>
          </div>
        </form>

        <div className="history-content">
          <div className="history-date-heading">
            <span>{items.length} consumible(s)</span>
            {lowCount > 0 && (
              <span className="inventory-low-pill">
                ⚠️ {lowCount} en stock bajo
              </span>
            )}
          </div>

          {items.length === 0 ? (
            <p className="timeline-empty">
              Sin consumibles cargados. Agregá pañales, fórmula o toallitas
              arriba.
            </p>
          ) : (
            <div className="lists-items">
              {items.map((item) => {
                const low = isLowStock(item);
                if (editingId === item.id) {
                  return (
                    <div key={item.id} className="lists-edit-card">
                      <input
                        type="text"
                        className="lists-input"
                        maxLength={MAX_INVENTORY_NAME_LENGTH}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        aria-label="Editar nombre"
                      />
                      <div className="inventory-form-row">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={INVENTORY_QTY_MAX}
                          className="lists-input lists-input--sm inventory-num-input"
                          value={editQuantity}
                          onChange={(e) => setEditQuantity(e.target.value)}
                          aria-label="Editar cantidad"
                        />
                        <input
                          type="text"
                          className="lists-input lists-input--sm"
                          placeholder="Unidad"
                          maxLength={MAX_INVENTORY_UNIT_LENGTH}
                          value={editUnit}
                          onChange={(e) => setEditUnit(e.target.value)}
                          aria-label="Editar unidad"
                        />
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={INVENTORY_QTY_MAX}
                          className="lists-input lists-input--sm inventory-num-input"
                          placeholder="Mín."
                          value={editLow}
                          onChange={(e) => setEditLow(e.target.value)}
                          aria-label="Editar umbral mínimo"
                        />
                      </div>
                      <div className="lists-edit-actions">
                        <button
                          type="button"
                          className="lists-secondary-btn"
                          onClick={() => setEditingId(null)}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          className="lists-danger-btn"
                          disabled={busy}
                          onClick={() => void handleDelete(item)}
                        >
                          Borrar
                        </button>
                        <button
                          type="button"
                          className="lists-add-btn"
                          disabled={busy || editName.trim().length === 0}
                          onClick={() => void handleSaveEdit(item)}
                        >
                          Guardar
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={item.id}
                    className={`inventory-card${low ? ' inventory-card--low' : ''}`}
                  >
                    <div className="inventory-card__top">
                      <button
                        type="button"
                        className="lists-item__body"
                        onClick={() => handleStartEdit(item)}
                      >
                        <span className="lists-item__title">{item.name}</span>
                        <span className="lists-item__note">
                          {low ? '⚠️ Stock bajo' : 'Stock OK'}
                          {item.lowThreshold !== null
                            ? ` · Mín: ${item.lowThreshold}`
                            : ''}
                        </span>
                      </button>

                      <div className="inventory-stepper">
                        <button
                          type="button"
                          className="inventory-step-btn"
                          aria-label={`Restar 1 a ${item.name}`}
                          disabled={busy || item.quantity <= 0}
                          onClick={() => void handleAdjust(item, -1)}
                        >
                          −
                        </button>
                        <span className="inventory-qty">
                          {item.quantity}
                          {item.unit ? ` ${item.unit}` : ''}
                        </span>
                        <button
                          type="button"
                          className="inventory-step-btn"
                          aria-label={`Sumar 1 a ${item.name}`}
                          disabled={busy || item.quantity >= INVENTORY_QTY_MAX}
                          onClick={() => void handleAdjust(item, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="inventory-card__footer">
                      <button
                        type="button"
                        className="inventory-shop-btn"
                        disabled={busy}
                        onClick={() => void handleAddToShopping(item)}
                      >
                        🛒 + A compras
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
