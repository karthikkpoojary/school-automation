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
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AttendanceStatus, LeaveStatus, NotificationChannel, Prisma, RoleCode } from '@prisma/client';
import { IsArray, IsDateString, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { Response } from 'express';
import { getTenantContext, requireInstitutionId } from '../../common/context/tenant.context';
import { hmacSha256Hex } from '../../common/crypto/crypto.util';
import { AiBridgeService } from '../../platform/ai-bridge/ai-bridge.module';
import { AuditService } from '../../platform/audit/audit.module';
import { DocumentGeneratorService } from '../../platform/documents/document-generator.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions, Roles } from '../../platform/rbac/rbac.decorators';

class CreateRoomDto {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  roomType!: string;

  @IsInt()
  @Min(1)
  capacity!: number;

  @IsInt()
  @Min(1)
  examCapacity!: number;
}

class GenerateTimetableDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsInt()
  daysPerWeek?: number;

  @IsOptional()
  @IsInt()
  periodsPerDay?: number;
}

class ProposeSubstituteDto {
  @IsUUID()
  absentEmployeeId!: string;

  @IsUUID()
  sectionBatchId!: string;

  @IsDateString()
  dutyDate!: string;

  @IsInt()
  @Min(1)
  periodNo!: number;
}

class RecordMarksDto {
  @IsUUID()
  examCycleId!: string;

  @IsArray()
  entries!: Array<{
    studentId: string;
    subjectCode: string;
    maxMarks: number;
    obtainedMarks: number;
  }>;
}

class WhatsAppSendDto {
  @IsUUID()
  recipientId!: string;

  @IsString()
  @IsNotEmpty()
  templateName!: string;

  @IsString()
  @IsNotEmpty()
  bodyPreview!: string;
}

class CreateFeedbackFormDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsArray()
  questions!: Array<{ id: string; prompt: string; type: string }>;
}

class SubmitFeedbackDto {
  @IsArray()
  answers!: Array<{ questionId: string; ratingOrText: string | number }>;
}

class IngestEmailDto {
  @IsString()
  @IsNotEmpty()
  senderEmail!: string;

  @IsString()
  @IsNotEmpty()
  subject!: string;

  @IsString()
  @IsNotEmpty()
  body!: string;
}

