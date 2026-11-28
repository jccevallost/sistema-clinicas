import { randomBytes, createHash, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { cookies } from 'next/headers';
import { pool, type Actor } from './db';
import { AppError, requireString } from './errors';
const scrypt = promisify(scryptCallback);
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export const cookieName = (admin: boolean) => (admin ? 'panel_staff' : 'portal_patient');
export async function getSession(admin = false): Promise<Actor | null> {
  const token = (await cookies()).get(cookieName(admin))?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const result = await pool().query(
    'SELECT u.id,u.name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active=true',
    [digest(token)],
  );
  const user = result.rows[0] as Actor | undefined;
  return user && user.role === (admin ? 'reception' : 'patient') ? user : null;
}
export async function requireSession(admin = false) {
  const actor = await getSession(admin);
  if (!actor) throw new AppError(401, 'Inicia sesión para continuar.');
  return actor;
}
export async function limit(key: string, max: number, seconds: number) {
  const result = await pool().query(
    `INSERT INTO rate_limits(key) VALUES($1) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN rate_limits.window_start < now()-$2*interval '1 second' THEN 1 ELSE rate_limits.attempts+1 END, window_start=CASE WHEN rate_limits.window_start < now()-$2*interval '1 second' THEN now() ELSE rate_limits.window_start END RETURNING attempts`,
    [digest(key), seconds],
  );
  if (result.rows[0].attempts > max)
    throw new AppError(
      429,
      'Has realizado varios intentos. Espera unos minutos e inténtalo otra vez.',
    );
}
export async function login(input: Record<string, unknown>, admin: boolean) {
  const email = requireString(input.email, 'el correo', 3, 254).toLowerCase();
  const password = requireString(input.password, 'la contraseña', 1, 128);
  await limit(`login:${email}`, 8, 600);
  const result = await pool().query(
    'SELECT id,name,role,password_hash FROM users WHERE email=$1 AND active=true',
    [email],
  );
  const user = result.rows[0];
  const [salt, stored] = (user?.password_hash ?? `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  if (
    !user ||
    !timingSafeEqual(actual, Buffer.from(stored, 'hex')) ||
    user.role !== (admin ? 'reception' : 'patient')
  )
    throw new AppError(401, 'El correo o la contraseña no son correctos.');
  const token = randomBytes(32).toString('hex');
  await pool().query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",
    [digest(token), user.id],
  );
  (await cookies()).set(cookieName(admin), token, {
    httpOnly: true,
    secure: process.env.SESSION_SECURE !== 'false',
    sameSite: 'strict',
    path: '/',
    maxAge: 8 * 3600,
  });
  return { id: user.id, name: user.name, role: user.role } as Actor;
}
export async function logout(admin: boolean) {
  const jar = await cookies();
  const token = jar.get(cookieName(admin))?.value;
  if (token) await pool().query('DELETE FROM sessions WHERE token_hash=$1', [digest(token)]);
  jar.delete(cookieName(admin));
}
