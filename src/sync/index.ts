export type SyncConnectionState = 'offline' | 'idle';

export function getInitialSyncState(isOnline: boolean): SyncConnectionState {
  return isOnline ? 'idle' : 'offline';
}

export {
  fromSupabaseRow,
  migrateLocalEventsToAccount,
  resolveLwwConflict,
  runSyncCycle,
  toRemoteBabyEvent,
  toSupabaseRow,
  type RemoteSyncAdapter,
  type SupabaseBabyEventRow,
  type SyncCycleResult,
} from './syncEngine';

export {
  clearLastSyncedAt,
  createSupabaseRemoteAdapter,
  fetchBabyBirthDate,
  getSupabaseClient,
  getSupabaseConfig,
  performSecureSignOut,
  readLastSyncedAt,
  updateBabyBirthDate,
  writeLastSyncedAt,
  type SupabaseConfig,
} from './supabaseClient';
