import { useEffect, useState } from 'react';
import {
  MAX_SHORT_NOTE_LENGTH,
  type BabyEventOf,
  type SleepKind,
} from '../domain/babyEvent';
import { softDeleteEvent } from '../domain/eventMutations';
import {
  SLEEP_KIND_ICONS,
  SLEEP_KIND_LABELS,
  computeElapsedMs,
  createActiveSleepTimer,
  createSleepEvent,
  finalizeSleepTimer,
  formatTimerClock,
  updateSleepEvent,
  type ActiveSleepTimer,
} from '../domain/sleep';
import {
  formatLocalTimeHHMM,
  parseDateTimeLocalToIso,
  toDateTimeLocalValue,
} from '../domain/time';
import type { EventStore } from '../storage';

export type SleepSheetResult =
  | { readonly action: 'timer_started'; readonly kind: SleepKind }
  | { readonly action: 'timer_finished'; readonly kind: SleepKind }
  | { readonly action: 'timer_discarded' }
  | { readonly action: 'created'; readonly kind: SleepKind }
  | { readonly action: 'updated'; readonly kind: SleepKind }
  | { readonly action: 'deleted' };

interface SleepSheetProps {
  readonly store: EventStore;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly activeTimer: ActiveSleepTimer | null;
  readonly nowMs: number;
  readonly initialEvent?: BabyEventOf<'sleep'>;
  readonly onClose: () => void;
  readonly onDone: (result: SleepSheetResult) => void;
}

const SLEEP_KINDS: readonly SleepKind[] = ['nap', 'night'];

