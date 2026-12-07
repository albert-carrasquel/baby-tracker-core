import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  LIST_KINDS,
  LIST_KIND_LABELS,
  MAX_LIST_NOTE_LENGTH,
  MAX_LIST_TITLE_LENGTH,
  createBabyListItem,
  softDeleteListItem,
  toggleListItemCompleted,
  updateListItem,
  type BabyListItem,
  type ListKind,
} from '../domain/lists';
import type { EventStore } from '../storage';

interface ListsSheetProps {
  readonly store: EventStore;
  readonly items: readonly BabyListItem[];
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly onChanged: () => Promise<void>;
  readonly onClose: () => void;
}

export function ListsSheet({
  store,
  items,
  babyId,
  createdBy,
  onChanged,
  onClose,
}: ListsSheetProps) {
  const [activeKind, setActiveKind] = useState<ListKind>('shopping');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const kindItems = useMemo(
    () => items.filter((item) => item.listKind === activeKind),
    [items, activeKind],
  );

  const pendingCount = useMemo(
    () => kindItems.filter((item) => !item.completed).length,
    [kindItems],
  );

  const completedItems = useMemo(
    () => kindItems.filter((item) => item.completed),
    [kindItems],
  );

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || title.trim().length === 0) return;
    setBusy(true);
    try {
      const item = createBabyListItem({
        babyId,
        createdBy,
        listKind: activeKind,
        title,
        note: note.trim().length > 0 ? note : null,
      });
      await store.putListItem(item);
      setTitle('');
      setNote('');
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (item: BabyListItem) => {
    if (busy) return;
    setBusy(true);
    try {
      await store.putListItem(toggleListItemCompleted(item));
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleStartEdit = (item: BabyListItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditNote(item.note ?? '');
  };

  const handleSaveEdit = async (item: BabyListItem) => {
    if (busy || editTitle.trim().length === 0) return;
    setBusy(true);
    try {
      await store.putListItem(
        updateListItem(item, {
          title: editTitle,
          note: editNote.trim().length > 0 ? editNote : null,
        }),
      );
      setEditingId(null);
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: BabyListItem) => {
    if (busy) return;
    setBusy(true);
    try {
      await store.putListItem(softDeleteListItem(item));
      if (editingId === item.id) {
        setEditingId(null);
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleClearCompleted = async () => {
    if (busy || completedItems.length === 0) return;
    setBusy(true);
    try {
      const now = new Date();
      for (const item of completedItems) {
        await store.putListItem(softDeleteListItem(item, now));
      }
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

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
        aria-labelledby="lists-sheet-title"
      >
        <div className="sheet__header">
          <h2 id="lists-sheet-title" className="sheet__title">
            ✅ Listas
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

        <div
          className="history-period-bar"
          role="tablist"
          aria-label="Tipo de lista"
        >
          {LIST_KINDS.map((kind) => {
            const count = items.filter(
              (item) => item.listKind === kind && !item.completed,
            ).length;
            return (
              <button
                key={kind}
                type="button"
                role="tab"
                className="history-chip"
                aria-selected={activeKind === kind}
                aria-pressed={activeKind === kind}
                onClick={() => {
                  setActiveKind(kind);
                  setEditingId(null);
                }}
              >
                {kind === 'shopping' ? '🛒' : '✅'} {LIST_KIND_LABELS[kind]}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>

        <form className="lists-add-form" onSubmit={(e) => void handleAdd(e)}>
          <input
            type="text"
            className="lists-input"
            placeholder={
              activeKind === 'shopping'
                ? 'Ej. Pañales talle M, toallitas...'
                : 'Ej. Pedir turno pediatra...'
            }
            maxLength={MAX_LIST_TITLE_LENGTH}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Nuevo ítem"
          />
          <div className="lists-add-form__row">
            <input
              type="text"
              className="lists-input lists-input--sm"
              placeholder="Detalle / cantidad (opcional)"
              maxLength={MAX_LIST_NOTE_LENGTH}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-label="Detalle opcional"
            />
            <button
              type="submit"
              className="lists-add-btn"
              disabled={busy || title.trim().length === 0}
            >
              Agregar
            </button>
          </div>
        </form>

        <div className="history-content">
          <div className="history-date-heading">
            <span>
              {pendingCount === 0
                ? 'Todo al día'
                : `${pendingCount} pendiente(s)`}
            </span>
            {completedItems.length > 0 && (
              <button
                type="button"
                className="lists-clear-btn"
                disabled={busy}
                onClick={() => void handleClearCompleted()}
              >
                Limpiar hechos ({completedItems.length})
              </button>
            )}
          </div>

          {kindItems.length === 0 ? (
            <p className="timeline-empty">
              {activeKind === 'shopping'
                ? 'Sin compras pendientes.'
                : 'Sin tareas pendientes.'}
            </p>
          ) : (
            <div className="lists-items">
              {kindItems.map((item) =>
                editingId === item.id ? (
                  <div key={item.id} className="lists-edit-card">
                    <input
                      type="text"
                      className="lists-input"
                      maxLength={MAX_LIST_TITLE_LENGTH}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      aria-label="Editar título"
                    />
                    <input
                      type="text"
                      className="lists-input lists-input--sm"
                      placeholder="Detalle opcional"
                      maxLength={MAX_LIST_NOTE_LENGTH}
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      aria-label="Editar detalle"
                    />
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
                        disabled={busy || editTitle.trim().length === 0}
                        onClick={() => void handleSaveEdit(item)}
                      >
                        Guardar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={item.id}
                    className={`lists-item${item.completed ? ' lists-item--done' : ''}`}
                  >
                    <button
                      type="button"
                      className="lists-check-btn"
                      aria-label={
                        item.completed
                          ? `Desmarcar ${item.title}`
                          : `Marcar ${item.title} como hecho`
                      }
                      aria-pressed={item.completed}
                      disabled={busy}
                      onClick={() => void handleToggle(item)}
                    >
                      {item.completed ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      className="lists-item__body"
                      onClick={() => handleStartEdit(item)}
                    >
                      <span className="lists-item__title">{item.title}</span>
                      {item.note && (
                        <span className="lists-item__note">{item.note}</span>
                      )}
                    </button>
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
