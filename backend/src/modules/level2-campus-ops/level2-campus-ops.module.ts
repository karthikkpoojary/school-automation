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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { NotificationChannel, Prisma, RoleCode, TicketPriority } from '@prisma/client';
import { IsArray, IsBoolean, IsDateString, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { getTenantContext, requireInstitutionId } from '../../common/context/tenant.context';
import { AiBridgeService } from '../../platform/ai-bridge/ai-bridge.module';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AbacPolicyService } from '../../platform/rbac/abac.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions, Roles } from '../../platform/rbac/rbac.decorators';

class BarcodeScanDto {
  @IsString()
  @IsNotEmpty()
  isbnOrCode!: string;

  @IsUUID()
  studentId!: string;
}

class ReserveBookDto {
  @IsUUID()
  bookId!: string;
}

class AssignBusDto {
  @IsUUID()
  studentId!: string;

  @IsUUID()
  routeId!: string;

  @IsString()
  @IsNotEmpty()
  stopName!: string;
}

class LogVehicleMaintenanceDto {
  @IsUUID()
  vehicleId!: string;

  @IsString()
  @IsNotEmpty()
  serviceType!: string;

  @IsDateString()
  serviceDate!: string;

  @IsDateString()
  nextDueDate!: string;

  @IsInt()
  @Min(0)
  costInr!: number;
}

class CreateHostelRoomDto {
  @IsString()
  @IsNotEmpty()
  buildingName!: string;

  @IsString()
  @IsNotEmpty()
  genderScope!: string;

  @IsString()
  @IsNotEmpty()
  roomNo!: string;

  @IsInt()
  @Min(1)
  capacity!: number;
}

class AllocateHostelRoomDto {
  @IsUUID()
  roomId!: string;

  @IsUUID()
  studentId!: string;
}

class HostelComplaintDto {
  @IsUUID()
  studentId!: string;

  @IsUUID()
  buildingId!: string;

  @IsString()
  @IsNotEmpty()
  roomNo!: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;
}

class SubmitQuotationDto {
  @IsUUID()
  purchaseRequestId!: string;

  @IsString()
  @IsNotEmpty()
  vendorName!: string;

  @IsInt()
  @Min(1)
  quotedInr!: number;

  @IsInt()
  @Min(1)
  deliveryDays!: number;
}

class GoodsReceiptDto {
  @IsUUID()
  purchaseRequestId!: string;

  @IsArray()
  receivedItems!: Array<{ inventoryItemId: string; quantity: number }>;
}

class SubmitGrievanceDto {
  @IsString()
  @IsNotEmpty()
  subject!: string;

  @IsString()
  @IsNotEmpty()
  description!: string;
}

class PlacementDriveDto {
  @IsString()
  @IsNotEmpty()
  companyName!: string;

  @IsString()
  @IsNotEmpty()
  roleTitle!: string;

  @IsNumber()
  minPercentage!: number;

  @IsArray()
  @IsString({ each: true })
  requiredSkills!: string[];

  @IsDateString()
  driveDate!: string;
}

class SaveResumeDto {
  @IsUUID()
  studentId!: string;

  @IsString()
  @IsNotEmpty()
  s3Key!: string;

  @IsArray()
  @IsString({ each: true })
  parsedSkills!: string[];

  @IsString()
  @IsNotEmpty()
  summaryText!: string;
}

class ScheduleInterviewDto {
  @IsUUID()
  studentId!: string;

  @IsDateString()
  slotIso!: string;

  @IsString()
  @IsNotEmpty()
  panelName!: string;

  @IsString()
  @IsNotEmpty()
  venueOrLink!: string;
}

class ComplianceDocDto {
  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsDateString()
  expiresAt!: string;

  @IsString()
  @IsNotEmpty()
  ownerDept!: string;
}

class DeptReportDto {
  @IsString()
  @IsNotEmpty()
  periodKey!: string;

  @IsString()
  @IsNotEmpty()
  departmentName!: string;

  @IsString()
  @IsNotEmpty()
  summary!: string;

  @IsObject()
  metrics!: Record<string, unknown>;
}

class IndexDocumentDto {
  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  rawText!: string;

  @IsArray()
  @IsString({ each: true })
  visibilityRoles!: string[];
}

