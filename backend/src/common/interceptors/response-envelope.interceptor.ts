import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { v4 as uuidv4 } from 'uuid';
import { getTenantContext, tenantContextStorage } from '../context/tenant.context';

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest();
    const res = http.getResponse();

    const correlationId = (req.headers['x-correlation-id'] as string) || uuidv4();
    res.setHeader('X-Correlation-Id', correlationId);

    const existing = getTenantContext();
    const ctxData = existing
      ? { ...existing, correlationId }
      : {
          correlationId,
          ipAddress: req.ip,
        };

    return new Observable((subscriber) => {
      tenantContextStorage.run(ctxData, () => {
        next
          .handle()
          .pipe(
            map((data) => {
              if (data && typeof data === 'object' && 'success' in (data as Record<string, unknown>)) {
                return data;
              }
              return {
                success: true,
                data,
                meta: { correlationId },
              };
            }),
          )
          .subscribe(subscriber);
      });
    });
  }
}
