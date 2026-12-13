import { ForbiddenException, Injectable } from '@nestjs/common';
import { InvoiceStatus, LeaveStatus, PaymentStatus, RoleCode, TicketStatus } from '@prisma/client';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { StorageService } from '../../platform/storage/storage.module';
import { NotificationService } from '../../platform/notifications/notification.module';

@Injectable()
export class DashboardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationService,
  ) {}

  async getSuperAdminDashboard() {
    const [
      totalInstitutions,
      activeInstitutions,
      pendingInstitutions,
      totalUsers,
      totalStudents,
      recentInstitutions,
    ] = await this.prisma.withTenant(
      (tx) =>
        Promise.all([
          tx.institution.count(),
          tx.institution.count({ where: { status: 'ACTIVE' } }),
          tx.institution.count({ where: { status: 'PENDING_APPROVAL' } }),
          tx.user.count(),
          tx.student.count(),
          tx.institution.findMany({
            take: 10,
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              code: true,
              name: true,
              institutionType: true,
              status: true,
              city: true,
              state: true,
              createdAt: true,
            },
          }),
        ]),
      null,
      true,
    );

    return {
      kpis: {
        totalInstitutions,
        activeInstitutions,
        pendingInstitutions,
        totalUsers,
        totalStudents,
      },
      integrationHealth: {
        storage: this.storage.getHealthStatus(),
        notifications: this.notifications.getProviderStatuses(),
      },
      recentInstitutions,
    };
  }

  async getPrincipalDashboard(institutionId: string) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    return this.prisma.withTenant(async (tx) => {
      const [
        totalStudents,
        totalFaculty,
        pendingAdmissions,
        collectedAgg,
        outstandingAgg,
        pendingApprovals,
        openComplaints,
        todayRecords,
        recentCirculars,
      ] = await Promise.all([
        tx.student.count({ where: { institutionId, status: 'ACTIVE' } }),
        tx.employee.count({ where: { institutionId, employeeType: 'TEACHING', status: 'ACTIVE' } }),
        tx.admissionApplication.count({
          where: { institutionId, status: { in: ['SUBMITTED', 'DOC_VERIFICATION'] } },
        }),
        tx.paymentTransaction.aggregate({
          where: { institutionId, status: PaymentStatus.CAPTURED },
          _sum: { amountPaise: true },
        }),
        tx.feeInvoice.aggregate({
          where: { institutionId, status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] } },
          _sum: { amountPaise: true, paidPaise: true },
        }),
        tx.workflowStepTask.count({ where: { institutionId, status: 'PENDING' } }),
        tx.maintenanceTicket.count({
          where: { institutionId, status: { in: [TicketStatus.OPEN, TicketStatus.ASSIGNED, TicketStatus.ESCALATED] } },
        }),
        tx.attendanceRecord.findMany({
          where: { institutionId, session: { attendanceDate: today } },
          select: { status: true },
        }),
        tx.circular.findMany({
          where: { institutionId },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, title: true, publishedAt: true },
        }),
      ]);

      const presentCount = todayRecords.filter(
        (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY',
      ).length;
      const todayAttendancePct =
        todayRecords.length > 0 ? Math.round((presentCount / todayRecords.length) * 1000) / 10 : null;

      const outstandingPaise =
        Number(outstandingAgg._sum.amountPaise || 0n) -
        Number(outstandingAgg._sum.paidPaise || 0n);

      return {
        kpis: {
          totalStudents,
          totalFaculty,
          todayAttendancePct,
          todayMarkedCount: todayRecords.length,
          pendingAdmissions,
          feeCollectedInr: Math.round(Number(collectedAgg._sum.amountPaise || 0n) / 100),
          outstandingFeesInr: Math.round(Math.max(0, outstandingPaise) / 100),
          pendingApprovals,
          openComplaints,
        },
        recentCirculars,
      };
    }, institutionId);
  }

  async getTeacherDashboard(institutionId: string, userId: string) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    return this.prisma.withTenant(async (tx) => {
      const emp = await tx.employee.findFirst({ where: { institutionId, userId } });
      if (!emp) {
        return {
          kpis: { assignedClasses: 0, attendancePendingToday: 0, pendingLeaveRequests: 0 },
          allocations: [],
          myLeaves: [],
        };
      }

      const allocations = await tx.classSubjectAllocation.findMany({
        where: { institutionId, facultyEmployeeId: emp.id },
        include: {
          sectionBatch: { include: { programClass: true, _count: { select: { students: true } } } },
          subjectCourse: true,
        },
      });

      const sectionIds = [...new Set(allocations.map((a) => a.sectionBatchId))];
      const markedToday = sectionIds.length
        ? await tx.attendanceSession.findMany({
            where: { institutionId, attendanceDate: today, sectionBatchId: { in: sectionIds } },
            select: { sectionBatchId: true },
          })
        : [];
      const markedSet = new Set(markedToday.map((s) => s.sectionBatchId));

      const myLeaves = await tx.leaveApplication.findMany({
        where: { institutionId, employeeId: emp.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
      });

      return {
        kpis: {
          assignedClasses: allocations.length,
          attendancePendingToday: sectionIds.filter((id) => !markedSet.has(id)).length,
          pendingLeaveRequests: myLeaves.filter((l) => l.status === LeaveStatus.PENDING).length,
        },
        allocations: allocations.map((a) => ({
          allocationId: a.id,
          sectionId: a.sectionBatchId,
          className: `${a.sectionBatch.programClass.name} - ${a.sectionBatch.name}`,
          subjectName: a.subjectCourse.name,
          subjectCode: a.subjectCourse.code,
          studentCount: a.sectionBatch._count.students,
          attendanceMarkedToday: markedSet.has(a.sectionBatchId),
        })),
        myLeaves,
      };
    }, institutionId);
  }

  async getStudentDashboard(institutionId: string, userId: string) {
    return this.prisma.withTenant(async (tx) => {
      const student = await tx.student.findFirst({
        where: { institutionId, userId },
        include: {
          currentProgramClass: true,
          currentSection: true,
        },
      });
      if (!student) {
        return { student: null, kpis: {}, recentCirculars: [] };
      }

      return this.buildStudentSummary(tx, institutionId, student);
    }, institutionId);
  }

  async getParentDashboard(institutionId: string, userId: string, requestedStudentId?: string) {
    return this.prisma.withTenant(async (tx) => {
      const links = await tx.studentParentLink.findMany({
        where: { institutionId, parentUserId: userId },
        include: {
          student: {
            include: {
              currentProgramClass: true,
              currentSection: true,
            },
          },
        },
      });

      if (links.length === 0) {
        return { children: [], activeChild: null, kpis: {} };
      }

      const selectedLink = requestedStudentId
        ? links.find((l) => l.studentId === requestedStudentId)
        : links[0];

      if (!selectedLink) {
        throw new ForbiddenException({
          code: 'ABAC_CHILD_SCOPE_DENIED',
          message: 'Parent is not linked to the requested student',
        });
      }

      const summary = await this.buildStudentSummary(tx, institutionId, selectedLink.student);

      const transportAssignment = selectedLink.canTrackTransport
        ? await tx.studentTransportAssignment.findFirst({
            where: { institutionId, studentId: selectedLink.studentId },
            include: { route: { include: { vehicle: true } } },
          })
        : null;

      return {
        children: links.map((l) => ({
          id: l.student.id,
          fullName: `${l.student.firstName} ${l.student.lastName}`,
          admissionNumber: l.student.admissionNumber,
          className: l.student.currentProgramClass?.name || null,
          sectionName: l.student.currentSection?.name || null,
          relationship: l.relationship,
        })),
        activeChild: summary,
        transport: transportAssignment
          ? {
              routeName: transportAssignment.route.routeName,
              stopName: transportAssignment.stopName,
              vehicleRegNo: transportAssignment.route.vehicle.registrationNo,
              driverName: transportAssignment.route.vehicle.driverName,
            }
          : null,
      };
    }, institutionId);
  }

  async getFinanceDashboard(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const [collected, invoices, pendingRefundOrConcession, recentPayments] = await Promise.all([
        tx.paymentTransaction.aggregate({
          where: { institutionId, status: PaymentStatus.CAPTURED },
          _sum: { amountPaise: true },
          _count: true,
        }),
        tx.feeInvoice.aggregate({
          where: { institutionId, status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] } },
          _sum: { amountPaise: true, paidPaise: true },
          _count: true,
        }),
        tx.workflowStepTask.count({
          where: { institutionId, status: 'PENDING', assignedRole: RoleCode.FINANCE_ACCOUNTANT },
        }),
        tx.paymentTransaction.findMany({
          where: { institutionId },
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: { student: { select: { firstName: true, lastName: true, admissionNumber: true } } },
        }),
      ]);

      const outstandingPaise =
        Number(invoices._sum.amountPaise || 0n) - Number(invoices._sum.paidPaise || 0n);

      return {
        kpis: {
          totalCollectedInr: Math.round(Number(collected._sum.amountPaise || 0n) / 100),
          capturedTransactions: collected._count,
          outstandingFeesInr: Math.round(Math.max(0, outstandingPaise) / 100),
          unpaidInvoicesCount: invoices._count,
          pendingFinanceApprovals: pendingRefundOrConcession,
        },
        recentPayments: recentPayments.map((p) => ({
          id: p.id,
          receiptNumber: p.receiptNumber,
          amountInr: Math.round(Number(p.amountPaise) / 100),
          paymentMode: p.paymentMode,
          status: p.status,
          reconciled: p.reconciled,
          studentName: `${p.student.firstName} ${p.student.lastName}`,
          paidAt: p.paidAt,
        })),
      };
    }, institutionId);
  }

  async getHrDashboard(institutionId: string) {
    const in60Days = new Date(Date.now() + 60 * 86400 * 1000);
    return this.prisma.withTenant(async (tx) => {
      const [totalEmployees, teachingStaff, pendingStaffLeaves, expiringContracts] =
        await Promise.all([
          tx.employee.count({ where: { institutionId, status: 'ACTIVE' } }),
          tx.employee.count({ where: { institutionId, employeeType: 'TEACHING', status: 'ACTIVE' } }),
          tx.leaveApplication.count({
            where: { institutionId, applicantType: 'EMPLOYEE', status: LeaveStatus.PENDING },
          }),
          tx.employee.count({
            where: {
              institutionId,
              status: 'ACTIVE',
              contractEndAt: { lte: in60Days, gte: new Date() },
            },
          }),
        ]);

      return {
        kpis: {
          totalEmployees,
          teachingStaff,
          nonTeachingStaff: totalEmployees - teachingStaff,
          pendingStaffLeaves,
          contractsExpiringIn60Days: expiringContracts,
        },
      };
    }, institutionId);
  }

  async getTransportDashboard(institutionId: string) {
    const in30Days = new Date(Date.now() + 30 * 86400 * 1000);
    return this.prisma.withTenant(async (tx) => {
      const [totalVehicles, totalRoutes, assignedStudents, expiringVehicleDocs, routes] =
        await Promise.all([
          tx.vehicle.count({ where: { institutionId, status: 'ACTIVE' } }),
          tx.transportRoute.count({ where: { institutionId } }),
          tx.studentTransportAssignment.count({ where: { institutionId } }),
          tx.vehicle.count({
            where: {
              institutionId,
              OR: [
                { insuranceExpiresAt: { lte: in30Days } },
                { fitnessExpiresAt: { lte: in30Days } },
              ],
            },
          }),
          tx.transportRoute.findMany({
            where: { institutionId },
            include: { vehicle: true, _count: { select: { assignments: true } } },
          }),
        ]);

      return {
        kpis: {
          totalVehicles,
          totalRoutes,
          assignedStudents,
          expiringVehicleDocs,
        },
        routes: routes.map((r) => ({
          id: r.id,
          routeName: r.routeName,
          vehicleRegNo: r.vehicle.registrationNo,
          driverName: r.vehicle.driverName,
          capacity: r.vehicle.capacity,
          assignedCount: r._count.assignments,
        })),
      };
    }, institutionId);
  }

  async getLibraryDashboard(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const [titlesCount, copiesAgg, issuedCount, overdueCount, fineAgg] = await Promise.all([
        tx.libraryBook.count({ where: { institutionId } }),
        tx.libraryBook.aggregate({
          where: { institutionId },
          _sum: { totalCopies: true, availableCopies: true },
        }),
        tx.libraryTransaction.count({ where: { institutionId, status: 'ISSUED' } }),
        tx.libraryTransaction.count({
          where: { institutionId, status: { in: ['ISSUED', 'OVERDUE'] }, dueAt: { lt: new Date() } },
        }),
        tx.libraryTransaction.aggregate({
          where: { institutionId },
          _sum: { finePaise: true },
        }),
      ]);

      return {
        kpis: {
          catalogTitles: titlesCount,
          totalCopies: copiesAgg._sum.totalCopies || 0,
          availableCopies: copiesAgg._sum.availableCopies || 0,
          activeIssues: issuedCount,
          overdueBooks: overdueCount,
          totalFinesInr: Math.round(Number(fineAgg._sum.finePaise || 0n) / 100),
        },
      };
    }, institutionId);
  }

  private async buildStudentSummary(
    tx: Parameters<Parameters<PrismaService['withTenant']>[0]>[0],
    institutionId: string,
    student: {
      id: string;
      firstName: string;
      lastName: string;
      admissionNumber: string;
      currentProgramClass: { name: string } | null;
      currentSection: { name: string } | null;
    },
  ) {
    const [attRecords, invoices, recentCirculars, activeBooks] = await Promise.all([
      tx.attendanceRecord.findMany({
        where: { institutionId, studentId: student.id },
        select: { status: true },
      }),
      tx.feeInvoice.findMany({
        where: { institutionId, studentId: student.id },
        select: { id: true, title: true, amountPaise: true, paidPaise: true, dueDate: true, status: true },
      }),
      tx.circular.findMany({
        where: { institutionId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, title: true, publishedAt: true },
      }),
      tx.libraryTransaction.count({
        where: { institutionId, studentId: student.id, status: { in: ['ISSUED', 'OVERDUE'] } },
      }),
    ]);

    const present = attRecords.filter(
      (r) => r.status === 'PRESENT' || r.status === 'LATE' || r.status === 'ON_DUTY',
    ).length;
    const attendancePct =
      attRecords.length > 0 ? Math.round((present / attRecords.length) * 1000) / 10 : 100;

    const outstandingPaise = invoices.reduce(
      (acc, inv) => acc + Math.max(0, Number(inv.amountPaise - inv.paidPaise)),
      0,
    );

    return {
      student: {
        id: student.id,
        fullName: `${student.firstName} ${student.lastName}`,
        admissionNumber: student.admissionNumber,
        className: student.currentProgramClass?.name || null,
        sectionName: student.currentSection?.name || null,
      },
      kpis: {
        attendancePct,
        totalSessions: attRecords.length,
        outstandingFeesInr: Math.round(outstandingPaise / 100),
        activeLibraryBooks: activeBooks,
      },
      invoices: invoices.map((i) => ({
        id: i.id,
        title: i.title,
        dueInr: Math.round(Number(i.amountPaise - i.paidPaise) / 100),
        dueDate: i.dueDate,
        status: i.status,
      })),
      recentCirculars,
    };
  }
}
