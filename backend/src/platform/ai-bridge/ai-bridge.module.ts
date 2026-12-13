import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AiBridgeService {
  private readonly logger = new Logger(AiBridgeService.name);
  private readonly baseUrl: string;
  private readonly internalSecret: string;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = this.config.get<string>('AI_SERVICE_URL', 'http://localhost:8001');
    this.internalSecret = this.config.get<string>(
      'INTERNAL_AI_HMAC_SECRET',
      'replace-with-shared-internal-service-secret',
    );
  }

  async postInternal<TReq, TRes>(path: string, body: TReq, fallback: () => TRes): Promise<TRes> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': this.internalSecret,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (res.ok) {
        return (await res.json()) as TRes;
      }
      this.logger.warn(`AI service ${path} returned ${res.status}; invoking fallback`);
    } catch {
      this.logger.debug(`AI service ${path} unreachable locally; using deterministic fallback`);
    } finally {
      clearTimeout(timer);
    }
    return fallback();
  }
}

@Global()
@Module({
  providers: [AiBridgeService],
  exports: [AiBridgeService],
})
export class AiBridgeModule {}
