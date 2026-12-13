import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { RoleCode, UserStatus } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import {
  generateNumericOtp,
  hashPassword,
  hmacSha256Hex,
  safeCompareHex,
  sha256Hex,
  verifyPassword,
  verifyTotpCode,
} from '../../common/crypto/crypto.util';
import { AbacScope, getTenantContext } from '../../common/context/tenant.context';
import { AuditService } from '../audit/audit.module';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_ROLE_PERMISSIONS } from '../rbac/permissions.catalog';
import {
  LoginDto,
  RegisterDeviceDto,
  RegisterUserDto,
  RequestOtpDto,
  SwitchContextDto,
  VerifyMfaDto,
  VerifyOtpDto,
} from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: dto.identifier.toLowerCase() }, { phoneE164: dto.identifier }],
      },
    });

    if (!user || !verifyPassword(dto.password, user.passwordHash)) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email/phone or password',
      });
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Account is suspended or locked',
      });
    }

    const membership = await this.resolveActiveMembership(user.id, dto.institutionCode);

    if (user.mfaEnabled) {
      const mfaTicket = await this.jwtService.signAsync(
        { sub: user.id, mid: membership.id, type: 'mfa_challenge' },
        { expiresIn: '5m' },
      );
      return {
        mfaRequired: true,
        mfaTicket,
        message: 'Multi-factor authentication verification required',
      };
    }

    return this.issueSessionTokens(user.id, membership.id);
  }

  async verifyMfa(dto: VerifyMfaDto) {
    let payload: { sub: string; mid: string; type: string };
    try {
      payload = await this.jwtService.verifyAsync(dto.mfaTicket);
    } catch {
      throw new UnauthorizedException({
        code: 'INVALID_MFA_TICKET',
        message: 'MFA challenge expired or invalid',
      });
    }
    if (payload.type !== 'mfa_challenge') {
      throw new UnauthorizedException('Invalid challenge token type');
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user?.mfaSecretEncrypted) {
      throw new BadRequestException('MFA secret is not configured');
    }

    // Decrypt using TENANT_SECRETS_ENCRYPTION_KEY or treat dev secret cleanly
    const encKey = this.config.get<string>('TENANT_SECRETS_ENCRYPTION_KEY', '');
    let secretBase32 = user.mfaSecretEncrypted;
    if (secretBase32.includes(':') && encKey.length >= 64) {
      const { decryptSecret } = await import('../../common/crypto/crypto.util');
      secretBase32 = decryptSecret(secretBase32, encKey);
    }

    if (!verifyTotpCode(secretBase32, dto.code)) {
      throw new UnauthorizedException({
        code: 'INVALID_MFA_CODE',
        message: 'Invalid authentication code',
      });
    }

    return this.issueSessionTokens(user.id, payload.mid);
  }

  async requestOtp(dto: RequestOtpDto) {
    const purpose = dto.purpose || 'LOGIN';
    const otp = generateNumericOtp(6);
    const otpSecret = this.config.get<string>('JWT_ACCESS_SECRET', 'dev-otp-secret');
    const otpHash = hmacSha256Hex(`${dto.identifier}:${purpose}:${otp}`, otpSecret);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await this.prisma.otpChallenge.create({
      data: {
        identifier: dto.identifier,
        purpose,
        otpHash,
        expiresAt,
      },
    });

    const isNonProd = this.config.get<string>('NODE_ENV') !== 'production';
    return {
      sent: true,
      expiresInSeconds: 300,
      deliveryMode: this.config.get('MSG91_AUTH_KEY') ? 'SMS_PROVIDER' : 'AWAITING_CREDENTIALS_DEV',
      ...(isNonProd ? { devOtpPreview: otp } : {}),
    };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        identifier: dto.identifier,
        purpose: 'LOGIN',
        verifiedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge || challenge.expiresAt < new Date()) {
      throw new UnauthorizedException({
        code: 'OTP_EXPIRED',
        message: 'OTP challenge not found or expired',
      });
    }

    if (challenge.attempts >= 5) {
      throw new ForbiddenException({
        code: 'OTP_ATTEMPTS_EXCEEDED',
        message: 'Maximum verification attempts exceeded',
      });
    }

    const otpSecret = this.config.get<string>('JWT_ACCESS_SECRET', 'dev-otp-secret');
    const candidateHash = hmacSha256Hex(`${dto.identifier}:LOGIN:${dto.otp}`, otpSecret);

    if (!safeCompareHex(candidateHash, challenge.otpHash)) {
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedException({ code: 'INVALID_OTP', message: 'Invalid OTP code' });
    }

    await this.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { verifiedAt: new Date() },
    });

    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: dto.identifier.toLowerCase() }, { phoneE164: dto.identifier }],
      },
    });
    if (!user) {
      throw new UnauthorizedException('No registered user matches this identifier');
    }

    const membership = await this.resolveActiveMembership(user.id, dto.institutionCode);
    return this.issueSessionTokens(user.id, membership.id);
  }

  async registerSelfService(dto: RegisterUserDto) {
    if (!dto.email && !dto.phoneE164) {
      throw new BadRequestException('Either email or phoneE164 is required');
    }

    const institution = await this.prisma.institution.findFirst({
      where: { code: dto.institutionCode, status: 'ACTIVE' },
    });
    if (!institution) {
      throw new BadRequestException('Institution not found or inactive');
    }

    const flags = (institution.featureFlags || {}) as Record<string, unknown>;
    if (flags.allowSelfRegistration === false) {
      throw new ForbiddenException({
        code: 'SELF_REGISTRATION_DISABLED',
        message: 'Self-registration is disabled by this institution',
      });
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(dto.email ? [{ email: dto.email.toLowerCase() }] : []),
          ...(dto.phoneE164 ? [{ phoneE164: dto.phoneE164 }] : []),
        ],
      },
    });
    if (existing) {
      throw new BadRequestException('An account with this email or phone already exists');
    }

    const roleCode = dto.role === 'PARENT' ? RoleCode.PARENT : RoleCode.STUDENT;
    const role = await this.prisma.role.findFirst({
      where: { institutionId: institution.id, code: roleCode },
    });
    if (!role) {
      throw new BadRequestException(`Role ${roleCode} is not configured for this institution`);
    }

    const passwordHash = hashPassword(dto.password);
    const created = await this.prisma.withTenant(
      async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: dto.fullName,
            email: dto.email?.toLowerCase(),
            phoneE164: dto.phoneE164,
            passwordHash,
            status: UserStatus.ACTIVE,
          },
        });
        const membership = await tx.userMembership.create({
          data: {
            userId: user.id,
            institutionId: institution.id,
            roleId: role.id,
            isPrimary: true,
          },
        });
        return { user, membership };
      },
      institution.id,
    );

    await this.audit.log({
      action: 'AUTH_SELF_REGISTER',
      resourceType: 'User',
      resourceId: created.user.id,
      institutionId: institution.id,
      actorUserId: created.user.id,
      actorRole: roleCode,
    });

    return this.issueSessionTokens(created.user.id, created.membership.id);
  }

  async refresh(refreshToken: string) {
    const tokenHash = sha256Hex(refreshToken);
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });

    if (!existing) {
      throw new UnauthorizedException({ code: 'INVALID_REFRESH_TOKEN', message: 'Invalid token' });
    }

    // Reuse detection: if token was already revoked, revoke entire family immediately
    if (existing.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSE_DETECTED',
        message: 'Session invalidated for security reasons',
      });
    }

    if (existing.expiresAt < new Date()) {
      throw new UnauthorizedException({ code: 'REFRESH_TOKEN_EXPIRED', message: 'Session expired' });
    }

    const membership = await this.resolveActiveMembership(existing.userId);
    const session = await this.issueSessionTokens(existing.userId, membership.id, existing.familyId);

    await this.prisma.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    return session;
  }

  async logout(refreshToken: string) {
    const tokenHash = sha256Hex(refreshToken);
    const token = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (token) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: token.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return { loggedOut: true };
  }

  async switchContext(userId: string, dto: SwitchContextDto) {
    const membership = await this.prisma.withTenant(
      (tx) =>
        tx.userMembership.findFirst({
          where: { id: dto.membershipId, userId, status: 'ACTIVE' },
        }),
      null,
      true,
    );
    if (!membership) {
      throw new ForbiddenException('Target institution context is not available');
    }
    return this.issueSessionTokens(userId, membership.id);
  }

  async getMe(userId: string, activeInstitutionId?: string | null) {
    const user = await this.prisma.withTenant(
      (tx) =>
        tx.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            email: true,
            phoneE164: true,
            fullName: true,
            mfaEnabled: true,
            status: true,
            memberships: {
              where: { status: 'ACTIVE' },
              include: {
                role: true,
                institution: {
                  select: {
                    id: true,
                    code: true,
                    name: true,
                    institutionType: true,
                    status: true,
                    brandingConfig: true,
                    featureFlags: true,
                  },
                },
                campus: { select: { id: true, code: true, name: true } },
              },
            },
          },
        }),
      null,
      true,
    );
    if (!user) throw new UnauthorizedException('User not found');

    const activeMembership =
      user.memberships.find((m) => m.institutionId === activeInstitutionId) ||
      user.memberships.find((m) => m.isPrimary) ||
      user.memberships[0];

    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phoneE164: user.phoneE164,
        mfaEnabled: user.mfaEnabled,
      },
      activeMembership,
      memberships: user.memberships,
    };
  }

  async registerDevice(userId: string, dto: RegisterDeviceDto) {
    return this.prisma.userDevice.upsert({
      where: { expoToken: dto.expoToken },
      update: { userId, platform: dto.platform, deviceName: dto.deviceName, lastSeenAt: new Date() },
      create: { userId, expoToken: dto.expoToken, platform: dto.platform, deviceName: dto.deviceName },
    });
  }

  private async resolveActiveMembership(userId: string, institutionCode?: string) {
    const memberships = await this.prisma.withTenant(
      (tx) =>
        tx.userMembership.findMany({
          where: { userId, status: 'ACTIVE' },
          include: { institution: true, role: true },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        }),
      null,
      true,
    );

    if (memberships.length === 0) {
      throw new ForbiddenException({
        code: 'NO_ACTIVE_MEMBERSHIP',
        message: 'User has no active institution or platform role assignment',
      });
    }

    if (institutionCode) {
      const matched = memberships.find(
        (m) =>
          m.institution?.code === institutionCode ||
          m.institutionId === institutionCode,
      );
      if (!matched) {
        throw new ForbiddenException({
          code: 'INSTITUTION_ACCESS_DENIED',
          message: 'User does not belong to the selected institution',
        });
      }
      if (matched.institution && matched.institution.status !== 'ACTIVE') {
        throw new ForbiddenException({
          code: 'INSTITUTION_SUSPENDED',
          message: `Institution status is ${matched.institution.status}`,
        });
      }
      return matched;
    }

    const active = memberships[0];
    if (active.institution && active.institution.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'INSTITUTION_SUSPENDED',
        message: `Institution status is ${active.institution.status}`,
      });
    }
    return active;
  }

  private async issueSessionTokens(userId: string, membershipId: string, existingFamilyId?: string) {
    const membership = await this.prisma.withTenant(
      (tx) =>
        tx.userMembership.findUniqueOrThrow({
          where: { id: membershipId },
          include: {
            role: {
              include: {
                rolePermissions: { include: { permission: true } },
              },
            },
            institution: true,
            campus: true,
            user: true,
          },
        }),
      null,
      true,
    );

    const dbPerms = membership.role.rolePermissions.map((rp) => rp.permission.code);
    const defaultPerms = DEFAULT_ROLE_PERMISSIONS[membership.role.code] || [];
    const permissions = [...new Set([...defaultPerms, ...dbPerms])];
    const abacScope = await this.buildAbacScope(
      userId,
      membership.role.code,
      membership.institutionId,
      (membership.abacScope || {}) as AbacScope,
    );

    const accessToken = await this.jwtService.signAsync({
      sub: userId,
      iid: membership.institutionId,
      cid: membership.campusId,
      mid: membership.id,
      role: membership.role.code,
      perms: permissions,
      abac: abacScope,
      type: 'access',
    });

    const rawRefresh = randomBytes(48).toString('hex');
    const familyId = existingFamilyId || uuidv4();
    const ttlDays = Number(this.config.get<string>('JWT_REFRESH_TTL_DAYS', '14'));
    const expiresAt = new Date(Date.now() + ttlDays * 86400 * 1000);

    await this.prisma.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: sha256Hex(rawRefresh),
        expiresAt,
      },
    });

    await this.prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });

    const ctx = getTenantContext();
    await this.audit.log({
      action: 'AUTH_SESSION_ISSUED',
      resourceType: 'User',
      resourceId: userId,
      institutionId: membership.institutionId,
      actorUserId: userId,
      actorRole: membership.role.code,
      afterState: { membershipId: membership.id, correlationId: ctx?.correlationId },
    });

    return {
      mfaRequired: false,
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds: 900,
      session: {
        userId,
        fullName: membership.user.fullName,
        role: membership.role.code,
        roleName: membership.role.name,
        institutionId: membership.institutionId,
        institutionName: membership.institution?.name || 'Platform Administration',
        institutionType: membership.institution?.institutionType || null,
        brandingConfig: membership.institution?.brandingConfig || {},
        featureFlags: membership.institution?.featureFlags || {},
        campusId: membership.campusId,
        campusName: membership.campus?.name || null,
        permissions,
      },
    };
  }

  private async buildAbacScope(
    userId: string,
    role: RoleCode,
    institutionId: string | null,
    storedScope: AbacScope,
  ): Promise<AbacScope> {
    if (!institutionId) return storedScope;
    return this.prisma.withTenant(async (tx) => {
      const scope: AbacScope = { ...storedScope };
      if (role === RoleCode.PARENT) {
        const links = await tx.studentParentLink.findMany({
          where: { parentUserId: userId, institutionId },
          select: { studentId: true },
        });
        scope.linkedStudentIds = links.map((l) => l.studentId);
      } else if (role === RoleCode.STUDENT) {
        const student = await tx.student.findFirst({
          where: { userId, institutionId },
          select: { id: true },
        });
        scope.linkedStudentIds = student ? [student.id] : [];
      } else if (role === RoleCode.TEACHER_FACULTY) {
        const emp = await tx.employee.findFirst({
          where: { userId, institutionId },
          select: { id: true },
        });
        if (emp) {
          const allocs = await tx.classSubjectAllocation.findMany({
            where: { facultyEmployeeId: emp.id, institutionId },
            select: { sectionBatchId: true },
          });
          scope.assignedSectionIds = [...new Set(allocs.map((a) => a.sectionBatchId))];
        }
      }
      return scope;
    }, institutionId);
  }
}
