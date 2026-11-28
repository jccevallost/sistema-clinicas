import { createServer } from 'node:net';
import { once } from 'node:events';
import { ConfigService } from '@nestjs/config';
import { LocalStorageAdapter } from './local-storage';
it('usa INSTREAM de clamd y rechaza respuestas infectadas o inconclusas', async () => {
  let reply = 'stream: OK';
  const server = createServer((socket) => {
    let input = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      input = Buffer.concat([input, Buffer.from(chunk)]);
      if (input.length < 17) return;
      const length = input.readUInt32BE(10);
      if (input.length < 18 + length) return;
      if (input.subarray(0, 10).toString() !== 'zINSTREAM\0') return socket.destroy();
      socket.end(reply + '\0');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Puerto de prueba no disponible');
    const adapter = new LocalStorageAdapter(
      new ConfigService({ CLAMAV_HOST: '127.0.0.1', CLAMAV_PORT: address.port }),
    );
    const pdf = Buffer.from('%PDF-1.5\narchivo sintético\n%%EOF');
    expect((await adapter.prepare(pdf, 'application/pdf')).scanStatus).toBe('CLEAN');
    reply = 'stream: fixture FOUND';
    await expect(adapter.prepare(pdf, 'application/pdf')).rejects.toMatchObject({
      code: 'FILE_REJECTED',
    });
    reply = 'stream: ERROR';
    await expect(adapter.prepare(pdf, 'application/pdf')).rejects.toMatchObject({
      code: 'SCAN_UNAVAILABLE',
    });
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});
