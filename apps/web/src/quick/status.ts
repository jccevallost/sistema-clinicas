import { useEffect, useState } from 'react';
import { listVaults, pendingMarker, VAULT_CHANGED, type VaultInfo } from './vault';
export function useConnection() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export function useVaultStatus() {
  const [vaults, setVaults] = useState<VaultInfo[]>([]);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let active = true;
    const update = () =>
      void listVaults()
        .then((rows) => {
          if (!active) return;
          setVaults(rows);
          setMissing(pendingMarker() && !rows.some((row) => row.queued > 0));
        })
        .catch(() => {
          if (active) setMissing(pendingMarker());
        });
    update();
    window.addEventListener(VAULT_CHANGED, update);
    window.addEventListener('storage', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      active = false;
      window.removeEventListener(VAULT_CHANGED, update);
      window.removeEventListener('storage', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return { vaults, missing };
}
