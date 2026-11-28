import { randomUUID } from 'node:crypto';
type NextFunction = (err?: unknown) => void;

type Req = { headers: Record<string, string | string[] | undefined>; requestId?: string };
type Res = { setHeader: (k: string, v: string) => void };

/** request_id por petición (cabecera X-Request-Id si viene bien formada; si no, uno nuevo). */
export function requestId(req: Req, res: Res, next: NextFunction) {
  const incoming = req.headers['x-request-id'];
  const id =
    typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
