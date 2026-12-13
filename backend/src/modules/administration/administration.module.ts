import { Body, Controller, Get, Injectable, Module, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, Prisma, RoleCode } from '@prisma/client';
import { IsArray, IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions, Roles } from '../../platform/rbac/rbac.decorators';

export class CreateAdminTaskDto {
  @IsUUID()
  assigneeId!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsDateString()
  dueDate!: string;

  @IsOptional()
  @IsString()
  priority?: string;
}

export class CreateMeetingMinutesDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsDateString()
  meetingDate!: string;

  @IsArray()
  @IsUUID(undefined, { each: true })
  attendeeUserIds!: string[];

  @IsString()
  @IsNotEmpty()
  minutesText!: string;

  @IsOptional()
  @IsArray()
  actionItems?: Array<{ ownerId?: string; task: string; dueDate?: string }>;
}

@Injectable()
export class AdministrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  async createTask(institutionId: string, createdById: string, dto: CreateAdminTaskDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.adminTask.create({
          data: {
            institutionId,
            assigneeId: dto.assigneeId,
            createdById,
            title: dto.title,
            description: dto.description,
            dueDate: new Date(dto.dueDate),
            priority: dto.priority || 'MEDIUM',
          },
        }),
      institutionId,
    );
  }

  async listMyTasks(institutionId: string, userId: string, role: RoleCode) {
    return this.prisma.withTenant(
      (tx) =>
        tx.adminTask.findMany({
          where: {
            institutionId,
            ...(role === RoleCode.PRINCIPAL_ADMIN ? {} : { assigneeId: userId }),
          },
          orderBy: { dueDate: 'asc' },
          take: 100,
        }),
      institutionId,
    );
  }

  // L1-44: Daily Task Reminders
  async sendDailyTaskReminders(institutionId: string) {
    const todayKey = new Date().toISOString().slice(0, 10);
    return this.prisma.withTenant(async (tx) => {
      const openTasks = await tx.adminTask.findMany({
        where: { institutionId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      });

      const byUser = new Map<string, number>();
      openTasks.forEach((t) => byUser.set(t.assigneeId, (byUser.get(t.assigneeId) || 0) + 1));

      for (const [assigneeId, count] of byUser.entries()) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: assigneeId,
            eventType: 'DAILY_TASK_DIGEST',
            title: `Daily Task Reminder: ${count} open task(s)`,
            body: `You have ${count} pending administrative task(s) assigned.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `task-digest:${institutionId}:${assigneeId}:${todayKey}`,
          },
          tx,
        );
      }
      return { usersNotified: byUser.size, openTasksCount: openTasks.length };
    }, institutionId);
  }

  // L1-45: Daily Administrative Report
  async getDailyAdminReport(institutionId: string, dateStr?: string) {
    const target = dateStr ? new Date(dateStr) : new Date();
    target.setUTCHours(0, 0, 0, 0);
    const nextDay = new Date(target.getTime() + 86400 * 1000);

    return this.prisma.withTenant(async (tx) => {
      const [attRecords, dayPayments, newEnquiries, pendingLeaves, pendingApprovals, openTickets] =
        await Promise.all([
          tx.attendanceRecord.findMany({
            where: { institutionId, session: { attendanceDate: target } },
            select: { status: true },
          }),
          tx.paymentTransaction.aggregate({
            where: {
              institutionId,
              status: 'CAPTURED',
              paidAt: { gte: target, lt: nextDay },
            },
            _sum: { amountPaise: true },
            _count: true,
          }),
          tx.admissionEnquiry.count({
            where: { institutionId, createdAt: { gte: target, lt: nextDay } },
          }),
          tx.leaveApplication.count({ where: { institutionId, status: 'PENDING' } }),
          tx.workflowStepTask.count({ where: { institutionId, status: 'PENDING' } }),
          tx.maintenanceTicket.count({ where: { institutionId, status: { in: ['OPEN', 'ASSIGNED'] } } }),
        ]);

      const present = attRecords.filter(
        (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY',
      ).length;

      return {
        date: target.toISOString().slice(0, 10),
        attendance: {
          marked: attRecords.length,
          present,
          absent: attRecords.filter((r) => r.status === 'ABSENT').length,
        },
        finance: {
          paymentsCount: dayPayments._count,
          collectedInr: Math.round(Number(dayPayments._sum.amountPaise || 0n) / 100),
        },
        admissions: { newEnquiriesToday: newEnquiries },
        pendingQueues: {
          pendingLeaves,
          pendingApprovals,
          openMaintenanceTickets: openTickets,
        },
      };
    }, institutionId);
  }

  // L1-46: Meeting Minutes Distribution
  async createAndDistributeMinutes(
    institutionId: string,
    createdById: string,
    dto: CreateMeetingMinutesDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const meeting = await tx.meetingRecord.create({
        data: {
          institutionId,
          title: dto.title,
          meetingDate: new Date(dto.meetingDate),
          attendeeUserIds: dto.attendeeUserIds,
          minutesText: dto.minutesText,
          actionItems: (dto.actionItems || []) as Prisma.InputJsonValue,
          createdById,
        },
      });

      for (const attendeeId of [...new Set(dto.attendeeUserIds)]) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: attendeeId,
            eventType: 'MEETING_MINUTES',
            title: `Meeting Minutes: ${dto.title}`,
            body: dto.minutesText.slice(0, 200),
            channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
            data: { meetingId: meeting.id },
            idempotencyKey: `mom:${meeting.id}:${attendeeId}`,
          },
          tx,
        );
      }

      await this.audit.log(
        {
          action: 'MEETING_MINUTES_DISTRIBUTED',
          resourceType: 'MeetingRecord',
          resourceId: meeting.id,
          institutionId,
        },
        tx,
      );

      return meeting;
    }, institutionId);
  }

  async listMeetings(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.meetingRecord.findMany({
          where: { institutionId },
          orderBy: { meetingDate: 'desc' },
          take: 50,
        }),
      institutionId,
    );
  }

  // L1-47: Pending Document / Approval Notifications
  async sendPendingApprovalReminders(institutionId: string) {
    const todayKey = new Date().toISOString().slice(0, 10);
    return this.prisma.withTenant(async (tx) => {
      const pendingTasks = await tx.workflowStepTask.findMany({
        where: { institutionId, status: 'PENDING' },
      });
      const pendingRoles = [...new Set(pendingTasks.map((t) => t.assignedRole))];
      if (pendingRoles.length === 0) return { pendingApprovals: 0, approversNotified: 0 };

      const approverMembers = await tx.userMembership.findMany({
        where: {
          institutionId,
          status: 'ACTIVE',
          role: { code: { in: pendingRoles as RoleCode[] } },
        },
        select: { userId: true },
      });
      const approverIds = [...new Set(approverMembers.map((m) => m.userId))];

      for (const recipientId of approverIds) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId,
            eventType: 'PENDING_APPROVAL_REMINDER',
            title: 'Pending Document & Workflow Approvals',
            body: `There are ${pendingTasks.length} pending workflow approval(s) awaiting review.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `appr-rem:${institutionId}:${recipientId}:${todayKey}`,
          },
          tx,
        );
      }

      return { pendingApprovals: pendingTasks.length, approversNotified: approverIds.length };
    }, institutionId);
  }
}

