import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { getTenantContext } from '../../common/context/tenant.context';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Connected to PostgreSQL via Prisma');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Executes database operations inside an ACID transaction with PostgreSQL RLS
   * session variables bound strictly to the active institution tenant context.
   */
  async withTenant<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    explicitInstitutionId?: string | null,
    bypassRls = false,
  ): Promise<T> {
    const ctx = getTenantContext();
    const institutionId = explicitInstitutionId !== undefined ? explicitInstitutionId : ctx?.institutionId;
    const allowBypass = bypassRls || Boolean(ctx?.bypassRls);

    return this.$transaction(async (tx) => {
      if (allowBypass) {
        await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'true', true)`;
      } else {
        await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'false', true)`;
        if (institutionId) {
          await tx.$executeRaw`SELECT set_config('app.current_institution_id', ${institutionId}, true)`;
        } else {
          await tx.$executeRaw`SELECT set_config('app.current_institution_id', '', true)`;
        }
      }
      return fn(tx);
    });
  }
}
