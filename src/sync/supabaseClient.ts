import type { SupabaseClient } from '@supabase/supabase-js';
import { persistFeedingAlertHours } from '../domain/careSchedule';
import {
  isValidBirthDateKey,
  persistBirthDate,
} from '../domain/pediatricReport';
import type { EventStore } from '../storage';
import {
  fromSupabaseCareMilestoneRow,
  fromSupabaseInventoryItemRow,
  fromSupabaseListItemRow,
  fromSupabaseRow,
  toSupabaseCareMilestoneRow,
  toSupabaseInventoryItemRow,
  toSupabaseListItemRow,
  toSupabaseRow,
  type RemoteSyncAdapter,
} from './syncEngine';

const LAST_SYNCED_AT_KEY = 'baby-tracker-last-synced-at';

export interface SupabaseConfig {
  readonly url: string;
  readonly anonKey: string;
  readonly defaultBabyId: string;
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const url = (import.meta.env['VITE_SUPABASE_URL'] as string | undefined)?.trim() ?? '';
  const anonKey =
    (import.meta.env['VITE_SUPABASE_ANON_KEY'] as string | undefined)?.trim() ?? '';
  const defaultBabyId =
    (import.meta.env['VITE_DEFAULT_BABY_ID'] as string | undefined)?.trim() ?? '';

  if (url === '' || anonKey === '' || defaultBabyId === '') {
    return null;
  }
  return { url, anonKey, defaultBabyId };
}

let cachedClientPromise: Promise<SupabaseClient | null> | null = null;

/**
 * Lazily loads the official `@supabase/supabase-js` SDK only when Supabase is
 * configured, keeping the initial PWA bundle lean for entry-level Android
 * devices (Samsung Galaxy A07).
 */
export function getSupabaseClient(): Promise<SupabaseClient | null> {
  const config = getSupabaseConfig();
  if (config === null) {
    return Promise.resolve(null);
  }
  if (cachedClientPromise === null) {
    cachedClientPromise = import('@supabase/supabase-js').then(
      ({ createClient }) =>
        createClient(config.url, config.anonKey, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: false,
          },
        }),
    );
  }
  return cachedClientPromise;
}

