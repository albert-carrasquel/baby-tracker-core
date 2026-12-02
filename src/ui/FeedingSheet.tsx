import { useEffect, useState } from 'react';
import {
  AMOUNT_ML_MAX,
  AMOUNT_ML_MIN,
  MAX_SHORT_NOTE_LENGTH,
  type BabyEventOf,
  type BottleMilkType,
  type BreastSide,
  type PumpingSide,
} from '../domain/babyEvent';
import { softDeleteEvent } from '../domain/eventMutations';
import {
  BOTTLE_MILK_LABELS,
  BREAST_SIDE_LABELS,
  PUMPING_SIDE_LABELS,
  createBottleEvent,
  createPumpingEvent,
  finalizeBreastTimer,
  isSideRunning,
  pauseBreastSide,
  startOrResumeBreastSide,
  sumIntervalsMs,
  updateBottleEvent,
  updateBreastEvent,
  updatePumpingEvent,
  type ActiveBreastTimer,
} from '../domain/feeding';
import { formatDurationCompact, formatTimerClock } from '../domain/sleep';
import { parseDateTimeLocalToIso, toDateTimeLocalValue } from '../domain/time';
import type { EventStore } from '../storage';

export type EditableFeedingEvent =
  | BabyEventOf<'feeding_breast'>
  | BabyEventOf<'feeding_bottle'>
  | BabyEventOf<'pumping'>;

export type FeedingSheetResult =
  | { readonly action: 'breast_saved' }
  | { readonly action: 'breast_discarded' }
  | { readonly action: 'bottle_saved' }
  | { readonly action: 'pumping_saved' }
  | { readonly action: 'updated' }
  | { readonly action: 'deleted' };

interface FeedingSheetProps {
  readonly store: EventStore;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly activeTimer: ActiveBreastTimer | null;
  readonly lastUsedBreastSide: BreastSide | null;
  readonly nowMs: number;
  readonly initialEvent?: EditableFeedingEvent;
  readonly onTimerChange: (timer: ActiveBreastTimer | null) => void;
  readonly onClose: () => void;
  readonly onDone: (result: FeedingSheetResult) => void;
}

type FeedingTab = 'breast' | 'bottle' | 'pumping';

const BOTTLE_PRESETS = [60, 90, 120, 150] as const;
const MILK_TYPES: readonly BottleMilkType[] = ['breast_milk', 'formula', 'other'];
const PUMPING_SIDES: readonly PumpingSide[] = ['left', 'right', 'both'];

