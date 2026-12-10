import { useEffect, useMemo, useState } from 'react';
import type { BabyEvent, BabyEventOf } from '../domain/babyEvent';
import {
  BOTTLE_MILK_LABELS,
  BREAST_SIDE_SHORT_LABELS,
  PUMPING_SIDE_LABELS,
  getLastBreastSide,
  sumIntervalsMs,
} from '../domain/feeding';
import { buildPediatricTextReport } from '../domain/pediatricReport';
import {
  REPORT_CATEGORIES,
  REPORT_CATEGORY_LABELS,
  formatDateKeyLabel,
  getDailyReport,
  getWeeklyReport,
  shiftLocalDateKey,
  type ReportCategory,
  type ReportEventWithInterval,
} from '../domain/reports';
import {
  SLEEP_KIND_ICONS,
  SLEEP_KIND_LABELS,
  computeElapsedMs,
  formatDurationCompact,
} from '../domain/sleep';
import { DIAPER_KIND_ICONS, DIAPER_KIND_LABELS } from '../domain/statusSummary';
import { formatLocalTimeHHMM, toLocalDateKey } from '../domain/time';
import type { EditableFeedingEvent } from './FeedingSheet';
import type { EditableHealthEvent } from './HealthSheet';

type HistoryMode = 'day' | 'week';

interface HistorySheetProps {
  readonly events: readonly BabyEvent[];
  readonly birthDateKey?: string | null;
  readonly onNotify?: (message: string) => void;
  readonly onSelectDiaper: (event: BabyEventOf<'diaper'>) => void;
  readonly onSelectSleep: (event: BabyEventOf<'sleep'>) => void;
  readonly onSelectFeeding: (event: EditableFeedingEvent) => void;
  readonly onSelectHealth: (event: EditableHealthEvent) => void;
  readonly onClose: () => void;
}

