import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InstitutionStatus, Prisma, RoleCode } from '@prisma/client';
import { hashPassword } from '../../common/crypto/crypto.util';
import { getTenantContext, requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../audit/audit.module';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_ROLE_PERMISSIONS } from '../rbac/permissions.catalog';
import {
  CreateCampusDto,
  RecordConsentDto,
  RegisterInstitutionDto,
  UpdateInstitutionSettingsDto,
  UpdateInstitutionStatusDto,
  UpdateRolePermissionsDto,
} from './tenancy.dto';

const TENANT_ROLE_DEFS: Array<{ code: RoleCode; name: string }> = [
  { code: RoleCode.PRINCIPAL_ADMIN, name: 'Principal / Institution Admin' },
  { code: RoleCode.TEACHER_FACULTY, name: 'Teacher / Faculty' },
  { code: RoleCode.STUDENT, name: 'Student' },
  { code: RoleCode.PARENT, name: 'Parent / Guardian' },
  { code: RoleCode.FINANCE_ACCOUNTANT, name: 'Accountant / Finance' },
  { code: RoleCode.HR_ADMIN, name: 'HR / Staff Administration' },
  { code: RoleCode.TRANSPORT_MANAGER, name: 'Transport Manager' },
  { code: RoleCode.LIBRARIAN, name: 'Librarian' },
];

@Injectable()
export class TenancyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listPublicDirectory(query?: string) {
    return this.prisma.institution.findMany({
      where: {
        status: InstitutionStatus.ACTIVE,
        ...(query
          ? {
              OR: [
                { name: { contains: query, mode: 'insensitive' } },
                { code: { contains: query, mode: 'insensitive' } },
                { city: { contains: query, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        code: true,
        name: true,
        institutionType: true,
        boardOrAffiliation: true,
        city: true,
        state: true,
        brandingConfig: true,
      },
      orderBy: { name: 'asc' },
      take: 50,
    });
  }

  async registerInstitution(dto: RegisterInstitutionDto) {
    const existing = await this.prisma.institution.findUnique({ where: { code: dto.code } });
    if (existing) {
      throw new ConflictException(`Institution code '${dto.code}' is already registered`);
    }

    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });
    if (existingUser) {
      throw new ConflictException(`Email '${dto.email}' is already registered`);
    }

    const passwordHash = hashPassword(dto.principalPassword);
    const result = await this.prisma.withTenant(
      async (tx) => {
        const inst = await tx.institution.create({
          data: {
            code: dto.code.toLowerCase(),
            name: dto.name,
            institutionType: dto.institutionType,
            boardOrAffiliation: dto.boardOrAffiliation,
            email: dto.email.toLowerCase(),
            phone: dto.phone,
            city: dto.city,
            state: dto.state,
            status: InstitutionStatus.PENDING_APPROVAL,
            featureFlags: {
              allowSelfRegistration: true,
              schoolMode: dto.institutionType === 'SCHOOL',
              collegeMode: dto.institutionType !== 'SCHOOL',
              hostelEnabled: dto.institutionType !== 'SCHOOL',
              placementsEnabled: dto.institutionType !== 'SCHOOL',
              transportEnabled: true,
              faceRecognitionEnabled: false,
            },
          },
        });

        const campus = await tx.campus.create({
          data: {
            institutionId: inst.id,
            code: 'MAIN',
            name: `${dto.name} Main Campus`,
            address: `${dto.city}, ${dto.state}`,
            city: dto.city,
            state: dto.state,
            pincode: dto.pincode,
            isPrimary: true,
          },
        });

        let principalRoleId = '';
        for (const roleDef of TENANT_ROLE_DEFS) {
          const r = await tx.role.create({
            data: {
              institutionId: inst.id,
              code: roleDef.code,
              name: roleDef.name,
              isSystem: true,
            },
          });
          if (roleDef.code === RoleCode.PRINCIPAL_ADMIN) {
            principalRoleId = r.id;
          }
        }

        const user = await tx.user.create({
          data: {
            email: dto.email.toLowerCase(),
            fullName: dto.principalName,
            passwordHash,
          },
        });

        await tx.userMembership.create({
          data: {
            userId: user.id,
            institutionId: inst.id,
            campusId: campus.id,
            roleId: principalRoleId,
            isPrimary: true,
          },
        });

        return { institution: inst, campus, adminUserId: user.id };
      },
      null,
      true,
    );

    await this.audit.log({
      action: 'INSTITUTION_REGISTERED',
      resourceType: 'Institution',
      resourceId: result.institution.id,
      institutionId: result.institution.id,
      actorUserId: result.adminUserId,
      actorRole: RoleCode.PRINCIPAL_ADMIN,
    });

    return {
      institution: result.institution,
      campus: result.campus,
      message: 'Institution registered and awaiting Super Admin approval',
    };
  }

  async listAllInstitutions() {
    return this.prisma.institution.findMany({
      include: {
        _count: { select: { students: true, employees: true, campuses: true } },
        subscriptions: { include: { plan: true }, take: 1, orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateInstitutionStatus(institutionId: string, dto: UpdateInstitutionStatusDto) {
    const existing = await this.prisma.institution.findUnique({ where: { id: institutionId } });
    if (!existing) throw new NotFoundException('Institution not found');

    const updated = await this.prisma.institution.update({
      where: { id: institutionId },
      data: { status: dto.status },
    });

    await this.audit.log({
      action: 'PLATFORM_INSTITUTION_STATUS_CHANGED',
      resourceType: 'Institution',
      resourceId: institutionId,
      institutionId,
      beforeState: { status: existing.status },
      afterState: { status: updated.status, reason: dto.reason },
    });

    return updated;
  }

  async getCurrentInstitution() {
    const institutionId = requireInstitutionId();
    return this.prisma.withTenant(
      (tx) =>
        tx.institution.findUniqueOrThrow({
          where: { id: institutionId },
          include: {
            campuses: true,
            academicYears: { orderBy: { startDate: 'desc' } },
          },
        }),
      institutionId,
    );
  }

  async updateInstitutionSettings(dto: UpdateInstitutionSettingsDto) {
    const institutionId = requireInstitutionId();
    const existing = await this.prisma.institution.findUniqueOrThrow({
      where: { id: institutionId },
    });

    const mergedFeatures = dto.featureFlags
      ? { ...((existing.featureFlags as Record<string, unknown>) || {}), ...dto.featureFlags }
      : existing.featureFlags;
    const mergedBranding = dto.brandingConfig
      ? { ...((existing.brandingConfig as Record<string, unknown>) || {}), ...dto.brandingConfig }
      : existing.brandingConfig;
    const mergedDpdp = dto.dpdpSettings
      ? { ...((existing.dpdpSettings as Record<string, unknown>) || {}), ...dto.dpdpSettings }
      : existing.dpdpSettings;

    const updated = await this.prisma.institution.update({
      where: { id: institutionId },
      data: {
        brandingConfig: mergedBranding as Prisma.InputJsonValue,
        featureFlags: mergedFeatures as Prisma.InputJsonValue,
        dpdpSettings: mergedDpdp as Prisma.InputJsonValue,
      },
    });

    await this.audit.log({
      action: 'INSTITUTION_SETTINGS_UPDATED',
      resourceType: 'Institution',
      resourceId: institutionId,
      beforeState: { featureFlags: existing.featureFlags },
      afterState: { featureFlags: updated.featureFlags },
    });

    return updated;
  }

  async createCampus(dto: CreateCampusDto) {
    const institutionId = requireInstitutionId();
    return this.prisma.withTenant(
      (tx) =>
        tx.campus.create({
          data: {
            institutionId,
            code: dto.code.toUpperCase(),
            name: dto.name,
            address: dto.address,
            city: dto.city,
            state: dto.state,
            pincode: dto.pincode,
            isPrimary: Boolean(dto.isPrimary),
          },
        }),
      institutionId,
    );
  }

  async listRoles() {
    const institutionId = requireInstitutionId();
    const roles = await this.prisma.role.findMany({
      where: { institutionId },
      include: { rolePermissions: { include: { permission: true } } },
      orderBy: { name: 'asc' },
    });
    return roles.map((r) => ({
      ...r,
      effectivePermissions: [
        ...new Set([
          ...(DEFAULT_ROLE_PERMISSIONS[r.code] || []),
          ...r.rolePermissions.map((rp) => rp.permission.code),
        ]),
      ],
    }));
  }

  async updateRolePermissions(roleId: string, dto: UpdateRolePermissionsDto) {
    const institutionId = requireInstitutionId();
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, institutionId },
    });
    if (!role) throw new NotFoundException('Role not found in this institution');

    const permissions = await this.prisma.permission.findMany({
      where: { code: { in: dto.permissionCodes } },
    });
    if (permissions.length !== dto.permissionCodes.length) {
      throw new BadRequestException('One or more permission codes are invalid');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId } });
      await tx.rolePermission.createMany({
        data: permissions.map((p) => ({ roleId, permissionId: p.id })),
      });
    });

    await this.audit.log({
      action: 'ROLE_PERMISSIONS_UPDATED',
      resourceType: 'Role',
      resourceId: roleId,
      afterState: { permissionCodes: dto.permissionCodes },
    });

    return { roleId, permissionCodes: dto.permissionCodes };
  }

  async listMyConsents() {
    const ctx = getTenantContext();
    const institutionId = requireInstitutionId();
    return this.prisma.withTenant(
      (tx) =>
        tx.consentRecord.findMany({
          where: {
            institutionId,
            OR: [{ subjectUserId: ctx?.userId }, { guardianUserId: ctx?.userId }],
          },
          orderBy: { grantedAt: 'desc' },
        }),
      institutionId,
    );
  }

  async recordConsent(dto: RecordConsentDto) {
    const ctx = getTenantContext();
    const institutionId = requireInstitutionId();
    return this.prisma.withTenant(
      (tx) =>
        tx.consentRecord.create({
          data: {
            institutionId,
            subjectUserId: dto.studentId ? null : ctx?.userId,
            guardianUserId: dto.studentId ? ctx?.userId : null,
            studentId: dto.studentId || null,
            purpose: dto.purpose,
            status: dto.status,
            verifiableMethod: 'AUTHENTICATED_PORTAL_OTP_SESSION',
            withdrawnAt: dto.status === 'WITHDRAWN' ? new Date() : null,
          },
        }),
      institutionId,
    );
  }
}
