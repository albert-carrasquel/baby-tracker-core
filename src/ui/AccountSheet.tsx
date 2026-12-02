import { useEffect, useState, type FormEvent } from 'react';
import type { EventStore } from '../storage';
import {
  getSupabaseClient,
  getSupabaseConfig,
  migrateLocalEventsToAccount,
  performSecureSignOut,
} from '../sync';

export interface AuthUserInfo {
  readonly id: string;
  readonly email: string;
}

interface AccountSheetProps {
  readonly store: EventStore;
  readonly user: AuthUserInfo | null;
  readonly pendingCount: number;
  readonly isOnline: boolean;
  readonly syncing: boolean;
  readonly syncError: boolean;
  readonly onSyncNow: () => Promise<void>;
  readonly onAuthChanged: () => Promise<void>;
  readonly onClose: () => void;
}

export function AccountSheet({
  store,
  user,
  pendingCount,
  isOnline,
  syncing,
  syncError,
  onSyncNow,
  onAuthChanged,
  onClose,
}: AccountSheetProps) {
  const config = getSupabaseConfig();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !config) return;
    if (!isOnline) {
      setError('Necesitás conexión a internet para iniciar sesión por primera vez.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const client = await getSupabaseClient();
      if (!client) {
        setError('Supabase no está configurado.');
        setBusy(false);
        return;
      }
      const { data, error: authError } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authError || !data.user) {
        setError('Credenciales inválidas. Verificá tu email y contraseña.');
        setBusy(false);
        return;
      }

      await migrateLocalEventsToAccount(store, {
        babyId: config.defaultBabyId,
        userId: data.user.id,
      });
      await onAuthChanged();
      onClose();
    } catch {
      setError('No se pudo conectar con Supabase.');
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const client = await getSupabaseClient();
      await performSecureSignOut(store, client);
      await onAuthChanged();
      onClose();
    } catch {
      setError('No se pudo cerrar sesión.');
      setBusy(false);
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-sheet-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet__header">
          <h2 id="account-sheet-title" className="sheet__title">
            Cuenta y sincronización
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

        {config === null ? (
          <div className="account-info">
            <p>
              La app está funcionando en <strong>modo 100% local</strong> (sin
              backend configurado).
            </p>
            <p>
              Para activar la sincronización entre los 2 cuidadores con
              Supabase, configurá en <code>.env.local</code>:
              <code> VITE_SUPABASE_URL</code>,{' '}
              <code>VITE_SUPABASE_ANON_KEY</code> y{' '}
              <code>VITE_DEFAULT_BABY_ID</code>.
            </p>
          </div>
        ) : user === null ? (
          <form className="sheet__footer" onSubmit={(e) => void handleLogin(e)}>
            <label className="sheet__field">
              <span>Email del cuidador</span>
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="sheet__field">
              <span>Contraseña</span>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {syncError && !error && (
              <p className="sheet__error" role="alert">
                No se pudo sincronizar. Verificá tu conexión e intentá de nuevo.
              </p>
            )}

            {error && (
              <p className="sheet__error" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="sheet__primary-btn"
              disabled={busy}
            >
              {busy ? 'Iniciando sesión…' : 'Iniciar sesión'}
            </button>
          </form>
        ) : (
          <div className="sheet__footer">
            <div className="account-info">
              <p>
                Conectado como <strong>{user.email}</strong>
              </p>
              <p>
                Cambios pendientes de subir:{' '}
                <strong>{pendingCount}</strong>
              </p>
            </div>

            {syncError && !error && (
              <p className="sheet__error" role="alert">
                No se pudo sincronizar. Verificá tu conexión e intentá de nuevo.
              </p>
            )}

            {error && (
              <p className="sheet__error" role="alert">
                {error}
              </p>
            )}

            <button
              type="button"
              className="sheet__primary-btn"
              disabled={busy || syncing || !isOnline}
              onClick={() => void onSyncNow()}
            >
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>

            {confirmLogout ? (
              <>
                {pendingCount > 0 && (
                  <p className="sheet__error" role="alert">
                    Hay {pendingCount} cambio(s) sin sincronizar que se borrarán
                    de este dispositivo al cerrar sesión.
                  </p>
                )}
                <div className="sheet__confirm-delete">
                  <button
                    type="button"
                    className="sheet__danger-btn"
                    disabled={busy}
                    onClick={() => void handleLogout()}
                  >
                    Confirmar salida
                  </button>
                  <button
                    type="button"
                    className="sheet__secondary-btn"
                    disabled={busy}
                    onClick={() => setConfirmLogout(false)}
                  >
                    Cancelar
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="sheet__danger-link"
                disabled={busy}
                onClick={() => setConfirmLogout(true)}
              >
                Cerrar sesión y limpiar datos locales
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
