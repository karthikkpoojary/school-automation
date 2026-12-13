import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RoleCode } from '@prisma/client';
import {
  ALLOW_PLATFORM_ONLY_KEY,
  PERMISSIONS_KEY,
  PUBLIC_KEY,
  ROLES_KEY,
} from './rbac.decorators';
import { PermissionCode } from './permissions.catalog';
import { getTenantContext } from '../../common/context/tenant.context';

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user as
      | {
          userId: string;
          role: RoleCode;
          institutionId?: string | null;
          permissions: string[];
        }
      | undefined;

    if (!user) {
      throw new ForbiddenException({
        code: 'AUTH_CONTEXT_MISSING',
        message: 'Authenticated user context is required',
      });
    }

    const platformOnly = this.reflector.getAllAndOverride<boolean>(ALLOW_PLATFORM_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (platformOnly && user.role !== RoleCode.SUPER_ADMIN) {
      throw new ForbiddenException({
        code: 'SUPER_ADMIN_REQUIRED',
        message: 'Platform administrator access required',
      });
    }

    const tenantCtx = getTenantContext();
    if (!platformOnly && user.role !== RoleCode.SUPER_ADMIN && !tenantCtx?.institutionId) {
      throw new ForbiddenException({
        code: 'INSTITUTION_CONTEXT_REQUIRED',
        message: 'An active institution context is required',
      });
    }

    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredRoles?.length && !requiredRoles.includes(user.role)) {
      throw new ForbiddenException({
        code: 'ROLE_FORBIDDEN',
        message: `Role ${user.role} is not authorised for this resource`,
      });
    }

    const requiredPerms = this.reflector.getAllAndOverride<PermissionCode[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredPerms?.length) {
      const userPerms = new Set(user.permissions || []);
      const missing = requiredPerms.filter((p) => !userPerms.has(p));
      if (missing.length > 0) {
        throw new ForbiddenException({
          code: 'PERMISSION_DENIED',
          message: `Missing required permission(s): ${missing.join(', ')}`,
        });
      }
    }

    return true;
  }
}
