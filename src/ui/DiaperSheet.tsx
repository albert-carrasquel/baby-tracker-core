import { useEffect, useRef, useState } from 'react';
import {
  MAX_SHORT_NOTE_LENGTH,
  createDiaperEvent,
  type BabyEventOf,
  type DiaperKind,
} from '../domain/babyEvent';
import { softDeleteEvent, updateDiaperEvent } from '../domain/eventMutations';
import { parseDateTimeLocalToIso, toDateTimeLocalValue } from '../domain/time';
import type { EventStore } from '../storage';

export type DiaperSheetResult =
  | { readonly action: 'created'; readonly kind: DiaperKind }
  | { readonly action: 'updated'; readonly kind: DiaperKind }
  | { readonly action: 'deleted' };

interface DiaperSheetProps {
  readonly store: EventStore;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly initialEvent?: BabyEventOf<'diaper'>;
  readonly onClose: () => void;
  readonly onDone: (result: DiaperSheetResult) => void;
}

const KIND_OPTIONS: ReadonlyArray<{ kind: DiaperKind; icon: string; label: string }> = [
  { kind: 'pee', icon: '💧', label: 'Pis' },
  { kind: 'poo', icon: '💩', label: 'Caca' },
  { kind: 'both', icon: '💧💩', label: 'Ambos' },
];

/**
 * S2-T3 & S3-T1/S3-T2:
 * - Create mode: tap "Pañal" + tap kind = 2 taps (saves immediately).
 * - Edit mode: edit kind, time, or note, or soft-delete with inline confirmation.
 */
export function DiaperSheet({
  store,
  babyId,
  createdBy,
  initialEvent,
  onClose,
  onDone,
}: DiaperSheetProps) {
  const isEditMode = initialEvent !== undefined;
  const [selectedKind, setSelectedKind] = useState<DiaperKind>(
    initialEvent?.payload.diaperKind ?? 'pee',
  );
  const [timeValue, setTimeValue] = useState(() =>
    toDateTimeLocalValue(
      initialEvent ? new Date(initialEvent.startedAt) : new Date(),
    ),
  );
  const [note, setNote] = useState(initialEvent?.payload.note ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const firstButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCreate = async (kind: DiaperKind) => {
    if (saving) return;
    const startedAt = parseDateTimeLocalToIso(timeValue);
    if (startedAt === null) {
      setError('Hora inválida o en el futuro.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const event = createDiaperEvent({
        diaperKind: kind,
        startedAt,
        note,
        babyId,
        createdBy,
      });
      await store.saveNewEvent(event);
      onDone({ action: 'created', kind });
    } catch {
      setError('No se pudo guardar. Intentá de nuevo.');
      setSaving(false);
    }
  };

  const handleUpdate = async () => {
    if (saving || !initialEvent) return;
    const startedAt = parseDateTimeLocalToIso(timeValue);
    if (startedAt === null) {
      setError('Hora inválida o en el futuro.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = updateDiaperEvent(initialEvent, {
        diaperKind: selectedKind,
        startedAt,
        note,
      });
      await store.putEvent(updated);
      onDone({ action: 'updated', kind: selectedKind });
    } catch {
      setError('No se pudieron guardar los cambios.');
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (saving || !initialEvent) return;
    setSaving(true);
    setError(null);
    try {
      const deleted = softDeleteEvent(initialEvent);
      await store.putEvent(deleted);
      onDone({ action: 'deleted' });
    } catch {
      setError('No se pudo eliminar el registro.');
      setSaving(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="diaper-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet__header">
          <h2 id="diaper-sheet-title" className="sheet__title">
            {isEditMode ? 'Editar pañal' : 'Registrar pañal'}
          </h2>
          <button
            type="button"
            className="sheet__close"
            onClick={onClose}
            aria-label="Cerrar"
          >
            ✕
          </button>
        </div>

        <div className="sheet__kinds">
          {KIND_OPTIONS.map((opt, i) => {
            const isSelected = isEditMode && selectedKind === opt.kind;
            return (
              <button
                key={opt.kind}
                ref={i === 0 ? firstButtonRef : undefined}
                type="button"
                className={
                  isSelected ? 'kind-btn kind-btn--selected' : 'kind-btn'
                }
                aria-pressed={isEditMode ? isSelected : undefined}
                disabled={saving}
                onClick={() => {
                  if (isEditMode) {
                    setSelectedKind(opt.kind);
                  } else {
                    void handleCreate(opt.kind);
                  }
                }}
              >
                <span className="kind-btn__icon" aria-hidden="true">
                  {opt.icon}
                </span>
                {opt.label}
              </button>
            );
          })}
        </div>

        <label className="sheet__field">
          <span>Hora</span>
          <input
            type="datetime-local"
            value={timeValue}
            max={toDateTimeLocalValue(new Date())}
            onChange={(e) => setTimeValue(e.target.value)}
          />
        </label>

        <label className="sheet__field">
          <span>Nota (opcional)</span>
          <input
            type="text"
            value={note}
            maxLength={MAX_SHORT_NOTE_LENGTH}
            placeholder="Ej: algo irritado"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>

        {error && (
          <p className="sheet__error" role="alert">
            {error}
          </p>
        )}

        {isEditMode && (
          <div className="sheet__footer">
            <button
              type="button"
              className="sheet__primary-btn"
              disabled={saving}
              onClick={() => void handleUpdate()}
            >
              Guardar cambios
            </button>

            {confirmDelete ? (
              <div className="sheet__confirm-delete">
                <button
                  type="button"
                  className="sheet__danger-btn"
                  disabled={saving}
                  onClick={() => void handleDelete()}
                >
                  Confirmar eliminación
                </button>
                <button
                  type="button"
                  className="sheet__secondary-btn"
                  disabled={saving}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="sheet__danger-link"
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
              >
                Eliminar registro
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