export function createSupabaseRemoteAdapter(
  client: SupabaseClient,
): RemoteSyncAdapter {
  return {
    async upsertEvents(events) {
      if (events.length === 0) {
        return;
      }
      const rows = events.map(toSupabaseRow);
      const { error } = await client
        .from('baby_events')
        .upsert(rows, { onConflict: 'id' });
      if (error) {
        throw new Error(error.message);
      }
    },

    async fetchEventsSince(babyId, sinceIso) {
      let query = client
        .from('baby_events')
        .select('*')
        .eq('baby_id', babyId)
        .order('updated_at', { ascending: true });

      if (sinceIso !== null) {
        query = query.gte('updated_at', sinceIso);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(error.message);
      }

      const valid = [];
      for (const row of data ?? []) {
        const parsed = fromSupabaseRow(row);
        if (parsed !== null) {
          valid.push(parsed);
        }
      }
      return valid;
    },

    async upsertListItems(items) {
      if (items.length === 0) {
        return;
      }
      const rows = items.map(toSupabaseListItemRow);
      const { error } = await client
        .from('baby_list_items')
        .upsert(rows, { onConflict: 'id' });
      if (error) {
        throw new Error(error.message);
      }
    },

    async fetchListItemsSince(babyId, sinceIso) {
      let query = client
        .from('baby_list_items')
        .select('*')
        .eq('baby_id', babyId)
        .order('updated_at', { ascending: true });

      if (sinceIso !== null) {
        query = query.gte('updated_at', sinceIso);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(error.message);
      }

      const valid = [];
      for (const row of data ?? []) {
        const parsed = fromSupabaseListItemRow(row);
        if (parsed !== null) {
          valid.push(parsed);
        }
      }
      return valid;
    },

    async upsertInventoryItems(items) {
      if (items.length === 0) {
        return;
      }
      const rows = items.map(toSupabaseInventoryItemRow);
      const { error } = await client
        .from('baby_inventory_items')
        .upsert(rows, { onConflict: 'id' });
      if (error) {
        throw new Error(error.message);
      }
    },

    async fetchInventoryItemsSince(babyId, sinceIso) {
      let query = client
        .from('baby_inventory_items')
        .select('*')
        .eq('baby_id', babyId)
        .order('updated_at', { ascending: true });

      if (sinceIso !== null) {
        query = query.gte('updated_at', sinceIso);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(error.message);
      }

      const valid = [];
      for (const row of data ?? []) {
        const parsed = fromSupabaseInventoryItemRow(row);
        if (parsed !== null) {
          valid.push(parsed);
        }
      }
      return valid;
    },

    async upsertCareMilestones(items) {
      if (items.length === 0) {
        return;
      }
      const rows = items.map(toSupabaseCareMilestoneRow);
      const { error } = await client
        .from('baby_care_milestones')
        .upsert(rows, { onConflict: 'id' });
      if (error) {
        throw new Error(error.message);
      }
    },

    async fetchCareMilestonesSince(babyId, sinceIso) {
      let query = client
        .from('baby_care_milestones')
        .select('*')
        .eq('baby_id', babyId)
        .order('updated_at', { ascending: true });

      if (sinceIso !== null) {
        query = query.gte('updated_at', sinceIso);
      }

      const { data, error } = await query;
      if (error) {
        throw new Error(error.message);
      }

      const valid = [];
      for (const row of data ?? []) {
        const parsed = fromSupabaseCareMilestoneRow(row);
        if (parsed !== null) {
          valid.push(parsed);
        }
      }
      return valid;
    },
  };
}

export function readLastSyncedAt(): string | null {
  try {
    return window.localStorage.getItem(LAST_SYNCED_AT_KEY);
  } catch {
    return null;
  }
}

export function writeLastSyncedAt(iso: string): void {
  try {
    window.localStorage.setItem(LAST_SYNCED_AT_KEY, iso);
  } catch {
    // Ignore restricted storage.
  }
}

export function clearLastSyncedAt(): void {
  try {
    window.localStorage.removeItem(LAST_SYNCED_AT_KEY);
  } catch {
    // Ignore restricted storage.
  }
}

export async function fetchBabyBirthDate(
  client: SupabaseClient,
  babyId: string,
): Promise<string | null> {
  const { data, error } = await client
    .from('babies')
    .select('birth_date')
    .eq('id', babyId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }
  const value = (data as Record<string, unknown>)['birth_date'];
  return isValidBirthDateKey(value) ? value : null;
}

export async function updateBabyBirthDate(
  client: SupabaseClient,
  babyId: string,
  birthDateKey: string | null,
): Promise<void> {
  if (birthDateKey !== null && !isValidBirthDateKey(birthDateKey)) {
    throw new Error('Invalid birthDateKey.');
  }
  const { error } = await client
    .from('babies')
    .update({ birth_date: birthDateKey })
    .eq('id', babyId);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * S7-T2 (Sec. 2.1): Signs out from Supabase Auth and wipes local sensitive
 * baby health/activity data from IndexedDB and sync metadata.
 */
export async function performSecureSignOut(
  store: EventStore,
  client: SupabaseClient | null,
): Promise<void> {
  if (client !== null) {
    await client.auth.signOut();
  }
  await Promise.all([
    store.clearAllEvents(),
    store.clearAllListItems(),
    store.clearAllInventoryItems(),
    store.clearAllCareMilestones(),
    store.clearActiveSleepTimer(),
    store.clearActiveBreastTimer(),
  ]);
  clearLastSyncedAt();
  const storage = typeof window !== 'undefined' ? window.localStorage : undefined;
  persistBirthDate(storage, null);
  persistFeedingAlertHours(storage, null);
}
