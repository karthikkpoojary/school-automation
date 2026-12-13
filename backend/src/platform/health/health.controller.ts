import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../rbac/rbac.decorators';
import { StorageService } from '../storage/storage.module';
import { NotificationService } from '../notifications/notification.module';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Platform health and adapter readiness probe' })
  async check() {
    let dbHealthy = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbHealthy = true;
    } catch {
      dbHealthy = false;
    }

    return {
      status: dbHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      dependencies: {
        postgresql: dbHealthy ? 'HEALTHY' : 'ERROR',
        storage: this.storage.getHealthStatus(),
        notifications: this.notifications.getProviderStatuses(),
        temporal: this.config.get('TEMPORAL_ENABLED') === 'true' ? 'CONFIGURED' : 'LOCAL_DB_FALLBACK',
        aiServiceUrl: this.config.get('AI_SERVICE_URL', 'http://localhost:8001'),
      },
    };
  }
}
