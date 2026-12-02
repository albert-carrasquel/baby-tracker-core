import { useEffect, useState } from 'react';
import {
  HEIGHT_CM_MAX,
  HEIGHT_CM_MIN,
  MAX_MED_FIELD_LENGTH,
  MAX_PEDIATRIC_NOTE_LENGTH,
  MAX_SHORT_NOTE_LENGTH,
  TEMP_C_MAX,
  TEMP_C_MIN,
  WEIGHT_KG_MAX,
  WEIGHT_KG_MIN,
  type BabyEventOf,
} from '../domain/babyEvent';
import { softDeleteEvent } from '../domain/eventMutations';
import {
  createGrowthEvent,
  createMedEvent,
  createNoteEvent,
  createTempEvent,
  updateGrowthEvent,
  updateMedEvent,
  updateNoteEvent,
  updateTempEvent,
} from '../domain/health';
import {
  parseDateTimeLocalToIso,
  toDateTimeLocalValue,
  toLocalDateKey,
} from '../domain/time';
import type { EventStore } from '../storage';

export type EditableHealthEvent =
  | BabyEventOf<'health_temp'>
  | BabyEventOf<'health_med'>
  | BabyEventOf<'health_growth'>
  | BabyEventOf<'note'>;

export type HealthSheetResult =
  | { readonly action: 'created'; readonly kind: EditableHealthEvent['type'] }
  | { readonly action: 'updated' }
  | { readonly action: 'deleted' };

interface HealthSheetProps {
  readonly store: EventStore;
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly growthHistory: readonly BabyEventOf<'health_growth'>[];
  readonly initialEvent?: EditableHealthEvent;
  readonly onSelectGrowth?: (event: BabyEventOf<'health_growth'>) => void;
  readonly onClose: () => void;
  readonly onDone: (result: HealthSheetResult) => void;
}

type HealthTab = 'temp' | 'med' | 'growth' | 'note';

function tabFromEvent(event?: EditableHealthEvent): HealthTab {
  if (!event) return 'temp';
  if (event.type === 'health_med') return 'med';
  if (event.type === 'health_growth') return 'growth';
  if (event.type === 'note') return 'note';
  return 'temp';
}

