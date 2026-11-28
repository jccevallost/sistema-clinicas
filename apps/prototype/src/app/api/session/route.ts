import { sessionGet, sessionPost, sessionDelete } from '@/server/http';
export const dynamic = 'force-dynamic';
export const GET = () => sessionGet(false);
export const POST = (request: Request) => sessionPost(request, false);
export const DELETE = (request: Request) => sessionDelete(request, false);
