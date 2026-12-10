import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_METADATA, formatShellStatus } from '../domain/appInfo';
import {
  getActiveEventsForLocalDate,
  type BabyEvent,
  type BabyEventOf,
} from '../domain/babyEvent';
import {
  BOTTLE_MILK_LABELS,
  BREAST_SIDE_SHORT_LABELS,
  PUMPING_SIDE_LABELS,
  getLastBreastSide,
  getLastFeedingSummary,
  getLastUsedBreastSide,
  sumIntervalsMs,
  type ActiveBreastTimer,
} from '../domain/feeding';
import { getGrowthHistory } from '../domain/health';
import {
  isFeedingOverdue,
  persistFeedingAlertHours,
  readFeedingAlertHours,
  type BabyCareMilestone,
} from '../domain/careSchedule';
import type { BabyInventoryItem } from '../domain/inventory';
import type { BabyListItem } from '../domain/lists';
import {
  persistBirthDate,
  readStoredBirthDate,
} from '../domain/pediatricReport';
import {
  SLEEP_KIND_ICONS,
  SLEEP_KIND_LABELS,
  computeElapsedMs,
  finalizeSleepTimer,
  formatDurationCompact,
  getSleepStatusSummary,
  type ActiveSleepTimer,
} from '../domain/sleep';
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
import {
  createSupabaseRemoteAdapter,
  fetchBabyBirthDate,
  getSupabaseClient,
  getSupabaseConfig,
  readLastSyncedAt,
  runSyncCycle,
  updateBabyBirthDate,
  writeLastSyncedAt,
} from '../sync';
import { AccountSheet, type AuthUserInfo } from './AccountSheet';
import { CareMilestonesSheet } from './CareMilestonesSheet';
import { DiaperSheet, type DiaperSheetResult } from './DiaperSheet';
import {
  FeedingSheet,
  type EditableFeedingEvent,
  type FeedingSheetResult,
} from './FeedingSheet';
import {
  HealthSheet,
  type EditableHealthEvent,
  type HealthSheetResult,
} from './HealthSheet';
import { HistorySheet } from './HistorySheet';
import { InventorySheet } from './InventorySheet';
import { ListsSheet } from './ListsSheet';
import { MoreSheet } from './MoreSheet';
import { SleepSheet, type SleepSheetResult } from './SleepSheet';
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
  const [listItems, setListItems] = useState<BabyListItem[]>([]);
  const [inventoryItems, setInventoryItems] = useState<BabyInventoryItem[]>([]);
  const [careMilestones, setCareMilestones] = useState<BabyCareMilestone[]>([]);
  const [activeSleepTimer, setActiveSleepTimer] =
    useState<ActiveSleepTimer | null>(null);
  const [activeBreastTimer, setActiveBreastTimer] =
    useState<ActiveBreastTimer | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [diaperOpen, setDiaperOpen] = useState(false);
  const [editingDiaper, setEditingDiaper] = useState<BabyEventOf<'diaper'> | null>(
    null,
  );
  const [sleepOpen, setSleepOpen] = useState(false);
  const [editingSleep, setEditingSleep] = useState<BabyEventOf<'sleep'> | null>(
    null,
  );
  const [feedingOpen, setFeedingOpen] = useState(false);
  const [editingFeeding, setEditingFeeding] =
    useState<EditableFeedingEvent | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  const [editingHealth, setEditingHealth] =
    useState<EditableHealthEvent | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [listsOpen, setListsOpen] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [careOpen, setCareOpen] = useState(false);
  const [birthDateKey, setBirthDateKey] = useState<string | null>(() =>
    readStoredBirthDate(
      typeof window !== 'undefined' ? window.localStorage : undefined,
    ),
  );
  const [feedingAlertHours, setFeedingAlertHours] = useState<number | null>(
    () =>
      readFeedingAlertHours(
        typeof window !== 'undefined' ? window.localStorage : undefined,
      ),
  );
  const [authUser, setAuthUser] = useState<AuthUserInfo | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const syncInFlightRef = useRef(false);
  const syncQueuedRef = useRef<{ queued: boolean; forceFullPull: boolean }>({
    queued: false,
    forceFullPull: false,
  });
  const [toast, setToast] = useState<string | null>(null);

  const loadLocalState = useCallback(async () => {
    const store = getDefaultEventStore();
    try {
      const [
        active,
        pending,
        errored,
        activeLists,
        pendingLists,
        erroredLists,
        activeInventory,
        pendingInventory,
        erroredInventory,
        activeCare,
        pendingCare,
        erroredCare,
      ] = await Promise.all([
        store.listActiveEvents(),
        store.listEventsBySyncStatus('pending'),
        store.listEventsBySyncStatus('error'),
        store.listActiveListItems(),
        store.listListItemsBySyncStatus('pending'),
        store.listListItemsBySyncStatus('error'),
        store.listActiveInventoryItems(),
        store.listInventoryItemsBySyncStatus('pending'),
        store.listInventoryItemsBySyncStatus('error'),
        store.listActiveCareMilestones(),
        store.listCareMilestonesBySyncStatus('pending'),
        store.listCareMilestonesBySyncStatus('error'),
      ]);
      setEvents(active);
      setListItems(activeLists);
      setInventoryItems(activeInventory);
      setCareMilestones(activeCare);
      setPendingCount(
        pending.length +
          errored.length +
          pendingLists.length +
          erroredLists.length +
          pendingInventory.length +
          erroredInventory.length +
          pendingCare.length +
          erroredCare.length,
      );
      setNowMs(Date.now());
    } catch {
      // Keep UI usable if IndexedDB is temporarily unavailable.
    }

    try {
      const [sleepTimer, breastTimer] = await Promise.all([
        store.getActiveSleepTimer(),
        store.getActiveBreastTimer(),
      ]);
      setActiveSleepTimer(sleepTimer);
      setActiveBreastTimer(breastTimer);
    } catch {
      setActiveSleepTimer(null);
      setActiveBreastTimer(null);
    }
  }, []);

  const syncWithRemote = useCallback(
    async (forceFullPull = false) => {
      const config = getSupabaseConfig();
      if (!config || !authUser || !navigator.onLine) {
        return;
      }
      if (syncInFlightRef.current) {
        syncQueuedRef.current = {
          queued: true,
          forceFullPull: syncQueuedRef.current.forceFullPull || forceFullPull,
        };
        return;
      }

      syncInFlightRef.current = true;
      setSyncing(true);
      setSyncError(false);

      let nextForceFullPull = forceFullPull;
      try {
        const client = await getSupabaseClient();
        if (!client) {
          return;
        }
        const store = getDefaultEventStore();
        const adapter = createSupabaseRemoteAdapter(client);

        do {
          syncQueuedRef.current = { queued: false, forceFullPull: false };
          const result = await runSyncCycle(store, adapter, {
            babyId: config.defaultBabyId,
            lastSyncedAt: nextForceFullPull ? null : readLastSyncedAt(),
          });
          writeLastSyncedAt(result.nextLastSyncedAt);
          const remoteBirthDate = await fetchBabyBirthDate(
            client,
            config.defaultBabyId,
          );
          if (remoteBirthDate !== null) {
            setBirthDateKey(remoteBirthDate);
            persistBirthDate(
              typeof window !== 'undefined' ? window.localStorage : undefined,
              remoteBirthDate,
            );
          }
          await loadLocalState();
          nextForceFullPull = syncQueuedRef.current.forceFullPull;
        } while (syncQueuedRef.current.queued && navigator.onLine);
      } catch {
        setSyncError(true);
        await loadLocalState();
      } finally {
        syncInFlightRef.current = false;
        setSyncing(false);
      }
    },
    [authUser, loadLocalState],
  );

  const refreshAuthSession = useCallback(async () => {
    const client = await getSupabaseClient();
    if (!client) {
      setAuthUser(null);
      return;
    }
    try {
      const { data } = await client.auth.getSession();
      const sessionUser = data.session?.user;
      if (sessionUser) {
        setAuthUser({
          id: sessionUser.id,
          email: sessionUser.email ?? 'Cuidador',
        });
      } else {
        setAuthUser(null);
      }
    } catch {
      setAuthUser(null);
    }
  }, []);

  useEffect(() => {
    void loadLocalState();
    void refreshAuthSession();
  }, [loadLocalState, refreshAuthSession]);

  useEffect(() => {
    if (authUser && isOnline) {
      void syncWithRemote();
    }
  }, [authUser, isOnline, syncWithRemote]);

  const hasActiveTimer =
    activeSleepTimer !== null || activeBreastTimer !== null;

  useEffect(() => {
    const tickMs = hasActiveTimer ? 1000 : 30_000;
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, tickMs);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        void syncWithRemote();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hasActiveTimer, syncWithRemote]);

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

  const refreshAndSync = useCallback(async () => {
    await loadLocalState();
    await syncWithRemote();
  }, [loadLocalState, syncWithRemote]);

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
    void refreshAndSync();
  };

  const handleSleepSheetClose = () => {
    setSleepOpen(false);
    setEditingSleep(null);
  };

  const handleSleepDone = (result: SleepSheetResult) => {
    setSleepOpen(false);
    setEditingSleep(null);
    if (result.action === 'timer_started') {
      setToast(`Sueño iniciado (${SLEEP_KIND_LABELS[result.kind].toLowerCase()})`);
    } else if (result.action === 'timer_finished' || result.action === 'created') {
      setToast(`Sueño guardado (${SLEEP_KIND_LABELS[result.kind].toLowerCase()})`);
    } else if (result.action === 'updated') {
      setToast('Sueño actualizado');
    } else if (result.action === 'timer_discarded') {
      setToast('Cronómetro descartado');
    } else {
      setToast('Registro eliminado');
    }
    void refreshAndSync();
  };

  const handleFeedingSheetClose = () => {
    setFeedingOpen(false);
    setEditingFeeding(null);
  };

  const handleFeedingDone = (result: FeedingSheetResult) => {
    setFeedingOpen(false);
    setEditingFeeding(null);
    if (result.action === 'breast_saved') {
      setToast('Toma de pecho guardada');
    } else if (result.action === 'bottle_saved') {
      setToast('Mamadera guardada');
    } else if (result.action === 'pumping_saved') {
      setToast('Extracción guardada');
    } else if (result.action === 'breast_discarded') {
      setToast('Toma descartada');
    } else if (result.action === 'updated') {
      setToast('Registro actualizado');
    } else {
      setToast('Registro eliminado');
    }
    void refreshAndSync();
  };

  const handleHealthSheetClose = () => {
    setHealthOpen(false);
    setEditingHealth(null);
  };

  const handleHealthDone = (result: HealthSheetResult) => {
    setHealthOpen(false);
    setEditingHealth(null);
    if (result.action === 'created') {
      const labels: Record<EditableHealthEvent['type'], string> = {
        health_temp: 'Temperatura guardada',
        health_med: 'Medicación guardada',
        health_growth: 'Medición guardada',
        note: 'Nota guardada',
      };
      setToast(labels[result.kind]);
    } else if (result.action === 'updated') {
      setToast('Registro actualizado');
    } else {
      setToast('Registro eliminado');
    }
    void refreshAndSync();
  };

  const supabaseConfig = getSupabaseConfig();
  const activeBabyId = authUser ? supabaseConfig?.defaultBabyId : undefined;
  const activeUserId = authUser?.id;

  const handleQuickFinishSleep = async () => {
    if (activeSleepTimer === null) return;
    try {
      const store = getDefaultEventStore();
      const finished = finalizeSleepTimer(activeSleepTimer, {
        babyId: activeBabyId,
        createdBy: activeUserId,
      });
      await store.saveNewEvent(finished);
      await store.clearActiveSleepTimer();
      setToast(
        `Sueño guardado (${SLEEP_KIND_LABELS[activeSleepTimer.kind].toLowerCase()})`,
      );
      void refreshAndSync();
    } catch {
      setToast('No se pudo finalizar el sueño');
    }
  };

  const isNightMode = theme === 'night';
  const lastDiaper = getLastDiaperSummary(events, nowMs);
  const sleepSummary = getSleepStatusSummary(events, activeSleepTimer, nowMs);
  const feedingSummary = getLastFeedingSummary(events, activeBreastTimer, nowMs);
  const lastUsedBreastSide = getLastUsedBreastSide(events, activeBreastTimer);
  const growthHistory = getGrowthHistory(events);
  const todayKey = toLocalDateKey(new Date(nowMs).toISOString());
  const todayEvents = getActiveEventsForLocalDate(events, todayKey);

  return (
    <>
      <header className="app-header">
        <h1 className="app-header__title">{APP_METADATA.name}</h1>
        <div className="app-header__actions">
          <button
            type="button"
            className="app-header__sync-btn"
            aria-label="Abrir cuenta y sincronización"
            title={formatShellStatus(isOnline)}
            onClick={() => setAccountOpen(true)}
          >
            <span aria-hidden="true">{isOnline ? '●' : '○'}</span>{' '}
            {!isOnline
              ? 'Sin red'
              : syncing
                ? 'Sync…'
                : authUser
                  ? syncError
                    ? 'Sync !'
                    : pendingCount > 0
                      ? `Pend (${pendingCount})`
                      : 'Sync ✓'
                  : 'Local'}
          </button>

          <button
            type="button"
            className="theme-toggle-btn"
            aria-label="Más opciones"
            onClick={() => setMoreOpen(true)}
          >
            <span aria-hidden="true">☰</span>
            <span>Más</span>
          </button>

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
        {feedingSummary.state === 'active' && (
          <div className="active-timer-banner" role="status">
            <div className="active-timer-banner__info">
              <span className="active-timer-banner__label">
                <span aria-hidden="true">🤱</span> Lactancia ·{' '}
                {feedingSummary.detail}
              </span>
              <span className="active-timer-banner__clock">
                {feedingSummary.clockText}
              </span>
            </div>
            <button
              type="button"
              className="active-timer-banner__btn"
              onClick={() => {
                setEditingFeeding(null);
                setFeedingOpen(true);
              }}
            >
              Abrir
            </button>
          </div>
        )}

        {sleepSummary.state === 'sleeping' && (
          <div className="active-timer-banner" role="status">
            <div className="active-timer-banner__info">
              <span className="active-timer-banner__label">
                <span aria-hidden="true">
                  {SLEEP_KIND_ICONS[sleepSummary.timer.kind]}
                </span>{' '}
                Durmiendo · {sleepSummary.kindLabel}
              </span>
              <span className="active-timer-banner__clock">
                {sleepSummary.clockText}
              </span>
            </div>
            <button
              type="button"
              className="active-timer-banner__btn"
              onClick={() => void handleQuickFinishSleep()}
            >
              Finalizar
            </button>
          </div>
        )}

        <section aria-labelledby="status-heading">
          <h2 id="status-heading" className="status-section__heading">
            Estado actual
          </h2>
          <div className="status-cards">
            <StatusCard
              icon="🍼"
              label={
                feedingSummary.state === 'active' ? 'Tomando' : 'Última toma'
              }
              value={
                feedingSummary.state === 'none'
                  ? '—'
                  : feedingSummary.elapsedText
              }
              detail={
                feedingSummary.state === 'none'
                  ? undefined
                  : feedingSummary.detail
              }
              alert={
                feedingSummary.state === 'recent' &&
                isFeedingOverdue(
                  feedingSummary.event.startedAt,
                  nowMs,
                  feedingAlertHours,
                )
              }
            />
            <StatusCard
              icon="🧷"
              label="Último pañal"
              value={lastDiaper ? lastDiaper.elapsedText : '—'}
              detail={lastDiaper?.kindLabel}
            />
            <StatusCard
              icon="😴"
              label={sleepSummary.state === 'sleeping' ? 'Durmiendo' : 'Vigilia'}
              value={
                sleepSummary.state === 'sleeping'
                  ? sleepSummary.elapsedText
                  : sleepSummary.state === 'awake'
                    ? sleepSummary.wakeElapsedText
                    : '—'
              }
              detail={
                sleepSummary.state === 'sleeping'
                  ? sleepSummary.kindLabel
                  : sleepSummary.state === 'awake'
                    ? `Últ: ${sleepSummary.lastSleepDurationText}`
                    : undefined
              }
            />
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
                  onSelectSleep={(sleep) => setEditingSleep(sleep)}
                  onSelectFeeding={(feeding) => setEditingFeeding(feeding)}
                  onSelectHealth={(health) => setEditingHealth(health)}
                />
              ))
            )}
          </div>
        </section>
      </main>

      <nav className="quick-actions" aria-label="Acciones rápidas">
        <QuickActionButton
          icon="🍼"
          label="Toma"
          onClick={() => {
            setEditingFeeding(null);
            setFeedingOpen(true);
          }}
        />
        <QuickActionButton
          icon="😴"
          label="Sueño"
          onClick={() => {
            setEditingSleep(null);
            setSleepOpen(true);
          }}
        />
        <QuickActionButton
          icon="🧷"
          label="Pañal"
          onClick={() => {
            setEditingDiaper(null);
            setDiaperOpen(true);
          }}
        />
        <QuickActionButton
          icon="📝"
          label="Salud"
          onClick={() => {
            setEditingHealth(null);
            setHealthOpen(true);
          }}
        />
      </nav>

      {(diaperOpen || editingDiaper !== null) && (
        <DiaperSheet
          key={editingDiaper?.id ?? 'new-diaper'}
          store={getDefaultEventStore()}
          babyId={activeBabyId}
          createdBy={activeUserId}
          initialEvent={editingDiaper ?? undefined}
          onClose={handleDiaperSheetClose}
          onDone={handleDiaperDone}
        />
      )}

      {(sleepOpen || editingSleep !== null) && (
        <SleepSheet
          key={
            editingSleep?.id ?? (activeSleepTimer ? 'active-sleep' : 'new-sleep')
          }
          store={getDefaultEventStore()}
          babyId={activeBabyId}
          createdBy={activeUserId}
          activeTimer={activeSleepTimer}
          nowMs={nowMs}
          initialEvent={editingSleep ?? undefined}
          onClose={handleSleepSheetClose}
          onDone={handleSleepDone}
        />
      )}

      {(feedingOpen || editingFeeding !== null) && (
        <FeedingSheet
          key={editingFeeding?.id ?? 'feeding-sheet'}
          store={getDefaultEventStore()}
          babyId={activeBabyId}
          createdBy={activeUserId}
          activeTimer={activeBreastTimer}
          lastUsedBreastSide={lastUsedBreastSide}
          nowMs={nowMs}
          initialEvent={editingFeeding ?? undefined}
          onTimerChange={(next) => {
            setActiveBreastTimer(next);
            setNowMs(Date.now());
          }}
          onClose={handleFeedingSheetClose}
          onDone={handleFeedingDone}
        />
      )}

      {(healthOpen || editingHealth !== null) && (
        <HealthSheet
          key={editingHealth?.id ?? 'health-sheet'}
          store={getDefaultEventStore()}
          babyId={activeBabyId}
          createdBy={activeUserId}
          growthHistory={growthHistory}
          initialEvent={editingHealth ?? undefined}
          onSelectGrowth={(item) => setEditingHealth(item)}
          onClose={handleHealthSheetClose}
          onDone={handleHealthDone}
        />
      )}

      {moreOpen && (
        <MoreSheet
          birthDateKey={birthDateKey}
          onChangeBirthDate={(next) => {
            setBirthDateKey(next);
            persistBirthDate(
              typeof window !== 'undefined' ? window.localStorage : undefined,
              next,
            );
            const config = getSupabaseConfig();
            if (config && authUser && isOnline) {
              void getSupabaseClient().then((client) => {
                if (client) {
                  return updateBabyBirthDate(
                    client,
                    config.defaultBabyId,
                    next,
                  ).catch(() => {
                    // Keep local preference if offline or column not migrated yet.
                  });
                }
                return undefined;
              });
            }
          }}
          feedingAlertHours={feedingAlertHours}
          onChangeFeedingAlertHours={(hours) => {
            setFeedingAlertHours(hours);
            persistFeedingAlertHours(
              typeof window !== 'undefined' ? window.localStorage : undefined,
              hours,
            );
          }}
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenLists={() => setListsOpen(true)}
          onOpenInventory={() => setInventoryOpen(true)}
          onOpenCare={() => setCareOpen(true)}
          onClose={() => setMoreOpen(false)}
        />
      )}

      {careOpen && (
        <CareMilestonesSheet
          store={getDefaultEventStore()}
          items={careMilestones}
          babyId={activeBabyId}
          createdBy={activeUserId}
          onChanged={async (msg) => {
            await loadLocalState();
            if (msg) setToast(msg);
            void syncWithRemote();
          }}
          onClose={() => setCareOpen(false)}
        />
      )}

      {inventoryOpen && (
        <InventorySheet
          store={getDefaultEventStore()}
          items={inventoryItems}
          babyId={activeBabyId}
          createdBy={activeUserId}
          onChanged={async (msg) => {
            await loadLocalState();
            if (msg) setToast(msg);
            void syncWithRemote();
          }}
          onClose={() => setInventoryOpen(false)}
        />
      )}

      {listsOpen && (
        <ListsSheet
          store={getDefaultEventStore()}
          items={listItems}
          babyId={activeBabyId}
          createdBy={activeUserId}
          onChanged={async () => {
            await loadLocalState();
            void syncWithRemote();
          }}
          onClose={() => setListsOpen(false)}
        />
      )}

      {historyOpen && (
        <HistorySheet
          events={events}
          birthDateKey={birthDateKey}
          onNotify={(msg) => setToast(msg)}
          onSelectDiaper={(diaper) => setEditingDiaper(diaper)}
          onSelectSleep={(sleep) => setEditingSleep(sleep)}
          onSelectFeeding={(feeding) => setEditingFeeding(feeding)}
          onSelectHealth={(health) => setEditingHealth(health)}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {accountOpen && (
        <AccountSheet
          store={getDefaultEventStore()}
          user={authUser}
          pendingCount={pendingCount}
          isOnline={isOnline}
          syncing={syncing}
          syncError={syncError}
          onSyncNow={() => syncWithRemote(true)}
          onAuthChanged={async () => {
            await refreshAuthSession();
            await loadLocalState();
          }}
          onClose={() => setAccountOpen(false)}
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
  alert?: boolean;
}) {
  return (
    <div
      className={`status-card${props.alert ? ' status-card--alert' : ''}`}
    >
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
  onSelectSleep: (event: BabyEventOf<'sleep'>) => void;
  onSelectFeeding: (event: EditableFeedingEvent) => void;
  onSelectHealth: (event: EditableHealthEvent) => void;
}) {
  const {
    event,
    onSelectDiaper,
    onSelectSleep,
    onSelectFeeding,
    onSelectHealth,
  } = props;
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

  if (event.type === 'sleep') {
    const icon = SLEEP_KIND_ICONS[event.payload.kind];
    const kindLabel = SLEEP_KIND_LABELS[event.payload.kind];
    const endLabel =
      event.endedAt !== null ? formatLocalTimeHHMM(event.endedAt) : null;
    const durationLabel =
      event.endedAt !== null
        ? formatDurationCompact(computeElapsedMs(event.startedAt, event.endedAt))
        : null;
    const rangeLabel = endLabel ? `${timeLabel}–${endLabel}` : timeLabel;

    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectSleep(event)}
        aria-label={`Editar sueño ${kindLabel} de ${rangeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          {icon}
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">
            Sueño · {kindLabel}
            {durationLabel ? ` (${durationLabel})` : ''}
          </div>
          {event.payload.note && (
            <p className="timeline-item__note">{event.payload.note}</p>
          )}
        </div>
        <time className="timeline-item__time" dateTime={event.startedAt}>
          {rangeLabel}
        </time>
        <span className="timeline-item__chevron" aria-hidden="true">
          ›
        </span>
      </button>
    );
  }

  if (event.type === 'feeding_breast') {
    const totalMs =
      sumIntervalsMs(event.payload.left) + sumIntervalsMs(event.payload.right);
    const lastSide = getLastBreastSide(event.payload.left, event.payload.right);
    const sideText = lastSide
      ? ` · Últ: ${BREAST_SIDE_SHORT_LABELS[lastSide]}`
      : '';

    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectFeeding(event)}
        aria-label={`Editar lactancia de las ${timeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          🤱
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">
            Pecho ({formatDurationCompact(totalMs)}){sideText}
          </div>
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

  if (event.type === 'feeding_bottle') {
    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectFeeding(event)}
        aria-label={`Editar mamadera de las ${timeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          🍼
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">
            Mamadera · {event.payload.amountMl} ml (
            {BOTTLE_MILK_LABELS[event.payload.milkType]})
          </div>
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

    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectFeeding(event)}
        aria-label={`Editar extracción de las ${timeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          🧴
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">
            Extracción{parts.length > 0 ? ` · ${parts.join(' · ')}` : ''}
          </div>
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

  if (event.type === 'health_temp') {
    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectHealth(event)}
        aria-label={`Editar temperatura de las ${timeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          🌡️
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">
            Temperatura · {event.payload.tempC} °C
          </div>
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

  if (event.type === 'health_med') {
    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectHealth(event)}
        aria-label={`Editar medicación de las ${timeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          💊
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">
            {event.payload.medName} · {event.payload.dose}
          </div>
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

  if (event.type === 'health_growth') {
    const parts: string[] = [];
    if (event.payload.weightKg !== undefined) {
      parts.push(`${event.payload.weightKg} kg`);
    }
    if (event.payload.heightCm !== undefined) {
      parts.push(`${event.payload.heightCm} cm`);
    }
    return (
      <button
        type="button"
        className="timeline-item timeline-item--interactive"
        onClick={() => onSelectHealth(event)}
        aria-label={`Editar medición de crecimiento de las ${timeLabel}`}
      >
        <span className="timeline-item__icon" aria-hidden="true">
          📏
        </span>
        <div className="timeline-item__body">
          <div className="timeline-item__title">
            Crecimiento · {parts.join(' · ')}
          </div>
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
    <button
      type="button"
      className="timeline-item timeline-item--interactive"
      onClick={() => onSelectHealth(event)}
      aria-label={`Editar nota de las ${timeLabel}`}
    >
      <span className="timeline-item__icon" aria-hidden="true">
        📝
      </span>
      <div className="timeline-item__body">
        <div className="timeline-item__title">Nota</div>
        <p className="timeline-item__note">{event.payload.text}</p>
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