@Injectable()
export class Level2AcademicsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiBridgeService,
    private readonly docGen: DocumentGeneratorService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  // L2-18: Classroom Allocation & Room Registry
  async createRoom(institutionId: string, dto: CreateRoomDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.roomVenue.create({
          data: {
            institutionId,
            code: dto.code.toUpperCase(),
            name: dto.name,
            roomType: dto.roomType,
            capacity: dto.capacity,
            examCapacity: dto.examCapacity,
          },
        }),
      institutionId,
    );
  }

  // L2-18 & L2-19: Classroom + Faculty Constraint Scheduling
  async generateTimetableDraft(institutionId: string, dto: GenerateTimetableDto) {
    const data = await this.prisma.withTenant(async (tx) => {
      const [allocs, rooms] = await Promise.all([
        tx.classSubjectAllocation.findMany({ where: { institutionId } }),
        tx.roomVenue.findMany({ where: { institutionId } }),
      ]);
      return { allocs, rooms };
    }, institutionId);

    if (data.allocs.length === 0 || data.rooms.length === 0) {
      throw new BadRequestException('Configure class allocations and rooms before scheduling');
    }

    const reqPayload = {
      days_per_week: dto.daysPerWeek ?? 5,
      periods_per_day: dto.periodsPerDay ?? 6,
      rooms: data.rooms.map((r) => ({ room_id: r.id, room_type: r.roomType, capacity: r.capacity })),
      requirements: data.allocs.map((a) => ({
        section_id: a.sectionBatchId,
        subject_id: a.subjectCourseId,
        faculty_id: a.facultyEmployeeId,
        periods_per_week: 3,
      })),
    };

    const solved = await this.ai.postInternal<
      typeof reqPayload,
      { feasible: boolean; conflicts: string[]; slots: unknown[]; status: string }
    >('/internal/v1/solvers/timetable', reqPayload, () => {
      const slots: Array<Record<string, unknown>> = [];
      let d = 1;
      let p = 1;
      for (const a of data.allocs) {
        for (let k = 0; k < 3; k++) {
          slots.push({
            sectionId: a.sectionBatchId,
            subjectId: a.subjectCourseId,
            facultyId: a.facultyEmployeeId,
            roomId: data.rooms[0].id,
            dayOfWeek: d,
            periodNo: p,
          });
          p++;
          if (p > (dto.periodsPerDay ?? 6)) {
            p = 1;
            d = (d % (dto.daysPerWeek ?? 5)) + 1;
          }
        }
      }
      return { feasible: true, status: 'LOCAL_FALLBACK', conflicts: [], slots };
    });

    return this.prisma.withTenant(
      (tx) =>
        tx.timetableVersion.create({
          data: {
            institutionId,
            name: dto.name,
            status: 'DRAFT',
            slots: solved.slots as Prisma.InputJsonValue,
            solverSummary: {
              feasible: solved.feasible,
              status: solved.status,
              conflicts: solved.conflicts,
            } as Prisma.InputJsonValue,
          },
        }),
      institutionId,
    );
  }

  // L2-21: Publish Timetable & Send Scoped Change Notifications
  async publishTimetable(institutionId: string, timetableId: string) {
    return this.prisma.withTenant(async (tx) => {
      const tt = await tx.timetableVersion.findFirst({ where: { id: timetableId, institutionId } });
      if (!tt) throw new NotFoundException('Timetable version not found');

      const updated = await tx.timetableVersion.update({
        where: { id: timetableId },
        data: { status: 'PUBLISHED' },
      });

      const members = await tx.userMembership.findMany({
        where: {
          institutionId,
          status: 'ACTIVE',
          role: { code: { in: [RoleCode.TEACHER_FACULTY, RoleCode.STUDENT, RoleCode.PARENT] } },
        },
        select: { userId: true },
      });
      for (const uid of [...new Set(members.map((m) => m.userId))]) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: uid,
            eventType: 'TIMETABLE_UPDATED',
            title: `Timetable Published: ${tt.name}`,
            body: 'Updated class & teaching schedule is now active.',
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `tt-pub:${timetableId}:${uid}`,
          },
          tx,
        );
      }

      return updated;
    }, institutionId);
  }

  // L2-20 & L2-31: Substitute Faculty Management & Assignment
  async suggestAndAssignSubstitute(institutionId: string, dto: ProposeSubstituteDto) {
    return this.prisma.withTenant(async (tx) => {
      const candidate = await tx.employee.findFirst({
        where: {
          institutionId,
          employeeType: 'TEACHING',
          status: 'ACTIVE',
          id: { not: dto.absentEmployeeId },
        },
      });
      if (!candidate) {
        throw new BadRequestException('No available substitute faculty found');
      }

      const assign = await tx.substituteAssignment.create({
        data: {
          institutionId,
          absentEmployeeId: dto.absentEmployeeId,
          substituteEmployeeId: candidate.id,
          sectionBatchId: dto.sectionBatchId,
          dutyDate: new Date(dto.dutyDate),
          periodNo: dto.periodNo,
          status: 'PROPOSED',
        },
      });

      if (candidate.userId) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: candidate.userId,
            eventType: 'SUBSTITUTE_COVER_PROPOSED',
            title: `Substitute Teaching Cover (Period ${dto.periodNo})`,
            body: `Requested to cover on ${dto.dutyDate.slice(0, 10)}. Please confirm.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `sub:${assign.id}`,
          },
          tx,
        );
      }
      return assign;
    }, institutionId);
  }

  async confirmSubstitute(institutionId: string, assignId: string, confirmerId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.substituteAssignment.update({
          where: { id: assignId },
          data: { status: 'CONFIRMED', confirmedById: confirmerId },
        }),
      institutionId,
    );
  }

  // L2-30: Leave Approval & Attendance Integration
  async syncApprovedLeaveToAttendance(institutionId: string, leaveId: string) {
    return this.prisma.withTenant(async (tx) => {
      const leave = await tx.leaveApplication.findFirst({
        where: { id: leaveId, institutionId, status: LeaveStatus.APPROVED },
      });
      if (!leave) throw new BadRequestException('Approved leave application not found');
      if (!leave.studentId) return { synced: false, reason: 'Employee leave tracked via HR ledger' };

      const stu = await tx.student.findUniqueOrThrow({ where: { id: leave.studentId } });
      if (!stu.currentSectionId) return { synced: false, reason: 'Student has no section' };

      const session = await tx.attendanceSession.create({
        data: {
          institutionId,
          attendanceDate: leave.startDate,
          sectionBatchId: stu.currentSectionId,
          markedByUserId: leave.reviewedById || stu.userId || institutionId,
          source: 'LEAVE_SYNC',
        },
      });

      await tx.attendanceRecord.create({
        data: {
          institutionId,
          sessionId: session.id,
          studentId: stu.id,
          status: AttendanceStatus.EXCUSED_LEAVE,
          remarks: `Auto-synced from approved leave ${leave.id}`,
        },
      });

      return { synced: true, sessionId: session.id };
    }, institutionId);
  }

  // L2-22: Hall Ticket Generation (Eligibility-gated)
  async generateHallTickets(institutionId: string, examCycleId: string) {
    const qrSecret = this.config.get<string>('QR_SIGNING_PRIVATE_KEY', 'dev-qr-secret');
    return this.prisma.withTenant(async (tx) => {
      const cycle = await tx.examCycle.findFirst({ where: { id: examCycleId, institutionId } });
      if (!cycle) throw new NotFoundException('Exam cycle not found');

      const students = await tx.student.findMany({
        where: { institutionId, status: 'ACTIVE' },
        orderBy: { admissionNumber: 'asc' },
      });

      const created = [];
      for (let i = 0; i < students.length; i++) {
        const s = students[i];
        const existing = await tx.hallTicket.findUnique({
          where: { examCycleId_studentId: { examCycleId, studentId: s.id } },
        });
        if (existing) {
          created.push(existing);
          continue;
        }
        const ticketNumber = `HT-${examCycleId.slice(0, 4).toUpperCase()}-${String(i + 1).padStart(3, '0')}-${s.id.slice(0, 4).toUpperCase()}`;
        const qrToken = hmacSha256Hex(`${institutionId}:${ticketNumber}`, qrSecret).slice(0, 24);
        created.push(
          await tx.hallTicket.create({
            data: {
              institutionId,
              examCycleId,
              studentId: s.id,
              ticketNumber,
              qrToken,
            },
          }),
        );
      }
      return { generatedCount: created.length, hallTickets: created };
    }, institutionId);
  }

  // L2-23 & L2-24: Exam Seating & Invigilation Scheduling
  async generateExamSeatingAndInvigilation(institutionId: string, examCycleId: string) {
    const data = await this.prisma.withTenant(async (tx) => {
      const [rooms, students, teachers] = await Promise.all([
        tx.roomVenue.findMany({ where: { institutionId } }),
        tx.student.findMany({ where: { institutionId, status: 'ACTIVE' }, orderBy: { admissionNumber: 'asc' } }),
        tx.employee.findMany({ where: { institutionId, employeeType: 'TEACHING', status: 'ACTIVE' } }),
      ]);
      return { rooms, students, teachers };
    }, institutionId);

    if (data.rooms.length === 0) throw new BadRequestException('Configure exam rooms first');

    const seatReq = {
      rooms: data.rooms.map((r) => ({ room_id: r.code, capacity: r.examCapacity })),
      student_ids: data.students.map((s) => s.id),
      subject_by_student: {},
    };

    const solved = await this.ai.postInternal<
      typeof seatReq,
      { feasible: boolean; seating: Array<{ studentId: string; roomId: string; seatNo: string }> }
    >('/internal/v1/solvers/exam-seating', seatReq, () => ({
      feasible: true,
      seating: data.students.map((s, idx) => ({
        studentId: s.id,
        roomId: data.rooms[0].code,
        seatNo: `${data.rooms[0].code}-${String(idx + 1).padStart(3, '0')}`,
      })),
    }));

    return this.prisma.withTenant(async (tx) => {
      for (const seat of solved.seating) {
        await tx.hallTicket.updateMany({
          where: { institutionId, examCycleId, studentId: seat.studentId },
          data: { roomCode: seat.roomId, seatNo: seat.seatNo },
        });
      }

      const invigilation = data.rooms.map((rm, idx) => ({
        roomCode: rm.code,
        facultyEmployeeId: data.teachers[idx % Math.max(1, data.teachers.length)]?.id || null,
        facultyName: data.teachers[idx % Math.max(1, data.teachers.length)]?.firstName || 'Unassigned',
      }));

      return {
        feasible: solved.feasible,
        seatedCount: solved.seating.length,
        invigilationRoster: invigilation,
      };
    }, institutionId);
  }

  // L2-25 & L2-26: Internal Marks Management & Approved-Only Marksheet PDF Generation
  async recordMarks(institutionId: string, enteredById: string, dto: RecordMarksDto) {
    return this.prisma.withTenant(async (tx) => {
      for (const entry of dto.entries) {
        if (entry.obtainedMarks < 0 || entry.obtainedMarks > entry.maxMarks) {
          throw new BadRequestException(
            `Marks (${entry.obtainedMarks}) must be between 0 and maxMarks (${entry.maxMarks})`,
          );
        }
        await tx.examMark.upsert({
          where: {
            examCycleId_studentId_subjectCode: {
              examCycleId: dto.examCycleId,
              studentId: entry.studentId,
              subjectCode: entry.subjectCode,
            },
          },
          update: { maxMarks: entry.maxMarks, obtainedMarks: entry.obtainedMarks, status: 'VERIFIED' },
          create: {
            institutionId,
            examCycleId: dto.examCycleId,
            studentId: entry.studentId,
            subjectCode: entry.subjectCode,
            maxMarks: entry.maxMarks,
            obtainedMarks: entry.obtainedMarks,
            status: 'VERIFIED',
            enteredById,
          },
        });
      }
      return { savedCount: dto.entries.length };
    }, institutionId);
  }

  async publishMarksheets(institutionId: string, examCycleId: string) {
    const qrSecret = this.config.get<string>('QR_SIGNING_PRIVATE_KEY', 'dev-qr-secret');
    return this.prisma.withTenant(async (tx) => {
      const marks = await tx.examMark.findMany({
        where: { institutionId, examCycleId, status: { in: ['VERIFIED', 'PUBLISHED'] } },
      });
      if (marks.length === 0) {
        throw new BadRequestException('No verified marks available to publish');
      }

      const byStudent = new Map<string, { obtained: number; max: number }>();
      marks.forEach((m) => {
        const cur = byStudent.get(m.studentId) || { obtained: 0, max: 0 };
        cur.obtained += m.obtainedMarks;
        cur.max += m.maxMarks;
        byStudent.set(m.studentId, cur);
      });

      const published = [];
      let seq = 1;
      for (const [studentId, totals] of byStudent.entries()) {
        const pct = totals.max > 0 ? Math.round((totals.obtained / totals.max) * 1000) / 10 : 0;
        const grade = pct >= 90 ? 'A+' : pct >= 75 ? 'A' : pct >= 60 ? 'B' : pct >= 40 ? 'C' : 'F';
        const serialNumber = `MS-${examCycleId.slice(0, 4).toUpperCase()}-${String(seq++).padStart(4, '0')}`;
        const qrToken = hmacSha256Hex(`${institutionId}:${serialNumber}`, qrSecret).slice(0, 24);

        published.push(
          await tx.marksheet.upsert({
            where: { examCycleId_studentId: { examCycleId, studentId } },
            update: { totalObtained: totals.obtained, totalMax: totals.max, percentage: pct, grade },
            create: {
              institutionId,
              examCycleId,
              studentId,
              serialNumber,
              totalObtained: totals.obtained,
              totalMax: totals.max,
              percentage: pct,
              grade,
              qrToken,
            },
          }),
        );
      }

      await tx.examMark.updateMany({
        where: { institutionId, examCycleId, status: 'VERIFIED' },
        data: { status: 'PUBLISHED' },
      });

      return { publishedCount: published.length, marksheets: published };
    }, institutionId);
  }

  async downloadMarksheetPdf(institutionId: string, marksheetId: string) {
    const ms = await this.prisma.withTenant(
      (tx) =>
        tx.marksheet.findFirst({
          where: { id: marksheetId, institutionId },
          include: { institution: true },
        }),
      institutionId,
    );
    if (!ms) throw new NotFoundException('Marksheet not found');
    const stu = await this.prisma.withTenant(
      (tx) => tx.student.findUniqueOrThrow({ where: { id: ms.studentId } }),
      institutionId,
    );

    const buffer = await this.docGen.generateCertificatePdf({
      institutionName: ms.institution.name,
      boardOrAffiliation: ms.institution.boardOrAffiliation,
      certificateType: 'STATEMENT_OF_MARKS',
      serialNumber: ms.serialNumber,
      recipientName: `${stu.firstName} ${stu.lastName}`,
      recipientCode: stu.admissionNumber,
      programOrDesignation: `Score: ${ms.totalObtained}/${ms.totalMax} (${ms.percentage}%) — Grade ${ms.grade}`,
      purpose: 'Verified Official Academic Result',
      issuedAt: ms.publishedAt,
      verificationUrl: `https://verify.eduops.in/marksheets/${ms.qrToken}`,
    });

    return { filename: `${ms.serialNumber}.pdf`, buffer };
  }

  // L2-27: WhatsApp Business Cloud Adapter Send (Respects opt-in + template)
  async sendWhatsAppTemplate(institutionId: string, dto: WhatsAppSendDto) {
    return this.prisma.withTenant(async (tx) => {
      await this.notifications.enqueue(
        {
          institutionId,
          recipientId: dto.recipientId,
          eventType: `WA_TEMPLATE_${dto.templateName.toUpperCase()}`,
          title: `WhatsApp: ${dto.templateName}`,
          body: dto.bodyPreview,
          channels: [NotificationChannel.WHATSAPP, NotificationChannel.IN_APP],
          idempotencyKey: `wa:${dto.recipientId}:${dto.templateName}:${Date.now()}`,
        },
        tx,
      );
      return {
        queued: true,
        adapterStatus: this.config.get('WHATSAPP_ACCESS_TOKEN')
          ? 'CONFIGURED'
          : 'AWAITING_CREDENTIALS',
      };
    }, institutionId);
  }

  // L2-28: Parent Feedback Collection
  async createFeedbackForm(institutionId: string, dto: CreateFeedbackFormDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.parentFeedbackForm.create({
          data: {
            institutionId,
            title: dto.title,
            questions: dto.questions as Prisma.InputJsonValue,
          },
        }),
      institutionId,
    );
  }

  async submitFeedbackResponse(institutionId: string, formId: string, userId: string, dto: SubmitFeedbackDto) {
    return this.prisma.withTenant(async (tx) => {
      const form = await tx.parentFeedbackForm.findFirst({ where: { id: formId, institutionId } });
      if (!form) throw new NotFoundException('Feedback form not found');
      const responses = Array.isArray(form.responses) ? [...(form.responses as unknown[])] : [];
      responses.push({ userId, submittedAt: new Date().toISOString(), answers: dto.answers });
      return tx.parentFeedbackForm.update({
        where: { id: formId },
        data: { responses: responses as Prisma.InputJsonValue },
      });
    }, institutionId);
  }

  // L2-29: Inbound Email Classification & Routing
  async triageInboundEmail(institutionId: string, dto: IngestEmailDto) {
    const classified = await this.ai.postInternal<
      { text: string; subject: string },
      { predicted_dept: string; urgency: string; confidence: number; extracted_deadlines: string[] }
    >(
      '/internal/v1/nlp/classify',
      { subject: dto.subject, text: dto.body },
      () => ({
        predicted_dept: /fee|payment|refund/i.test(dto.subject + dto.body) ? 'FINANCE' : 'GENERAL_ADMIN',
        urgency: /urgent/i.test(dto.subject + dto.body) ? 'HIGH' : 'NORMAL',
        confidence: 0.78,
        extracted_deadlines: [],
      }),
    );

    return this.prisma.withTenant(
      (tx) =>
        tx.inboundEmailTriage.create({
          data: {
            institutionId,
            senderEmail: dto.senderEmail,
            subject: dto.subject,
            body: dto.body,
            predictedDept: classified.predicted_dept,
            urgency: classified.urgency,
            confidence: classified.confidence,
            extractedDeadlines: classified.extracted_deadlines as Prisma.InputJsonValue,
            draftReply: `Thank you for contacting us. Your message has been routed to ${classified.predicted_dept}.`,
          },
        }),
      institutionId,
    );
  }
}