export function HistorySheet({
  events,
  birthDateKey,
  onNotify,
  onSelectDiaper,
  onSelectSleep,
  onSelectFeeding,
  onSelectHealth,
  onClose,
}: HistorySheetProps) {
  const todayKey = toLocalDateKey(new Date().toISOString());
  const yesterdayKey = shiftLocalDateKey(todayKey, -1);

  const [mode, setMode] = useState<HistoryMode>('day');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(yesterdayKey);
  const [category, setCategory] = useState<ReportCategory>('all');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const dailyReport = useMemo(
    () => getDailyReport(events, selectedDateKey, category),
    [events, selectedDateKey, category],
  );

  const weeklyReport = useMemo(
    () => getWeeklyReport(events, todayKey),
    [events, todayKey],
  );

  const pediatricText = useMemo(
    () =>
      buildPediatricTextReport({
        events,
        mode,
        dateKey: selectedDateKey,
        todayKey,
        birthDateKey,
      }),
    [events, mode, selectedDateKey, todayKey, birthDateKey],
  );

  const handleCopyPediatricText = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(pediatricText);
        onNotify?.('Resumen copiado para WhatsApp');
        return;
      }
    } catch {
      // Fallback below.
    }
    onNotify?.('No se pudo copiar automáticamente');
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const handleSelectEvent = (event: BabyEvent) => {
    if (event.type === 'diaper') {
      onSelectDiaper(event);
    } else if (event.type === 'sleep') {
      onSelectSleep(event);
    } else if (
      event.type === 'feeding_breast' ||
      event.type === 'feeding_bottle' ||
      event.type === 'pumping'
    ) {
      onSelectFeeding(event);
    } else {
      onSelectHealth(event);
    }
  };

  const feedingDetail = useMemo(() => {
    const { feeding } = dailyReport.summary;
    const parts: string[] = [];
    if (feeding.breastTotalMs > 0) {
      parts.push(`Pecho ${formatDurationCompact(feeding.breastTotalMs)}`);
    }
    if (feeding.bottleTotalMl > 0) {
      parts.push(`${feeding.bottleTotalMl} ml`);
    }
    if (feeding.pumpingCount > 0) {
      parts.push(`Extr. ${feeding.pumpingCount}`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'Sin tomas';
  }, [dailyReport.summary]);

  const sleepDetail = useMemo(() => {
    const { sleep } = dailyReport.summary;
    if (sleep.count === 0) return 'Sin registros';
    const parts: string[] = [];
    if (sleep.napCount > 0) parts.push(`${sleep.napCount} siesta(s)`);
    if (sleep.nightCount > 0) parts.push(`${sleep.nightCount} noct.`);
    return parts.join(' · ');
  }, [dailyReport.summary]);

  const diaperDetail = useMemo(() => {
    const { diaper } = dailyReport.summary;
    if (diaper.total === 0) return 'Sin cambios';
    const parts: string[] = [];
    if (diaper.pee > 0) parts.push(`💧 ${diaper.pee}`);
    if (diaper.poo > 0) parts.push(`💩 ${diaper.poo}`);
    if (diaper.both > 0) parts.push(`💧💩 ${diaper.both}`);
    return parts.join(' · ');
  }, [dailyReport.summary]);

  const healthDetail = useMemo(() => {
    const { health } = dailyReport.summary;
    if (health.total === 0) return 'Sin registros';
    const parts: string[] = [];
    if (health.tempCount > 0) parts.push(`🌡️ ${health.tempCount}`);
    if (health.medCount > 0) parts.push(`💊 ${health.medCount}`);
    if (health.growthCount > 0) parts.push(`📏 ${health.growthCount}`);
    if (health.noteCount > 0) parts.push(`📝 ${health.noteCount}`);
    return parts.join(' · ');
  }, [dailyReport.summary]);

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
        aria-labelledby="history-sheet-title"
      >
        <div className="sheet__header">
          <h2 id="history-sheet-title" className="sheet__title">
            📊 Histórico y reportes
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

        <div className="history-period-bar" role="group" aria-label="Período">
          <button
            type="button"
            className="history-chip"
            aria-pressed={mode === 'day' && selectedDateKey === todayKey}
            onClick={() => {
              setMode('day');
              setSelectedDateKey(todayKey);
            }}
          >
            Hoy
          </button>
          <button
            type="button"
            className="history-chip"
            aria-pressed={mode === 'day' && selectedDateKey === yesterdayKey}
            onClick={() => {
              setMode('day');
              setSelectedDateKey(yesterdayKey);
            }}
          >
            Ayer
          </button>
          <button
            type="button"
            className="history-chip"
            aria-pressed={mode === 'week'}
            onClick={() => setMode('week')}
          >
            7 días
          </button>
          <label className="history-date-picker">
            <span className="sr-only">Elegir fecha específica</span>
            <input
              type="date"
              className="history-date-input"
              max={todayKey}
              value={selectedDateKey}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedDateKey(e.target.value);
                  setMode('day');
                }
              }}
            />
          </label>
        </div>

        <div className="history-export-bar">
          <button
            type="button"
            className="history-export-btn"
            onClick={() => void handleCopyPediatricText()}
          >
            📋 Copiar para pediatra
          </button>
          <button
            type="button"
            className="history-export-btn"
            onClick={handlePrintPdf}
          >
            🖨️ Exportar PDF
          </button>
        </div>

        <pre className="print-report" aria-hidden="true">
          {pediatricText}
        </pre>

        {mode === 'day' ? (
          <div className="history-content">
            <div className="history-date-heading">
              <span>{formatDateKeyLabel(selectedDateKey, todayKey)}</span>
              <span className="history-date-heading__sub">
                {dailyReport.summary.totalEvents} evento(s)
              </span>
            </div>

            <div className="report-summary-grid">
              <div className="report-card">
                <span className="report-card__label">🍼 Tomas</span>
                <span className="report-card__value">
                  {dailyReport.summary.feeding.count}
                </span>
                <span className="report-card__detail">{feedingDetail}</span>
              </div>
              <div className="report-card">
                <span className="report-card__label">😴 Sueño</span>
                <span className="report-card__value">
                  {dailyReport.summary.sleep.totalMs > 0
                    ? formatDurationCompact(dailyReport.summary.sleep.totalMs)
                    : '—'}
                </span>
                <span className="report-card__detail">{sleepDetail}</span>
              </div>
              <div className="report-card">
                <span className="report-card__label">🧷 Pañales</span>
                <span className="report-card__value">
                  {dailyReport.summary.diaper.total}
                </span>
                <span className="report-card__detail">{diaperDetail}</span>
              </div>
              <div className="report-card">
                <span className="report-card__label">📝 Salud</span>
                <span className="report-card__value">
                  {dailyReport.summary.health.total}
                </span>
                <span className="report-card__detail">{healthDetail}</span>
              </div>
            </div>

            <div
              className="history-category-bar"
              role="group"
              aria-label="Filtrar por categoría"
            >
              {REPORT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className="history-chip history-chip--sm"
                  aria-pressed={category === cat}
                  onClick={() => setCategory(cat)}
                >
                  {REPORT_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            {dailyReport.timeSlots.length > 0 && (
              <div className="history-timeslots">
                <span className="history-timeslots__label">
                  Horarios ({REPORT_CATEGORY_LABELS[category].toLowerCase()}):
                </span>
                <div className="history-timeslots__list">
                  {dailyReport.timeSlots.map((slot, idx) => (
                    <span key={`${slot}-${idx}`} className="history-timeslot">
                      {slot}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="timeline">
              {dailyReport.items.length === 0 ? (
                <p className="timeline-empty">
                  Sin registros para esta fecha y categoría.
                </p>
              ) : (
                dailyReport.items.map((item) => (
                  <HistoryEventRow
                    key={item.event.id}
                    item={item}
                    onSelect={handleSelectEvent}
                  />
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="history-content">
            <div className="history-date-heading">
              <span>Últimos 7 días</span>
              <span className="history-date-heading__sub">
                Promedios diarios
              </span>
            </div>

            <div className="report-summary-grid">
              <div className="report-card">
                <span className="report-card__label">🍼 Tomas</span>
                <span className="report-card__value">
                  {weeklyReport.totals.feedingCount}
                </span>
                <span className="report-card__detail">
                  ~{weeklyReport.averages.feedingPerDay}/día
                  {weeklyReport.totals.bottleTotalMl > 0
                    ? ` · ${weeklyReport.averages.bottleMlPerDay} ml/día`
                    : ''}
                </span>
              </div>
              <div className="report-card">
                <span className="report-card__label">😴 Sueño</span>
                <span className="report-card__value">
                  {weeklyReport.totals.sleepTotalMs > 0
                    ? formatDurationCompact(weeklyReport.averages.sleepMsPerDay)
                    : '—'}
                </span>
                <span className="report-card__detail">
                  prom/día · total{' '}
                  {weeklyReport.totals.sleepTotalMs > 0
                    ? formatDurationCompact(weeklyReport.totals.sleepTotalMs)
                    : '0 min'}
                </span>
              </div>
              <div className="report-card">
                <span className="report-card__label">🧷 Pañales</span>
                <span className="report-card__value">
                  {weeklyReport.totals.diaperTotal}
                </span>
                <span className="report-card__detail">
                  ~{weeklyReport.averages.diaperPerDay}/día
                </span>
              </div>
              <div className="report-card">
                <span className="report-card__label">📝 Salud</span>
                <span className="report-card__value">
                  {weeklyReport.totals.healthTotal}
                </span>
                <span className="report-card__detail">en 7 días</span>
              </div>
            </div>

            <div className="weekly-days-list">
              {weeklyReport.days.map((day) => (
                <button
                  key={day.dateKey}
                  type="button"
                  className="weekly-day-row"
                  onClick={() => {
                    setSelectedDateKey(day.dateKey);
                    setMode('day');
                  }}
                >
                  <div className="weekly-day-row__date">
                    <strong>{formatDateKeyLabel(day.dateKey, todayKey)}</strong>
                    <span className="weekly-day-row__sub">{day.dateKey}</span>
                  </div>
                  <div className="weekly-day-row__stats">
                    <span>🍼 {day.feeding.count}</span>
                    <span>
                      😴{' '}
                      {day.sleep.totalMs > 0
                        ? formatDurationCompact(day.sleep.totalMs)
                        : '—'}
                    </span>
                    <span>🧷 {day.diaper.total}</span>
                  </div>
                  <span className="timeline-item__chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function describeEvent(event: BabyEvent): {
  icon: string;
  title: string;
  note?: string;
  timeText: string;
} {
  const timeLabel = formatLocalTimeHHMM(event.startedAt);

  if (event.type === 'diaper') {
    return {
      icon: DIAPER_KIND_ICONS[event.payload.diaperKind],
      title: `Pañal · ${DIAPER_KIND_LABELS[event.payload.diaperKind]}`,
      note: event.payload.note,
      timeText: timeLabel,
    };
  }

  if (event.type === 'sleep') {
    const endLabel =
      event.endedAt !== null ? formatLocalTimeHHMM(event.endedAt) : null;
    const durationLabel =
      event.endedAt !== null
        ? formatDurationCompact(computeElapsedMs(event.startedAt, event.endedAt))
        : null;
    return {
      icon: SLEEP_KIND_ICONS[event.payload.kind],
      title: `Sueño · ${SLEEP_KIND_LABELS[event.payload.kind]}${durationLabel ? ` (${durationLabel})` : ''}`,
      note: event.payload.note,
      timeText: endLabel ? `${timeLabel}–${endLabel}` : timeLabel,
    };
  }

  if (event.type === 'feeding_breast') {
    const totalMs =
      sumIntervalsMs(event.payload.left) + sumIntervalsMs(event.payload.right);
    const lastSide = getLastBreastSide(event.payload.left, event.payload.right);
    const sideText = lastSide
      ? ` · Últ: ${BREAST_SIDE_SHORT_LABELS[lastSide]}`
      : '';
    return {
      icon: '🤱',
      title: `Pecho (${formatDurationCompact(totalMs)})${sideText}`,
      note: event.payload.note,
      timeText: timeLabel,
    };
  }

  if (event.type === 'feeding_bottle') {
    return {
      icon: '🍼',
      title: `Mamadera · ${event.payload.amountMl} ml (${BOTTLE_MILK_LABELS[event.payload.milkType]})`,
      note: event.payload.note,
      timeText: timeLabel,
    };
  }

  if (event.type === 'pumping') {
    const parts: string[] = [];
    if (event.payload.amountMl !== undefined) {
      parts.push(`${event.payload.amountMl} ml`);
    }
    if (event.payload.durationSec !== undefined) {
      parts.push(formatDurationCompact(event.payload.durationSec * 1000));
    }
    if (event.payload.side !== undefined) {
      parts.push(PUMPING_SIDE_LABELS[event.payload.side]);
    }
    return {
      icon: '🧴',
      title: `Extracción${parts.length > 0 ? ` · ${parts.join(' · ')}` : ''}`,
      note: event.payload.note,
      timeText: timeLabel,
    };
  }

  if (event.type === 'health_temp') {
    return {
      icon: '🌡️',
      title: `Temperatura · ${event.payload.tempC} °C`,
      note: event.payload.note,
      timeText: timeLabel,
    };
  }

  if (event.type === 'health_med') {
    return {
      icon: '💊',
      title: `${event.payload.medName} · ${event.payload.dose}`,
      note: event.payload.note,
      timeText: timeLabel,
    };
  }

  if (event.type === 'health_growth') {
    const parts: string[] = [];
    if (event.payload.weightKg !== undefined) {
      parts.push(`${event.payload.weightKg} kg`);
    }
    if (event.payload.heightCm !== undefined) {
      parts.push(`${event.payload.heightCm} cm`);
    }
    return {
      icon: '📏',
      title: `Crecimiento · ${parts.join(' · ')}`,
      note: event.payload.note,
      timeText: timeLabel,
    };
  }

  return {
    icon: '📝',
    title: 'Nota',
    note: event.payload.text,
    timeText: timeLabel,
  };
}

function HistoryEventRow({
  item,
  onSelect,
}: {
  readonly item: ReportEventWithInterval;
  readonly onSelect: (event: BabyEvent) => void;
}) {
  const { icon, title, note, timeText } = describeEvent(item.event);

  return (
    <button
      type="button"
      className="timeline-item timeline-item--interactive"
      onClick={() => onSelect(item.event)}
    >
      <span className="timeline-item__icon" aria-hidden="true">
        {icon}
      </span>
      <div className="timeline-item__body">
        <div className="timeline-item__title">{title}</div>
        {item.intervalLabel && (
          <span className="history-interval-badge">
            {item.intervalLabel} desde anterior
          </span>
        )}
        {note && <p className="timeline-item__note">{note}</p>}
      </div>
      <time className="timeline-item__time" dateTime={item.event.startedAt}>
        {timeText}
      </time>
      <span className="timeline-item__chevron" aria-hidden="true">
        ›
      </span>
    </button>
  );
}
