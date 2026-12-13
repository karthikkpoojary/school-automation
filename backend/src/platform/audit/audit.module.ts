import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getTenantContext } from '../../common/context/tenant.context';

export interface AuditEntryInput {
  action: string;
  resourceType: string;
  resourceId?: string;
  institutionId?: string | null;
  actorUserId?: string | null;
  actorRole?: string | null;
  beforeState?: unknown;
  afterState?: unknown;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntryInput, tx?: Prisma.TransactionClient): Promise<void> {
    const ctx = getTenantContext();
    const data: Prisma.AuditLogUncheckedCreateInput = {
      institutionId: entry.institutionId !== undefined ? entry.institutionId : (ctx?.institutionId ?? null),
      actorUserId: entry.actorUserId !== undefined ? entry.actorUserId : (ctx?.userId ?? null),
      actorRole: entry.actorRole !== undefined ? entry.actorRole : (ctx?.role ?? null),
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      correlationId: ctx?.correlationId ?? null,
      ipAddress: ctx?.ipAddress ?? null,
      beforeState: entry.beforeState ? (entry.beforeState as Prisma.InputJsonValue) : undefined,
      afterState: entry.afterState ? (entry.afterState as Prisma.InputJsonValue) : undefined,
    };

    if (tx) {
      await tx.auditLog.create({ data });
    } else {
      await this.prisma.withTenant((innerTx) => innerTx.auditLog.create({ data }), data.institutionId, true);
    }
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
