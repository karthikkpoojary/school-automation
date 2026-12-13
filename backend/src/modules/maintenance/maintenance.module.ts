import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, TicketPriority, TicketStatus } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class CreateMaintenanceTicketDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsString()
  @IsNotEmpty()
  location!: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsOptional()
  @IsEnum(TicketPriority)
  priority?: TicketPriority;
}

export class UpdateMaintenanceStatusDto {
  @IsEnum(TicketStatus)
  status!: TicketStatus;

  @IsOptional()
  @IsUUID()
  assignedToId?: string;
}

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L1-39: Maintenance Complaint Registration
  async createTicket(institutionId: string, reportedById: string, dto: CreateMaintenanceTicketDto) {
    const priority = dto.priority || TicketPriority.MEDIUM;
    const slaHours = priority === TicketPriority.CRITICAL ? 4 : priority === TicketPriority.HIGH ? 12 : 48;

    return this.prisma.withTenant(async (tx) => {
      const ticket = await tx.maintenanceTicket.create({
        data: {
          institutionId,
          reportedById,
          title: dto.title,
          description: dto.description,
          location: dto.location,
          category: dto.category,
          priority,
          slaDueAt: new Date(Date.now() + slaHours * 3600 * 1000),
        },
      });

      await this.audit.log(
        {
          action: 'MAINTENANCE_TICKET_CREATED',
          resourceType: 'MaintenanceTicket',
          resourceId: ticket.id,
          institutionId,
          afterState: { priority, location: dto.location },
        },
        tx,
      );

      return ticket;
    }, institutionId);
  }

  async listTickets(institutionId: string, status?: TicketStatus) {
    return this.prisma.withTenant(
      (tx) =>
        tx.maintenanceTicket.findMany({
          where: { institutionId, ...(status ? { status } : {}) },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      institutionId,
    );
  }

  // L1-40: Complaint Status Tracking
  async updateStatus(institutionId: string, ticketId: string, dto: UpdateMaintenanceStatusDto) {
    return this.prisma.withTenant(async (tx) => {
      const existing = await tx.maintenanceTicket.findFirst({
        where: { id: ticketId, institutionId },
      });
      if (!existing) throw new NotFoundException('Maintenance ticket not found');

      const updated = await tx.maintenanceTicket.update({
        where: { id: ticketId },
        data: {
          status: dto.status,
          ...(dto.assignedToId ? { assignedToId: dto.assignedToId } : {}),
        },
      });

      await this.notifications.enqueue(
        {
          institutionId,
          recipientId: existing.reportedById,
          eventType: 'MAINTENANCE_STATUS_UPDATED',
          title: `Maintenance Ticket: ${dto.status}`,
          body: `"${existing.title}" (${existing.location}) status updated to ${dto.status}.`,
          channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
          idempotencyKey: `maint:${ticketId}:${dto.status}`,
        },
        tx,
      );

      return updated;
    }, institutionId);
  }
}

@ApiTags('Maintenance (L1-39 to L1-40)')
@ApiBearerAuth()
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get('tickets')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  list(@Query('status') status?: TicketStatus) {
    return this.maintenance.listTickets(requireInstitutionId(), status);
  }

  @Post('tickets')
  @RequirePermissions(PERMISSIONS.MAINTENANCE_CREATE)
  @ApiOperation({ summary: 'L1-39: Register maintenance complaint' })
  create(@Req() req: { user: { userId: string } }, @Body() dto: CreateMaintenanceTicketDto) {
    return this.maintenance.createTicket(requireInstitutionId(), req.user.userId, dto);
  }

  @Patch('tickets/:id/status')
  @RequirePermissions(PERMISSIONS.MAINTENANCE_MANAGE)
  @ApiOperation({ summary: 'L1-40: Update complaint status and notify reporter' })
  updateStatus(@Param('id') id: string, @Body() dto: UpdateMaintenanceStatusDto) {
    return this.maintenance.updateStatus(requireInstitutionId(), id, dto);
  }
}

@Module({
  controllers: [MaintenanceController],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
