import { useEffect, useRef, useState } from 'react';
import {
  MAX_SHORT_NOTE_LENGTH,
  createDiaperEvent,
  type DiaperKind,
} from '../domain/babyEvent';
import { parseDateTimeLocalToIso, toDateTimeLocalValue } from '../domain/time';
import type { EventStore } from '../storage';

interface DiaperSheetProps {
  readonly store: EventStore;
  readonly onClose: () => void;
  readonly onSaved: (kind: DiaperKind) => void;
}

const KIND_OPTIONS: ReadonlyArray<{ kind: DiaperKind; icon: string; label: string }> = [
  { kind: 'pee', icon: '💧', label: 'Pis' },
  { kind: 'poo', icon: '💩', label: 'Caca' },
  { kind: 'both', icon: '💧💩', label: 'Ambos' },
];

/**
 * S2-T3: one-tap diaper registration (tap "Pañal" + tap kind = 2 taps).
 * Time defaults to now and is adjustable; note is optional.
 */
export function DiaperSheet({ store, onClose, onSaved }: DiaperSheetProps) {
  const [timeValue, setTimeValue] = useState(() => toDateTimeLocalValue(new Date()));
  const [note, setNote] = useState('');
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

  const handleSave = async (kind: DiaperKind) => {
    if (saving) return;
    const startedAt = parseDateTimeLocalToIso(timeValue);
    if (startedAt === null) {
      setError('Hora inválida o en el futuro.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const event = createDiaperEvent({ diaperKind: kind, startedAt, note });
      await store.saveNewEvent(event);
      onSaved(kind);
    } catch {
      setError('No se pudo guardar. Intentá de nuevo.');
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
          <h2 id="diaper-sheet-title" className="sheet__title">Registrar pañal</h2>
          <button type="button" className="sheet__close" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>

        <div className="sheet__kinds">
          {KIND_OPTIONS.map((opt, i) => (
            <button
              key={opt.kind}
              ref={i === 0 ? firstButtonRef : undefined}
              type="button"
              className="kind-btn"
              disabled={saving}
              onClick={() => void handleSave(opt.kind)}
            >
              <span className="kind-btn__icon" aria-hidden="true">{opt.icon}</span>
              {opt.label}
            </button>
          ))}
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
      </div>
    </div>
  );
}
