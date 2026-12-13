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
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, Prisma, RoleCode, StudentStatus } from '@prisma/client';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, IsUUID } from 'class-validator';
import { Response } from 'express';
import { getTenantContext, requireInstitutionId } from '../../common/context/tenant.context';
import { AiBridgeService } from '../../platform/ai-bridge/ai-bridge.module';
import { AuditService } from '../../platform/audit/audit.module';
import { DocumentGeneratorService } from '../../platform/documents/document-generator.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions, Roles } from '../../platform/rbac/rbac.decorators';

class VerifyAdmissionDocDto {
  @IsString()
  documentType!: string;

  @IsString()
  s3Key!: string;

  @IsString()
  rawText!: string;
}

class HumanReviewDocDto {
  @IsEnum(['VERIFIED', 'REJECTED'])
  reviewStatus!: 'VERIFIED' | 'REJECTED';

  @IsOptional()
  @IsString()
  reviewNotes?: string;
}

class CheckEligibilityDto {
  @IsNumber()
  minAgeYears!: number;

  @IsNumber()
  applicantPercentage!: number;

  @IsNumber()
  minPercentage!: number;
}

class RequestLifecycleDto {
  @IsUUID()
  studentId!: string;

  @IsEnum(['TRANSFER', 'WITHDRAWAL'])
  requestType!: 'TRANSFER' | 'WITHDRAWAL';

  @IsString()
  reason!: string;

  @IsOptional()
  @IsString()
  destination?: string;
}

class LifecycleClearanceDto {
  @IsEnum(['library', 'finance', 'hostel', 'transport'])
  department!: 'library' | 'finance' | 'hostel' | 'transport';

  @IsBoolean()
  cleared!: boolean;
}