export function HealthSheet({
  store,
  babyId,
  createdBy,
  growthHistory,
  initialEvent,
  onSelectGrowth,
  onClose,
  onDone,
}: HealthSheetProps) {
  const isEditMode = initialEvent !== undefined;
  const [tab, setTab] = useState<HealthTab>(() => tabFromEvent(initialEvent));

  const [tempC, setTempC] = useState(() =>
    initialEvent?.type === 'health_temp' ? String(initialEvent.payload.tempC) : '36.8',
  );
  const [medName, setMedName] = useState(() =>
    initialEvent?.type === 'health_med' ? initialEvent.payload.medName : '',
  );
  const [dose, setDose] = useState(() =>
    initialEvent?.type === 'health_med' ? initialEvent.payload.dose : '',
  );
  const [weightKg, setWeightKg] = useState(() =>
    initialEvent?.type === 'health_growth' &&
    initialEvent.payload.weightKg !== undefined
      ? String(initialEvent.payload.weightKg)
      : '',
  );
  const [heightCm, setHeightCm] = useState(() =>
    initialEvent?.type === 'health_growth' &&
    initialEvent.payload.heightCm !== undefined
      ? String(initialEvent.payload.heightCm)
      : '',
  );
  const [noteText, setNoteText] = useState(() =>
    initialEvent?.type === 'note' ? initialEvent.payload.text : '',
  );
  const [shortNote, setShortNote] = useState(() =>
    initialEvent && initialEvent.type !== 'note'
      ? (initialEvent.payload.note ?? '')
      : '',
  );
  const [timeValue, setTimeValue] = useState(() =>
    toDateTimeLocalValue(
      initialEvent ? new Date(initialEvent.startedAt) : new Date(),
    ),
  );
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

  const handleSave = async () => {
    if (saving) return;
    const startedAt = parseDateTimeLocalToIso(timeValue);
    if (startedAt === null) {
      setError('Hora inválida o en el futuro.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (tab === 'temp') {
        const parsed = Number(tempC);
        if (!Number.isFinite(parsed) || parsed < TEMP_C_MIN || parsed > TEMP_C_MAX) {
          setError(`Temperatura válida: ${TEMP_C_MIN}–${TEMP_C_MAX} °C.`);
          setSaving(false);
          return;
        }
        if (isEditMode && initialEvent?.type === 'health_temp') {
          await store.putEvent(
            updateTempEvent(initialEvent, {
              tempC: parsed,
              startedAt,
              note: shortNote,
            }),
          );
          onDone({ action: 'updated' });
        } else {
          await store.saveNewEvent(
            createTempEvent({
              tempC: parsed,
              startedAt,
              note: shortNote,
              babyId,
              createdBy,
            }),
          );
          onDone({ action: 'created', kind: 'health_temp' });
        }
        return;
      }

      if (tab === 'med') {
        if (medName.trim() === '' || dose.trim() === '') {
          setError('Completá medicamento y dosis.');
          setSaving(false);
          return;
        }
        if (isEditMode && initialEvent?.type === 'health_med') {
          await store.putEvent(
            updateMedEvent(initialEvent, {
              medName,
              dose,
              startedAt,
              note: shortNote,
            }),
          );
          onDone({ action: 'updated' });
        } else {
          await store.saveNewEvent(
            createMedEvent({
              medName,
              dose,
              startedAt,
              note: shortNote,
              babyId,
              createdBy,
            }),
          );
          onDone({ action: 'created', kind: 'health_med' });
        }
        return;
      }

      if (tab === 'growth') {
        const w = weightKg.trim() !== '' ? Number(weightKg) : undefined;
        const h = heightCm.trim() !== '' ? Number(heightCm) : undefined;
        if (w === undefined && h === undefined) {
          setError('Ingresá peso (kg) y/o talla (cm).');
          setSaving(false);
          return;
        }
        if (isEditMode && initialEvent?.type === 'health_growth') {
          await store.putEvent(
            updateGrowthEvent(initialEvent, {
              weightKg: w,
              heightCm: h,
              startedAt,
              note: shortNote,
            }),
          );
          onDone({ action: 'updated' });
        } else {
          await store.saveNewEvent(
            createGrowthEvent({
              weightKg: w,
              heightCm: h,
              startedAt,
              note: shortNote,
              babyId,
              createdBy,
            }),
          );
          onDone({ action: 'created', kind: 'health_growth' });
        }
        return;
      }

      // tab === 'note'
      if (noteText.trim() === '') {
        setError('Escribí una nota breve.');
        setSaving(false);
        return;
      }
      if (isEditMode && initialEvent?.type === 'note') {
        await store.putEvent(
          updateNoteEvent(initialEvent, { text: noteText, startedAt }),
        );
        onDone({ action: 'updated' });
      } else {
        await store.saveNewEvent(
          createNoteEvent({ text: noteText, startedAt, babyId, createdBy }),
        );
        onDone({ action: 'created', kind: 'note' });
      }
    } catch {
      setError('No se pudo guardar. Revisá los valores ingresados.');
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

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="health-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet__header">
          <h2 id="health-sheet-title" className="sheet__title">
            {isEditMode ? 'Editar registro de salud' : 'Salud, crecimiento y notas'}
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
          <div className="sheet__tabs sheet__tabs--four" role="tablist">
            {(
              [
                ['temp', 'Temp'],
                ['med', 'Med'],
                ['growth', 'Crecim.'],
                ['note', 'Nota'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={
                  tab === key ? 'sheet__tab sheet__tab--active' : 'sheet__tab'
                }
                onClick={() => {
                  setTab(key);
                  setError(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {tab === 'temp' && (
          <label className="sheet__field">
            <span>Temperatura (°C)</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min={TEMP_C_MIN}
              max={TEMP_C_MAX}
              value={tempC}
              onChange={(e) => setTempC(e.target.value)}
            />
          </label>
        )}

        {tab === 'med' && (
          <>
            <label className="sheet__field">
              <span>Medicamento</span>
              <input
                type="text"
                maxLength={MAX_MED_FIELD_LENGTH}
                placeholder="Ej: Paracetamol / Vitamina D"
                value={medName}
                onChange={(e) => setMedName(e.target.value)}
              />
            </label>
            <label className="sheet__field">
              <span>Dosis</span>
              <input
                type="text"
                maxLength={MAX_MED_FIELD_LENGTH}
                placeholder="Ej: 0.6 ml / 2 gotas"
                value={dose}
                onChange={(e) => setDose(e.target.value)}
              />
            </label>
          </>
        )}

        {tab === 'growth' && (
          <div className="sheet__two-col">
            <label className="sheet__field">
              <span>Peso (kg)</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={WEIGHT_KG_MIN}
                max={WEIGHT_KG_MAX}
                placeholder="Ej: 4.35"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
              />
            </label>
            <label className="sheet__field">
              <span>Talla (cm)</span>
              <input
                type="number"
                inputMode="decimal"
                step="0.1"
                min={HEIGHT_CM_MIN}
                max={HEIGHT_CM_MAX}
                placeholder="Ej: 54.5"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
              />
            </label>
          </div>
        )}

        {tab === 'note' ? (
          <label className="sheet__field">
            <span>Nota para pediatra</span>
            <textarea
              rows={3}
              maxLength={MAX_PEDIATRIC_NOTE_LENGTH}
              placeholder="Ej: consultar sobre reflujo leve o vacunas"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />
          </label>
        ) : (
          <label className="sheet__field">
            <span>Nota breve (opcional)</span>
            <input
              type="text"
              maxLength={MAX_SHORT_NOTE_LENGTH}
              value={shortNote}
              onChange={(e) => setShortNote(e.target.value)}
            />
          </label>
        )}

        <label className="sheet__field">
          <span>Fecha y hora</span>
          <input
            type="datetime-local"
            value={timeValue}
            max={toDateTimeLocalValue(new Date())}
            onChange={(e) => setTimeValue(e.target.value)}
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
            onClick={() => void handleSave()}
          >
            {isEditMode ? 'Guardar cambios' : 'Guardar'}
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

        {tab === 'growth' && !isEditMode && growthHistory.length > 0 && (
          <div className="growth-history">
            <h3 className="growth-history__title">Historial reciente</h3>
            <ul className="growth-history__list">
              {growthHistory.slice(0, 5).map((item) => {
                const parts: string[] = [];
                if (item.payload.weightKg !== undefined) {
                  parts.push(`${item.payload.weightKg} kg`);
                }
                if (item.payload.heightCm !== undefined) {
                  parts.push(`${item.payload.heightCm} cm`);
                }
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="growth-history__item"
                      onClick={() => onSelectGrowth?.(item)}
                    >
                      <span>{toLocalDateKey(item.startedAt)}</span>
                      <strong>{parts.join(' · ')}</strong>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
