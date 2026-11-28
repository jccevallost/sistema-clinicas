export function validateWorkerEnv(raw: Record<string, unknown>) {
  for (const key of ['DATABASE_URL', 'REDIS_URL']) {
    if (!raw[key]) throw new Error(`Worker: falta ${key} (ejecute pnpm run configure)`);
  }
  return raw;
}
