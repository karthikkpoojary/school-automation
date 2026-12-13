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
import { NotificationChannel, Prisma, RoleCode } from '@prisma/client';
import { IsDateString, IsEmail, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { hashPassword } from '../../common/crypto/crypto.util';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class CreateEnquiryDto {
  @IsString()
  @IsNotEmpty()
  applicantName!: string;

  @IsString()
  @IsNotEmpty()
  parentName!: string;

  @IsString()
  @IsNotEmpty()
  parentPhone!: string;

  @IsOptional()
  @IsEmail()
  parentEmail?: string;

  @IsString()
  @IsNotEmpty()
  targetProgramName!: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsDateString()
  nextFollowupAt?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateEnquiryFollowupDto {
  @IsString()
  @IsNotEmpty()
  stage!: string;

  @IsOptional()
  @IsDateString()
  nextFollowupAt?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateApplicationDto {
  @IsOptional()
  @IsUUID()
  enquiryId?: string;

  @IsString()
  @IsNotEmpty()
  applicantName!: string;

  @IsDateString()
  dob!: string;

  @IsString()
  @IsNotEmpty()
  parentName!: string;

  @IsString()
  @IsNotEmpty()
  parentPhone!: string;

  @IsOptional()
  @IsEmail()
  parentEmail?: string;

  @IsUUID()
  programClassId!: string;
}

export class TransitionApplicationDto {
  @IsString()
  @IsNotEmpty()
  status!: string; // SUBMITTED | DOC_VERIFICATION | INTERVIEW | APPROVED | WAITLISTED | REJECTED
}

export class EnrollApplicationDto {
  @IsUUID()
  sectionBatchId!: string;

  @IsString()
  @IsNotEmpty()
  gender!: string;
}

@Injectable()
export class AdmissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  async createEnquiry(institutionId: string, actorUserId: string, dto: CreateEnquiryDto) {
    return this.prisma.withTenant(async (tx) => {
      const count = await tx.admissionEnquiry.count({ where: { institutionId } });
      const enquiryNo = `ENQ-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

      const enquiry = await tx.admissionEnquiry.create({
        data: {
          institutionId,
          enquiryNo,
          applicantName: dto.applicantName,
          parentName: dto.parentName,
          parentPhone: dto.parentPhone,
          parentEmail: dto.parentEmail?.toLowerCase(),
          targetProgramName: dto.targetProgramName,
          source: dto.source || 'MOBILE',
          assignedCounsellorId: actorUserId,
          nextFollowupAt: dto.nextFollowupAt
            ? new Date(dto.nextFollowupAt)
            : new Date(Date.now() + 2 * 86400 * 1000),
          notes: dto.notes,
        },
      });

      // L1-02: Automatic Admission Acknowledgement notification queued via outbox
      await tx.outboxEvent.create({
        data: {
          institutionId,
          aggregateType: 'AdmissionEnquiry',
          aggregateId: enquiry.id,
          eventType: 'admission.enquiry.acknowledgement',
          payload: {
            enquiryNo,
            parentName: dto.parentName,
            parentPhone: dto.parentPhone,
            parentEmail: dto.parentEmail,
            applicantName: dto.applicantName,
          },
          idempotencyKey: `ack:${enquiry.id}`,
        },
      });

      await this.audit.log(
        {
          action: 'ADMISSION_ENQUIRY_CREATED',
          resourceType: 'AdmissionEnquiry',
          resourceId: enquiry.id,
          institutionId,
          afterState: { enquiryNo, targetProgramName: dto.targetProgramName },
        },
        tx,
      );

      return enquiry;
    }, institutionId);
  }

  async listEnquiries(institutionId: string, stage?: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.admissionEnquiry.findMany({
          where: { institutionId, ...(stage ? { stage } : {}) },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      institutionId,
    );
  }

  async updateFollowup(institutionId: string, id: string, dto: UpdateEnquiryFollowupDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.admissionEnquiry.update({
          where: { id },
          data: {
            stage: dto.stage,
            ...(dto.nextFollowupAt ? { nextFollowupAt: new Date(dto.nextFollowupAt) } : {}),
            ...(dto.notes ? { notes: dto.notes } : {}),
          },
        }),
      institutionId,
    );
  }

  // L1-03: Daily Follow-up Reminders
  async dispatchDueFollowupReminders(institutionId: string) {
    const now = new Date();
    return this.prisma.withTenant(async (tx) => {
      const due = await tx.admissionEnquiry.findMany({
        where: {
          institutionId,
          stage: { in: ['NEW', 'CONTACTED', 'VISIT_SCHEDULED'] },
          nextFollowupAt: { lte: now },
        },
      });

      let reminded = 0;
      for (const enq of due) {
        if (!enq.assignedCounsellorId) continue;
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: enq.assignedCounsellorId,
            eventType: 'ADMISSION_FOLLOWUP_REMINDER',
            title: `Admission follow-up due: ${enq.applicantName}`,
            body: `Enquiry ${enq.enquiryNo} (${enq.targetProgramName}) is ready for follow-up.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `followup:${enq.id}:${now.toISOString().slice(0, 10)}`,
          },
          tx,
        );
        reminded++;
      }
      return { dueCount: due.length, remindersQueued: reminded };
    }, institutionId);
  }

  async createApplication(institutionId: string, dto: CreateApplicationDto) {
    return this.prisma.withTenant(async (tx) => {
      const program = await tx.programClass.findFirst({
        where: { id: dto.programClassId, institutionId },
      });
      if (!program) throw new NotFoundException('Target program/class not found');

      const count = await tx.admissionApplication.count({ where: { institutionId } });
      const applicationNo = `APP-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

      const app = await tx.admissionApplication.create({
        data: {
          institutionId,
          enquiryId: dto.enquiryId,
          applicationNo,
          applicantName: dto.applicantName,
          dob: new Date(dto.dob),
          parentName: dto.parentName,
          parentPhone: dto.parentPhone,
          parentEmail: dto.parentEmail?.toLowerCase(),
          programClassId: dto.programClassId,
          status: 'SUBMITTED',
        },
      });

      if (dto.enquiryId) {
        await tx.admissionEnquiry.updateMany({
          where: { id: dto.enquiryId, institutionId },
          data: { stage: 'CONVERTED' },
        });
      }

      return app;
    }, institutionId);
  }

  async listApplications(institutionId: string, status?: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.admissionApplication.findMany({
          where: { institutionId, ...(status ? { status } : {}) },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      institutionId,
    );
  }

  // L1-04: Application Status Notifications
  async transitionApplication(institutionId: string, id: string, dto: TransitionApplicationDto) {
    return this.prisma.withTenant(async (tx) => {
      const existing = await tx.admissionApplication.findFirst({
        where: { id, institutionId },
      });
      if (!existing) throw new NotFoundException('Application not found');

      const updated = await tx.admissionApplication.update({
        where: { id },
        data: { status: dto.status },
      });

      await tx.outboxEvent.create({
        data: {
          institutionId,
          aggregateType: 'AdmissionApplication',
          aggregateId: id,
          eventType: 'admission.application.status_changed',
          payload: {
            applicationNo: existing.applicationNo,
            applicantName: existing.applicantName,
            previousStatus: existing.status,
            newStatus: dto.status,
            parentPhone: existing.parentPhone,
            parentEmail: existing.parentEmail,
          },
          idempotencyKey: `app-status:${id}:${dto.status}:${Date.now()}`,
        },
      });

      await this.audit.log(
        {
          action: 'ADMISSION_STATUS_UPDATED',
          resourceType: 'AdmissionApplication',
          resourceId: id,
          institutionId,
          beforeState: { status: existing.status },
          afterState: { status: dto.status },
        },
        tx,
      );

      return updated;
    }, institutionId);
  }

  // L1-05 & L1-07: Automatic Student Record Creation + Atomic Unique Student ID Generation
  async enrollApplication(institutionId: string, id: string, dto: EnrollApplicationDto) {
    return this.prisma.withTenant(async (tx) => {
      const app = await tx.admissionApplication.findFirst({ where: { id, institutionId } });
      if (!app) throw new NotFoundException('Application not found');
      if (app.status === 'ENROLLED') {
        throw new BadRequestException('Application is already enrolled');
      }
      if (app.status !== 'APPROVED') {
        throw new BadRequestException('Application must be APPROVED before enrollment');
      }

      const inst = await tx.institution.findUniqueOrThrow({ where: { id: institutionId } });
      const section = await tx.sectionBatch.findFirst({
        where: { id: dto.sectionBatchId, institutionId },
      });
      if (!section) throw new NotFoundException('Target section/batch not found');

      const studentCount = await tx.student.count({ where: { institutionId } });
      const admissionNumber = `${inst.code.toUpperCase()}-${new Date().getFullYear()}-${String(studentCount + 1).padStart(4, '0')}`;

      const nameParts = app.applicantName.trim().split(/\s+/);
      const firstName = nameParts[0];
      const lastName = nameParts.slice(1).join(' ') || '-';

      const student = await tx.student.create({
        data: {
          institutionId,
          admissionNumber,
          firstName,
          lastName,
          dob: app.dob,
          gender: dto.gender,
          currentProgramClassId: app.programClassId,
          currentSectionId: section.id,
        },
      });

      // Link or create Parent User when contact matches
      if (app.parentEmail || app.parentPhone) {
        const parentRole = await tx.role.findFirst({
          where: { institutionId, code: RoleCode.PARENT },
        });
        let parentUser = await tx.user.findFirst({
          where: {
            OR: [
              ...(app.parentEmail ? [{ email: app.parentEmail }] : []),
              ...(app.parentPhone ? [{ phoneE164: app.parentPhone }] : []),
            ],
          },
        });
        if (!parentUser && parentRole) {
          parentUser = await tx.user.create({
            data: {
              email: app.parentEmail || null,
              phoneE164: app.parentPhone || null,
              fullName: app.parentName,
              passwordHash: hashPassword('EduOps@2026!'),
            },
          });
          await tx.userMembership.create({
            data: {
              userId: parentUser.id,
              institutionId,
              roleId: parentRole.id,
              isPrimary: true,
            },
          });
        }
        if (parentUser) {
          await tx.studentParentLink.create({
            data: {
              institutionId,
              studentId: student.id,
              parentUserId: parentUser.id,
              relationship: 'GUARDIAN',
            },
          });
        }
      }

      await tx.admissionApplication.update({
        where: { id },
        data: { status: 'ENROLLED' },
      });

      await this.audit.log(
        {
          action: 'ADMISSION_ENROLLED_TO_STUDENT',
          resourceType: 'Student',
          resourceId: student.id,
          institutionId,
          afterState: { admissionNumber, applicationId: id },
        },
        tx,
      );

      return student;
    }, institutionId);
  }
}

@ApiTags('Admissions (L1-01 to L1-05, L1-07)')
@ApiBearerAuth()
@Controller('admissions')
export class AdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @Post('enquiries')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L1-01 & L1-02: Capture admission enquiry and queue acknowledgement' })
  createEnquiry(@Req() req: { user: { userId: string } }, @Body() dto: CreateEnquiryDto) {
    return this.admissions.createEnquiry(requireInstitutionId(), req.user.userId, dto);
  }

  @Get('enquiries')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_READ)
  @ApiOperation({ summary: 'List institution admission enquiries' })
  listEnquiries(@Query('stage') stage?: string) {
    return this.admissions.listEnquiries(requireInstitutionId(), stage);
  }

  @Patch('enquiries/:id/followup')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'Update enquiry follow-up stage and next reminder date' })
  updateFollowup(@Param('id') id: string, @Body() dto: UpdateEnquiryFollowupDto) {
    return this.admissions.updateFollowup(requireInstitutionId(), id, dto);
  }

  @Post('enquiries/followup-reminders/run')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L1-03: Dispatch due admission follow-up reminders to counsellors' })
  runFollowupReminders() {
    return this.admissions.dispatchDueFollowupReminders(requireInstitutionId());
  }

  @Post('applications')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'Submit admission application' })
  createApplication(@Body() dto: CreateApplicationDto) {
    return this.admissions.createApplication(requireInstitutionId(), dto);
  }

  @Get('applications')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_READ)
  @ApiOperation({ summary: 'List institution admission applications' })
  listApplications(@Query('status') status?: string) {
    return this.admissions.listApplications(requireInstitutionId(), status);
  }

  @Post('applications/:id/transition')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L1-04: Transition application status and notify parents' })
  transitionApplication(@Param('id') id: string, @Body() dto: TransitionApplicationDto) {
    return this.admissions.transitionApplication(requireInstitutionId(), id, dto);
  }

  @Post('applications/:id/enroll')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L1-05 & L1-07: Enroll approved applicant with generated Student ID' })
  enrollApplication(@Param('id') id: string, @Body() dto: EnrollApplicationDto) {
    return this.admissions.enrollApplication(requireInstitutionId(), id, dto);
  }
}

@Module({
  controllers: [AdmissionsController],
  providers: [AdmissionsService],
  exports: [AdmissionsService],
})
export class AdmissionsModule {}
