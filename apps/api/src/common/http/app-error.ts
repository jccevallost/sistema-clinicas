import { HttpException } from '@nestjs/common';

/** Error de negocio con código estable (contrato { code, message, fields?, requestId }). */
export class AppError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
    readonly extra?: Record<string, unknown>,
  ) {
    super({ code, message, fields, ...extra }, status);
  }
}
