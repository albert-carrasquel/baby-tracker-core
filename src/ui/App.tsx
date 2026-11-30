import { useCallback, useEffect, useState } from 'react';
import { APP_METADATA, formatShellStatus } from '../domain/appInfo';
import {
  getActiveEventsForLocalDate,
  type BabyEvent,
  type BabyEventOf,
} from '../domain/babyEvent';
import {
  DIAPER_KIND_ICONS,
  DIAPER_KIND_LABELS,
  getLastDiaperSummary,
} from '../domain/statusSummary';
import {
  THEME_META_COLORS,
  parseThemeMode,
  persistTheme,
  readStoredTheme,
  toggleThemeMode,
  type ThemeMode,
} from '../domain/theme';
import { formatLocalTimeHHMM, toLocalDateKey } from '../domain/time';
import { getDefaultEventStore } from '../storage';
import { DiaperSheet, type DiaperSheetResult } from './DiaperSheet';
import './App.css';

function applyThemeToDocument(mode: ThemeMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  root.dataset['theme'] = mode;

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', THEME_META_COLORS[mode]);
  }
}

function getInitialThemeFromDomOrStorage(): ThemeMode {
  if (typeof document !== 'undefined') {
    const domTheme = parseThemeMode(document.documentElement.dataset['theme']);
    if (domTheme !== null) {
      return domTheme;
    }
  }

  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  const storage =
    typeof window !== 'undefined' ? window.localStorage : undefined;

  return readStoredTheme(storage, prefersDark);
}

