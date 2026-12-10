import { useEffect, useState, type FormEvent } from 'react';
import {
  DEFAULT_CARE_TEMPLATE,
  MAX_CARE_NOTE_LENGTH,
  MAX_CARE_STAGE_LENGTH,
  MAX_CARE_TITLE_LENGTH,
  createBabyCareMilestone,
  softDeleteCareMilestone,
  toggleCareMilestone,
  updateCareMilestone,
  type BabyCareMilestone,
} from '../domain/careSchedule';
import { toLocalDateKey } from '../domain/time';
import type { EventStore } from '../storage';

interface CareMilestonesSheetProps {
  readonly store: EventStore;
  readonly items: readonly BabyCareMilestone[];
  readonly babyId?: string;
  readonly createdBy?: string;
  readonly onChanged: (toastMessage?: string) => Promise<void>;
  readonly onClose: () => void;
}

export function CareMilestonesSheet({
  store,
  items,
  babyId,
  createdBy,
  onChanged,
  onClose,
}: CareMilestonesSheetProps) {
  const todayKey = toLocalDateKey(new Date().toISOString());

  const [stage, setStage] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStage, setEditStage] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editNote, setEditNote] = useState('');

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleLoadTemplate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const baseMs = Date.now();
      for (let i = 0; i < DEFAULT_CARE_TEMPLATE.length; i += 1) {
        const tpl = DEFAULT_CARE_TEMPLATE[i];
        if (!tpl) continue;
        const item = createBabyCareMilestone({
          babyId,
          createdBy,
          stage: tpl.stage,
          title: tpl.title,
          now: new Date(baseMs + i * 1000),
        });
        await store.putCareMilestone(item);
      }
      await onChanged('Guía inicial cargada');
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || stage.trim().length === 0 || title.trim().length === 0) return;
    setBusy(true);
    try {
      const item = createBabyCareMilestone({
        babyId,
        createdBy,
        stage,
        title,
        note: note.trim().length > 0 ? note : null,
      });
      await store.putCareMilestone(item);
      setStage('');
      setTitle('');
      setNote('');
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (item: BabyCareMilestone) => {
    if (busy) return;
    setBusy(true);
    try {
      await store.putCareMilestone(toggleCareMilestone(item, todayKey));
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleStartEdit = (item: BabyCareMilestone) => {
    setEditingId(item.id);
    setEditStage(item.stage);
    setEditTitle(item.title);
    setEditDate(item.completedDate ?? '');
    setEditNote(item.note ?? '');
  };

  const handleSaveEdit = async (item: BabyCareMilestone) => {
    if (busy || editStage.trim().length === 0 || editTitle.trim().length === 0) {
      return;
    }
    setBusy(true);
    try {
      await store.putCareMilestone(
        updateCareMilestone(item, {
          stage: editStage,
          title: editTitle,
          completedDate: editDate.trim().length > 0 ? editDate : null,
          note: editNote.trim().length > 0 ? editNote : null,
        }),
      );
      setEditingId(null);
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: BabyCareMilestone) => {
    if (busy) return;
    setBusy(true);
    try {
      await store.putCareMilestone(softDeleteCareMilestone(item));
      if (editingId === item.id) {
        setEditingId(null);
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
        aria-labelledby="care-sheet-title"
      >
        <div className="sheet__header">
          <h2 id="care-sheet-title" className="sheet__title">
            💉 Controles y vacunas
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
          <div className="lists-add-form__row">
            <input
              type="text"
              className="lists-input lists-input--sm care-stage-input"
              placeholder="Etapa (ej. 2 meses)"
              maxLength={MAX_CARE_STAGE_LENGTH}
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              aria-label="Etapa"
            />
            <input
              type="text"
              className="lists-input lists-input--sm"
              placeholder="Control o vacuna..."
              maxLength={MAX_CARE_TITLE_LENGTH}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Título del control o vacuna"
            />
          </div>
          <div className="lists-add-form__row">
            <input
              type="text"
              className="lists-input lists-input--sm"
              placeholder="Nota opcional (ej. lote, pediatra)"
              maxLength={MAX_CARE_NOTE_LENGTH}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              aria-label="Nota opcional"
            />
            <button
              type="submit"
              className="lists-add-btn"
              disabled={
                busy || stage.trim().length === 0 || title.trim().length === 0
              }
            >
              Agregar
            </button>
          </div>
        </form>

        <div className="history-content">
          {items.length === 0 ? (
            <div className="timeline-empty">
              <p>Sin controles ni vacunas cargados.</p>
              <button
                type="button"
                className="history-export-btn care-template-btn"
                disabled={busy}
                onClick={() => void handleLoadTemplate()}
              >
                ✨ Cargar guía inicial (RN a 12 meses)
              </button>
            </div>
          ) : (
            <div className="lists-items">
              {items.map((item) =>
                editingId === item.id ? (
                  <div key={item.id} className="lists-edit-card">
                    <div className="lists-add-form__row">
                      <input
                        type="text"
                        className="lists-input lists-input--sm care-stage-input"
                        maxLength={MAX_CARE_STAGE_LENGTH}
                        value={editStage}
                        onChange={(e) => setEditStage(e.target.value)}
                        aria-label="Editar etapa"
                      />
                      <input
                        type="date"
                        className="history-date-input"
                        max={todayKey}
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        aria-label="Fecha de aplicación"
                      />
                    </div>
                    <input
                      type="text"
                      className="lists-input"
                      maxLength={MAX_CARE_TITLE_LENGTH}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      aria-label="Editar título"
                    />
                    <input
                      type="text"
                      className="lists-input lists-input--sm"
                      placeholder="Nota opcional"
                      maxLength={MAX_CARE_NOTE_LENGTH}
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      aria-label="Editar nota"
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
                        disabled={
                          busy ||
                          editStage.trim().length === 0 ||
                          editTitle.trim().length === 0
                        }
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
                          : `Marcar ${item.title} como aplicado`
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
                      <span className="care-stage-tag">{item.stage}</span>
                      <span className="lists-item__title">{item.title}</span>
                      {(item.completedDate || item.note) && (
                        <span className="lists-item__note">
                          {item.completedDate ? `📅 ${item.completedDate}` : ''}
                          {item.completedDate && item.note ? ' · ' : ''}
                          {item.note ?? ''}
                        </span>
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
