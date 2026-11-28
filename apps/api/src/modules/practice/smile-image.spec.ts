import { afterEach, expect, it, vi } from 'vitest';
import { generateSmile } from './smile-image';
const image =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAAwCAIAAABhdOiYAAAAZElEQVR4nO3QsQkAIADAMP8/R3DwOz/Q0Q6BHlAy9pq6NL4fxAMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAAQIECFA4QIAAAQIUDhAgQIAAhQMECBAgQOEAPTpwzUI7+8337gAAAABJRU5ErkJggg==';
afterEach(() => vi.unstubAllGlobals());

it('envía solo la imagen y la indicación estética al proveedor y valida la salida', async () => {
  const remote = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      candidates: [
        { content: { parts: [{ inlineData: { mimeType: 'image/png', data: image } }] } },
      ],
    }),
  });
  vi.stubGlobal('fetch', remote);
  const result = await generateSmile(
    'demo-key',
    'configured-model',
    { bytes: Buffer.from(image, 'base64'), mediaType: 'image/png' },
    'TONE',
  );
  expect(result.bytes.toString('base64')).toBe(image);
  const [url, init] = remote.mock.calls[0]!;
  expect(url).toContain('/models/configured-model:generateContent');
  expect(JSON.parse(init.body).contents[0].parts[1]).toEqual({
    inlineData: { mimeType: 'image/png', data: image },
  });
});

it('detecta respuestas que no contienen imágenes', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ candidates: [] }) }),
  );
  await expect(
    generateSmile(
      'k',
      'model',
      { bytes: Buffer.from(image, 'base64'), mediaType: 'image/png' },
      'TONE',
    ),
  ).rejects.toThrow();
});
