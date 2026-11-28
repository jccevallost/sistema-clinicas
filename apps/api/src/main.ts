import { SwaggerModule } from '@nestjs/swagger';
import { buildOpenApi, createApp } from './bootstrap';

async function main() {
  const app = await createApp();
  SwaggerModule.setup('docs', app, () => buildOpenApi(app), {
    jsonDocumentUrl: 'docs/openapi.json',
  });
  const port = Number(process.env.PORT ?? 3100);
  await app.listen(port, '127.0.0.1');
  console.log(`API en http://127.0.0.1:${port}/api/v1 · OpenAPI en http://127.0.0.1:${port}/docs`);
}
void main();
