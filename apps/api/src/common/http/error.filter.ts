import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { ZodError } from 'zod';
import { Prisma } from '../../generated/prisma/client';

type Res = { status: (n: number) => Res; json: (b: unknown) => void; headersSent?: boolean };
type Req = { requestId?: string; method?: string; url?: string };

const DEFAULT_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  423: 'LOCKED',
  429: 'TOO_MANY_REQUESTS',
};

/** Contrato de error estable. Nunca expone trazas ni detalles internos. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Res>();
    const req = http.getRequest<Req>();
    const requestId = req.requestId ?? '';
    if (res.headersSent) return;

    if (exception instanceof ZodError) {
      const fields = Object.fromEntries(
        exception.issues.map((i) => [i.path.join('.') || '_', i.message]),
      );
      return res
        .status(400)
        .json({ code: 'VALIDATION', message: 'Revise los datos enviados.', fields, requestId });
    }
    if (exception instanceof Error && /appointment_(doctor|chair)_free/.test(exception.message)) {
      return res
        .status(409)
        .json({
          code: 'SCHEDULE_CONFLICT',
          message: 'El profesional o sillón ya tiene una cita en ese horario.',
          requestId,
        });
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2002') {
      return res
        .status(409)
        .json({ code: 'CONFLICT', message: 'Ya existe un registro con esos datos.', requestId });
    }
    if (exception instanceof ThrottlerException) {
      return res.status(429).json({
        code: 'TOO_MANY_REQUESTS',
        message: 'Demasiados intentos. Espere un momento e inténtelo de nuevo.',
        requestId,
      });
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const b = (typeof body === 'object' && body ? body : { message: body }) as Record<
        string,
        unknown
      >;
      const message =
        typeof b.message === 'string'
          ? b.message
          : status === 404
            ? 'No encontrado.'
            : 'Solicitud no válida.';
      const { message: _m, error: _e, statusCode: _s, ...rest } = b;
      return res.status(status).json({
        code: (b.code as string) ?? DEFAULT_CODES[status] ?? 'ERROR',
        message,
        ...rest,
        requestId,
      });
    }
    this.log.error(
      JSON.stringify({
        msg: 'error no controlado',
        requestId,
        method: req.method,
        category: exception instanceof Error ? 'exception' : 'unknown',
      }),
    );
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: 'INTERNAL',
      message: 'Ocurrió un error inesperado. Intente de nuevo.',
      requestId,
    });
  }
}