export function FeedingSheet({
  store,
  babyId,
  createdBy,
  activeTimer,
  lastUsedBreastSide,
  nowMs,
  initialEvent,
  onTimerChange,
  onClose,
  onDone,
}: FeedingSheetProps) {
  const isEditMode = initialEvent !== undefined;
  const initialTab: FeedingTab = initialEvent
    ? initialEvent.type === 'feeding_bottle'
      ? 'bottle'
      : initialEvent.type === 'pumping'
        ? 'pumping'
        : 'breast'
    : 'breast';

  const [tab, setTab] = useState<FeedingTab>(initialTab);

  // Bottle state
  const [bottleMl, setBottleMl] = useState<string>(() =>
    initialEvent?.type === 'feeding_bottle'
      ? String(initialEvent.payload.amountMl)
      : '90',
  );
  const [milkType, setMilkType] = useState<BottleMilkType>(
    initialEvent?.type === 'feeding_bottle'
      ? initialEvent.payload.milkType
      : 'formula',
  );

  // Pumping state
  const [pumpMl, setPumpMl] = useState<string>(() =>
    initialEvent?.type === 'pumping' && initialEvent.payload.amountMl !== undefined
      ? String(initialEvent.payload.amountMl)
      : '',
  );
  const [pumpMinutes, setPumpMinutes] = useState<string>(() =>
    initialEvent?.type === 'pumping' &&
    initialEvent.payload.durationSec !== undefined
      ? String(Math.round(initialEvent.payload.durationSec / 60))
      : '',
  );
  const [pumpSide, setPumpSide] = useState<PumpingSide | undefined>(
    initialEvent?.type === 'pumping' ? initialEvent.payload.side : undefined,
  );

  // Shared fields
  const [timeValue, setTimeValue] = useState(() =>
    toDateTimeLocalValue(
      initialEvent ? new Date(initialEvent.startedAt) : new Date(),
    ),
  );
  const [note, setNote] = useState(() => initialEvent?.payload.note ?? '');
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

  const handleToggleSide = async (side: BreastSide) => {
    if (saving) return;
    setError(null);
    try {
      const running = activeTimer !== null && isSideRunning(activeTimer[side]);
      const next = running
        ? pauseBreastSide(activeTimer, side)
        : startOrResumeBreastSide(activeTimer, side);
      await store.saveActiveBreastTimer(next);
      onTimerChange(next);
    } catch {
      setError('No se pudo actualizar el cronómetro de lactancia.');
    }
  };

  const handleFinishBreast = async () => {
    if (saving || activeTimer === null) return;
    setSaving(true);
    setError(null);
    try {
      const event = finalizeBreastTimer(activeTimer, {
        note,
        babyId,
        createdBy,
      });
      await store.saveNewEvent(event);
      await store.clearActiveBreastTimer();
      onTimerChange(null);
      onDone({ action: 'breast_saved' });
    } catch {
      setError('No se pudo finalizar la toma.');
      setSaving(false);
    }
  };

  const handleDiscardBreast = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await store.clearActiveBreastTimer();
      onTimerChange(null);
      onDone({ action: 'breast_discarded' });
    } catch {
      setError('No se pudo descartar el cronómetro.');
      setSaving(false);
    }
  };

  const handleSaveBottle = async () => {
    if (saving) return;
    const parsedMl = Number(bottleMl);
    if (!Number.isFinite(parsedMl) || parsedMl < AMOUNT_ML_MIN || parsedMl > AMOUNT_ML_MAX) {
      setError(`Ingresá una cantidad válida (${AMOUNT_ML_MIN}–${AMOUNT_ML_MAX} ml).`);
      return;
    }
    const startedAt = parseDateTimeLocalToIso(timeValue);
    if (startedAt === null) {
      setError('Hora inválida o en el futuro.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (isEditMode && initialEvent?.type === 'feeding_bottle') {
        const updated = updateBottleEvent(initialEvent, {
          amountMl: parsedMl,
          milkType,
          startedAt,
          note,
        });
        await store.putEvent(updated);
        onDone({ action: 'updated' });
      } else {
        const created = createBottleEvent({
          amountMl: parsedMl,
          milkType,
          startedAt,
          note,
          babyId,
          createdBy,
        });
        await store.saveNewEvent(created);
        onDone({ action: 'bottle_saved' });
      }
    } catch {
      setError('No se pudo guardar la mamadera.');
      setSaving(false);
    }
  };

  const handleSavePumping = async () => {
    if (saving) return;
    const mlValue = pumpMl.trim() !== '' ? Number(pumpMl) : undefined;
    const minValue = pumpMinutes.trim() !== '' ? Number(pumpMinutes) : undefined;
    const durationSec =
      minValue !== undefined ? Math.round(minValue * 60) : undefined;

    if (mlValue === undefined && durationSec === undefined) {
      setError('Ingresá cantidad (ml) y/o duración (min).');
      return;
    }
    const startedAt = parseDateTimeLocalToIso(timeValue);
    if (startedAt === null) {
      setError('Hora inválida o en el futuro.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (isEditMode && initialEvent?.type === 'pumping') {
        const updated = updatePumpingEvent(initialEvent, {
          amountMl: mlValue,
          durationSec,
          side: pumpSide,
          startedAt,
          note,
        });
        await store.putEvent(updated);
        onDone({ action: 'updated' });
      } else {
        const created = createPumpingEvent({
          amountMl: mlValue,
          durationSec,
          side: pumpSide,
          startedAt,
          note,
          babyId,
          createdBy,
        });
        await store.saveNewEvent(created);
        onDone({ action: 'pumping_saved' });
      }
    } catch {
      setError('No se pudo guardar la extracción. Revisá los valores.');
      setSaving(false);
    }
  };

  const handleUpdateBreastNote = async () => {
    if (saving || initialEvent?.type !== 'feeding_breast') return;
    setSaving(true);
    setError(null);
    try {
      const updated = updateBreastEvent(initialEvent, { note });
      await store.putEvent(updated);
      onDone({ action: 'updated' });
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
      await store.putEvent(softDeleteEvent(initialEvent));
      onDone({ action: 'deleted' });
    } catch {
      setError('No se pudo eliminar el registro.');
      setSaving(false);
    }
  };

  const leftMs = activeTimer ? sumIntervalsMs(activeTimer.left, nowMs) : 0;
  const rightMs = activeTimer ? sumIntervalsMs(activeTimer.right, nowMs) : 0;
  const leftRunning = activeTimer !== null && isSideRunning(activeTimer.left);
  const rightRunning = activeTimer !== null && isSideRunning(activeTimer.right);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="feeding-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet__header">
          <h2 id="feeding-sheet-title" className="sheet__title">
            {isEditMode ? 'Editar alimentación' : 'Registrar alimentación'}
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

        {!isEditMode && (
          <div className="sheet__tabs sheet__tabs--three" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'breast'}
              className={
                tab === 'breast' ? 'sheet__tab sheet__tab--active' : 'sheet__tab'
              }
              onClick={() => {
                setTab('breast');
                setError(null);
              }}
            >
              Pecho
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'bottle'}
              className={
                tab === 'bottle' ? 'sheet__tab sheet__tab--active' : 'sheet__tab'
              }
              onClick={() => {
                setTab('bottle');
                setError(null);
              }}
            >
              Mamadera
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'pumping'}
              className={
                tab === 'pumping' ? 'sheet__tab sheet__tab--active' : 'sheet__tab'
              }
              onClick={() => {
                setTab('pumping');
                setError(null);
              }}
            >
              Extracción
            </button>
          </div>
        )}

        {/* --- TAB 1: BREASTFEEDING (S5-T1) --- */}
        {tab === 'breast' && !isEditMode && (
          <>
            {lastUsedBreastSide && (
              <p className="last-side-badge">
                Último lado usado:{' '}
                <strong>{BREAST_SIDE_LABELS[lastUsedBreastSide]}</strong>
              </p>
            )}

            <div className="breast-grid">
              <div
                className={
                  leftRunning ? 'breast-card breast-card--running' : 'breast-card'
                }
              >
                <span className="breast-card__label">Izquierdo</span>
                <span className="breast-card__clock">
                  {formatTimerClock(leftMs)}
                </span>
                <button
                  type="button"
                  className="breast-card__btn"
                  disabled={saving}
                  onClick={() => void handleToggleSide('left')}
                >
                  {leftRunning
                    ? 'Pausar'
                    : leftMs > 0
                      ? 'Reanudar'
                      : 'Iniciar'}
                </button>
              </div>

              <div
                className={
                  rightRunning
                    ? 'breast-card breast-card--running'
                    : 'breast-card'
                }
              >
                <span className="breast-card__label">Derecho</span>
                <span className="breast-card__clock">
                  {formatTimerClock(rightMs)}
                </span>
                <button
                  type="button"
                  className="breast-card__btn"
                  disabled={saving}
                  onClick={() => void handleToggleSide('right')}
                >
                  {rightRunning
                    ? 'Pausar'
                    : rightMs > 0
                      ? 'Reanudar'
                      : 'Iniciar'}
                </button>
              </div>
            </div>

            {activeTimer !== null && (
              <>
                <label className="sheet__field">
                  <span>Nota (opcional)</span>
                  <input
                    type="text"
                    value={note}
                    maxLength={MAX_SHORT_NOTE_LENGTH}
                    placeholder="Ej: buena prendida"
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>

                <div className="sheet__footer">
                  <button
                    type="button"
                    className="sheet__primary-btn"
                    disabled={saving}
                    onClick={() => void handleFinishBreast()}
                  >
                    Finalizar y guardar ({formatDurationCompact(leftMs + rightMs)})
                  </button>
                  <button
                    type="button"
                    className="sheet__danger-link"
                    disabled={saving}
                    onClick={() => void handleDiscardBreast()}
                  >
                    Descartar toma
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* --- EDIT EXISTING BREASTFEEDING --- */}
        {isEditMode && initialEvent?.type === 'feeding_breast' && (
          <>
            <p className="last-side-badge">
              Izq:{' '}
              <strong>
                {formatDurationCompact(sumIntervalsMs(initialEvent.payload.left))}
              </strong>{' '}
              · Der:{' '}
              <strong>
                {formatDurationCompact(sumIntervalsMs(initialEvent.payload.right))}
              </strong>
            </p>
            <label className="sheet__field">
              <span>Nota (opcional)</span>
              <input
                type="text"
                value={note}
                maxLength={MAX_SHORT_NOTE_LENGTH}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="sheet__footer">
              <button
                type="button"
                className="sheet__primary-btn"
                disabled={saving}
                onClick={() => void handleUpdateBreastNote()}
              >
                Guardar cambios
              </button>
              <DeleteConfirmControls
                confirmDelete={confirmDelete}
                saving={saving}
                onRequestDelete={() => setConfirmDelete(true)}
                onCancel={() => setConfirmDelete(false)}
                onConfirm={() => void handleDelete()}
              />
            </div>
          </>
        )}

        {/* --- TAB 2: BOTTLE (S5-T2) --- */}
        {tab === 'bottle' && (
          <>
            <div className="preset-row">
              {BOTTLE_PRESETS.map((ml) => (
                <button
                  key={ml}
                  type="button"
                  className={
                    bottleMl === String(ml)
                      ? 'preset-chip preset-chip--active'
                      : 'preset-chip'
                  }
                  onClick={() => setBottleMl(String(ml))}
                >
                  {ml} ml
                </button>
              ))}
            </div>

            <label className="sheet__field">
              <span>Cantidad (ml)</span>
              <input
                type="number"
                inputMode="numeric"
                min={AMOUNT_ML_MIN}
                max={AMOUNT_ML_MAX}
                value={bottleMl}
                onChange={(e) => setBottleMl(e.target.value)}
              />
            </label>

            <div className="sheet__kinds">
              {MILK_TYPES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={
                    milkType === m ? 'kind-btn kind-btn--selected' : 'kind-btn'
                  }
                  aria-pressed={milkType === m}
                  onClick={() => setMilkType(m)}
                >
                  {BOTTLE_MILK_LABELS[m]}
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
                placeholder="Ej: tomó todo rápido"
                onChange={(e) => setNote(e.target.value)}
              />
            </label>

            <div className="sheet__footer">
              <button
                type="button"
                className="sheet__primary-btn"
                disabled={saving}
                onClick={() => void handleSaveBottle()}
              >
                {isEditMode ? 'Guardar cambios' : 'Guardar mamadera'}
              </button>
              {isEditMode && (
                <DeleteConfirmControls
                  confirmDelete={confirmDelete}
                  saving={saving}
                  onRequestDelete={() => setConfirmDelete(true)}
                  onCancel={() => setConfirmDelete(false)}
                  onConfirm={() => void handleDelete()}
                />
              )}
            </div>
          </>
        )}

        {/* --- TAB 3: PUMPING (S5-T2) --- */}
        {tab === 'pumping' && (
          <>
            <div className="sheet__two-col">
              <label className="sheet__field">
                <span>Cantidad (ml)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={AMOUNT_ML_MAX}
                  placeholder="Ej: 60"
                  value={pumpMl}
                  onChange={(e) => setPumpMl(e.target.value)}
                />
              </label>

              <label className="sheet__field">
                <span>Duración (min)</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={180}
                  placeholder="Ej: 15"
                  value={pumpMinutes}
                  onChange={(e) => setPumpMinutes(e.target.value)}
                />
              </label>
            </div>

            <div className="sheet__kinds">
              {PUMPING_SIDES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={
                    pumpSide === s ? 'kind-btn kind-btn--selected' : 'kind-btn'
                  }
                  aria-pressed={pumpSide === s}
                  onClick={() => setPumpSide(pumpSide === s ? undefined : s)}
                >
                  {PUMPING_SIDE_LABELS[s]}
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
                onChange={(e) => setNote(e.target.value)}
              />
            </label>

            <div className="sheet__footer">
              <button
                type="button"
                className="sheet__primary-btn"
                disabled={saving}
                onClick={() => void handleSavePumping()}
              >
                {isEditMode ? 'Guardar cambios' : 'Guardar extracción'}
              </button>
              {isEditMode && (
                <DeleteConfirmControls
                  confirmDelete={confirmDelete}
                  saving={saving}
                  onRequestDelete={() => setConfirmDelete(true)}
                  onCancel={() => setConfirmDelete(false)}
                  onConfirm={() => void handleDelete()}
                />
              )}
            </div>
          </>
        )}

        {error && (
          <p className="sheet__error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

function DeleteConfirmControls(props: {
  confirmDelete: boolean;
  saving: boolean;
  onRequestDelete: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (props.confirmDelete) {
    return (
      <div className="sheet__confirm-delete">
        <button
          type="button"
          className="sheet__danger-btn"
          disabled={props.saving}
          onClick={props.onConfirm}
        >
          Confirmar eliminación
        </button>
        <button
          type="button"
          className="sheet__secondary-btn"
          disabled={props.saving}
          onClick={props.onCancel}
        >
          Cancelar
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      className="sheet__danger-link"
      disabled={props.saving}
      onClick={props.onRequestDelete}
    >
      Eliminar registro
    </button>
  );
}