@Injectable()
export class Level2LifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiBridgeService,
    private readonly docGen: DocumentGeneratorService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L2-01: Automated Document Verification (OCR + Confidence + Human Queue)
  async verifyAdmissionDocument(institutionId: string, applicationId: string, dto: VerifyAdmissionDocDto) {
    const extracted = await this.ai.postInternal<
      { document_type: string; raw_text: string; expected_fields: string[] },
      {
        extracted_fields: Record<string, unknown>;
        min_confidence: number;
        missing_fields: string[];
        needs_human_review: boolean;
      }
    >(
      '/internal/v1/documents/extract',
      {
        document_type: dto.documentType,
        raw_text: dto.rawText,
        expected_fields: ['applicantName', 'dob'],
      },
      () => {
        const hasName = /name\s*[:\-]/i.test(dto.rawText);
        const hasDob = /(dob|date of birth)\s*[:\-]/i.test(dto.rawText);
        const missing: string[] = [];
        if (!hasName) missing.push('applicantName');
        if (!hasDob) missing.push('dob');
        return {
          extracted_fields: { rawPreview: dto.rawText.slice(0, 120), hasName, hasDob },
          min_confidence: missing.length === 0 ? 0.9 : 0.45,
          missing_fields: missing,
          needs_human_review: missing.length > 0,
        };
      },
    );

    return this.prisma.withTenant(async (tx) => {
      const app = await tx.admissionApplication.findFirst({ where: { id: applicationId, institutionId } });
      if (!app) throw new NotFoundException('Admission application not found');

      return tx.admissionDocumentVerification.create({
        data: {
          institutionId,
          applicationId,
          documentType: dto.documentType,
          s3Key: dto.s3Key,
          extractedFields: extracted.extracted_fields as Prisma.InputJsonValue,
          minConfidence: extracted.min_confidence,
          missingFields: extracted.missing_fields,
          reviewStatus: extracted.needs_human_review ? 'NEEDS_HUMAN_REVIEW' : 'AUTO_MATCHED',
        },
      });
    }, institutionId);
  }

  async reviewAdmissionDocument(
    institutionId: string,
    verificationId: string,
    reviewerId: string,
    dto: HumanReviewDocDto,
  ) {
    return this.prisma.withTenant(
      (tx) =>
        tx.admissionDocumentVerification.update({
          where: { id: verificationId },
          data: {
            reviewStatus: dto.reviewStatus,
            reviewedById: reviewerId,
            reviewNotes: dto.reviewNotes,
          },
        }),
      institutionId,
    );
  }

  // L2-02: Deterministic Admission Eligibility Verification
  async evaluateEligibility(institutionId: string, applicationId: string, dto: CheckEligibilityDto) {
    return this.prisma.withTenant(async (tx) => {
      const app = await tx.admissionApplication.findFirst({ where: { id: applicationId, institutionId } });
      if (!app) throw new NotFoundException('Admission application not found');

      const ageYears = (Date.now() - app.dob.getTime()) / (365.25 * 86400 * 1000);
      const reasons: string[] = [];
      if (ageYears < dto.minAgeYears) reasons.push(`Age ${ageYears.toFixed(1)} below minimum ${dto.minAgeYears}`);
      if (dto.applicantPercentage < dto.minPercentage) {
        reasons.push(`Percentage ${dto.applicantPercentage}% below minimum ${dto.minPercentage}%`);
      }

      const eligible = reasons.length === 0;
      const updated = await tx.admissionApplication.update({
        where: { id: applicationId },
        data: {
          eligibilityStatus: eligible ? 'ELIGIBLE' : 'INELIGIBLE_REVIEW',
          applicantData: {
            ...((app.applicantData as Record<string, unknown>) || {}),
            eligibilityReasons: reasons,
            evaluatedPercentage: dto.applicantPercentage,
          } as Prisma.InputJsonValue,
        },
      });

      return { applicationId, eligible, reasons, status: updated.eligibilityStatus };
    }, institutionId);
  }

  // L2-04: Multi-stage Admission Workflow Initiation (Temporal/DB coordinator)
  async initiateAdmissionWorkflow(institutionId: string, applicationId: string, initiatorId: string) {
    return this.prisma.withTenant(async (tx) => {
      let def = await tx.workflowDefinition.findFirst({
        where: { institutionId, workflowKey: 'ADMISSION', isActive: true },
      });
      if (!def) {
        def = await tx.workflowDefinition.create({
          data: {
            institutionId,
            workflowKey: 'ADMISSION',
            stages: [
              { stageNo: 1, name: 'Document & Eligibility Check', approverRole: RoleCode.PRINCIPAL_ADMIN, slaHours: 48 },
              { stageNo: 2, name: 'Final Principal Admission Sign-off', approverRole: RoleCode.PRINCIPAL_ADMIN, slaHours: 24 },
            ],
          },
        });
      }

      const inst = await tx.workflowInstance.create({
        data: {
          institutionId,
          definitionId: def.id,
          entityType: 'AdmissionApplication',
          entityId: applicationId,
          idempotencyKey: `adm-wf:${applicationId}`,
          initiatedById: initiatorId,
        },
      });

      await tx.workflowStepTask.create({
        data: {
          institutionId,
          workflowInstanceId: inst.id,
          stageNo: 1,
          assignedRole: RoleCode.PRINCIPAL_ADMIN,
          slaDueAt: new Date(Date.now() + 48 * 3600 * 1000),
        },
      });

      await tx.admissionApplication.update({
        where: { id: applicationId },
        data: { workflowInstanceId: inst.id, status: 'DOC_VERIFICATION' },
      });

      return inst;
    }, institutionId);
  }

  // L2-03: Automated Admission Letter PDF Generation (Only after APPROVED/ENROLLED)
  async generateAdmissionLetterPdf(institutionId: string, applicationId: string) {
    const app = await this.prisma.withTenant(
      (tx) =>
        tx.admissionApplication.findFirst({
          where: { id: applicationId, institutionId },
          include: { institution: true },
        }),
      institutionId,
    );
    if (!app) throw new NotFoundException('Admission application not found');
    if (app.status !== 'APPROVED' && app.status !== 'ENROLLED') {
      throw new BadRequestException('Admission letter requires APPROVED or ENROLLED status');
    }

    const buffer = await this.docGen.generateCertificatePdf({
      institutionName: app.institution.name,
      boardOrAffiliation: app.institution.boardOrAffiliation,
      certificateType: 'ADMISSION_OFFER',
      serialNumber: `ADM-LTR-${app.applicationNo}`,
      recipientName: app.applicantName,
      recipientCode: app.applicationNo,
      programOrDesignation: 'Provisional Admission Offer',
      purpose: `Confirmed admission offer for application ${app.applicationNo}`,
      issuedAt: new Date(),
      verificationUrl: `https://verify.eduops.in/admissions/${app.applicationNo}`,
    });

    return { filename: `Admission-Letter-${app.applicationNo}.pdf`, buffer };
  }

  // L2-05: Student Information Synchronisation payload & Outbox emission
  async syncStudentAcrossDepartments(institutionId: string, studentId: string) {
    return this.prisma.withTenant(async (tx) => {
      const stu = await tx.student.findFirst({
        where: { id: studentId, institutionId },
        include: { currentProgramClass: true, currentSection: true },
      });
      if (!stu) throw new NotFoundException('Student not found');

      const outbox = await tx.outboxEvent.create({
        data: {
          institutionId,
          aggregateType: 'Student',
          aggregateId: stu.id,
          eventType: 'student.master.sync',
          payload: {
            studentId: stu.id,
            admissionNumber: stu.admissionNumber,
            fullName: `${stu.firstName} ${stu.lastName}`,
            program: stu.currentProgramClass?.name,
            section: stu.currentSection?.name,
            status: stu.status,
          },
          idempotencyKey: `stu-sync:${stu.id}:${Date.now()}`,
        },
      });
      return { synced: true, outboxEventId: outbox.id, admissionNumber: stu.admissionNumber };
    }, institutionId);
  }

  // L2-06 & L2-07: Transfer & Withdrawal Workflows
  async requestLifecycle(institutionId: string, dto: RequestLifecycleDto) {
    return this.prisma.withTenant(async (tx) => {
      const stu = await tx.student.findFirst({ where: { id: dto.studentId, institutionId } });
      if (!stu) throw new NotFoundException('Student not found');

      return tx.studentLifecycleRequest.create({
        data: {
          institutionId,
          studentId: dto.studentId,
          requestType: dto.requestType,
          reason: dto.reason,
          destination: dto.destination,
        },
      });
    }, institutionId);
  }

  async updateLifecycleClearance(institutionId: string, requestId: string, dto: LifecycleClearanceDto) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.studentLifecycleRequest.findFirst({ where: { id: requestId, institutionId } });
      if (!req) throw new NotFoundException('Lifecycle request not found');
      const updatedClearances = {
        ...((req.clearances as Record<string, boolean>) || {}),
        [dto.department]: dto.cleared,
      };
      const allCleared = Object.values(updatedClearances).every(Boolean);
      return tx.studentLifecycleRequest.update({
        where: { id: requestId },
        data: {
          clearances: updatedClearances as Prisma.InputJsonValue,
          status: allCleared ? 'APPROVED' : 'CLEARANCE_PENDING',
        },
      });
    }, institutionId);
  }

  async finalizeLifecycle(institutionId: string, requestId: string, approverId: string) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.studentLifecycleRequest.findFirst({ where: { id: requestId, institutionId } });
      if (!req) throw new NotFoundException('Lifecycle request not found');
      const clearances = (req.clearances || {}) as Record<string, boolean>;
      if (!Object.values(clearances).every(Boolean)) {
        throw new BadRequestException('All departmental clearances must be completed first');
      }

      const nextStatus =
        req.requestType === 'TRANSFER' ? StudentStatus.TRANSFERRED : StudentStatus.WITHDRAWN;
      await tx.student.update({
        where: { id: req.studentId },
        data: { status: nextStatus },
      });

      const updated = await tx.studentLifecycleRequest.update({
        where: { id: requestId },
        data: { status: 'COMPLETED', approvedById: approverId },
      });

      await this.audit.log(
        {
          action: `STUDENT_${req.requestType}_COMPLETED`,
          resourceType: 'StudentLifecycleRequest',
          resourceId: requestId,
          institutionId,
        },
        tx,
      );

      return updated;
    }, institutionId);
  }

  // L2-08: Fuzzy Duplicate Student Detection (pg_trgm / name+dob)
  async detectDuplicates(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const students = await tx.student.findMany({
        where: { institutionId },
        orderBy: { enrolledAt: 'asc' },
      });

      const flags = [];
      for (let i = 0; i < students.length; i++) {
        for (let j = i + 1; j < students.length; j++) {
          const a = students[i];
          const b = students[j];
          const nameA = `${a.firstName} ${a.lastName}`.toLowerCase();
          const nameB = `${b.firstName} ${b.lastName}`.toLowerCase();
          const sameDob = a.dob.toISOString().slice(0, 10) === b.dob.toISOString().slice(0, 10);

          if (sameDob && (nameA === nameB || nameA.includes(nameB) || nameB.includes(nameA))) {
            const existing = await tx.duplicateStudentFlag.findFirst({
              where: {
                institutionId,
                primaryStudentId: a.id,
                candidateStudentId: b.id,
              },
            });
            if (!existing) {
              flags.push(
                await tx.duplicateStudentFlag.create({
                  data: {
                    institutionId,
                    primaryStudentId: a.id,
                    candidateStudentId: b.id,
                    similarityScore: nameA === nameB ? 1.0 : 0.85,
                    matchReason: 'Matching full name and date of birth',
                  },
                }),
              );
            }
          }
        }
      }
      return { newlyFlagged: flags.length, flags };
    }, institutionId);
  }
}

