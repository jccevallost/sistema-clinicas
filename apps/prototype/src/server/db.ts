import { Pool, type PoolClient } from 'pg';
export type Actor = { id: string; name: string; role: 'patient' | 'reception' };
const globalDb = globalThis as unknown as { appPool?: Pool };
export function pool() {
  if (!process.env.DATABASE_URL)
    throw new Error('Configura DATABASE_URL antes de iniciar el sistema.');
  return (globalDb.appPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
  }));
}
export async function transaction<T>(actor: Actor, run: (client: PoolClient) => Promise<T>) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.user',$1,true),set_config('app.role',$2,true),set_config('app.organization','clinica-demo',true)",
      [actor.id, actor.role],
    );
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
