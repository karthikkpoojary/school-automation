import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { LeaveStatus, NotificationChannel, RoleCode } from '@prisma/client';
import { IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AbacPolicyService } from '../../platform/rbac/abac.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class ApplyLeaveDto {
  @IsOptional()
  @IsUUID()
  studentId?: string; // Required when PARENT applies on behalf of child

  @IsString()
  @IsNotEmpty()
  leaveType!: string; // SICK | CASUAL | ACADEMIC | EARNED | PERSONAL

  @IsDateString()
  startDate!: string;

  @IsDateString()
  endDate!: string;

  @IsString()
  @IsNotEmpty()
  reason!: string;
}

export class DecideLeaveDto {
  @IsEnum(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  comment?: string;
}

@Injectable()
export class LeaveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abac: AbacPolicyService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  async listLeaves(institutionId: string, userId: string, role: RoleCode) {
    const scope = await this.abac.getAuthorisedStudentScope(userId, role, institutionId);
    return this.prisma.withTenant(async (tx) => {
      if (role === RoleCode.PRINCIPAL_ADMIN || role === RoleCode.HR_ADMIN) {
        return tx.leaveApplication.findMany({
          where: { institutionId },
          orderBy: { createdAt: 'desc' },
          take: 100,
        });
      }

      if (role === RoleCode.TEACHER_FACULTY) {
        const emp = await tx.employee.findFirst({ where: { institutionId, userId } });
        return tx.leaveApplication.findMany({
          where: {
            institutionId,
            OR: [
              ...(emp ? [{ employeeId: emp.id }] : []),
              ...(scope?.length ? [{ studentId: { in: scope } }] : []),
            ],
          },
          orderBy: { createdAt: 'desc' },
        });
      }

      return tx.leaveApplication.findMany({
        where: {
          institutionId,
          ...(scope?.length ? { studentId: { in: scope } } : { id: '00000000-0000-0000-0000-000000000000' }),
        },
        orderBy: { createdAt: 'desc' },
      });
    }, institutionId);
  }

  // L1-23 & L1-24: Student & Faculty Leave Application
  async applyLeave(institutionId: string, userId: string, role: RoleCode, dto: ApplyLeaveDto) {
    const start = new Date(dto.startDate);
    const end = new Date(dto.endDate);
    if (end < start) throw new BadRequestException('endDate must be on or after startDate');

    return this.prisma.withTenant(async (tx) => {
      if (role === RoleCode.STUDENT || role === RoleCode.PARENT) {
        let studentId = dto.studentId;
        if (role === RoleCode.STUDENT) {
          const self = await tx.student.findFirst({ where: { institutionId, userId } });
          if (!self) throw new NotFoundException('Student profile not found');
          studentId = self.id;
        } else if (!studentId) {
          throw new BadRequestException('studentId is required for parent leave submission');
        } else {
          await this.abac.assertCanAccessStudent(studentId);
        }

        return tx.leaveApplication.create({
          data: {
            institutionId,
            applicantType: 'STUDENT',
            studentId,
            leaveType: dto.leaveType,
            startDate: start,
            endDate: end,
            reason: dto.reason,
          },
        });
      }

      // L1-24: Employee / Faculty leave
      const emp = await tx.employee.findFirst({ where: { institutionId, userId } });
      if (!emp) throw new ForbiddenException('Employee record required for faculty leave');

      return tx.leaveApplication.create({
        data: {
          institutionId,
          applicantType: 'EMPLOYEE',
          employeeId: emp.id,
          leaveType: dto.leaveType,
          startDate: start,
          endDate: end,
          reason: dto.reason,
        },
      });
    }, institutionId);
  }

  // L1-25: Leave Approval / Rejection + Notification
  async decideLeave(
    institutionId: string,
    leaveId: string,
    reviewerUserId: string,
    reviewerRole: RoleCode,
    dto: DecideLeaveDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const leave = await tx.leaveApplication.findFirst({
        where: { id: leaveId, institutionId },
      });
      if (!leave) throw new NotFoundException('Leave application not found');
      if (leave.status !== LeaveStatus.PENDING) {
        throw new BadRequestException('Leave application already decided');
      }

      if (
        leave.applicantType === 'EMPLOYEE' &&
        reviewerRole !== RoleCode.PRINCIPAL_ADMIN &&
        reviewerRole !== RoleCode.HR_ADMIN
      ) {
        throw new ForbiddenException('Only Principal or HR Admin can approve employee leave');
      }

      const updated = await tx.leaveApplication.update({
        where: { id: leaveId },
        data: {
          status: dto.decision as LeaveStatus,
          reviewedById: reviewerUserId,
          reviewComment: dto.comment,
        },
      });

      const recipientIds: string[] = [];
      if (leave.studentId) {
        const stu = await tx.student.findUnique({
          where: { id: leave.studentId },
          include: { parentLinks: true },
        });
        if (stu?.userId) recipientIds.push(stu.userId);
        stu?.parentLinks.forEach((p) => recipientIds.push(p.parentUserId));
      } else if (leave.employeeId) {
        const emp = await tx.employee.findUnique({ where: { id: leave.employeeId } });
        if (emp?.userId) recipientIds.push(emp.userId);
      }

      for (const recipientId of [...new Set(recipientIds)]) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId,
            eventType: `LEAVE_${dto.decision}`,
            title: `Leave Application ${dto.decision}`,
            body: `Your ${leave.leaveType} leave (${leave.startDate.toISOString().slice(0, 10)}) was ${dto.decision.toLowerCase()}.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH, NotificationChannel.EMAIL],
            idempotencyKey: `leave-dec:${leaveId}:${recipientId}`,
          },
          tx,
        );
      }

      await this.audit.log(
        {
          action: `LEAVE_${dto.decision}`,
          resourceType: 'LeaveApplication',
          resourceId: leaveId,
          institutionId,
          afterState: { decision: dto.decision },
        },
        tx,
      );

      return updated;
    }, institutionId);
  }
}

@ApiTags('Leave Management (L1-23 to L1-25)')
@ApiBearerAuth()
@Controller('leave')
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  @Get('applications')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  list(@Req() req: { user: { userId: string; role: RoleCode } }) {
    return this.leave.listLeaves(requireInstitutionId(), req.user.userId, req.user.role);
  }

  @Post('applications')
  @RequirePermissions(PERMISSIONS.LEAVE_APPLY)
  @ApiOperation({ summary: 'L1-23 & L1-24: Submit student or faculty leave application' })
  apply(
    @Req() req: { user: { userId: string; role: RoleCode } },
    @Body() dto: ApplyLeaveDto,
  ) {
    return this.leave.applyLeave(requireInstitutionId(), req.user.userId, req.user.role, dto);
  }

  @Post('applications/:id/decision')
  @RequirePermissions(PERMISSIONS.LEAVE_APPROVE)
  @ApiOperation({ summary: 'L1-25: Approve or reject leave and notify applicant' })
  decide(
    @Param('id') id: string,
    @Req() req: { user: { userId: string; role: RoleCode } },
    @Body() dto: DecideLeaveDto,
  ) {
    return this.leave.decideLeave(
      requireInstitutionId(),
      id,
      req.user.userId,
      req.user.role,
      dto,
    );
  }
}

@Module({
  controllers: [LeaveController],
  providers: [LeaveService],
  exports: [LeaveService],
})
export class LeaveModule {}