@ApiTags('Level 2: Admissions & Student Lifecycle (L2-01 to L2-08)')
@ApiBearerAuth()
@Controller('l2/lifecycle')
export class Level2LifecycleController {
  constructor(private readonly service: Level2LifecycleService) {}

  @Post('admissions/:appId/verify-document')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L2-01: Run OCR extraction and queue uncertain docs for human review' })
  verifyDoc(@Param('appId') appId: string, @Body() dto: VerifyAdmissionDocDto) {
    return this.service.verifyAdmissionDocument(requireInstitutionId(), appId, dto);
  }

  @Patch('admissions/doc-verifications/:id/review')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  reviewDoc(@Param('id') id: string, @Body() dto: HumanReviewDocDto) {
    return this.service.reviewAdmissionDocument(
      requireInstitutionId(),
      id,
      getTenantContext()!.userId!,
      dto,
    );
  }

  @Post('admissions/:appId/eligibility')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L2-02: Evaluate deterministic admission eligibility rules' })
  evaluateEligibility(@Param('appId') appId: string, @Body() dto: CheckEligibilityDto) {
    return this.service.evaluateEligibility(requireInstitutionId(), appId, dto);
  }

  @Post('admissions/:appId/workflow/start')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L2-04: Initiate multi-stage admission approval workflow' })
  startAdmissionWorkflow(@Param('appId') appId: string) {
    return this.service.initiateAdmissionWorkflow(
      requireInstitutionId(),
      appId,
      getTenantContext()!.userId!,
    );
  }