@ApiTags('General Administration (L1-44 to L1-47)')
@ApiBearerAuth()
@Controller('admin')
export class AdministrationController {
  constructor(private readonly admin: AdministrationService) {}

  @Post('tasks')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  createTask(@Req() req: { user: { userId: string } }, @Body() dto: CreateAdminTaskDto) {
    return this.admin.createTask(requireInstitutionId(), req.user.userId, dto);
  }

  @Get('tasks')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listTasks(@Req() req: { user: { userId: string; role: RoleCode } }) {
    return this.admin.listMyTasks(requireInstitutionId(), req.user.userId, req.user.role);
  }

  @Post('tasks/reminders/send')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L1-44: Dispatch daily administrative task reminders' })
  sendTaskReminders() {
    return this.admin.sendDailyTaskReminders(requireInstitutionId());
  }

  @Get('reports/daily')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  @ApiOperation({ summary: 'L1-45: Generate daily consolidated administrative report' })
  getDailyReport(@Query('date') date?: string) {
    return this.admin.getDailyAdminReport(requireInstitutionId(), date);
  }

  @Get('meetings')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listMeetings() {
    return this.admin.listMeetings(requireInstitutionId());
  }

  @Post('meetings')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L1-46: Record and distribute meeting minutes & action items' })
  createMinutes(@Req() req: { user: { userId: string } }, @Body() dto: CreateMeetingMinutesDto) {
    return this.admin.createAndDistributeMinutes(requireInstitutionId(), req.user.userId, dto);
  }

  @Post('approvals/reminders/send')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L1-47: Send pending document approval notifications' })
  sendApprovalReminders() {
    return this.admin.sendPendingApprovalReminders(requireInstitutionId());
  }
}

@Module({
  controllers: [AdministrationController],
  providers: [AdministrationService],
  exports: [AdministrationService],
})
export class AdministrationModule {}
