import type { QuickConsultCommand } from '@dental/shared';

export type ConsultContext = {
  clinicId: string;
  memberId: string;
  siteId?: string;
  siteName?: string;
  clinicName: string;
  userName: string;
  canCreate: boolean;
  canNote: boolean;
  canReadClinical: boolean;
  canQuote: boolean;
  canSchedule: boolean;
  doctors: { id: string; user: { fullName: string } }[];
  chairs: { id: string; name: string; site: { name: string; timezone?: string } }[];
};
export type PatientSnapshot = {
  id: string;
  firstName: string;
  lastName: string;
  cachedAt: string;
  alerts: { severity: string; description: string }[];
  notes: { id: string; createdAt: string; data: { text: string; capturedAt: string } }[];
};
export type QueuedConsult = { body: QuickConsultCommand; name: string; conflict?: string };
export type VaultContents = {
  context: ConsultContext;
  patients: PatientSnapshot[];
  queue: QueuedConsult[];
};
type VaultRow = {
  id: string;
  label: string;
  revision: number;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  encrypted: ArrayBuffer;
};
export type VaultInfo = Pick<VaultRow, 'id' | 'label'>;
export type OpenVault = {
  info: VaultInfo;
  key: CryptoKey;
  revision: number;
  contents: VaultContents;
};

const DB_NAME = 'consulta-rapida-v1';
const STORE = 'consultorios';
export const vaultId = (ctx: Pick<ConsultContext, 'clinicId' | 'memberId' | 'siteId'>) =>
  ctx.clinicId + '/' + ctx.memberId + (ctx.siteId ? '/' + ctx.siteId : '');
const label = (ctx: ConsultContext) => (ctx.siteName ?? ctx.clinicName) + ' · ' + ctx.userName;
let dbPromise: Promise<IDBDatabase> | undefined;
function database() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function readRows(): Promise<VaultRow[]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result as VaultRow[]);
    req.onerror = () => reject(req.error);
  });
}
export async function listVaults(): Promise<VaultInfo[]> {
  return (await readRows()).map(({ id, label }) => ({ id, label }));
}
async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  const raw = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
async function seal(key: CryptoKey, id: string, data: VaultContents) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) },
    key,
    new TextEncoder().encode(JSON.stringify(data)),
  );
  return { iv, encrypted };
}
export async function openVault(
  id: string,
  passphrase: string,
  initial?: ConsultContext,
): Promise<OpenVault> {
  const db = await database();
  const prior = (await readRows()).find((row) => row.id === id);
  if (!prior && !initial) throw new Error('No se encontró el espacio local.');
  const salt = prior?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key = await derive(passphrase, salt);
  if (prior) {
    let decoded: ArrayBuffer;
    try {
      decoded = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: prior.iv, additionalData: new TextEncoder().encode(id) },
        key,
        prior.encrypted,
      );
    } catch {
      throw new Error('No se pudo desbloquear con esa frase.');
    }
    const contents = JSON.parse(new TextDecoder().decode(decoded)) as VaultContents;
    if (vaultId(contents.context) !== id)
      throw new Error('Los datos locales no corresponden a esta cuenta.');
    return { info: { id, label: prior.label }, revision: prior.revision, key, contents };
  }
  const contents = { context: initial!, patients: [], queue: [] };
  const row = { id, label: label(initial!), revision: 1, salt, ...(await seal(key, id, contents)) };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).add(row);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(new Error('El espacio local ya existe, vuelva a desbloquearlo.'));
  });
  return { info: { id, label: row.label }, key, revision: 1, contents };
}
export async function writeVault(v: OpenVault, contents: VaultContents): Promise<OpenVault> {
  const db = await database();
  const sealed = await seal(v.key, v.info.id, contents);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const lookup = store.get(v.info.id);
    lookup.onsuccess = () => {
      const row = lookup.result as VaultRow | undefined;
      if (!row || row.revision !== v.revision) {
        tx.abort();
        return;
      }
      store.put({ ...row, ...sealed, revision: row.revision + 1 });
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        new Error(
          'El espacio local cambió en otra pestaña. Bloquee y desbloquee para cargar la última versión.',
        ),
      );
  });
  return { ...v, revision: v.revision + 1, contents };
}

export async function prepareOfflineShell() {
  if (!('serviceWorker' in navigator))
    throw new Error('Este navegador no permite preparar la aplicación sin conexión.');
  await navigator.serviceWorker.register('/consulta-sw.js', { scope: '/' });
  const registration = await navigator.serviceWorker.ready;
  const resourceNames = performance.getEntriesByType('resource').map((e) => e.name);
  const channel = new MessageChannel();
  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(
      () =>
        reject(
          new Error('La descarga de la vista tardó demasiado. Vuelva a preparar este dispositivo.'),
        ),
      30000,
    );
    channel.port1.onmessage = (e) => {
      window.clearTimeout(timeout);
      channel.port1.close();
      if (e.data === 'ready') resolve();
      else reject(new Error('Falló la descarga de la pantalla sin conexión.'));
    };
    registration.active?.postMessage({ type: 'PREPARE_QUICK', resources: resourceNames }, [
      channel.port2,
    ]);
  });
}
