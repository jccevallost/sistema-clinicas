import { response } from '@/server/http';
import { reservations } from '@/server/appointments';
import { limit } from '@/server/auth';
export const dynamic = 'force-dynamic';
export const GET = () =>
  response(async () => {
    await limit('availability', 2000, 60);
    return { reservations: await reservations() };
  });
