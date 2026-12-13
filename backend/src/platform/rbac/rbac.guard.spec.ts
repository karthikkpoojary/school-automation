import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleCode } from '@prisma/client';
import { tenantContextStorage } from '../../common/context/tenant.context';
import { PERMISSIONS } from './permissions.catalog';
import { RbacGuard } from './rbac.guard';

describe('RbacGuard', () => {
  const makeContext = (user?: Record<string, unknown>) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  it('allows public routes without user context', () => {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValueOnce(true),
    } as unknown as Reflector;
    const guard = new RbacGuard(reflector);
    expect(guard.canActivate(makeContext())).toBe(true);
  });

  it('denies non-SUPER_ADMIN on PlatformOnly routes', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(false) // isPublic
        .mockReturnValueOnce(true), // platformOnly
    } as unknown as Reflector;
    const guard = new RbacGuard(reflector);
    expect(() =>
      guard.canActivate(makeContext({ userId: 'u1', role: RoleCode.PRINCIPAL_ADMIN, permissions: [] })),
    ).toThrow(ForbiddenException);
  });

  it('enforces required permissions inside tenant context', () => {
    const reflector = {
      getAllAndOverride: jest
        .fn()
        .mockReturnValueOnce(false) // isPublic
        .mockReturnValueOnce(false) // platformOnly
        .mockReturnValueOnce(undefined) // roles
        .mockReturnValueOnce([PERMISSIONS.FINANCE_REFUND_APPROVE]), // permissions
    } as unknown as Reflector;
    const guard = new RbacGuard(reflector);

    tenantContextStorage.run({ correlationId: 'c1', institutionId: 'inst-1' }, () => {
      expect(() =>
        guard.canActivate(
          makeContext({
            userId: 'u1',
            role: RoleCode.STUDENT,
            permissions: [PERMISSIONS.FINANCE_READ],
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(
        guard.canActivate(
          makeContext({
            userId: 'u2',
            role: RoleCode.PRINCIPAL_ADMIN,
            permissions: [PERMISSIONS.FINANCE_REFUND_APPROVE],
          }),
        ),
      ).toBe(true);
    });
  });
});
