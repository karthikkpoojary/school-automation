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
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma, RoleCode } from '@prisma/client';
import { IsDateString, IsEnum, IsNotEmpty, IsObject, IsOptional, IsString, IsUUID } from 'class-validator';
import { Response } from 'express';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { DocumentGeneratorService } from '../../platform/documents/document-generator.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AbacPolicyService } from '../../platform/rbac/abac.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class CreateStudentDto {
  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @IsDateString()
  dob!: string;

  @IsString()
  @IsNotEmpty()
  gender!: string;

  @IsUUID()
  programClassId!: string;

  @IsUUID()
  sectionBatchId!: string;

  @IsOptional()
  @IsString()
  rollNumber?: string;
}

export class SubmitStudentUpdateDto {
  @IsObject()
  proposedChanges!: Record<string, unknown>;

  @IsString()
  @IsNotEmpty()
  reason!: string;
}

export class DecideUpdateRequestDto {
  @IsEnum(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';
}

@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abac: AbacPolicyService,
    private readonly audit: AuditService,
    private readonly docGen: DocumentGeneratorService,
    private readonly notifications: NotificationService,
  ) {}

  async listStudents(
    institutionId: string,
    userId: string,
    role: RoleCode,
    filters: { sectionId?: string; programClassId?: string; q?: string },
  ) {
    const scope = await this.abac.getAuthorisedStudentScope(userId, role, institutionId);

    return this.prisma.withTenant(
      (tx) =>
        tx.student.findMany({
          where: {
            institutionId,
            ...(scope !== null ? { id: { in: scope } } : {}),
            ...(filters.sectionId ? { currentSectionId: filters.sectionId } : {}),
            ...(filters.programClassId ? { currentProgramClassId: filters.programClassId } : {}),
            ...(filters.q
              ? {
                  OR: [
                    { firstName: { contains: filters.q, mode: 'insensitive' } },
                    { lastName: { contains: filters.q, mode: 'insensitive' } },
                    { admissionNumber: { contains: filters.q, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          include: {
            currentProgramClass: { select: { id: true, name: true } },
            currentSection: { select: { id: true, name: true } },
          },
          orderBy: { admissionNumber: 'asc' },
          take: 200,
        }),
      institutionId,
    );
  }

  async getStudent(institutionId: string, studentId: string) {
    await this.abac.assertCanAccessStudent(studentId);
    return this.prisma.withTenant(
      (tx) =>
        tx.student.findFirstOrThrow({
          where: { id: studentId, institutionId },
          include: {
            currentProgramClass: true,
            currentSection: true,
            parentLinks: {
              include: {
                parentUser: { select: { id: true, fullName: true, email: true, phoneE164: true } },
              },
            },
          },
        }),
      institutionId,
    );
  }

  // L1-05 & L1-07: Direct student creation with generated unique Student ID
  async createStudent(institutionId: string, dto: CreateStudentDto) {
    return this.prisma.withTenant(async (tx) => {
      const inst = await tx.institution.findUniqueOrThrow({ where: { id: institutionId } });
      const count = await tx.student.count({ where: { institutionId } });
      const admissionNumber = `${inst.code.toUpperCase()}-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

      const student = await tx.student.create({
        data: {
          institutionId,
          admissionNumber,
          firstName: dto.firstName,
          lastName: dto.lastName,
          dob: new Date(dto.dob),
          gender: dto.gender,
          currentProgramClassId: dto.programClassId,
          currentSectionId: dto.sectionBatchId,
          rollNumber: dto.rollNumber,
        },
      });

      await this.audit.log(
        {
          action: 'STUDENT_CREATED',
          resourceType: 'Student',
          resourceId: student.id,
          institutionId,
          afterState: { admissionNumber },
        },
        tx,
      );

      return student;
    }, institutionId);
  }

  // L1-06: Student Information Updates (request + approval)
  async submitUpdateRequest(
    institutionId: string,
    studentId: string,
    requestedById: string,
    dto: SubmitStudentUpdateDto,
  ) {
    await this.abac.assertCanAccessStudent(studentId);
    return this.prisma.withTenant(
      (tx) =>
        tx.studentUpdateRequest.create({
          data: {
            institutionId,
            studentId,
            requestedById,
            proposedChanges: dto.proposedChanges as Prisma.InputJsonValue,
            reason: dto.reason,
          },
        }),
      institutionId,
    );
  }

  async decideUpdateRequest(
    institutionId: string,
    requestId: string,
    reviewerUserId: string,
    dto: DecideUpdateRequestDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.studentUpdateRequest.findFirst({
        where: { id: requestId, institutionId },
      });
      if (!req) throw new NotFoundException('Update request not found');
      if (req.status !== 'PENDING') throw new BadRequestException('Request already processed');

      if (dto.decision === 'APPROVED') {
        const changes = (req.proposedChanges || {}) as Record<string, string>;
        const allowedUpdate: Prisma.StudentUpdateInput = {};
        if (typeof changes.firstName === 'string') allowedUpdate.firstName = changes.firstName;
        if (typeof changes.lastName === 'string') allowedUpdate.lastName = changes.lastName;
        if (typeof changes.rollNumber === 'string') allowedUpdate.rollNumber = changes.rollNumber;

        if (Object.keys(allowedUpdate).length > 0) {
          await tx.student.update({ where: { id: req.studentId }, data: allowedUpdate });
        }
      }

      const updated = await tx.studentUpdateRequest.update({
        where: { id: requestId },
        data: { status: dto.decision, reviewedById: reviewerUserId, reviewedAt: new Date() },
      });

      await this.notifications.enqueue(
        {
          institutionId,
          recipientId: req.requestedById,
          eventType: 'STUDENT_UPDATE_DECISION',
          title: `Student profile update ${dto.decision.toLowerCase()}`,
          body: `Your update request (${req.reason}) was ${dto.decision.toLowerCase()}.`,
          idempotencyKey: `stu-upd:${requestId}`,
        },
        tx,
      );

      await this.audit.log(
        {
          action: `STUDENT_UPDATE_${dto.decision}`,
          resourceType: 'StudentUpdateRequest',
          resourceId: requestId,
          institutionId,
          afterState: { decision: dto.decision },
        },
        tx,
      );

      return updated;
    }, institutionId);
  }

  // L1-08: Excel Roster Export
  async exportRosterExcel(institutionId: string, userId: string, role: RoleCode) {
    const inst = await this.prisma.institution.findUniqueOrThrow({ where: { id: institutionId } });
    const students = await this.listStudents(institutionId, userId, role, {});
    return this.docGen.generateStudentRosterExcel(
      inst.name,
      students.map((s) => ({
        admissionNumber: s.admissionNumber,
        firstName: s.firstName,
        lastName: s.lastName,
        className: s.currentProgramClass?.name || '-',
        sectionName: s.currentSection?.name || '-',
        status: s.status,
      })),
    );
  }
}

@ApiTags('Students (L1-05 to L1-08)')
@ApiBearerAuth()
@Controller('students')
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STUDENTS_READ)
  @ApiOperation({ summary: 'L1-08: List ABAC-scoped students by class/section/search' })
  list(
    @Req() req: { user: { userId: string; role: RoleCode } },
    @Query('sectionId') sectionId?: string,
    @Query('programClassId') programClassId?: string,
    @Query('q') q?: string,
  ) {
    return this.students.listStudents(requireInstitutionId(), req.user.userId, req.user.role, {
      sectionId,
      programClassId,
      q,
    });
  }

  @Get('export/xlsx')
  @RequirePermissions(PERMISSIONS.STUDENTS_READ)
  @ApiOperation({ summary: 'L1-08: Download student roster Excel workbook' })
  async exportExcel(
    @Req() req: { user: { userId: string; role: RoleCode } },
    @Res() res: Response,
  ) {
    const buf = await this.students.exportRosterExcel(
      requireInstitutionId(),
      req.user.userId,
      req.user.role,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="student-roster.xlsx"');
    res.send(buf);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STUDENTS_MANAGE)
  @ApiOperation({ summary: 'L1-05 & L1-07: Create student record with auto-generated ID' })
  create(@Body() dto: CreateStudentDto) {
    return this.students.createStudent(requireInstitutionId(), dto);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.STUDENTS_READ)
  @ApiOperation({ summary: 'Get student profile (ABAC verified)' })
  getOne(@Param('id') id: string) {
    return this.students.getStudent(requireInstitutionId(), id);
  }

  @Post(':id/update-requests')
  @RequirePermissions(PERMISSIONS.STUDENTS_READ)
  @ApiOperation({ summary: 'L1-06: Submit student info update request' })
  submitUpdate(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: SubmitStudentUpdateDto,
  ) {
    return this.students.submitUpdateRequest(requireInstitutionId(), id, req.user.userId, dto);
  }

  @Post('update-requests/:requestId/decision')
  @RequirePermissions(PERMISSIONS.STUDENTS_MANAGE)
  @ApiOperation({ summary: 'L1-06: Approve or reject student update request' })
  decideUpdate(
    @Param('requestId') requestId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: DecideUpdateRequestDto,
  ) {
    return this.students.decideUpdateRequest(requireInstitutionId(), requestId, req.user.userId, dto);
  }
}

@Module({
  controllers: [StudentsController],
  providers: [StudentsService],
  exports: [StudentsService],
})
export class StudentsModule {}
