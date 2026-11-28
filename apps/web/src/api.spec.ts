import { afterEach, expect, it, vi } from 'vitest';
import { refresh, setAccessToken } from './api';
afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
});
it('comparte la renovación simultánea y permite una nueva renovación después', async () => {
  const session = {
    accessToken: 'test-token',
    mfaPending: false,
    role: 'OWNER',
    clinic: { id: 'test', name: 'Prueba' },
  };
  const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => session });
  vi.stubGlobal('fetch', fetch);
  const first = refresh();
  const second = refresh();
  expect(first).toBe(second);
  expect(await first).toEqual(session);
  expect(fetch).toHaveBeenCalledTimes(1);
  await refresh();
  expect(fetch).toHaveBeenCalledTimes(2);
});
