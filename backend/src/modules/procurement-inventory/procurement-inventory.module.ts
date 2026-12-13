import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, Prisma, RoleCode } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

class PurchaseLineItemDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsInt()
  @Min(1)
  unitPriceInr!: number;
}

export class SubmitPurchaseRequestDto {
  @IsString()
  @IsNotEmpty()
  departmentName!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseLineItemDto)
  items!: PurchaseLineItemDto[];
}

export class CreateInventoryItemDto {
  @IsString()
  @IsNotEmpty()
  sku!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsInt()
  @Min(0)
  initialQty!: number;

  @IsInt()
  @Min(0)
  reorderLevel!: number;
}

export class RecordStockTransactionDto {
  @IsEnum(['IN', 'OUT'])
  txType!: 'IN' | 'OUT';

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsString()
  @IsNotEmpty()
  reference!: string;
}

@Injectable()
export class ProcurementInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L1-36: Purchase Request Submission
  async submitPurchaseRequest(
    institutionId: string,
    requestedById: string,
    dto: SubmitPurchaseRequestDto,
  ) {
    const estimatedInr = dto.items.reduce((sum, i) => sum + i.quantity * i.unitPriceInr, 0);
    return this.prisma.withTenant(async (tx) => {
      const count = await tx.purchaseRequest.count({ where: { institutionId } });
      const requestNumber = `PR-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

      const pr = await tx.purchaseRequest.create({
        data: {
          institutionId,
          requestNumber,
          departmentName: dto.departmentName,
          requestedById,
          items: dto.items as unknown as Prisma.InputJsonValue,
          estimatedInr,
        },
      });

      await this.audit.log(
        {
          action: 'PURCHASE_REQUEST_SUBMITTED',
          resourceType: 'PurchaseRequest',
          resourceId: pr.id,
          institutionId,
          afterState: { requestNumber, estimatedInr },
        },
        tx,
      );

      return pr;
    }, institutionId);
  }

  async listPurchaseRequests(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.purchaseRequest.findMany({
          where: { institutionId },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      institutionId,
    );
  }

  // L1-37: Stock Tracking
  async createItem(institutionId: string, dto: CreateInventoryItemDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.inventoryItem.create({
          data: {
            institutionId,
            sku: dto.sku.toUpperCase(),
            name: dto.name,
            category: dto.category,
            unit: dto.unit || 'PCS',
            quantityOnHand: dto.initialQty,
            reorderLevel: dto.reorderLevel,
          },
        }),
      institutionId,
    );
  }

  async listItems(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.inventoryItem.findMany({
          where: { institutionId },
          orderBy: { name: 'asc' },
          take: 200,
        }),
      institutionId,
    );
  }

  // L1-37 & L1-38: Atomic stock transaction + Low-Stock Alert
  async recordStockTx(
    institutionId: string,
    itemId: string,
    actorUserId: string,
    dto: RecordStockTransactionDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const item = await tx.inventoryItem.findFirst({ where: { id: itemId, institutionId } });
      if (!item) throw new NotFoundException('Inventory item not found');

      if (dto.txType === 'OUT') {
        const res = await tx.inventoryItem.updateMany({
          where: { id: itemId, institutionId, quantityOnHand: { gte: dto.quantity } },
          data: { quantityOnHand: { decrement: dto.quantity } },
        });
        if (res.count === 0) {
          throw new BadRequestException('Insufficient stock on hand for issue transaction');
        }
      } else {
        await tx.inventoryItem.update({
          where: { id: itemId },
          data: { quantityOnHand: { increment: dto.quantity } },
        });
      }

      const updated = await tx.inventoryItem.findUniqueOrThrow({ where: { id: itemId } });
      const stockTx = await tx.stockTransaction.create({
        data: {
          institutionId,
          itemId,
          txType: dto.txType,
          quantity: dto.quantity,
          reference: dto.reference,
          recordedById: actorUserId,
        },
      });

      let lowStockTriggered = false;
      if (updated.quantityOnHand <= updated.reorderLevel) {
        lowStockTriggered = true;
        const admins = await tx.userMembership.findMany({
          where: { institutionId, status: 'ACTIVE', role: { code: RoleCode.PRINCIPAL_ADMIN } },
          select: { userId: true },
        });
        const todayKey = new Date().toISOString().slice(0, 10);
        for (const a of admins) {
          await this.notifications.enqueue(
            {
              institutionId,
              recipientId: a.userId,
              eventType: 'INVENTORY_LOW_STOCK',
              title: `Low Stock Alert: ${updated.name}`,
              body: `SKU ${updated.sku} remaining qty ${updated.quantityOnHand} ${updated.unit} (reorder <= ${updated.reorderLevel}).`,
              channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
              idempotencyKey: `low-stock:${itemId}:${a.userId}:${todayKey}`,
            },
            tx,
          );
        }
      }

      return { item: updated, transaction: stockTx, lowStockTriggered };
    }, institutionId);
  }
}

@ApiTags('Procurement & Inventory (L1-36 to L1-38)')
@ApiBearerAuth()
@Controller()
export class ProcurementInventoryController {
  constructor(private readonly service: ProcurementInventoryService) {}

  @Get('procurement/requests')
  @RequirePermissions(PERMISSIONS.INVENTORY_PROCUREMENT_MANAGE)
  listPRs() {
    return this.service.listPurchaseRequests(requireInstitutionId());
  }

  @Post('procurement/requests')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L1-36: Submit department purchase request' })
  submitPR(@Req() req: { user: { userId: string } }, @Body() dto: SubmitPurchaseRequestDto) {
    return this.service.submitPurchaseRequest(requireInstitutionId(), req.user.userId, dto);
  }

  @Get('inventory/items')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listItems() {
    return this.service.listItems(requireInstitutionId());
  }

  @Post('inventory/items')
  @RequirePermissions(PERMISSIONS.INVENTORY_PROCUREMENT_MANAGE)
  createItem(@Body() dto: CreateInventoryItemDto) {
    return this.service.createItem(requireInstitutionId(), dto);
  }

  @Post('inventory/items/:id/transactions')
  @RequirePermissions(PERMISSIONS.INVENTORY_PROCUREMENT_MANAGE)
  @ApiOperation({ summary: 'L1-37 & L1-38: Record stock movement and trigger low-stock alert' })
  recordStock(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: RecordStockTransactionDto,
  ) {
    return this.service.recordStockTx(requireInstitutionId(), id, req.user.userId, dto);
  }
}

@Module({
  controllers: [ProcurementInventoryController],
  providers: [ProcurementInventoryService],
  exports: [ProcurementInventoryService],
})
export class ProcurementInventoryModule {}
