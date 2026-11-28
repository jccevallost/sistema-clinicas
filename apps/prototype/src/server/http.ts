import { NextResponse } from 'next/server';
import { AppError } from './errors';
import { getSession, login, logout, requireSession, limit } from './auth';
import { listAppointments, changeAppointment } from './appointments';
export async function response(run: () => Promise<unknown>) {
  try {
    return NextResponse.json(await run(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const status = error instanceof AppError ? error.status : 503;
    if (!(error instanceof AppError))
      console.error('Error de servicio:', (error as { code?: string }).code ?? 'interno');
    return NextResponse.json(
      {
        message:
          error instanceof AppError
            ? error.message
            : 'No pudimos completar la operación. Inténtalo otra vez; si estabas reservando, revisa primero Mis citas.',
      },
      {
        status,
        headers: {
          'Cache-Control': 'no-store',
          ...(status === 429 ? { 'Retry-After': '600' } : {}),
        },
      },
    );
  }
}
export async function body(request: Request) {
  const allowedOrigin = process.env.APP_ORIGIN;
  if (!allowedOrigin || request.headers.get('origin') !== allowedOrigin)
    throw new AppError(403, 'Actualiza la página para continuar de forma segura.');
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw new AppError(415, 'Envía los datos como formulario de la aplicación.');
  if (Number(request.headers.get('content-length') ?? 0) > 8192)
    throw new AppError(413, 'La solicitud es demasiado extensa.');
  const text = await request.text();
  if (Buffer.byteLength(text) > 8192) throw new AppError(413, 'La solicitud es demasiado extensa.');
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new AppError(400, 'Revisa los datos enviados e inténtalo otra vez.');
  }
}
export const sessionGet = (admin: boolean) =>
  response(async () => ({ user: await getSession(admin) }));
export const sessionPost = (request: Request, admin: boolean) =>
  response(async () => {
    const input = await body(request);
    await limit('login-global', 200, 60);
    return { user: await login(input, admin) };
  });
export const sessionDelete = (request: Request, admin: boolean) =>
  response(async () => {
    await body(request);
    await logout(admin);
    return { ok: true };
  });
export const appointmentsGet = (admin: boolean) =>
  response(async () => listAppointments(await requireSession(admin)));
export const appointmentsPost = (request: Request, admin: boolean) =>
  response(async () => {
    const input = await body(request);
    const actor = await requireSession(admin);
    await limit(`write:${actor.id}`, 80, 60);
    return changeAppointment(actor, input, request.headers.get('idempotency-key') ?? '');
  });
