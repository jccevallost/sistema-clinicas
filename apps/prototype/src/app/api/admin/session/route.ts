import { sessionGet, sessionPost, sessionDelete } from '@/server/http';
export const dynamic = 'force-dynamic';
export const GET = () => sessionGet(true);
export const POST = (request: Request) => sessionPost(request, true);
export const DELETE = (request: Request) => sessionDelete(request, true);