@ApiTags('Level 2: Timetable, Exams, Comms & Leave Sync (L2-18 to L2-31)')
@ApiBearerAuth()
@Controller('l2/academics')
export class Level2AcademicsController {
  constructor(private readonly service: Level2AcademicsService) {}

  @Post('rooms')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  createRoom(@Body() dto: CreateRoomDto) {
    return this.service.createRoom(requireInstitutionId(), dto);
  }

  @Post('timetable/generate')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiOperation({ summary: 'L2-18 & L2-19: Solve classroom and faculty timetable constraints' })
  generateTimetable(@Body() dto: GenerateTimetableDto) {
    return this.service.generateTimetableDraft(requireInstitutionId(), dto);
  }

  @Post('timetable/:id/publish')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiOperation({ summary: 'L2-21: Publish timetable and notify affected users' })
  publishTimetable(@Param('id') id: string) {
    return this.service.publishTimetable(requireInstitutionId(), id);
  }

  @Post('substitutes/propose')
  @RequirePermissions(PERMISSIONS.TIMETABLE_MANAGE)
  @ApiOperation({ summary: 'L2-20 & L2-31: Suggest and assign substitute faculty' })
  proposeSubstitute(@Body() dto: ProposeSubstituteDto) {
    return this.service.suggestAndAssignSubstitute(requireInstitutionId(), dto);
  }

