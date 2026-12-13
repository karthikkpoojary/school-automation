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
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, Prisma, RoleCode } from '@prisma/client';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';
import { Response } from 'express';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { hmacSha256Hex } from '../../common/crypto/crypto.util';
import { AuditService } from '../../platform/audit/audit.module';
import { DocumentGeneratorService } from '../../platform/documents/document-generator.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AbacPolicyService } from '../../platform/rbac/abac.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { Public, RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class RequestCertificateDto {
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @IsEnum(['BONAFIDE', 'STUDY', 'EXPERIENCE', 'NO_DUES', 'PARTICIPATION'])
  certificateType!: 'BONAFIDE' | 'STUDY' | 'EXPERIENCE' | 'NO_DUES' | 'PARTICIPATION';

  @IsString()
  @IsNotEmpty()
  purpose!: string;
}

export class UpdateClearanceDto {
  @IsEnum(['library', 'finance', 'hostel', 'transport', 'lab'])
  department!: 'library' | 'finance' | 'hostel' | 'transport' | 'lab';

  @IsBoolean()
  cleared!: boolean;
}

@Injectable()
export class CertificatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abac: AbacPolicyService,
    private readonly docGen: DocumentGeneratorService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  async listRequests(institutionId: string, userId: string, role: RoleCode) {
    const scope = await this.abac.getAuthorisedStudentScope(userId, role, institutionId);
    return this.prisma.withTenant(
      (tx) =>
        tx.certificateRequest.findMany({
          where: {
            institutionId,
            ...(scope !== null ? { OR: [{ requestedById: userId }, { studentId: { in: scope } }] } : {}),
          },
          orderBy: { createdAt: 'desc' },
        }),
      institutionId,
    );
  }

  // L1-15, L1-16, L1-17, L1-18: Create certificate or No-Dues request
  async requestCertificate(institutionId: string, userId: string, dto: RequestCertificateDto) {
    if (dto.studentId) await this.abac.assertCanAccessStudent(dto.studentId);
    const clearances =
      dto.certificateType === 'NO_DUES'
        ? { library: false, finance: false, hostel: false, transport: false }
        : {};

    return this.prisma.withTenant(
      (tx) =>
        tx.certificateRequest.create({
          data: {
            institutionId,
            studentId: dto.studentId,
            employeeId: dto.employeeId,
            requestedById: userId,
            certificateType: dto.certificateType,
            purpose: dto.purpose,
            clearances: clearances as Prisma.InputJsonValue,
            status: dto.certificateType === 'NO_DUES' ? 'CLEARANCE_IN_PROGRESS' : 'PENDING',
          },
        }),
      institutionId,
    );
  }

  // L1-18: Track departmental No-Dues clearance flags
  async updateNoDuesClearance(institutionId: string, requestId: string, dto: UpdateClearanceDto) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.certificateRequest.findFirst({
        where: { id: requestId, institutionId },
      });
      if (!req) throw new NotFoundException('Certificate request not found');
      const current = (req.clearances || {}) as Record<string, boolean>;
      const updated = { ...current, [dto.department]: dto.cleared };
      const allCleared = Object.values(updated).every(Boolean);

      return tx.certificateRequest.update({
        where: { id: requestId },
        data: {
          clearances: updated as Prisma.InputJsonValue,
          status: allCleared ? 'APPROVED' : 'CLEARANCE_IN_PROGRESS',
        },
      });
    }, institutionId);
  }

  // L1-15..17: Issue certificate with signed verification token
  async issueCertificate(institutionId: string, requestId: string, reviewerUserId: string) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.certificateRequest.findFirst({
        where: { id: requestId, institutionId },
      });
      if (!req) throw new NotFoundException('Certificate request not found');
      if (req.certificateType === 'NO_DUES') {
        const clearances = (req.clearances || {}) as Record<string, boolean>;
        if (!Object.values(clearances).every(Boolean)) {
          throw new BadRequestException('All departmental no-dues clearances must be completed first');
        }
      }

      const count = await tx.issuedCertificate.count({ where: { institutionId } });
      const serialNumber = `CERT-${req.certificateType.slice(0, 3)}-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}`;
      const qrSecret = this.config.get<string>('QR_SIGNING_PRIVATE_KEY', 'dev-qr-secret');
      const verificationToken = hmacSha256Hex(`${institutionId}:${serialNumber}`, qrSecret).slice(0, 32);

      const issued = await tx.issuedCertificate.create({
        data: {
          institutionId,
          studentId: req.studentId,
          employeeId: req.employeeId,
          certificateType: req.certificateType,
          serialNumber,
          verificationToken,
        },
      });

      await tx.certificateRequest.update({
        where: { id: requestId },
        data: {
          status: 'ISSUED',
          issuedCertificateId: issued.id,
          reviewedById: reviewerUserId,
        },
      });

      await this.notifications.enqueue(
        {
          institutionId,
          recipientId: req.requestedById,
          eventType: 'CERTIFICATE_READY',
          title: `${req.certificateType.replace(/_/g, ' ')} Certificate Ready`,
          body: `Serial ${serialNumber} has been issued and is available for download.`,
          channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
          idempotencyKey: `cert-ready:${issued.id}`,
        },
        tx,
      );

      await this.audit.log(
        {
          action: 'CERTIFICATE_ISSUED',
          resourceType: 'IssuedCertificate',
          resourceId: issued.id,
          institutionId,
          afterState: { serialNumber, certificateType: req.certificateType },
        },
        tx,
      );

      return issued;
    }, institutionId);
  }

  async downloadCertificatePdf(institutionId: string, issuedId: string) {
    const cert = await this.prisma.withTenant(
      (tx) =>
        tx.issuedCertificate.findFirst({
          where: { id: issuedId, institutionId },
          include: {
            institution: true,
            student: { include: { currentProgramClass: true } },
          },
        }),
      institutionId,
    );
    if (!cert) throw new NotFoundException('Issued certificate not found');
    if (cert.studentId) await this.abac.assertCanAccessStudent(cert.studentId);

    let recipientName = 'Staff Member';
    let recipientCode = cert.employeeId || '-';
    let programOrDesignation = 'Faculty / Administration';

    if (cert.student) {
      recipientName = `${cert.student.firstName} ${cert.student.lastName}`;
      recipientCode = cert.student.admissionNumber;
      programOrDesignation = cert.student.currentProgramClass?.name || 'Enrolled Student';
    } else if (cert.employeeId) {
      const emp = await this.prisma.withTenant(
        (tx) => tx.employee.findFirst({ where: { id: cert.employeeId!, institutionId } }),
        institutionId,
      );
      if (emp) {
        recipientName = `${emp.firstName} ${emp.lastName}`;
        recipientCode = emp.employeeCode;
        programOrDesignation = emp.designation;
      }
    }

    const buffer = await this.docGen.generateCertificatePdf({
      institutionName: cert.institution.name,
      boardOrAffiliation: cert.institution.boardOrAffiliation,
      certificateType: cert.certificateType,
      serialNumber: cert.serialNumber,
      recipientName,
      recipientCode,
      programOrDesignation,
      purpose: 'Official verification & institutional record',
      issuedAt: cert.issuedAt,
      verificationUrl: `https://verify.eduops.in/certificates/${cert.verificationToken}`,
    });

    return { filename: `${cert.serialNumber}.pdf`, buffer };
  }

  // L2-17: Public QR verification returning minimal non-PII validity proof
  async verifyPublicToken(token: string) {
    const cert = await this.prisma.withTenant(
      (tx) =>
        tx.issuedCertificate.findUnique({
          where: { verificationToken: token },
          include: { institution: { select: { name: true, code: true } } },
        }),
      null,
      true,
    );
    if (!cert) {
      return { valid: false, reason: 'CERTIFICATE_NOT_FOUND' };
    }
    return {
      valid: !cert.revokedAt,
      serialNumber: cert.serialNumber,
      certificateType: cert.certificateType,
      institutionName: cert.institution.name,
      issuedAt: cert.issuedAt,
      revokedAt: cert.revokedAt,
    };
  }
}

