import { Body, Controller, Get, Injectable, Module, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, Prisma, RoleCode } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDateString, IsNotEmpty, IsOptional, IsString, ValidateNested } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class PublishCircularDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  body!: string;

  @IsArray()
  @IsString({ each: true })
  audienceRoles!: string[];
}

export class CreateHolidayDto {
  @IsDateString()
  holidayDate!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  holidayType!: string;

  @IsOptional()
  @IsBoolean()
  appliesToStaff?: boolean;
}

class ExamPaperInputDto {
  @IsString()
  @IsNotEmpty()
  subjectCode!: string;

  @IsString()
  @IsNotEmpty()
  subjectName!: string;

  @IsDateString()
  examDate!: string;

  @IsString()
  @IsNotEmpty()
  startTime!: string;
}

export class CreateExamCycleDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExamPaperInputDto)
  papers!: ExamPaperInputDto[];
}

export class SendPtmReminderDto {
  @IsDateString()
  meetingDate!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  venueOrLink!: string;
}

@Injectable()
export class CommunicationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  async listCirculars(institutionId: string, role: RoleCode) {
    return this.prisma.withTenant(
      (tx) =>
        tx.circular.findMany({
          where: {
            institutionId,
            ...(role === RoleCode.PRINCIPAL_ADMIN ? {} : { audienceRoles: { has: role } }),
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      institutionId,
    );
  }

  // L1-19: Circular Distribution
  async publishCircular(institutionId: string, publisherUserId: string, dto: PublishCircularDto) {
    return this.prisma.withTenant(async (tx) => {
      const circular = await tx.circular.create({
        data: {
          institutionId,
          title: dto.title,
          body: dto.body,
          audienceRoles: dto.audienceRoles,
          publishedById: publisherUserId,
          publishedAt: new Date(),
        },
      });

      const memberships = await tx.userMembership.findMany({
        where: {
          institutionId,
          status: 'ACTIVE',
          role: { code: { in: dto.audienceRoles as RoleCode[] } },
        },
        select: { userId: true },
      });

      const recipientIds = [...new Set(memberships.map((m) => m.userId))];
      for (const recipientId of recipientIds) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId,
            eventType: 'CIRCULAR_PUBLISHED',
            title: dto.title,
            body: dto.body,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH, NotificationChannel.EMAIL],
            data: { circularId: circular.id },
            idempotencyKey: `circular:${circular.id}:${recipientId}`,
          },
          tx,
        );
      }

      await this.audit.log(
        {
          action: 'CIRCULAR_PUBLISHED',
          resourceType: 'Circular',
          resourceId: circular.id,
          institutionId,
          afterState: { recipientCount: recipientIds.length },
        },
        tx,
      );

      return { circular, recipientsNotified: recipientIds.length };
    }, institutionId);
  }

  // L1-20: Holiday Notifications
  async createHoliday(institutionId: string, dto: CreateHolidayDto) {
    return this.prisma.withTenant(async (tx) => {
      const ay = await tx.academicYear.findFirst({
        where: { institutionId, isCurrent: true },
      });
      if (!ay) {
        return { error: 'No active academic year configured' };
      }

      const holiday = await tx.holidayCalendar.create({
        data: {
          institutionId,
          academicYearId: ay.id,
          holidayDate: new Date(dto.holidayDate),
          title: dto.title,
          holidayType: dto.holidayType,
          appliesToStaff: dto.appliesToStaff ?? true,
        },
      });

      const members = await tx.userMembership.findMany({
        where: { institutionId, status: 'ACTIVE' },
        select: { userId: true },
      });
      const recipientIds = [...new Set(members.map((m) => m.userId))];
      for (const recipientId of recipientIds) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId,
            eventType: 'HOLIDAY_ANNOUNCEMENT',
            title: `Holiday Announcement: ${dto.title}`,
            body: `${dto.title} on ${dto.holidayDate.slice(0, 10)}.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `holiday:${holiday.id}:${recipientId}`,
          },
          tx,
        );
      }
      return { holiday, recipientsNotified: recipientIds.length };
    }, institutionId);
  }

  async listHolidays(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.holidayCalendar.findMany({
          where: { institutionId },
          orderBy: { holidayDate: 'asc' },
        }),
      institutionId,
    );
  }

  // L1-21: Exam Schedule & Reminders
  async createExamCycle(institutionId: string, dto: CreateExamCycleDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.examCycle.create({
          data: {
            institutionId,
            name: dto.name,
            startDate: new Date(dto.startDate),
            endDate: new Date(dto.endDate),
            papers: dto.papers as unknown as Prisma.InputJsonValue,
          },
        }),
      institutionId,
    );
  }

  async sendExamReminders(institutionId: string) {
    const todayKey = new Date().toISOString().slice(0, 10);
    return this.prisma.withTenant(async (tx) => {
      const cycles = await tx.examCycle.findMany({
        where: { institutionId, status: 'SCHEDULED', endDate: { gte: new Date() } },
      });
      if (cycles.length === 0) return { cyclesCount: 0, remindersQueued: 0 };

      const targetMembers = await tx.userMembership.findMany({
        where: {
          institutionId,
          status: 'ACTIVE',
          role: { code: { in: [RoleCode.STUDENT, RoleCode.PARENT] } },
        },
        select: { userId: true },
      });
      const recipientIds = [...new Set(targetMembers.map((m) => m.userId))];

      let queued = 0;
      for (const cycle of cycles) {
        for (const recipientId of recipientIds) {
          await this.notifications.enqueue(
            {
              institutionId,
              recipientId,
              eventType: 'EXAM_REMINDER',
              title: `Examination Reminder: ${cycle.name}`,
              body: `Scheduled ${cycle.startDate.toISOString().slice(0, 10)} to ${cycle.endDate.toISOString().slice(0, 10)}. Check timetable in the app.`,
              channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
              idempotencyKey: `exam-rem:${cycle.id}:${recipientId}:${todayKey}`,
            },
            tx,
          );
          queued++;
        }
      }
      return { cyclesCount: cycles.length, remindersQueued: queued };
    }, institutionId);
  }

  // L1-22: Parent Meeting Reminders
  async sendPtmReminders(institutionId: string, dto: SendPtmReminderDto) {
    return this.prisma.withTenant(async (tx) => {
      const parentMembers = await tx.userMembership.findMany({
        where: { institutionId, status: 'ACTIVE', role: { code: RoleCode.PARENT } },
        select: { userId: true },
      });
      const parentIds = [...new Set(parentMembers.map((m) => m.userId))];

      for (const recipientId of parentIds) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId,
            eventType: 'PTM_REMINDER',
            title: `PTM Reminder: ${dto.title}`,
            body: `Scheduled on ${dto.meetingDate.slice(0, 10)} at ${dto.venueOrLink}.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH, NotificationChannel.SMS],
            idempotencyKey: `ptm:${institutionId}:${dto.meetingDate}:${recipientId}`,
          },
          tx,
        );
      }
      return { parentsNotified: parentIds.length };
    }, institutionId);
  }
}

