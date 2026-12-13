import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AttendanceSource, AttendanceStatus, NotificationChannel, RoleCode } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

class AttendanceEntryDto {
  @IsUUID()
  studentId!: string;

  @IsEnum(AttendanceStatus)
  status!: AttendanceStatus;

  @IsOptional()
  @IsString()
  remarks?: string;
}

export class MarkAttendanceSessionDto {
  @IsDateString()
  attendanceDate!: string;

  @IsUUID()
  sectionBatchId!: string;

  @IsOptional()
  @IsUUID()
  subjectId?: string;

  @IsOptional()
  @IsInt()
  periodNo?: number;

  @IsOptional()
  @IsEnum(AttendanceSource)
  source?: AttendanceSource;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AttendanceEntryDto)
  entries!: AttendanceEntryDto[];
}

export class RunLowAttendanceAlertDto {
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(99)
  thresholdPct?: number;
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L1-11: Mark session + automatically dispatch absentee notifications to linked parents
  async markSession(
    institutionId: string,
    actorUserId: string,
    actorRole: RoleCode,
    dto: MarkAttendanceSessionDto,
  ) {
    if (dto.entries.length === 0) {
      throw new BadRequestException('Attendance session requires at least one student entry');
    }

    return this.prisma.withTenant(async (tx) => {
      const section = await tx.sectionBatch.findFirst({
        where: { id: dto.sectionBatchId, institutionId },
        include: { programClass: true },
      });
      if (!section) throw new BadRequestException('Section/batch not found in active institution');

      if (actorRole === RoleCode.TEACHER_FACULTY) {
        const emp = await tx.employee.findFirst({ where: { institutionId, userId: actorUserId } });
        const assigned = emp
          ? await tx.classSubjectAllocation.findFirst({
              where: { institutionId, facultyEmployeeId: emp.id, sectionBatchId: section.id },
            })
          : null;
        if (!assigned && section.classTeacherId !== emp?.id) {
          throw new ForbiddenException({
            code: 'ABAC_TEACHER_SECTION_DENIED',
            message: 'You are not assigned to this class section',
          });
        }
      }

      const attDate = new Date(dto.attendanceDate);
      attDate.setUTCHours(0, 0, 0, 0);

      const session = await tx.attendanceSession.create({
        data: {
          institutionId,
          attendanceDate: attDate,
          sectionBatchId: section.id,
          subjectId: dto.subjectId,
          periodNo: dto.periodNo,
          markedByUserId: actorUserId,
          source: dto.source || AttendanceSource.MOBILE_APP,
        },
      });

      await tx.attendanceRecord.createMany({
        data: dto.entries.map((e) => ({
          institutionId,
          sessionId: session.id,
          studentId: e.studentId,
          status: e.status,
          remarks: e.remarks,
        })),
      });

      const absentStudentIds = dto.entries
        .filter((e) => e.status === AttendanceStatus.ABSENT)
        .map((e) => e.studentId);

      let notificationsQueued = 0;
      if (absentStudentIds.length > 0) {
        const links = await tx.studentParentLink.findMany({
          where: { institutionId, studentId: { in: absentStudentIds } },
          include: { student: { select: { firstName: true, lastName: true } } },
        });
        for (const link of links) {
          await this.notifications.enqueue(
            {
              institutionId,
              recipientId: link.parentUserId,
              eventType: 'STUDENT_ABSENT',
              title: `Absentee Alert: ${link.student.firstName} ${link.student.lastName}`,
              body: `Marked ABSENT on ${attDate.toISOString().slice(0, 10)} (${section.programClass.name} - ${section.name}).`,
              channels: [
                NotificationChannel.IN_APP,
                NotificationChannel.PUSH,
                NotificationChannel.SMS,
                NotificationChannel.WHATSAPP,
              ],
              data: { studentId: link.studentId, sessionId: session.id },
              idempotencyKey: `absent:${session.id}:${link.studentId}:${link.parentUserId}`,
            },
            tx,
          );
          notificationsQueued++;
        }
      }

      await this.audit.log(
        {
          action: 'ATTENDANCE_SESSION_MARKED',
          resourceType: 'AttendanceSession',
          resourceId: session.id,
          institutionId,
          afterState: {
            sectionBatchId: section.id,
            totalMarked: dto.entries.length,
            absentCount: absentStudentIds.length,
          },
        },
        tx,
      );

      return {
        sessionId: session.id,
        attendanceDate: attDate.toISOString().slice(0, 10),
        totalMarked: dto.entries.length,
        absentCount: absentStudentIds.length,
        notificationsQueued,
      };
    }, institutionId);
  }