  @Get('admissions/:appId/offer-letter.pdf')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_READ)
  @ApiOperation({ summary: 'L2-03: Download admission offer letter PDF' })
  async downloadOfferLetter(@Param('appId') appId: string, @Res() res: Response) {
    const { filename, buffer } = await this.service.generateAdmissionLetterPdf(
      requireInstitutionId(),
      appId,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Post('students/:id/sync')
  @RequirePermissions(PERMISSIONS.STUDENTS_MANAGE)
  @ApiOperation({ summary: 'L2-05: Emit cross-department student master synchronisation event' })
  syncStudent(@Param('id') id: string) {
    return this.service.syncStudentAcrossDepartments(requireInstitutionId(), id);
  }

  @Post('students/lifecycle-requests')
  @RequirePermissions(PERMISSIONS.STUDENTS_READ)
  @ApiOperation({ summary: 'L2-06 & L2-07: Request student transfer or withdrawal' })
  requestLifecycle(@Body() dto: RequestLifecycleDto) {
    return this.service.requestLifecycle(requireInstitutionId(), dto);
  }

  @Patch('students/lifecycle-requests/:id/clearances')
  @RequirePermissions(PERMISSIONS.WORKFLOWS_APPROVE)
  updateClearance(@Param('id') id: string, @Body() dto: LifecycleClearanceDto) {
    return this.service.updateLifecycleClearance(requireInstitutionId(), id, dto);
  }

  @Post('students/lifecycle-requests/:id/finalize')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  finalizeLifecycle(@Param('id') id: string) {
    return this.service.finalizeLifecycle(
      requireInstitutionId(),
      id,
      getTenantContext()!.userId!,
    );
  }

  @Post('students/duplicates/scan')
  @RequirePermissions(PERMISSIONS.STUDENTS_MANAGE)
  @ApiOperation({ summary: 'L2-08: Scan student records for potential duplicates' })
  detectDuplicates() {
    return this.service.detectDuplicates(requireInstitutionId());
  }
}

@Module({
  controllers: [Level2LifecycleController],
  providers: [Level2LifecycleService],
  exports: [Level2LifecycleService],
})
export class Level2LifecycleModule {}
