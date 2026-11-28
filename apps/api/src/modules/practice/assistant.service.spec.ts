import { ConfigService } from '@nestjs/config';
import { afterEach, expect, it, vi } from 'vitest';
import { AssistantService } from './assistant.service';
const counts = { citasHoy: 5, porConfirmar: 2, controlesPendientes: 4, controlesVencidos: 1 };
afterEach(() => vi.unstubAllGlobals());
it('mantiene IA desactivada sin credenciales y no realiza envíos', async () => {
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  const service = new AssistantService(new ConfigService({ LLM_PROVIDER: 'disabled' }));
  expect(service.status().ready).toBe(false);
  await expect(service.summarize(counts)).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED' });
  expect(send).not.toHaveBeenCalled();
});
it('envía solo contadores, usa el modelo configurado y devuelve texto con consumo', async () => {
  const send = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      content: [{ type: 'text', text: 'Revisa dos citas por confirmar.' }],
      usage: { input_tokens: 75, output_tokens: 12 },
    }),
  });
  vi.stubGlobal('fetch', send);
  const service = new AssistantService(
    new ConfigService({
      LLM_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'test-not-a-real-key',
      ANTHROPIC_MODEL: 'modelo-configurado',
    }),
  );
  const result = await service.summarize(counts);
  expect(result.text).toContain('dos citas');
  expect(result.inputTokens).toBe(75);
  const sent = JSON.parse(send.mock.calls[0][1].body);
  expect(sent.model).toBe('modelo-configurado');
  expect(JSON.parse(sent.messages[0].content)).toEqual(counts);
});
it('traduce los fallos del proveedor sin exponer su respuesta', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
  const service = new AssistantService(
    new ConfigService({
      LLM_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'test',
      ANTHROPIC_MODEL: 'test',
    }),
  );
  await expect(service.summarize(counts)).rejects.toMatchObject({ code: 'AI_PROVIDER_ERROR' });
});
