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
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel } from '@prisma/client';
import { IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';
import { Response } from 'express';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { DocumentGeneratorService } from '../../platform/documents/document-generator.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class CreateEventDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;

  @IsDateString()
  eventDate!: string;

  @IsString()
  @IsNotEmpty()
  venue!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  capacity?: number;
}

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly docGen: DocumentGeneratorService,
    private readonly audit: AuditService,
  ) {}

  async createEvent(institutionId: string, createdById: string, dto: CreateEventDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.event.create({
          data: {
            institutionId,
            title: dto.title,
            description: dto.description,
            eventDate: new Date(dto.eventDate),
            venue: dto.venue,
            capacity: dto.capacity ?? 100,
            createdById,
          },
        }),
      institutionId,
    );
  }

  async listEvents(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.event.findMany({
          where: { institutionId },
          include: { _count: { select: { registrations: true } } },
          orderBy: { eventDate: 'asc' },
          take: 50,
        }),
      institutionId,
    );
  }

  // L1-41: Event Registration with capacity & duplicate check
  async registerForEvent(institutionId: string, eventId: string, userId: string) {
    return this.prisma.withTenant(async (tx) => {
      const ev = await tx.event.findFirst({
        where: { id: eventId, institutionId },
        include: { _count: { select: { registrations: true } } },
      });
      if (!ev) throw new NotFoundException('Event not found');

      const existing = await tx.eventRegistration.findUnique({
        where: { eventId_userId: { eventId, userId } },
      });
      if (existing) throw new BadRequestException('Already registered for this event');

      if (ev._count.registrations >= ev.capacity) {
        throw new BadRequestException('Event capacity has been reached');
      }

      return tx.eventRegistration.create({
        data: { institutionId, eventId, userId },
      });
    }, institutionId);
  }

  // L1-42: Event Reminders
  async sendEventReminders(institutionId: string, eventId: string) {
    const todayKey = new Date().toISOString().slice(0, 10);
    return this.prisma.withTenant(async (tx) => {
      const ev = await tx.event.findFirst({
        where: { id: eventId, institutionId },
        include: { registrations: true },
      });
      if (!ev) throw new NotFoundException('Event not found');

      for (const reg of ev.registrations) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: reg.userId,
            eventType: 'EVENT_REMINDER',
            title: `Event Reminder: ${ev.title}`,
            body: `Scheduled on ${ev.eventDate.toISOString().slice(0, 10)} at ${ev.venue}.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `event-rem:${ev.id}:${reg.userId}:${todayKey}`,
          },
          tx,
        );
      }

      return { eventId, remindersQueued: ev.registrations.length };
    }, institutionId);
  }

  async markAttended(institutionId: string, eventId: string, userId: string) {
    return this.prisma.withTenant(async (tx) => {
      const res = await tx.eventRegistration.updateMany({
        where: { institutionId, eventId, userId },
        data: { attended: true },
      });
      if (res.count === 0) throw new NotFoundException('Registration not found');
      return { eventId, userId, attended: true };
    }, institutionId);
  }

  // L1-43: Participation Certificate PDF Generation
  async downloadParticipationCertificate(institutionId: string, eventId: string, userId: string) {
    const data = await this.prisma.withTenant(async (tx) => {
      const reg = await tx.eventRegistration.findFirst({
        where: { institutionId, eventId, userId },
        include: { event: true },
      });
      if (!reg) throw new NotFoundException('Event registration not found');
      if (!reg.attended) {
        throw new BadRequestException('Participation certificate requires verified event attendance');
      }

      const inst = await tx.institution.findUniqueOrThrow({ where: { id: institutionId } });
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const serial = reg.certificateSerial || `EVT-${eventId.slice(0, 6).toUpperCase()}-${userId.slice(0, 6).toUpperCase()}`;

      if (!reg.certificateSerial) {
        await tx.eventRegistration.update({
          where: { id: reg.id },
          data: { certificateSerial: serial },
        });
      }

      await this.audit.log(
        {
          action: 'PARTICIPATION_CERT_GENERATED',
          resourceType: 'EventRegistration',
          resourceId: reg.id,
          institutionId,
        },
        tx,
      );

      return { reg, inst, user, serial };
    }, institutionId);

    const buffer = await this.docGen.generateCertificatePdf({
      institutionName: data.inst.name,
      boardOrAffiliation: data.inst.boardOrAffiliation,
      certificateType: 'PARTICIPATION',
      serialNumber: data.serial,
      recipientName: data.user.fullName,
      recipientCode: data.user.id.slice(0, 8),
      programOrDesignation: data.reg.event.title,
      purpose: `Active participation in ${data.reg.event.title} held at ${data.reg.event.venue}`,
      issuedAt: new Date(),
      verificationUrl: `https://verify.eduops.in/events/${data.serial}`,
    });

    return { filename: `${data.serial}.pdf`, buffer };
  }
}

@ApiTags('Events (L1-41 to L1-43)')
@ApiBearerAuth()
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listEvents() {
    return this.events.listEvents(requireInstitutionId());
  }

  @Post()
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  createEvent(@Req() req: { user: { userId: string } }, @Body() dto: CreateEventDto) {
    return this.events.createEvent(requireInstitutionId(), req.user.userId, dto);
  }

  @Post(':id/register')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L1-41: Register for institutional event' })
  register(@Param('id') id: string, @Req() req: { user: { userId: string } }) {
    return this.events.registerForEvent(requireInstitutionId(), id, req.user.userId);
  }

  @Post(':id/reminders/send')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L1-42: Send event reminders to registered participants' })
  sendReminders(@Param('id') id: string) {
    return this.events.sendEventReminders(requireInstitutionId(), id);
  }

  @Patch(':id/attendees/:userId')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  markAttended(@Param('id') id: string, @Param('userId') userId: string) {
    return this.events.markAttended(requireInstitutionId(), id, userId);
  }

  @Get(':id/participation-certificate.pdf')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L1-43: Download participation certificate PDF' })
  async downloadCertificate(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.events.downloadParticipationCertificate(
      requireInstitutionId(),
      id,
      req.user.userId,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}

@Module({
  controllers: [EventsController],
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