@ApiTags('Communication (L1-19 to L1-22)')
@ApiBearerAuth()
@Controller('communication')
export class CommunicationController {
  constructor(private readonly comms: CommunicationService) {}

  @Get('circulars')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_READ)
  listCirculars(@Req() req: { user: { role: RoleCode } }) {
    return this.comms.listCirculars(requireInstitutionId(), req.user.role);
  }

  @Post('circulars')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L1-19: Publish and distribute circular to target roles' })
  publishCircular(@Req() req: { user: { userId: string } }, @Body() dto: PublishCircularDto) {
    return this.comms.publishCircular(requireInstitutionId(), req.user.userId, dto);
  }

  @Get('holidays')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_READ)
  listHolidays() {
    return this.comms.listHolidays(requireInstitutionId());
  }

  @Post('holidays')
  @RequirePermissions(PERMISSIONS.INSTITUTION_SETTINGS_MANAGE)
  @ApiOperation({ summary: 'L1-20: Publish holiday calendar entry and notify institution' })
  createHoliday(@Body() dto: CreateHolidayDto) {
    return this.comms.createHoliday(requireInstitutionId(), dto);
  }

  @Post('exam-cycles')
  @RequirePermissions(PERMISSIONS.EXAMS_MANAGE)
  createExamCycle(@Body() dto: CreateExamCycleDto) {
    return this.comms.createExamCycle(requireInstitutionId(), dto);
  }

  @Post('exam-reminders/send')
  @RequirePermissions(PERMISSIONS.EXAMS_MANAGE)
  @ApiOperation({ summary: 'L1-21: Dispatch upcoming examination reminders' })
  sendExamReminders() {
    return this.comms.sendExamReminders(requireInstitutionId());
  }

  @Post('ptm-reminders/send')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L1-22: Send Parent-Teacher Meeting reminders' })
  sendPtm(@Body() dto: SendPtmReminderDto) {
    return this.comms.sendPtmReminders(requireInstitutionId(), dto);
  }
}

@Module({
  controllers: [CommunicationController],
  providers: [CommunicationService],
  exports: [CommunicationService],
})
export class CommunicationModule {}
