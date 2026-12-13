import { SetMetadata } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { PermissionCode } from './permissions.catalog';

export const ROLES_KEY = 'eduops_roles';
export const PERMISSIONS_KEY = 'eduops_permissions';
export const PUBLIC_KEY = 'eduops_is_public';
export const ALLOW_PLATFORM_ONLY_KEY = 'eduops_platform_only';

export const Roles = (...roles: RoleCode[]) => SetMetadata(ROLES_KEY, roles);
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
export const Public = () => SetMetadata(PUBLIC_KEY, true);
export const PlatformOnly = () => SetMetadata(ALLOW_PLATFORM_ONLY_KEY, true);
