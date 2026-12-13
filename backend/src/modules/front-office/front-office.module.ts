import {
  BadRequestException,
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
import { NotificationChannel } from '@prisma/client';
import { IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class RegisterVisitorDto {
  @IsString()
  @IsNotEmpty()
  visitorName!: string;

  @IsString()
  @IsNotEmpty()
  visitorPhone!: string;

  @IsString()
  @IsNotEmpty()
  purpose!: string;

  @IsOptional()
  @IsUUID()
  hostUserId?: string;
}

export class BookAppointmentDto {
  @IsUUID()
  staffUserId!: string;

  @IsDateString()
  scheduledAt!: string;

  @IsString()
  @IsNotEmpty()
  purpose!: string;
}

export class RegisterDocumentDispatchDto {
  @IsEnum(['INCOMING', 'OUTGOING'])
  direction!: 'INCOMING' | 'OUTGOING';

  @IsString()
  @IsNotEmpty()
  subject!: string;

  @IsString()
  @IsNotEmpty()
  counterparty!: string;

  @IsString()
  @IsNotEmpty()
  departmentName!: string;

  @IsOptional()
  @IsString()
  courierOrMode?: string;
}

@Injectable()
export class FrontOfficeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L1-29: Visitor Registration + Host Notification
  async registerVisitor(institutionId: string, dto: RegisterVisitorDto) {
    return this.prisma.withTenant(async (tx) => {
      const count = await tx.visitorLog.count({ where: { institutionId } });
      const badgeNumber = `VIS-${String(count + 1).padStart(4, '0')}`;

      const visitor = await tx.visitorLog.create({
        data: {
          institutionId,
          visitorName: dto.visitorName,
          visitorPhone: dto.visitorPhone,
          purpose: dto.purpose,
          hostUserId: dto.hostUserId,
          badgeNumber,
        },
      });

      if (dto.hostUserId) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: dto.hostUserId,
            eventType: 'VISITOR_ARRIVED',
            title: `Visitor Arrived (${badgeNumber})`,
            body: `${dto.visitorName} checked in for: ${dto.purpose}`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `visitor:${visitor.id}`,
          },
          tx,
        );
      }
      return visitor;
    }, institutionId);
  }

  async checkoutVisitor(institutionId: string, visitorId: string) {
    return this.prisma.withTenant(
      async (tx) => {
        const res = await tx.visitorLog.updateMany({
          where: { id: visitorId, institutionId, checkedOutAt: null },
          data: { checkedOutAt: new Date() },
        });
        if (res.count === 0) throw new NotFoundException('Active visitor check-in not found');
        return { checkedOut: true, visitorId };
      },
      institutionId,
    );
  }

  async listVisitors(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.visitorLog.findMany({
          where: { institutionId },
          orderBy: { checkedInAt: 'desc' },
          take: 100,
        }),
      institutionId,
    );
  }

  // L1-30: Appointment Scheduling with slot conflict check
  async bookAppointment(institutionId: string, requesterId: string, dto: BookAppointmentDto) {
    const slot = new Date(dto.scheduledAt);
    return this.prisma.withTenant(async (tx) => {
      const conflict = await tx.appointment.findFirst({
        where: {
          institutionId,
          staffUserId: dto.staffUserId,
          scheduledAt: slot,
          status: { in: ['BOOKED', 'CONFIRMED'] },
        },
      });
      if (conflict) {
        throw new BadRequestException('Selected appointment slot is already booked');
      }

      const appt = await tx.appointment.create({
        data: {
          institutionId,
          requesterId,
          staffUserId: dto.staffUserId,
          scheduledAt: slot,
          purpose: dto.purpose,
        },
      });

      await this.notifications.enqueue(
        {
          institutionId,
          recipientId: dto.staffUserId,
          eventType: 'APPOINTMENT_BOOKED',
          title: 'New Appointment Scheduled',
          body: `Scheduled at ${slot.toISOString()}: ${dto.purpose}`,
          channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
          idempotencyKey: `appt:${appt.id}`,
        },
        tx,
      );

      return appt;
    }, institutionId);
  }

  async listAppointments(institutionId: string, userId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.appointment.findMany({
          where: {
            institutionId,
            OR: [{ requesterId: userId }, { staffUserId: userId }],
          },
          orderBy: { scheduledAt: 'asc' },
          take: 100,
        }),
      institutionId,
    );
  }

  // L1-31 & L1-32: Incoming & Outgoing Document Diary Registration
  async registerDocument(
    institutionId: string,
    registeredById: string,
    dto: RegisterDocumentDispatchDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const count = await tx.inwardOutwardDocument.count({
        where: { institutionId, direction: dto.direction },
      });
      const prefix = dto.direction === 'INCOMING' ? 'INW' : 'OUT';
      const diaryNumber = `${prefix}-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}`;

      const doc = await tx.inwardOutwardDocument.create({
        data: {
          institutionId,
          direction: dto.direction,
          diaryNumber,
          subject: dto.subject,
          counterparty: dto.counterparty,
          departmentName: dto.departmentName,
          courierOrMode: dto.courierOrMode,
          registeredById,
        },
      });

      await this.audit.log(
        {
          action: `FRONT_OFFICE_DOC_${dto.direction}`,
          resourceType: 'InwardOutwardDocument',
          resourceId: doc.id,
          institutionId,
          afterState: { diaryNumber },
        },
        tx,
      );

      return doc;
    }, institutionId);
  }

  async listDocuments(institutionId: string, direction?: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.inwardOutwardDocument.findMany({
          where: { institutionId, ...(direction ? { direction } : {}) },
          orderBy: { registeredAt: 'desc' },
          take: 100,
        }),
      institutionId,
    );
  }
}

@ApiTags('Front Office (L1-29 to L1-32)')
@ApiBearerAuth()
@Controller('front-office')
export class FrontOfficeController {
  constructor(private readonly frontOffice: FrontOfficeService) {}

  @Get('visitors')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listVisitors() {
    return this.frontOffice.listVisitors(requireInstitutionId());
  }

  @Post('visitors')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L1-29: Register visitor and notify host' })
  registerVisitor(@Body() dto: RegisterVisitorDto) {
    return this.frontOffice.registerVisitor(requireInstitutionId(), dto);
  }

  @Patch('visitors/:id/checkout')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  checkoutVisitor(@Param('id') id: string) {
    return this.frontOffice.checkoutVisitor(requireInstitutionId(), id);
  }

  @Get('appointments')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listAppointments(@Req() req: { user: { userId: string } }) {
    return this.frontOffice.listAppointments(requireInstitutionId(), req.user.userId);
  }

  @Post('appointments')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L1-30: Schedule appointment with conflict check' })
  bookAppointment(@Req() req: { user: { userId: string } }, @Body() dto: BookAppointmentDto) {
    return this.frontOffice.bookAppointment(requireInstitutionId(), req.user.userId, dto);
  }

  @Get('documents')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listDocuments(@Query('direction') direction?: string) {
    return this.frontOffice.listDocuments(requireInstitutionId(), direction);
  }

  @Post('documents')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L1-31 & L1-32: Register incoming or outgoing correspondence' })
  registerDocument(
    @Req() req: { user: { userId: string } },
    @Body() dto: RegisterDocumentDispatchDto,
  ) {
    return this.frontOffice.registerDocument(requireInstitutionId(), req.user.userId, dto);
  }
}

@Module({
  controllers: [FrontOfficeController],
  providers: [FrontOfficeService],
  exports: [FrontOfficeService],
})
export class FrontOfficeModule {}