@ApiTags('Certificates (L1-15 to L1-18, L2-17)')
@Controller()
export class CertificatesController {
  constructor(private readonly certs: CertificatesService) {}

  @ApiBearerAuth()
  @Get('certificates/requests')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  listRequests(@Req() req: { user: { userId: string; role: RoleCode } }) {
    return this.certs.listRequests(requireInstitutionId(), req.user.userId, req.user.role);
  }

  @ApiBearerAuth()
  @Post('certificates/requests')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L1-15..18: Submit certificate or no-dues request' })
  requestCertificate(@Req() req: { user: { userId: string } }, @Body() dto: RequestCertificateDto) {
    return this.certs.requestCertificate(requireInstitutionId(), req.user.userId, dto);
  }

  @ApiBearerAuth()
  @Patch('certificates/requests/:id/clearances')
  @RequirePermissions(PERMISSIONS.WORKFLOWS_APPROVE)
  @ApiOperation({ summary: 'L1-18: Update department clearance flag for no-dues request' })
  updateClearance(@Param('id') id: string, @Body() dto: UpdateClearanceDto) {
    return this.certs.updateNoDuesClearance(requireInstitutionId(), id, dto);
  }

  @ApiBearerAuth()
  @Post('certificates/requests/:id/issue')
  @RequirePermissions(PERMISSIONS.CERTIFICATES_ISSUE)
  @ApiOperation({ summary: 'L1-15..17: Approve & issue certificate with QR verification token' })
  issue(@Param('id') id: string, @Req() req: { user: { userId: string } }) {
    return this.certs.issueCertificate(requireInstitutionId(), id, req.user.userId);
  }

  @ApiBearerAuth()
  @Get('certificates/issued/:id/download.pdf')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'Download signed PDF certificate' })
  async download(@Param('id') id: string, @Res() res: Response) {
    const { filename, buffer } = await this.certs.downloadCertificatePdf(requireInstitutionId(), id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Public()
  @Get('public/certificates/verify/:token')
  @ApiOperation({ summary: 'L2-17: Public QR verification of issued certificate' })
  verifyPublic(@Param('token') token: string) {
    return this.certs.verifyPublicToken(token);
  }
}

@Module({
  controllers: [CertificatesController],
  providers: [CertificatesService],
  exports: [CertificatesService],
})
export class CertificatesModule {}