  // L1-09: Daily Attendance Report
  async getDailyReport(institutionId: string, dateStr?: string) {
    const target = dateStr ? new Date(dateStr) : new Date();
    target.setUTCHours(0, 0, 0, 0);

    return this.prisma.withTenant(async (tx) => {
      const sessions = await tx.attendanceSession.findMany({
        where: { institutionId, attendanceDate: target },
        include: {
          sectionBatch: { include: { programClass: true } },
          records: { select: { status: true } },
        },
      });

      const bySection = sessions.map((s) => {
        const present = s.records.filter(
          (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY',
        ).length;
        const absent = s.records.filter((r) => r.status === 'ABSENT').length;
        return {
          sessionId: s.id,
          className: `${s.sectionBatch.programClass.name} - ${s.sectionBatch.name}`,
          total: s.records.length,
          present,
          absent,
          attendancePct: s.records.length > 0 ? Math.round((present / s.records.length) * 1000) / 10 : 0,
        };
      });

      const totalMarked = bySection.reduce((acc, s) => acc + s.total, 0);
      const totalPresent = bySection.reduce((acc, s) => acc + s.present, 0);
      const totalAbsent = bySection.reduce((acc, s) => acc + s.absent, 0);

      return {
        date: target.toISOString().slice(0, 10),
        summary: {
          sessionsCount: sessions.length,
          totalMarked,
          totalPresent,
          totalAbsent,
          overallPct: totalMarked > 0 ? Math.round((totalPresent / totalMarked) * 1000) / 10 : null,
        },
        bySection,
      };
    }, institutionId);
  }

  // L1-10: Low Attendance Notifications
  async runLowAttendanceAlerts(institutionId: string, thresholdPct = 75) {
    return this.prisma.withTenant(async (tx) => {
      const students = await tx.student.findMany({
        where: { institutionId, status: 'ACTIVE' },
        include: {
          attendanceRecords: { select: { status: true } },
          parentLinks: { select: { parentUserId: true } },
        },
      });

      const flagged: Array<{ studentId: string; name: string; pct: number }> = [];
      const todayKey = new Date().toISOString().slice(0, 10);

      for (const stu of students) {
        const total = stu.attendanceRecords.length;
        if (total === 0) continue;
        const present = stu.attendanceRecords.filter(
          (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY',
        ).length;
        const pct = Math.round((present / total) * 1000) / 10;
        if (pct < thresholdPct) {
          flagged.push({ studentId: stu.id, name: `${stu.firstName} ${stu.lastName}`, pct });
          const recipients = [
            ...(stu.userId ? [stu.userId] : []),
            ...stu.parentLinks.map((p) => p.parentUserId),
          ];
          for (const recipientId of recipients) {
            await this.notifications.enqueue(
              {
                institutionId,
                recipientId,
                eventType: 'LOW_ATTENDANCE_ALERT',
                title: `Low Attendance Notice: ${stu.firstName} ${stu.lastName}`,
                body: `Current attendance is ${pct}% (below minimum ${thresholdPct}% threshold).`,
                channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH, NotificationChannel.EMAIL],
                idempotencyKey: `low-att:${stu.id}:${recipientId}:${todayKey}`,
              },
              tx,
            );
          }
        }
      }

      return { thresholdPct, flaggedCount: flagged.length, flagged };
    }, institutionId);
  }
}

@ApiTags('Attendance (L1-09 to L1-11)')
@ApiBearerAuth()
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Post('sessions')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_MARK)
  @ApiOperation({ summary: 'L1-11: Mark class attendance and dispatch absentee alerts' })
  markSession(
    @Req() req: { user: { userId: string; role: RoleCode } },
    @Body() dto: MarkAttendanceSessionDto,
  ) {
    return this.attendance.markSession(
      requireInstitutionId(),
      req.user.userId,
      req.user.role,
      dto,
    );
  }

  @Get('reports/daily')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_READ)
  @ApiOperation({ summary: 'L1-09: Get daily attendance summary report' })
  getDailyReport(@Query('date') date?: string) {
    return this.attendance.getDailyReport(requireInstitutionId(), date);
  }

  @Post('low-attendance/notify')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_MARK)
  @ApiOperation({ summary: 'L1-10: Evaluate low attendance threshold and notify students/parents' })
  runLowAttendance(@Body() dto: RunLowAttendanceAlertDto) {
    return this.attendance.runLowAttendanceAlerts(requireInstitutionId(), dto.thresholdPct ?? 75);
  }
}

@Module({
  controllers: [AttendanceController],
  providers: [AttendanceService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
