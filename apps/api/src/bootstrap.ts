import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { z } from 'zod';
import { AppModule } from './app.module';

/** Arma la app con la misma configuración en producción, pruebas E2E y generación de OpenAPI. */
export async function createApp(opts: { logger?: false } = {}) {
  z.config(z.locales.es());
  // rawBody: las firmas de webhooks (Deuna) se verifican sobre el cuerpo sin parsear.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    ...(opts.logger === false ? { logger: false } : {}),
  });
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(helmet());
  app.use(cookieParser());
  app.enableShutdownHooks();
  return app;
}

export function buildOpenApi(app: NestExpressApplication): OpenAPIObject {
  const doc = new DocumentBuilder()
    .setTitle('API — Plataforma de gestión odontológica')
    .setDescription(
      'API REST. Todas las rutas de negocio requieren JWT y operan sobre la clínica activa del token. Errores: { code, message, fields?, requestId }.',
    )
    .setVersion('0.4.0')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, doc);
}