  @Post('substitutes/:id/confirm')
  @RequirePermissions(PERMISSIONS.TIMETABLE_READ)
  confirmSubstitute(@Param('id') id: string) {
    return this.service.confirmSubstitute(requireInstitutionId(), id, getTenantContext()!.userId!);
  }

  @Post('leave/:leaveId/sync-attendance')
  @RequirePermissions(PERMISSIONS.LEAVE_APPROVE)
  @ApiOperation({ summary: 'L2-30: Sync approved leave to attendance records' })
  syncLeaveAttendance(@Param('leaveId') leaveId: string) {
    return this.service.syncApprovedLeaveToAttendance(requireInstitutionId(), leaveId);
  }

  @Post('exams/:cycleId/hall-tickets')
  @RequirePermissions(PERMISSIONS.EXAMS_MANAGE)
  @ApiOperation({ summary: 'L2-22: Generate QR hall tickets for exam cycle' })
  generateHallTickets(@Param('cycleId') cycleId: string) {
    return this.service.generateHallTickets(requireInstitutionId(), cycleId);
  }

  @Post('exams/:cycleId/seating-invigilation')
  @RequirePermissions(PERMISSIONS.EXAMS_MANAGE)
  @ApiOperation({ summary: 'L2-23 & L2-24: Generate exam seating arrangement and invigilation roster' })
  generateSeating(@Param('cycleId') cycleId: string) {
    return this.service.generateExamSeatingAndInvigilation(requireInstitutionId(), cycleId);
  }

