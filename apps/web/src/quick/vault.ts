import { createPasskey, readPasskey, type Passkey } from './passkey';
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
  selfSchedule?: boolean;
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
export type QueuedConsult = {
  body: QuickConsultCommand;
  name: string;
  conflict?: string;
  conflictCode?: string;
};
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
  queued?: number;
  phrase?: Wrap;
  recovery?: Wrap;
  passkey?: Passkey & { wrap: Wrap };
};
type Wrap = { iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };
export type RecoveryKey = { scope: string; key: string };
export type VaultInfo = {
  id: string;
  label: string;
  queued: number;
  canRecover: boolean;
  hasPasskey: boolean;
};
const info = (row: VaultRow): VaultInfo => ({
  id: row.id,
  label: row.label,
  queued: row.queued ?? 0,
  canRecover: !!row.recovery,
  hasPasskey: !!row.passkey,
});
export const VAULT_CHANGED = 'consulta-rapida-vault-changed';
export function pendingMarker() {
  try {
    return localStorage.getItem(DB_NAME + '-pending') === 'true';
  } catch {
    return false;
  }
}
async function publish() {
  try {
    const rows = await readRows();
    if (rows.some((row) => (row.queued ?? 0) > 0))
      localStorage.setItem(DB_NAME + '-pending', 'true');
    else localStorage.removeItem(DB_NAME + '-pending');
  } catch {
    /* The vault still works when localStorage is unavailable. */
  }
  window.dispatchEvent(new Event(VAULT_CHANGED));
}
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
  return (await readRows()).map(info);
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
    ['encrypt', 'decrypt', 'wrapKey', 'unwrapKey'],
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
type Unlock =
  | { phrase: string; initial?: ConsultContext; recovery?: RecoveryKey }
  | { recovery: RecoveryKey; newPhrase: string }
  | { passkey: true };
const localKey = () =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
const wrappingKey = (bytes: BufferSource) =>
  crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['wrapKey', 'unwrapKey']);
