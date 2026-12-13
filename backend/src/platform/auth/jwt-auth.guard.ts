import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { RoleCode } from '@prisma/client';
import { PUBLIC_KEY } from '../rbac/rbac.decorators';
import { AbacScope, getTenantContext } from '../../common/context/tenant.context';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const ok = (await super.canActivate(context)) as boolean;
    if (ok) {
      const req = context.switchToHttp().getRequest();
      const user = req.user as {
        userId: string;
        institutionId: string | null;
        campusId: string | null;
        role: string;
        permissions: string[];
        abacScope: AbacScope;
      };
      const store = getTenantContext();
      if (store && user) {
        store.userId = user.userId;
        store.institutionId = user.institutionId;
        store.campusId = user.campusId;
        store.role = user.role;
        store.permissions = user.permissions;
        store.abacScope = user.abacScope;
        store.bypassRls = user.role === RoleCode.SUPER_ADMIN;
      }
    }
    return ok;
  }
}
