import { AsyncLocalStorage } from 'node:async_hooks';

export interface AbacScope {
  assignedSectionIds?: string[];
  linkedStudentIds?: string[];
  departmentIds?: string[];
  hostelBuildingIds?: string[];
  sensitiveGrievanceAccess?: boolean;
}

export interface TenantRequestContext {
  correlationId: string;
  userId?: string;
  institutionId?: string | null;
  campusId?: string | null;
  role?: string;
  permissions?: string[];
  abacScope?: AbacScope;
  bypassRls?: boolean;
  ipAddress?: string;
}

export const tenantContextStorage = new AsyncLocalStorage<TenantRequestContext>();

export function getTenantContext(): TenantRequestContext | undefined {
  return tenantContextStorage.getStore();
}

export function requireInstitutionId(): string {
  const ctx = getTenantContext();
  if (!ctx?.institutionId) {
    throw new Error('Institution tenant context is missing for scoped operation');
  }
  return ctx.institutionId;
}
