import { useEffect } from 'react';
import { FEEDING_ALERT_OPTIONS } from '../domain/careSchedule';
import { formatBabyAge } from '../domain/pediatricReport';
import { toLocalDateKey } from '../domain/time';

interface MoreSheetProps {
  readonly birthDateKey: string | null;
  readonly onChangeBirthDate: (next: string | null) => void;
  readonly feedingAlertHours: number | null;
  readonly onChangeFeedingAlertHours: (hours: number | null) => void;
  readonly onOpenHistory: () => void;
  readonly onOpenLists: () => void;
  readonly onOpenInventory: () => void;
  readonly onOpenCare: () => void;
  readonly onClose: () => void;
}

export function MoreSheet({
  birthDateKey,
  onChangeBirthDate,
  feedingAlertHours,
  onChangeFeedingAlertHours,
  onOpenHistory,
  onOpenLists,
  onOpenInventory,
  onOpenCare,
  onClose,
}: MoreSheetProps) {
  const todayKey = toLocalDateKey(new Date().toISOString());
  const ageLabel = birthDateKey ? formatBabyAge(birthDateKey, todayKey) : null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="more-sheet-title"
      >
        <div className="sheet__header">
          <h2 id="more-sheet-title" className="sheet__title">
            Más opciones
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

        <div className="baby-age-card">
          <div className="baby-age-card__info">
            <span className="baby-age-card__label">👶 Edad del bebé</span>
            <span className="baby-age-card__value">
              {ageLabel ?? 'Configurá fecha de nacimiento'}
            </span>
          </div>
          <label className="baby-age-card__picker">
            <span className="sr-only">Fecha de nacimiento</span>
            <input
              type="date"
              className="history-date-input"
              max={todayKey}
              value={birthDateKey ?? ''}
              onChange={(e) =>
                onChangeBirthDate(e.target.value ? e.target.value : null)
              }
            />
          </label>
        </div>

        <div className="more-menu">
          <button
            type="button"
            className="more-menu__item"
            onClick={() => {
              onClose();
              onOpenHistory();
            }}
          >
            <span className="more-menu__icon" aria-hidden="true">
              📊
            </span>
            <div className="more-menu__body">
              <span className="more-menu__title">Histórico y reportes</span>
              <span className="more-menu__desc">
                Consultá totales, horarios e intervalos por día o semana
              </span>
            </div>
            <span className="timeline-item__chevron" aria-hidden="true">
              ›
            </span>
          </button>

          <button
            type="button"
            className="more-menu__item"
            onClick={() => {
              onClose();
              onOpenLists();
            }}
          >
            <span className="more-menu__icon" aria-hidden="true">
              ✅
            </span>
            <div className="more-menu__body">
              <span className="more-menu__title">Listas</span>
              <span className="more-menu__desc">
                Compras del bebé y pendientes compartidos
              </span>
            </div>
            <span className="timeline-item__chevron" aria-hidden="true">
              ›
            </span>
          </button>

          <button
            type="button"
            className="more-menu__item"
            onClick={() => {
              onClose();
              onOpenInventory();
            }}
          >
            <span className="more-menu__icon" aria-hidden="true">
              📦
            </span>
            <div className="more-menu__body">
              <span className="more-menu__title">Stock</span>
              <span className="more-menu__desc">
                Pañales, fórmula y consumibles con envío rápido a Compras
              </span>
            </div>
            <span className="timeline-item__chevron" aria-hidden="true">
              ›
            </span>
          </button>

          <button
            type="button"
            className="more-menu__item"
            onClick={() => {
              onClose();
              onOpenCare();
            }}
          >
            <span className="more-menu__icon" aria-hidden="true">
              💉
            </span>
            <div className="more-menu__body">
              <span className="more-menu__title">Controles y vacunas</span>
              <span className="more-menu__desc">
                Checklist de controles pediátricos y fechas de vacunas
              </span>
            </div>
            <span className="timeline-item__chevron" aria-hidden="true">
              ›
            </span>
          </button>
        </div>

        <div className="feeding-alert-pref">
          <span className="baby-age-card__label">
            ⏱️ Aviso suave si pasan más horas desde la última toma
          </span>
          <div className="history-category-bar">
            {FEEDING_ALERT_OPTIONS.map((opt) => (
              <button
                key={String(opt)}
                type="button"
                className="history-chip history-chip--sm"
                aria-pressed={feedingAlertHours === opt}
                onClick={() => onChangeFeedingAlertHours(opt)}
              >
                {opt === null ? 'Desactivado' : `${opt} h`}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