export function App() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [theme, setTheme] = useState<ThemeMode>(getInitialThemeFromDomOrStorage);
  const [events, setEvents] = useState<BabyEvent[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [diaperOpen, setDiaperOpen] = useState(false);
  const [editingDiaper, setEditingDiaper] = useState<BabyEventOf<'diaper'> | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);

  const loadActiveEvents = useCallback(async () => {
    try {
      const store = getDefaultEventStore();
      const active = await store.listActiveEvents();
      setEvents(active);
      setNowMs(Date.now());
    } catch {
      // Keep UI usable if IndexedDB is temporarily unavailable.
    }
  }, []);

  useEffect(() => {
    void loadActiveEvents();
  }, [loadActiveEvents]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (toast === null) return;
    const id = window.setTimeout(() => setToast(null), 2500);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleToggleNightMode = () => {
    const next = toggleThemeMode(theme);
    applyThemeToDocument(next);
    persistTheme(
      typeof window !== 'undefined' ? window.localStorage : undefined,
      next,
    );
    setTheme(next);
  };

  const handleDiaperSheetClose = () => {
    setDiaperOpen(false);
    setEditingDiaper(null);
  };

  const handleDiaperDone = (result: DiaperSheetResult) => {
    setDiaperOpen(false);
    setEditingDiaper(null);
    if (result.action === 'created') {
      setToast(
        `Pañal registrado: ${DIAPER_KIND_LABELS[result.kind].toLowerCase()}`,
      );
    } else if (result.action === 'updated') {
      setToast(
        `Pañal actualizado: ${DIAPER_KIND_LABELS[result.kind].toLowerCase()}`,
      );
    } else {
      setToast('Registro eliminado');
    }
    void loadActiveEvents();
  };

  const isNightMode = theme === 'night';
  const lastDiaper = getLastDiaperSummary(events, nowMs);
  const todayKey = toLocalDateKey(new Date(nowMs).toISOString());
  const todayEvents = getActiveEventsForLocalDate(events, todayKey);

  return (
    <>
      <header className="app-header">
        <h1 className="app-header__title">{APP_METADATA.name}</h1>
        <div className="app-header__actions">
          <span
            className="app-header__status"
            role="status"
            aria-live="polite"
            title={formatShellStatus(isOnline)}
          >
            <span aria-hidden="true">{isOnline ? '●' : '○'}</span>{' '}
            {isOnline ? 'En línea' : 'Sin red'}
          </span>

          <button
            type="button"
            className="theme-toggle-btn"
            aria-pressed={isNightMode}
            aria-label={
              isNightMode ? 'Desactivar modo noche' : 'Activar modo noche'
            }
            onClick={handleToggleNightMode}
          >
            <span aria-hidden="true">{isNightMode ? '🌙' : '☀️'}</span>
            <span>Noche</span>
          </button>
        </div>
      </header>

      <main className="app-main">
        <section aria-labelledby="status-heading">
          <h2 id="status-heading" className="status-section__heading">
            Estado actual
          </h2>
          <div className="status-cards">
            <StatusCard icon="🍼" label="Última toma" value="—" />
            <StatusCard
              icon="🧷"
              label="Último pañal"
              value={lastDiaper ? lastDiaper.elapsedText : '—'}
              detail={lastDiaper?.kindLabel}
            />
            <StatusCard icon="😴" label="Vigilia" value="—" />
          </div>
        </section>

        <section aria-labelledby="timeline-heading">
          <h2 id="timeline-heading" className="timeline-section__heading">
            Hoy
          </h2>
          <div className="timeline">
            {todayEvents.length === 0 ? (
              <p className="timeline-empty">
                Sin registros todavía. Usá los botones de abajo para empezar.
              </p>
            ) : (
              todayEvents.map((event) => (
                <TimelineItem
                  key={event.id}
                  event={event}
                  onSelectDiaper={(diaper) => setEditingDiaper(diaper)}
                />
              ))
            )}
          </div>
        </section>
      </main>

      <nav className="quick-actions" aria-label="Acciones rápidas">
        <QuickActionButton icon="🍼" label="Toma" />
        <QuickActionButton icon="😴" label="Sueño" />
        <QuickActionButton
          icon="🧷"
          label="Pañal"
          onClick={() => {
            setEditingDiaper(null);
            setDiaperOpen(true);
          }}
        />
        <QuickActionButton icon="📝" label="Salud" />
      </nav>

      {(diaperOpen || editingDiaper !== null) && (
        <DiaperSheet
          key={editingDiaper?.id ?? 'new-diaper'}
          store={getDefaultEventStore()}
          initialEvent={editingDiaper ?? undefined}
          onClose={handleDiaperSheetClose}
          onDone={handleDiaperDone}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </>
  );
}

function StatusCard(props: {
  icon: string;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="status-card">
      <span className="status-card__icon" aria-hidden="true">
        {props.icon}
      </span>
      <span className="status-card__label">{props.label}</span>
      <span className="status-card__value">{props.value}</span>
      {props.detail && (
        <span className="status-card__detail">{props.detail}</span>
      )}
    </div>
  );
}

function TimelineItem(props: {
  event: BabyEvent;
  onSelectDiaper: (event: BabyEventOf<'diaper'>) => void;
}) {
  const { event, onSelectDiaper } = props;
  const timeLabel = formatLocalTimeHHMM(event.startedAt);

  if (event.type === 'diaper') {
    const icon = DIAPER_KIND_ICONS[event.payload.diaperKind];
    const kindLabel = DIAPER_KIND_LABELS[event.payload.diaperKind];
    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectDiaper(event)}
        aria-label={`Editar pañal ${kindLabel} de las ${timeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          {icon}
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">Pañal · {kindLabel}</div>
          {event.payload.note && (
            <p className="timeline-item__note">{event.payload.note}</p>
          )}
        </div>
        <time className="timeline-item__time" dateTime={event.startedAt}>
          {timeLabel}
        </time>
        <span className="timeline-item__chevron" aria-hidden="true">
          ›
        </span>
      </button>
    );
  }

  return (
    <article className="timeline-item">
      <span className="timeline-item__icon" aria-hidden="true">
        •
      </span>
      <div className="timeline-item__body">
        <div className="timeline-item__title">{event.type}</div>
      </div>
      <time className="timeline-item__time" dateTime={event.startedAt}>
        {timeLabel}
      </time>
    </article>
  );
}

function QuickActionButton(props: {
  icon: string;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="quick-action-btn" onClick={props.onClick}>
      <span className="quick-action-btn__icon" aria-hidden="true">
        {props.icon}
      </span>
      {props.label}
    </button>
  );
}
