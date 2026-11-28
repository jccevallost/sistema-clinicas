import { appointmentsGet, appointmentsPost } from '@/server/http';
export const dynamic = 'force-dynamic';
export const GET = () => appointmentsGet(false);
export const POST = (request: Request) => appointmentsPost(request, false);
