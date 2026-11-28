import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

// Las migraciones corren con el rol dueño (DDL). La API corre con dental_app (sujeto a RLS).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: env('DATABASE_OWNER_URL'), shadowDatabaseUrl: env('SHADOW_DATABASE_URL') },
});
