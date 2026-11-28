// Solo recursos de aplicación. La ficha y los pendientes se cifran en IndexedDB.
const CACHE = 'consulta-shell-v1';
const shell = '/consulta-rapida';
function applicationAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const p = url.pathname;
  return (
    /^\/(assets|fonts)\/.+\.(js|css|woff2?|ttf)$/.test(p) ||
    /^\/(src|node_modules|@fs|@id)\/.+\.(tsx?|jsx?|mjs|css)$/.test(p) ||
    p === '/@vite/client' ||
    p === '/@react-refresh' ||
    p === '/@vite/env'
  );
}
self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'PREPARE_QUICK') return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const paths = new Set(
        (event.data.resources || []).filter((s) =>
          applicationAsset(new URL(s, self.location.origin)),
        ),
      );
      // Vite usa modulepreload y un módulo de entorno que no siempre figura en Resource Timing.
      const shellResponse = await fetch(shell, { cache: 'reload' });
      if (!shellResponse.ok) throw new Error('shell');
      if ((await shellResponse.clone().text()).includes('/@vite/client')) {
        paths.add('/@vite/env');
        paths.add('/@vite/client');
        paths.add('/@react-refresh');
      }
      await Promise.all(
        Array.from(paths, async (path) => {
          const response = await fetch(path);
          if (!response.ok) throw new Error('asset');
          await cache.put(path, response);
        }),
      );
      await cache.put(shell, shellResponse);
      event.ports[0]?.postMessage('ready');
    })().catch(() => event.ports[0]?.postMessage('failed')),
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  const path = url.pathname.replace(/\/$/, '') || '/';
  const internal =
    /^\/(?:agenda|asistente|pacientes|interconsultas|trazabilidad|marketing|operaciones|configuracion|contacto|presupuestos|personal|nomina|equipo|clinica|cobros|auditoria|herramientas|seguridad)(?:\/|$)/.test(
      path,
    ) || path === '/';
  const nav = event.request.mode === 'navigate' && (path === shell || internal);
  if (!nav && !applicationAsset(url)) return;
  event.respondWith(
    fetch(event.request).catch(async () => {
      const cache = await caches.open(CACHE);
      if (nav && path !== shell && (await cache.match(shell)))
        return Response.redirect(new URL(shell, self.location.origin).href, 302);
      const saved = await cache.match(nav ? shell : event.request, { ignoreVary: true });
      return saved || Response.error();
    }),
  );
});

// Only an unlocked application window can read the encrypted queue or send authenticated requests.
self.addEventListener('sync', (event) => {
  if (event.tag === 'consulta-rapida') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window' }).then((clients) => {
        for (const client of clients) client.postMessage({ type: 'SYNC_QUICK' });
      }),
    );
  }
});
