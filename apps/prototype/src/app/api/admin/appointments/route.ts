import { appointmentsGet, appointmentsPost } from '@/server/http';
export const dynamic = 'force-dynamic';
export const GET = () => appointmentsGet(true);
export const POST = (request: Request) => appointmentsPost(request, true);
