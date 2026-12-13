import { ForbiddenException, Injectable } from '@nestjs/common';
import { RoleCode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getTenantContext } from '../../common/context/tenant.context';

@Injectable()
export class AbacPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves student IDs a user is authorised to inspect based on Role + ABAC links.
   * Returns null when the role has full institutional read access.
   */
  async getAuthorisedStudentScope(
    userId: string,
    role: RoleCode,
    institutionId: string,
  ): Promise<string[] | null> {
    if (
      role === RoleCode.PRINCIPAL_ADMIN ||
      role === RoleCode.FINANCE_ACCOUNTANT ||
      role === RoleCode.LIBRARIAN
    ) {
      return null; // Full institution student roster access (masked fields applied per DTO)
    }

    return this.prisma.withTenant(async (tx) => {
      if (role === RoleCode.STUDENT) {
        const self = await tx.student.findFirst({
          where: { userId, institutionId },
          select: { id: true },
        });
        return self ? [self.id] : [];
      }

      if (role === RoleCode.PARENT) {
        const links = await tx.studentParentLink.findMany({
          where: { parentUserId: userId, institutionId },
          select: { studentId: true },
        });
        return links.map((l) => l.studentId);
      }

      if (role === RoleCode.TEACHER_FACULTY) {
        const emp = await tx.employee.findFirst({
          where: { userId, institutionId },
          select: { id: true },
        });
        if (!emp) return [];
        const allocations = await tx.classSubjectAllocation.findMany({
          where: { facultyEmployeeId: emp.id, institutionId },
          select: { sectionBatchId: true },
        });
        const sectionIds = [...new Set(allocations.map((a) => a.sectionBatchId))];
        if (sectionIds.length === 0) return [];
        const students = await tx.student.findMany({
          where: { institutionId, currentSectionId: { in: sectionIds } },
          select: { id: true },
        });
        return students.map((s) => s.id);
      }

      if (role === RoleCode.TRANSPORT_MANAGER) {
        const assignments = await tx.studentTransportAssignment.findMany({
          where: { institutionId },
          select: { studentId: true },
        });
        return assignments.map((a) => a.studentId);
      }

      return [];
    }, institutionId);
  }

  async assertCanAccessStudent(studentId: string): Promise<void> {
    const ctx = getTenantContext();
    if (!ctx?.userId || !ctx.role || !ctx.institutionId) {
      throw new ForbiddenException('Missing authorisation context');
    }
    const scope = await this.getAuthorisedStudentScope(
      ctx.userId,
      ctx.role as RoleCode,
      ctx.institutionId,
    );
    if (scope !== null && !scope.includes(studentId)) {
      throw new ForbiddenException({
        code: 'ABAC_STUDENT_SCOPE_DENIED',
        message: 'You are not authorised to access this student record',
      });
    }
  }

  async assertCanAccessGrievance(grievanceId: string): Promise<void> {
    const ctx = getTenantContext();
    if (!ctx?.userId || !ctx.role || !ctx.institutionId) {
      throw new ForbiddenException('Missing authorisation context');
    }
    const grievance = await this.prisma.withTenant(
      (tx) =>
        tx.grievance.findFirst({
          where: { id: grievanceId, institutionId: ctx.institutionId! },
        }),
      ctx.institutionId,
    );
    if (!grievance) {
      throw new ForbiddenException({
        code: 'GRIEVANCE_NOT_FOUND_OR_DENIED',
        message: 'Grievance not accessible',
      });
    }
    if (grievance.submittedById === ctx.userId || grievance.assignedOfficerId === ctx.userId) {
      return;
    }
    if (grievance.isSensitive && !ctx.abacScope?.sensitiveGrievanceAccess) {
      throw new ForbiddenException({
        code: 'SENSITIVE_GRIEVANCE_RESTRICTED',
        message: 'Restricted sensitive grievance requires committee assignment',
      });
    }
    if (!grievance.isSensitive && ctx.role === RoleCode.PRINCIPAL_ADMIN) {
      return;
    }
    throw new ForbiddenException({
      code: 'ABAC_GRIEVANCE_DENIED',
      message: 'You are not authorised to inspect this grievance',
    });
  }
}