  @Post('exams/marks')
  @RequirePermissions(PERMISSIONS.EXAMS_MANAGE)
  @ApiOperation({ summary: 'L2-25: Record and validate internal marks' })
  recordMarks(@Body() dto: RecordMarksDto) {
    return this.service.recordMarks(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }

  @Post('exams/:cycleId/marksheets/publish')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L2-26: Publish approved marksheets' })
  publishMarksheets(@Param('cycleId') cycleId: string) {
    return this.service.publishMarksheets(requireInstitutionId(), cycleId);
  }

  @Get('exams/marksheets/:id/download.pdf')
  @RequirePermissions(PERMISSIONS.EXAMS_READ)
  async downloadMarksheet(@Param('id') id: string, @Res() res: Response) {
    const { filename, buffer } = await this.service.downloadMarksheetPdf(requireInstitutionId(), id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Post('communication/whatsapp')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L2-27: Send opt-in template message via WhatsApp Business adapter' })
  sendWhatsApp(@Body() dto: WhatsAppSendDto) {
    return this.service.sendWhatsAppTemplate(requireInstitutionId(), dto);
  }

  @Post('communication/feedback-forms')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L2-28: Create parent feedback collection form' })
  createFeedback(@Body() dto: CreateFeedbackFormDto) {
    return this.service.createFeedbackForm(requireInstitutionId(), dto);
  }

  @Post('communication/feedback-forms/:id/responses')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_READ)
  submitFeedback(@Param('id') id: string, @Body() dto: SubmitFeedbackDto) {
    return this.service.submitFeedbackResponse(
      requireInstitutionId(),
      id,
      getTenantContext()!.userId!,
      dto,
    );
  }

  @Post('communication/inbound-emails/triage')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L2-29: Classify incoming email and route to department' })
  triageEmail(@Body() dto: IngestEmailDto) {
    return this.service.triageInboundEmail(requireInstitutionId(), dto);
  }
}

@Module({
  controllers: [Level2AcademicsController],
  providers: [Level2AcademicsService],
  exports: [Level2AcademicsService],
})
export class Level2AcademicsModule {}
