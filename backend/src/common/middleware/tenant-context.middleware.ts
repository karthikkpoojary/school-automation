import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { tenantContextStorage } from '../context/tenant.context';

@Injectable()
export class TenantContextMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const correlationId = (req.headers['x-correlation-id'] as string) || uuidv4();
    res.setHeader('X-Correlation-Id', correlationId);

    tenantContextStorage.run(
      {
        correlationId,
        ipAddress: req.ip,
      },
      () => next(),
    );
  }
}