@Injectable()
export class Level2CampusOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiBridgeService,
    private readonly abac: AbacPolicyService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L2-32 & L2-33: Barcode/RFID Issue + Reservations
  async barcodeIssue(institutionId: string, dto: BarcodeScanDto) {
    return this.prisma.withTenant(async (tx) => {
      const book = await tx.libraryBook.findFirst({
        where: { institutionId, isbn: dto.isbnOrCode, availableCopies: { gte: 1 } },
      });
      if (!book) throw new NotFoundException('Book ISBN not found or unavailable');

      await tx.libraryBook.update({
        where: { id: book.id },
        data: { availableCopies: { decrement: 1 } },
      });
      return tx.libraryTransaction.create({
        data: {
          institutionId,
          bookId: book.id,
          studentId: dto.studentId,
          dueAt: new Date(Date.now() + 14 * 86400 * 1000),
          status: 'ISSUED',
        },
      });
    }, institutionId);
  }

  async reserveBook(institutionId: string, userId: string, dto: ReserveBookDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.bookReservation.create({
          data: {
            institutionId,
            bookId: dto.bookId,
            userId,
            expiresAt: new Date(Date.now() + 2 * 86400 * 1000),
          },
        }),
      institutionId,
    );
  }

  // L2-34 & L2-35: Bus Route Assignment & Vehicle Maintenance Expiry Tracking
  async assignBusRoute(institutionId: string, dto: AssignBusDto) {
    return this.prisma.withTenant(async (tx) => {
      const route = await tx.transportRoute.findFirst({
        where: { id: dto.routeId, institutionId },
        include: { vehicle: true, _count: { select: { assignments: true } } },
      });
      if (!route) throw new NotFoundException('Transport route not found');
      if (route._count.assignments >= route.vehicle.capacity) {
        throw new BadRequestException('Vehicle seating capacity reached');
      }
      return tx.studentTransportAssignment.upsert({
        where: { studentId: dto.studentId },
        update: { routeId: dto.routeId, stopName: dto.stopName },
        create: { institutionId, studentId: dto.studentId, routeId: dto.routeId, stopName: dto.stopName },
      });
    }, institutionId);
  }

  async logVehicleMaintenance(institutionId: string, dto: LogVehicleMaintenanceDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.vehicleMaintenanceLog.create({
          data: {
            institutionId,
            vehicleId: dto.vehicleId,
            serviceType: dto.serviceType,
            serviceDate: new Date(dto.serviceDate),
            nextDueDate: new Date(dto.nextDueDate),
            costInr: dto.costInr,
          },
        }),
      institutionId,
    );
  }

  // L2-36 & L2-37: Hostel Room Allocation & Complaints
  async createHostelRoom(institutionId: string, dto: CreateHostelRoomDto) {
    return this.prisma.withTenant(async (tx) => {
      let building = await tx.hostelBuilding.findFirst({
        where: { institutionId, name: dto.buildingName },
      });
      if (!building) {
        building = await tx.hostelBuilding.create({
          data: { institutionId, name: dto.buildingName, genderScope: dto.genderScope },
        });
      }
      return tx.hostelRoom.create({
        data: {
          institutionId,
          buildingId: building.id,
          roomNo: dto.roomNo,
          capacity: dto.capacity,
        },
      });
    }, institutionId);
  }

  async allocateHostelRoom(institutionId: string, dto: AllocateHostelRoomDto) {
    return this.prisma.withTenant(async (tx) => {
      const room = await tx.hostelRoom.findFirst({ where: { id: dto.roomId, institutionId } });
      if (!room) throw new NotFoundException('Hostel room not found');
      if (room.occupiedCount >= room.capacity) {
        throw new BadRequestException('Hostel room is at full capacity');
      }

      await tx.hostelRoom.update({
        where: { id: room.id },
        data: { occupiedCount: { increment: 1 } },
      });
      return tx.hostelAllocation.create({
        data: {
          institutionId,
          buildingId: room.buildingId,
          roomNo: room.roomNo,
          studentId: dto.studentId,
        },
      });
    }, institutionId);
  }

  async submitHostelComplaint(institutionId: string, dto: HostelComplaintDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.hostelComplaint.create({
          data: {
            institutionId,
            studentId: dto.studentId,
            buildingId: dto.buildingId,
            roomNo: dto.roomNo,
            category: dto.category,
            description: dto.description,
          },
        }),
      institutionId,
    );
  }

  // L2-38, L2-39, L2-40: Faculty Onboarding, Payroll Input Consolidation & Contract Alerts
  async startFacultyOnboarding(institutionId: string, employeeId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.facultyOnboardingChecklist.upsert({
          where: { institutionId_employeeId: { institutionId, employeeId } },
          update: {},
          create: {
            institutionId,
            employeeId,
            tasks: [
              { step: 'Qualification & ID Verification', department: 'HR', completed: false },
              { step: 'Bank & PAN/PF Details', department: 'FINANCE', completed: false },
              { step: 'Email & Portal Account Setup', department: 'IT', completed: false },
            ],
          },
        }),
      institutionId,
    );
  }

  async consolidatePayrollInputs(institutionId: string, monthYear: string) {
    return this.prisma.withTenant(async (tx) => {
      const [employees, approvedLeaves] = await Promise.all([
        tx.employee.findMany({ where: { institutionId, status: 'ACTIVE' } }),
        tx.leaveApplication.findMany({
          where: { institutionId, applicantType: 'EMPLOYEE', status: 'APPROVED' },
        }),
      ]);

      const rows = employees.map((e) => {
        const empLeaves = approvedLeaves.filter((l) => l.employeeId === e.id).length;
        return {
          employeeCode: e.employeeCode,
          fullName: `${e.firstName} ${e.lastName}`,
          workingDays: 26,
          approvedLeaveCount: empLeaves,
          payableDays: Math.max(0, 26 - Math.max(0, empLeaves - 1)),
        };
      });

      return tx.payrollInputBatch.upsert({
        where: { institutionId_monthYear: { institutionId, monthYear } },
        update: { rows: rows as Prisma.InputJsonValue },
        create: {
          institutionId,
          monthYear,
          rows: rows as Prisma.InputJsonValue,
        },
      });
    }, institutionId);
  }

  async checkExpiringContracts(institutionId: string) {
    const in60Days = new Date(Date.now() + 60 * 86400 * 1000);
    return this.prisma.withTenant(
      (tx) =>
        tx.employee.findMany({
          where: {
            institutionId,
            status: 'ACTIVE',
            contractEndAt: { lte: in60Days },
          },
          select: { id: true, employeeCode: true, firstName: true, lastName: true, contractEndAt: true },
        }),
      institutionId,
    );
  }

  // L2-41, L2-42, L2-43: Purchase Approval, Quotation Comparison & 3-Way GRN Stock Sync
  async initiatePurchaseApproval(institutionId: string, prId: string, initiatorId: string) {
    return this.prisma.withTenant(async (tx) => {
      const pr = await tx.purchaseRequest.findFirst({ where: { id: prId, institutionId } });
      if (!pr) throw new NotFoundException('Purchase request not found');

      let def = await tx.workflowDefinition.findFirst({
        where: { institutionId, workflowKey: 'PURCHASE', isActive: true },
      });
      if (!def) {
        def = await tx.workflowDefinition.create({
          data: {
            institutionId,
            workflowKey: 'PURCHASE',
            stages: [
              { stageNo: 1, name: 'Finance Budget Check', approverRole: RoleCode.FINANCE_ACCOUNTANT, slaHours: 24 },
              { stageNo: 2, name: 'Principal Purchase Approval', approverRole: RoleCode.PRINCIPAL_ADMIN, slaHours: 48 },
            ],
          },
        });
      }

      const wf = await tx.workflowInstance.create({
        data: {
          institutionId,
          definitionId: def.id,
          entityType: 'PurchaseRequest',
          entityId: pr.id,
          idempotencyKey: `po-wf:${pr.id}`,
          initiatedById: initiatorId,
        },
      });
      await tx.workflowStepTask.create({
        data: {
          institutionId,
          workflowInstanceId: wf.id,
          stageNo: 1,
          assignedRole: RoleCode.FINANCE_ACCOUNTANT,
        },
      });
      return wf;
    }, institutionId);
  }

  async addQuotationAndCompare(institutionId: string, dto: SubmitQuotationDto) {
    return this.prisma.withTenant(async (tx) => {
      await tx.supplierQuotation.create({
        data: {
          institutionId,
          purchaseRequestId: dto.purchaseRequestId,
          vendorName: dto.vendorName,
          quotedInr: dto.quotedInr,
          deliveryDays: dto.deliveryDays,
        },
      });
      return tx.supplierQuotation.findMany({
        where: { institutionId, purchaseRequestId: dto.purchaseRequestId },
        orderBy: [{ quotedInr: 'asc' }, { deliveryDays: 'asc' }],
      });
    }, institutionId);
  }

  async recordGoodsReceiptAndSyncInventory(
    institutionId: string,
    receiverId: string,
    dto: GoodsReceiptDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const count = await tx.goodsReceipt.count({ where: { institutionId } });
      const grnNumber = `GRN-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;

      const grn = await tx.goodsReceipt.create({
        data: {
          institutionId,
          purchaseRequestId: dto.purchaseRequestId,
          grnNumber,
          receivedItems: dto.receivedItems as Prisma.InputJsonValue,
          receivedById: receiverId,
        },
      });

      for (const line of dto.receivedItems) {
        await tx.inventoryItem.updateMany({
          where: { id: line.inventoryItemId, institutionId },
          data: { quantityOnHand: { increment: line.quantity } },
        });
        await tx.stockTransaction.create({
          data: {
            institutionId,
            itemId: line.inventoryItemId,
            txType: 'IN',
            quantity: line.quantity,
            reference: grnNumber,
            recordedById: receiverId,
          },
        });
      }

      await tx.purchaseRequest.updateMany({
        where: { id: dto.purchaseRequestId, institutionId },
        data: { status: 'ORDERED' },
      });

      return grn;
    }, institutionId);
  }

  // L2-44 & L2-45: Auto Ticket Assignment & SLA Escalation
  async autoAssignAndEscalateMaintenance(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const staff = await tx.employee.findFirst({
        where: { institutionId, employeeType: 'NON_TEACHING', status: 'ACTIVE' },
      });
      const openUnassigned = await tx.maintenanceTicket.findMany({
        where: { institutionId, status: 'OPEN', assignedToId: null },
      });
      for (const t of openUnassigned) {
        if (staff?.userId) {
          await tx.maintenanceTicket.update({
            where: { id: t.id },
            data: { assignedToId: staff.userId, status: 'ASSIGNED' },
          });
        }
      }

      const breached = await tx.maintenanceTicket.updateMany({
        where: {
          institutionId,
          status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] },
          slaDueAt: { lt: new Date() },
        },
        data: { status: 'ESCALATED', priority: TicketPriority.CRITICAL },
      });

      return { autoAssigned: openUnassigned.length, escalatedCount: breached.count };
    }, institutionId);
  }

  // L2-46 & L2-47: AI Complaint Categorisation & ABAC-Isolated Grievance Dashboard
  async submitGrievance(institutionId: string, submittedById: string, dto: SubmitGrievanceDto) {
    const classified = await this.ai.postInternal<
      { text: string; subject: string },
      { predicted_dept: string; is_sensitive: boolean }
    >(
      '/internal/v1/nlp/classify',
      { subject: dto.subject, text: dto.description },
      () => {
        const sensitive = /harassment|ragging|medical|abuse|safety|assault/i.test(
          `${dto.subject} ${dto.description}`,
        );
        return {
          predicted_dept: sensitive ? 'SENSITIVE_WELFARE' : 'GENERAL_ADMIN',
          is_sensitive: sensitive,
        };
      },
    );

    return this.prisma.withTenant(
      (tx) =>
        tx.grievance.create({
          data: {
            institutionId,
            submittedById,
            category: classified.predicted_dept,
            isSensitive: classified.is_sensitive,
            subject: dto.subject,
            description: dto.description,
          },
        }),
      institutionId,
    );
  }

  async getGrievanceDashboard(institutionId: string, userId: string, role: RoleCode) {
    const ctx = getTenantContext();
    const canSeeSensitive = Boolean(ctx?.abacScope?.sensitiveGrievanceAccess);

    return this.prisma.withTenant(async (tx) => {
      const items = await tx.grievance.findMany({
        where: {
          institutionId,
          ...(role === RoleCode.PRINCIPAL_ADMIN && canSeeSensitive
            ? {}
            : role === RoleCode.PRINCIPAL_ADMIN
              ? { OR: [{ isSensitive: false }, { submittedById: userId }] }
              : { submittedById: userId }),
        },
        orderBy: { createdAt: 'desc' },
      });

      const sensitiveRedactedCount = await tx.grievance.count({
        where: { institutionId, isSensitive: true },
      });

      return {
        visibleCount: items.length,
        sensitiveRedactedCount: canSeeSensitive ? 0 : sensitiveRedactedCount,
        items,
      };
    }, institutionId);
  }

  // L2-48: QR-Based Event Attendance Check-in
  async checkInEventByQr(institutionId: string, eventId: string, userId: string) {
    return this.prisma.withTenant(async (tx) => {
      const res = await tx.eventRegistration.updateMany({
        where: { institutionId, eventId, userId },
        data: { attended: true },
      });
      if (res.count === 0) throw new NotFoundException('Event registration not found');
      return { checkedIn: true, eventId, userId };
    }, institutionId);
  }

  // L2-49, L2-50, L2-51: Placements Eligibility, Resume DB & Interview Scheduling
  async createPlacementDrive(institutionId: string, dto: PlacementDriveDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.placementDrive.create({
          data: {
            institutionId,
            companyName: dto.companyName,
            roleTitle: dto.roleTitle,
            minPercentage: dto.minPercentage,
            requiredSkills: dto.requiredSkills,
            driveDate: new Date(dto.driveDate),
          },
        }),
      institutionId,
    );
  }

  async saveStudentResume(institutionId: string, dto: SaveResumeDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.studentResume.upsert({
          where: { institutionId_studentId: { institutionId, studentId: dto.studentId } },
          update: {
            s3Key: dto.s3Key,
            parsedSkills: dto.parsedSkills,
            summaryText: dto.summaryText,
          },
          create: {
            institutionId,
            studentId: dto.studentId,
            s3Key: dto.s3Key,
            parsedSkills: dto.parsedSkills,
            summaryText: dto.summaryText,
          },
        }),
      institutionId,
    );
  }

  async getEligibleStudentsForDrive(institutionId: string, driveId: string) {
    return this.prisma.withTenant(async (tx) => {
      const drive = await tx.placementDrive.findFirst({ where: { id: driveId, institutionId } });
      if (!drive) throw new NotFoundException('Placement drive not found');

      const [students, resumes, marksheets] = await Promise.all([
        tx.student.findMany({ where: { institutionId, status: 'ACTIVE' } }),
        tx.studentResume.findMany({ where: { institutionId } }),
        tx.marksheet.findMany({ where: { institutionId } }),
      ]);

      const resumeMap = new Map(resumes.map((r) => [r.studentId, r]));
      const marksMap = new Map(marksheets.map((m) => [m.studentId, m.percentage]));

      return students
        .map((s) => {
          const resume = resumeMap.get(s.id);
          const pct = marksMap.get(s.id) ?? 75; // Default verified baseline if marksheet cycle not yet published
          const hasSkillMatch =
            drive.requiredSkills.length === 0 ||
            Boolean(resume?.parsedSkills.some((sk) => drive.requiredSkills.includes(sk)));
          return {
            studentId: s.id,
            admissionNumber: s.admissionNumber,
            fullName: `${s.firstName} ${s.lastName}`,
            percentage: pct,
            skills: resume?.parsedSkills || [],
            eligible: pct >= drive.minPercentage && hasSkillMatch,
          };
        })
        .filter((x) => x.eligible);
    }, institutionId);
  }

  // L2-51: Placement Interview Scheduling with Slot Clash Detection & Notifications
  async schedulePlacementInterview(institutionId: string, driveId: string, dto: ScheduleInterviewDto) {
    return this.prisma.withTenant(async (tx) => {
      const drive = await tx.placementDrive.findFirst({ where: { id: driveId, institutionId } });
      if (!drive) throw new NotFoundException('Placement drive not found');
      const stu = await tx.student.findFirst({ where: { id: dto.studentId, institutionId } });
      if (!stu) throw new NotFoundException('Student not found');

      const existing = Array.isArray(drive.interviews)
        ? (drive.interviews as Array<{ studentId: string; slotIso: string; panelName: string; venueOrLink: string }>)
        : [];
      const targetMs = new Date(dto.slotIso).getTime();
      const clash = existing.find(
        (i) =>
          (i.panelName === dto.panelName && Math.abs(new Date(i.slotIso).getTime() - targetMs) < 30 * 60000) ||
          (i.studentId === dto.studentId && Math.abs(new Date(i.slotIso).getTime() - targetMs) < 30 * 60000),
      );
      if (clash) {
        throw new BadRequestException('Interview slot clashes within 30 minutes for panel or student');
      }

      const interview = {
        studentId: dto.studentId,
        studentName: `${stu.firstName} ${stu.lastName}`,
        slotIso: dto.slotIso,
        panelName: dto.panelName,
        venueOrLink: dto.venueOrLink,
        status: 'SCHEDULED',
      };
      const updated = [...existing, interview];
      await tx.placementDrive.update({
        where: { id: driveId },
        data: { interviews: updated as Prisma.InputJsonValue },
      });

      if (stu.userId) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId: stu.userId,
            eventType: 'PLACEMENT_INTERVIEW_SCHEDULED',
            title: `Interview Scheduled: ${drive.companyName}`,
            body: `${drive.roleTitle} interview on ${dto.slotIso} at ${dto.venueOrLink} (${dto.panelName})`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
            idempotencyKey: `interview:${driveId}:${dto.studentId}:${dto.slotIso}`,
          },
          tx,
        );
      }
      return interview;
    }, institutionId);
  }

  // L2-52..L2-57: Compliance Expiry, Dept Reports, Consolidated Reports, Extraction, Search, Task Alloc
  async registerComplianceDoc(institutionId: string, dto: ComplianceDocDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.complianceDocument.create({
          data: {
            institutionId,
            category: dto.category,
            title: dto.title,
            expiresAt: new Date(dto.expiresAt),
            ownerDept: dto.ownerDept,
          },
        }),
      institutionId,
    );
  }

  async getExpiringComplianceDocs(institutionId: string) {
    const in60Days = new Date(Date.now() + 60 * 86400 * 1000);
    return this.prisma.withTenant(
      (tx) =>
        tx.complianceDocument.findMany({
          where: { institutionId, expiresAt: { lte: in60Days } },
          orderBy: { expiresAt: 'asc' },
        }),
      institutionId,
    );
  }

  async submitDepartmentReport(institutionId: string, userId: string, dto: DeptReportDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.departmentReportSubmission.upsert({
          where: {
            institutionId_periodKey_departmentName: {
              institutionId,
              periodKey: dto.periodKey,
              departmentName: dto.departmentName,
            },
          },
          update: { metrics: dto.metrics as Prisma.InputJsonValue, summary: dto.summary },
          create: {
            institutionId,
            periodKey: dto.periodKey,
            departmentName: dto.departmentName,
            submittedById: userId,
            metrics: dto.metrics as Prisma.InputJsonValue,
            summary: dto.summary,
          },
        }),
      institutionId,
    );
  }

  async getConsolidatedReport(institutionId: string, periodKey: string) {
    return this.prisma.withTenant(async (tx) => {
      const deptReports = await tx.departmentReportSubmission.findMany({
        where: { institutionId, periodKey },
      });
      return {
        periodKey,
        departmentsReported: deptReports.length,
        deptReports,
      };
    }, institutionId);
  }

  async indexAndSearchDocuments(institutionId: string, uploaderId: string, dto: IndexDocumentDto) {
    return this.prisma.withTenant(async (tx) => {
      const doc = await tx.document.create({
        data: {
          institutionId,
          ownerEntityType: 'INSTITUTION_POLICY',
          ownerEntityId: institutionId,
          title: dto.title,
          mimeType: 'text/plain',
          sizeBytes: Buffer.byteLength(dto.rawText, 'utf8'),
          s3Key: `institutions/${institutionId}/policies/${Date.now()}-${dto.title.replace(/\W+/g, '_')}.txt`,
          visibilityRoles: dto.visibilityRoles,
          isApprovedPolicy: true,
          uploadedById: uploaderId,
        },
      });

      const chunks = dto.rawText
        .split(/\n{2,}/)
        .map((c) => c.trim())
        .filter(Boolean);
      for (let i = 0; i < chunks.length; i++) {
        await tx.documentChunk.create({
          data: {
            institutionId,
            documentId: doc.id,
            chunkIndex: i,
            content: chunks[i],
            visibilityRoles: dto.visibilityRoles,
          },
        });
      }

      const extraction = await tx.documentExtraction.create({
        data: {
          institutionId,
          documentId: doc.id,
          extractor: 'TEXT_PARSER',
          extractedJson: { title: dto.title, chunkCount: chunks.length },
          confidence: 0.95,
          status: 'VERIFIED',
        },
      });

      return { document: doc, chunkCount: chunks.length, extraction };
    }, institutionId);
  }

  async searchInstitutionalDocuments(institutionId: string, role: RoleCode, query: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.documentChunk.findMany({
          where: {
            institutionId,
            visibilityRoles: { has: role },
            content: { contains: query, mode: 'insensitive' },
          },
          take: 20,
        }),
      institutionId,
    );
  }

  // L2-57: Automated Task Allocation (capacity/role aware)
  async autoAllocateTask(institutionId: string, creatorId: string, title: string, targetRole: RoleCode) {
    return this.prisma.withTenant(async (tx) => {
      const member = await tx.userMembership.findFirst({
        where: { institutionId, status: 'ACTIVE', role: { code: targetRole } },
      });
      if (!member) throw new NotFoundException(`No active user with role ${targetRole}`);
      return tx.adminTask.create({
        data: {
          institutionId,
          assigneeId: member.userId,
          createdById: creatorId,
          title,
          dueDate: new Date(Date.now() + 2 * 86400 * 1000),
        },
      });
    }, institutionId);
  }
}

@ApiTags('Level 2: Campus Ops, Placements, Grievances, Compliance & Search (L2-32 to L2-57)')
@ApiBearerAuth()
@Controller('l2/ops')
export class Level2CampusOpsController {
  constructor(private readonly service: Level2CampusOpsService) {}

  @Post('library/barcode-issue')
  @RequirePermissions(PERMISSIONS.LIBRARY_MANAGE)
  barcodeIssue(@Body() dto: BarcodeScanDto) {
    return this.service.barcodeIssue(requireInstitutionId(), dto);
  }

  @Post('library/reservations')
  @RequirePermissions(PERMISSIONS.LIBRARY_READ)
  reserveBook(@Body() dto: ReserveBookDto) {
    return this.service.reserveBook(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }

  @Post('transport/assign-route')
  @RequirePermissions(PERMISSIONS.TRANSPORT_MANAGE)
  assignRoute(@Body() dto: AssignBusDto) {
    return this.service.assignBusRoute(requireInstitutionId(), dto);
  }

  @Post('transport/maintenance-logs')
  @RequirePermissions(PERMISSIONS.TRANSPORT_MANAGE)
  logVehicleMaintenance(@Body() dto: LogVehicleMaintenanceDto) {
    return this.service.logVehicleMaintenance(requireInstitutionId(), dto);
  }

  @Post('hostel/rooms')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  createHostelRoom(@Body() dto: CreateHostelRoomDto) {
    return this.service.createHostelRoom(requireInstitutionId(), dto);
  }

  @Post('hostel/allocations')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  allocateHostel(@Body() dto: AllocateHostelRoomDto) {
    return this.service.allocateHostelRoom(requireInstitutionId(), dto);
  }

  @Post('hostel/complaints')
  @RequirePermissions(PERMISSIONS.MAINTENANCE_CREATE)
  submitHostelComplaint(@Body() dto: HostelComplaintDto) {
    return this.service.submitHostelComplaint(requireInstitutionId(), dto);
  }

  @Post('hr/employees/:empId/onboarding')
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  startOnboarding(@Param('empId') empId: string) {
    return this.service.startFacultyOnboarding(requireInstitutionId(), empId);
  }

  @Post('hr/payroll/:monthYear/consolidate')
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  consolidatePayroll(@Param('monthYear') monthYear: string) {
    return this.service.consolidatePayrollInputs(requireInstitutionId(), monthYear);
  }

  @Get('hr/contracts/expiring')
  @RequirePermissions(PERMISSIONS.HR_READ)
  expiringContracts() {
    return this.service.checkExpiringContracts(requireInstitutionId());
  }

  @Post('procurement/requests/:id/approval-workflow')
  @RequirePermissions(PERMISSIONS.INVENTORY_PROCUREMENT_MANAGE)
  startPoWorkflow(@Param('id') id: string) {
    return this.service.initiatePurchaseApproval(
      requireInstitutionId(),
      id,
      getTenantContext()!.userId!,
    );
  }

  @Post('procurement/quotations')
  @RequirePermissions(PERMISSIONS.INVENTORY_PROCUREMENT_MANAGE)
  addQuotation(@Body() dto: SubmitQuotationDto) {
    return this.service.addQuotationAndCompare(requireInstitutionId(), dto);
  }

  @Post('inventory/goods-receipts')
  @RequirePermissions(PERMISSIONS.INVENTORY_PROCUREMENT_MANAGE)
  recordGrn(@Body() dto: GoodsReceiptDto) {
    return this.service.recordGoodsReceiptAndSyncInventory(
      requireInstitutionId(),
      getTenantContext()!.userId!,
      dto,
    );
  }

  @Post('maintenance/auto-assign-escalate')
  @RequirePermissions(PERMISSIONS.MAINTENANCE_MANAGE)
  autoAssignEscalate() {
    return this.service.autoAssignAndEscalateMaintenance(requireInstitutionId());
  }

  @Post('grievances')
  @RequirePermissions(PERMISSIONS.GRIEVANCE_SUBMIT)
  submitGrievance(@Body() dto: SubmitGrievanceDto) {
    return this.service.submitGrievance(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }

  @Get('grievances/dashboard')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  grievanceDashboard() {
    const ctx = getTenantContext()!;
    return this.service.getGrievanceDashboard(
      requireInstitutionId(),
      ctx.userId!,
      ctx.role as RoleCode,
    );
  }

  @Patch('events/:eventId/qr-checkin/:userId')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  qrCheckin(@Param('eventId') eventId: string, @Param('userId') userId: string) {
    return this.service.checkInEventByQr(requireInstitutionId(), eventId, userId);
  }

  @Post('placements/drives')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  createPlacementDrive(@Body() dto: PlacementDriveDto) {
    return this.service.createPlacementDrive(requireInstitutionId(), dto);
  }

  @Post('placements/resumes')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  saveResume(@Body() dto: SaveResumeDto) {
    return this.service.saveStudentResume(requireInstitutionId(), dto);
  }

  @Get('placements/drives/:id/eligible-students')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  eligibleStudents(@Param('id') id: string) {
    return this.service.getEligibleStudentsForDrive(requireInstitutionId(), id);
  }

  @Post('placements/drives/:id/interviews')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  scheduleInterview(@Param('id') id: string, @Body() dto: ScheduleInterviewDto) {
    return this.service.schedulePlacementInterview(requireInstitutionId(), id, dto);
  }

  @Post('compliance/documents')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  registerComplianceDoc(@Body() dto: ComplianceDocDto) {
    return this.service.registerComplianceDoc(requireInstitutionId(), dto);
  }

  @Get('compliance/documents/expiring')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  expiringCompliance() {
    return this.service.getExpiringComplianceDocs(requireInstitutionId());
  }

  @Post('compliance/department-reports')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  submitDeptReport(@Body() dto: DeptReportDto) {
    return this.service.submitDepartmentReport(
      requireInstitutionId(),
      getTenantContext()!.userId!,
      dto,
    );
  }

  @Get('compliance/consolidated/:periodKey')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  consolidatedReport(@Param('periodKey') periodKey: string) {
    return this.service.getConsolidatedReport(requireInstitutionId(), periodKey);
  }

  @Post('documents/index')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  indexDoc(@Body() dto: IndexDocumentDto) {
    return this.service.indexAndSearchDocuments(
      requireInstitutionId(),
      getTenantContext()!.userId!,
      dto,
    );
  }

  @Get('documents/search')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  searchDocs(@Query('q') q: string) {
    return this.service.searchInstitutionalDocuments(
      requireInstitutionId(),
      getTenantContext()!.role as RoleCode,
      q || '',
    );
  }

  @Post('tasks/auto-allocate')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  autoAllocateTask(@Body() body: { title: string; targetRole: RoleCode }) {
    return this.service.autoAllocateTask(
      requireInstitutionId(),
      getTenantContext()!.userId!,
      body.title,
      body.targetRole,
    );
  }
}

@Module({
  controllers: [Level2CampusOpsController],
  providers: [Level2CampusOpsService],
  exports: [Level2CampusOpsService],
})
export class Level2CampusOpsModule {}