function wrapParams(id: string, slot: string, iv: Uint8Array<ArrayBuffer>) {
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id + ':' + slot) };
}
async function wrap(key: CryptoKey, withKey: CryptoKey, id: string, slot: string): Promise<Wrap> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return {
    iv,
    ciphertext: await crypto.subtle.wrapKey('raw', key, withKey, wrapParams(id, slot, iv)),
  };
}
function unwrap(wrapped: Wrap, withKey: CryptoKey, id: string, slot: string) {
  return crypto.subtle.unwrapKey(
    'raw',
    wrapped.ciphertext,
    withKey,
    wrapParams(id, slot, wrapped.iv),
    'AES-GCM',
    true,
    ['encrypt', 'decrypt'],
  );
}
async function recoveryKey(id: string, material: RecoveryKey) {
  if (material.scope !== id)
    throw new Error('Seleccione el usuario y la sucursal del espacio local.');
  const encoded = material.key.replace(/-/g, '+').replace(/_/g, '/');
  return wrappingKey(Uint8Array.from(atob(encoded), (letter) => letter.charCodeAt(0)));
}
async function put(row: VaultRow, expected?: number) {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    if (expected === undefined) store.add(row);
    else {
      const lookup = store.get(row.id);
      lookup.onsuccess = () => {
        if (lookup.result?.revision !== expected) tx.abort();
        else store.put(row);
      };
    }
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        new Error('El espacio local cambió. Vuelva a desbloquearlo para cargar la última versión.'),
      );
  });
  await publish();
}
async function decode(row: VaultRow, key: CryptoKey) {
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: row.iv, additionalData: new TextEncoder().encode(row.id) },
    key,
    row.encrypted,
  );
  const contents = JSON.parse(new TextDecoder().decode(bytes)) as VaultContents;
  if (vaultId(contents.context) !== row.id)
    throw new Error('Los datos locales no corresponden a esta cuenta.');
  return contents;
}
async function dataKey(row: VaultRow, input: Unlock) {
  if ('passkey' in input) {
    if (!row.passkey) throw new Error('Este espacio usa una frase de desbloqueo.');
    return unwrap(
      row.passkey.wrap,
      await wrappingKey(await readPasskey(row.passkey)),
      row.id,
      'passkey',
    );
  }
  if ('phrase' in input) {
    const phrase = await derive(input.phrase, row.salt);
    return row.phrase ? unwrap(row.phrase, phrase, row.id, 'phrase') : phrase;
  }
  if (!row.recovery)
    throw new Error('Este espacio requiere su frase anterior para activar la recuperación.');
  return unwrap(row.recovery, await recoveryKey(row.id, input.recovery), row.id, 'recovery');
}
export async function openVault(id: string, input: Unlock): Promise<OpenVault> {
  const prior = (await readRows()).find((row) => row.id === id);
  if (!prior) {
    if (!('phrase' in input) || !input.initial || !input.recovery)
      throw new Error('No se encontró un espacio local preparado.');
    const contents = { context: input.initial, patients: [], queue: [] };
    const key = await localKey(),
      salt = crypto.getRandomValues(new Uint8Array(16));
    const row: VaultRow = {
      id,
      label: label(input.initial),
      salt,
      revision: 1,
      queued: 0,
      ...(await seal(key, id, contents)),
      phrase: await wrap(key, await derive(input.phrase, salt), id, 'phrase'),
      recovery: await wrap(key, await recoveryKey(id, input.recovery), id, 'recovery'),
    };
    await put(row);
    return { info: info(row), key, revision: 1, contents };
  }
  let key: CryptoKey, contents: VaultContents;
  try {
    key = await dataKey(prior, input);
    contents = await decode(prior, key);
  } catch (error) {
    if ('phrase' in input) throw new Error('No se pudo desbloquear con esa frase.');
    throw error;
  }
  if ('newPhrase' in input || ('phrase' in input && input.recovery)) {
    const phrase = 'newPhrase' in input ? input.newPhrase : input.phrase;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    if (!prior.phrase) key = await localKey();
    const row = {
      ...prior,
      salt,
      queued: contents.queue.length,
      revision: prior.revision + 1,
      ...(await seal(key, id, contents)),
      phrase: await wrap(key, await derive(phrase, salt), id, 'phrase'),
      recovery: await wrap(key, await recoveryKey(id, input.recovery!), id, 'recovery'),
    };
    await put(row, prior.revision);
    return { info: info(row), revision: row.revision, key, contents };
  }
  return { info: info(prior), revision: prior.revision, key, contents };
}
export async function writeVault(v: OpenVault, contents: VaultContents): Promise<OpenVault> {
  const row = (await readRows()).find((row) => row.id === v.info.id && row.revision === v.revision);
  if (!row)
    throw new Error('El espacio local cambió. Bloquee y desbloquee para cargar la última versión.');
  const next = {
    ...row,
    ...(await seal(v.key, row.id, contents)),
    queued: contents.queue.length,
    revision: v.revision + 1,
  };
  await put(next, v.revision);
  return { ...v, info: info(next), revision: next.revision, contents };
}
export async function enableVaultPasskey(v: OpenVault) {
  const row = (await readRows()).find((row) => row.id === v.info.id && row.revision === v.revision);
  if (!row?.phrase)
    throw new Error('Active primero la recuperación con su contraseña y frase actual.');
  const { passkey, bytes } = await createPasskey(row.id, row.label);
  const next = {
    ...row,
    revision: v.revision + 1,
    passkey: { ...passkey, wrap: await wrap(v.key, await wrappingKey(bytes), row.id, 'passkey') },
  };
  await put(next, v.revision);
  return { ...v, info: info(next), revision: next.revision };
}
export async function signalBackgroundSync() {
  const registration = (await navigator.serviceWorker?.getRegistration()) as
    (ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }) | undefined;
  await registration?.sync?.register('consulta-rapida');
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