export function SleepSheet({
  store,
  babyId,
  createdBy,
  activeTimer,
  nowMs,
  initialEvent,
  onClose,
  onDone,
}: SleepSheetProps) {
  const isEditMode = initialEvent !== undefined;
  const isRunningTimerView = !isEditMode && activeTimer !== null;

  const [entryMode, setEntryMode] = useState<'timer' | 'manual'>(
    isEditMode ? 'manual' : 'timer',
  );
  const [kind, setKind] = useState<SleepKind>(
    initialEvent?.payload.kind ?? activeTimer?.kind ?? 'nap',
  );
  const [startValue, setStartValue] = useState(() => {
    if (initialEvent) {
      return toDateTimeLocalValue(new Date(initialEvent.startedAt));
    }
    return toDateTimeLocalValue(new Date(Date.now() - 30 * 60_000));
  });
  const [endValue, setEndValue] = useState(() => {
    if (initialEvent && initialEvent.endedAt !== null) {
      return toDateTimeLocalValue(new Date(initialEvent.endedAt));
    }
    return toDateTimeLocalValue(new Date());
  });
  const [note, setNote] = useState(initialEvent?.payload.note ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleStartTimer = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const timer = createActiveSleepTimer(kind);
      await store.saveActiveSleepTimer(timer);
      onDone({ action: 'timer_started', kind });
    } catch {
      setError('No se pudo iniciar el cronómetro.');
      setSaving(false);
    }
  };

  const handleFinishTimer = async () => {
    if (saving || activeTimer === null) return;
    setSaving(true);
    setError(null);
    try {
      const event = finalizeSleepTimer(activeTimer, {
        note,
        babyId,
        createdBy,
      });
      await store.saveNewEvent(event);
      await store.clearActiveSleepTimer();
      onDone({ action: 'timer_finished', kind: activeTimer.kind });
    } catch {
      setError('No se pudo finalizar el sueño.');
      setSaving(false);
    }
  };

  const handleDiscardTimer = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await store.clearActiveSleepTimer();
      onDone({ action: 'timer_discarded' });
    } catch {
      setError('No se pudo descartar el cronómetro.');
      setSaving(false);
    }
  };

  const handleSaveManual = async () => {
    if (saving) return;
    const startedAt = parseDateTimeLocalToIso(startValue);
    const endedAt = parseDateTimeLocalToIso(endValue);
    if (startedAt === null || endedAt === null) {
      setError('Revisá las horas de inicio y fin (no pueden estar en el futuro).');
      return;
    }
    if (Date.parse(endedAt) < Date.parse(startedAt)) {
      setError('La hora de fin debe ser igual o posterior al inicio.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (isEditMode && initialEvent) {
        const updated = updateSleepEvent(initialEvent, {
          kind,
          startedAt,
          endedAt,
          note,
        });
        await store.putEvent(updated);
        onDone({ action: 'updated', kind });
      } else {
        const created = createSleepEvent({
          kind,
          startedAt,
          endedAt,
          note,
          babyId,
          createdBy,
        });
        await store.saveNewEvent(created);
        onDone({ action: 'created', kind });
      }
    } catch {
      setError('No se pudo guardar el registro de sueño.');
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (saving || !initialEvent) return;
    setSaving(true);
    setError(null);
    try {
      await store.putEvent(softDeleteEvent(initialEvent));
      onDone({ action: 'deleted' });
    } catch {
      setError('No se pudo eliminar el registro.');
      setSaving(false);
    }
  };

  const sheetTitle = isEditMode
    ? 'Editar sueño'
    : isRunningTimerView
      ? 'Sueño en curso'
      : 'Registrar sueño';

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sleep-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet__header">
          <h2 id="sleep-sheet-title" className="sheet__title">
            {sheetTitle}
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

        {isRunningTimerView && activeTimer !== null ? (
          <>
            <div className="timer-display">
              <span className="timer-display__badge">
                <span aria-hidden="true">
                  {SLEEP_KIND_ICONS[activeTimer.kind]}
                </span>{' '}
                {SLEEP_KIND_LABELS[activeTimer.kind]} · desde las{' '}
                {formatLocalTimeHHMM(activeTimer.startedAt)}
              </span>
              <span className="timer-display__clock">
                {formatTimerClock(computeElapsedMs(activeTimer.startedAt, nowMs))}
              </span>
            </div>

            <label className="sheet__field">
              <span>Nota (opcional)</span>
              <input
                type="text"
                value={note}
                maxLength={MAX_SHORT_NOTE_LENGTH}
                placeholder="Ej: se durmió en brazos"
                onChange={(e) => setNote(e.target.value)}
              />
            </label>

            {error && (
              <p className="sheet__error" role="alert">
                {error}
              </p>
            )}

            <div className="sheet__footer">
              <button
                type="button"
                className="sheet__primary-btn"
                disabled={saving}
                onClick={() => void handleFinishTimer()}
              >
                Finalizar y guardar
              </button>
              <button
                type="button"
                className="sheet__danger-link"
                disabled={saving}
                onClick={() => void handleDiscardTimer()}
              >
                Descartar cronómetro
              </button>
            </div>
          </>
        ) : (
          <>
            {!isEditMode && (
              <div className="sheet__tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={entryMode === 'timer'}
                  className={
                    entryMode === 'timer'
                      ? 'sheet__tab sheet__tab--active'
                      : 'sheet__tab'
                  }
                  onClick={() => setEntryMode('timer')}
                >
                  Cronómetro
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={entryMode === 'manual'}
                  className={
                    entryMode === 'manual'
                      ? 'sheet__tab sheet__tab--active'
                      : 'sheet__tab'
                  }
                  onClick={() => setEntryMode('manual')}
                >
                  Carga manual
                </button>
              </div>
            )}

            <div className="sheet__kinds sheet__kinds--two">
              {SLEEP_KINDS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={
                    kind === option ? 'kind-btn kind-btn--selected' : 'kind-btn'
                  }
                  aria-pressed={kind === option}
                  disabled={saving}
                  onClick={() => setKind(option)}
                >
                  <span className="kind-btn__icon" aria-hidden="true">
                    {SLEEP_KIND_ICONS[option]}
                  </span>
                  {SLEEP_KIND_LABELS[option]}
                </button>
              ))}
            </div>

            {entryMode === 'timer' && !isEditMode ? (
              <>
                {error && (
                  <p className="sheet__error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  type="button"
                  className="sheet__primary-btn"
                  disabled={saving}
                  onClick={() => void handleStartTimer()}
                >
                  Iniciar sueño ahora
                </button>
              </>
            ) : (
              <>
                <label className="sheet__field">
                  <span>Inicio</span>
                  <input
                    type="datetime-local"
                    value={startValue}
                    max={toDateTimeLocalValue(new Date())}
                    onChange={(e) => setStartValue(e.target.value)}
                  />
                </label>

                <label className="sheet__field">
                  <span>Fin</span>
                  <input
                    type="datetime-local"
                    value={endValue}
                    max={toDateTimeLocalValue(new Date())}
                    onChange={(e) => setEndValue(e.target.value)}
                  />
                </label>

                <label className="sheet__field">
                  <span>Nota (opcional)</span>
                  <input
                    type="text"
                    value={note}
                    maxLength={MAX_SHORT_NOTE_LENGTH}
                    placeholder="Ej: despertó tranquilo"
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>

                {error && (
                  <p className="sheet__error" role="alert">
                    {error}
                  </p>
                )}

                <div className="sheet__footer">
                  <button
                    type="button"
                    className="sheet__primary-btn"
                    disabled={saving}
                    onClick={() => void handleSaveManual()}
                  >
                    {isEditMode ? 'Guardar cambios' : 'Guardar sueño'}
                  </button>

                  {isEditMode &&
                    (confirmDelete ? (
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
                    ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
