import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { getTenantContext } from '../context/tenant.context';

@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const tenantCtx = getTenantContext();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred';
    let details: unknown = undefined;

    if (exception instanceof HttpException) {
      const resp = exception.getResponse();
      if (typeof resp === 'string') {
        message = resp;
        code = exception.name;
      } else if (typeof resp === 'object' && resp !== null) {
        const obj = resp as Record<string, unknown>;
        code = (obj.code as string) || exception.name;
        message = Array.isArray(obj.message) ? obj.message[0] : ((obj.message as string) || message);
        if (Array.isArray(obj.message)) {
          details = obj.message;
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled error on ${req.method} ${req.url}: ${exception.message}`,
        exception.stack,
      );
    }

    res.status(status).json({
      success: false,
      error: {
        code,
        message,
        ...(details ? { details } : {}),
        correlationId: tenantCtx?.correlationId || (req.headers['x-correlation-id'] as string) || null,
      },
    });
  }
}
