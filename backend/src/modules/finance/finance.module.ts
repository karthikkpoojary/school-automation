import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  InvoiceStatus,
  NotificationChannel,
  PaymentMode,
  PaymentStatus,
  Prisma,
  RoleCode,
} from '@prisma/client';
import { IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { DocumentGeneratorService } from '../../platform/documents/document-generator.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AbacPolicyService } from '../../platform/rbac/abac.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';

export class CreateFeeStructureDto {
  @IsOptional()
  @IsUUID()
  programClassId?: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsInt()
  @Min(100)
  totalPaise!: number;
}

export class IssueInvoiceDto {
  @IsUUID()
  studentId!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsInt()
  @Min(100)
  amountPaise!: number;

  @IsDateString()
  dueDate!: string;
}

export class RecordPaymentDto {
  @IsUUID()
  invoiceId!: string;

  @IsInt()
  @Min(100)
  amountPaise!: number;

  @IsEnum(PaymentMode)
  paymentMode!: PaymentMode;
}

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abac: AbacPolicyService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    private readonly docGen: DocumentGeneratorService,
  ) {}

  async listFeeStructures(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.feeStructure.findMany({
          where: { institutionId, isActive: true },
          include: { programClass: { select: { name: true } } },
        }),
      institutionId,
    );
  }

  async createFeeStructure(institutionId: string, dto: CreateFeeStructureDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.feeStructure.create({
          data: {
            institutionId,
            programClassId: dto.programClassId,
            name: dto.name,
            totalPaise: BigInt(dto.totalPaise),
          },
        }),
      institutionId,
    );
  }

  async listInvoices(institutionId: string, userId: string, role: RoleCode) {
    const scope = await this.abac.getAuthorisedStudentScope(userId, role, institutionId);
    return this.prisma.withTenant(
      (tx) =>
        tx.feeInvoice.findMany({
          where: {
            institutionId,
            ...(scope !== null ? { studentId: { in: scope } } : {}),
          },
          include: {
            student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
            transactions: {
              select: { id: true, receiptNumber: true, amountPaise: true, paymentMode: true, status: true, paidAt: true },
            },
          },
          orderBy: { dueDate: 'asc' },
          take: 200,
        }),
      institutionId,
    );
  }

  async issueInvoice(institutionId: string, dto: IssueInvoiceDto) {
    return this.prisma.withTenant(async (tx) => {
      const student = await tx.student.findFirst({ where: { id: dto.studentId, institutionId } });
      if (!student) throw new NotFoundException('Student not found');
      const count = await tx.feeInvoice.count({ where: { institutionId } });
      const invoiceNo = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}`;

      return tx.feeInvoice.create({
        data: {
          institutionId,
          studentId: dto.studentId,
          invoiceNo,
          title: dto.title,
          amountPaise: BigInt(dto.amountPaise),
          dueDate: new Date(dto.dueDate),
        },
      });
    }, institutionId);
  }

  // L1-13: Payment recording + atomic sequential receipt generation
  async recordPayment(
    institutionId: string,
    actorUserId: string,
    actorRole: RoleCode,
    dto: RecordPaymentDto,
    idempotencyKey?: string,
  ) {
    const idemKey = idempotencyKey || uuidv4();

    return this.prisma.withTenant(async (tx) => {
      const existingByIdem = await tx.paymentTransaction.findFirst({
        where: { institutionId, idempotencyKey: idemKey },
      });
      if (existingByIdem) return existingByIdem;

      const invoice = await tx.feeInvoice.findFirst({
        where: { id: dto.invoiceId, institutionId },
        include: { student: { include: { parentLinks: true } } },
      });
      if (!invoice) throw new NotFoundException('Invoice not found');

      if (actorRole === RoleCode.PARENT || actorRole === RoleCode.STUDENT) {
        const scope = await this.abac.getAuthorisedStudentScope(actorUserId, actorRole, institutionId);
        if (scope !== null && !scope.includes(invoice.studentId)) {
          throw new NotFoundException('Invoice not found');
        }
      }

      const balance = invoice.amountPaise - invoice.paidPaise;
      const payAmount = BigInt(dto.amountPaise);
      if (payAmount <= 0n || payAmount > balance) {
        throw new BadRequestException(
          `Payment amount (${payAmount}) must be between 1 and remaining balance (${balance})`,
        );
      }

      const count = await tx.paymentTransaction.count({ where: { institutionId } });
      const receiptNumber = `RCPT-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}`;
      const paidAt = new Date();

      const txn = await tx.paymentTransaction.create({
        data: {
          institutionId,
          studentId: invoice.studentId,
          invoiceId: invoice.id,
          receiptNumber,
          amountPaise: payAmount,
          paymentMode: dto.paymentMode,
          idempotencyKey: idemKey,
          status: PaymentStatus.CAPTURED,
          reconciled: dto.paymentMode === PaymentMode.CASH || dto.paymentMode === PaymentMode.UPI_MANUAL,
          paidAt,
        },
      });

      const newPaid = invoice.paidPaise + payAmount;
      const nextStatus =
        newPaid >= invoice.amountPaise ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;
      await tx.feeInvoice.update({
        where: { id: invoice.id },
        data: { paidPaise: newPaid, status: nextStatus },
      });

      const recipients = new Set<string>([
        ...(invoice.student.userId ? [invoice.student.userId] : []),
        ...invoice.student.parentLinks.map((p) => p.parentUserId),
      ]);
      for (const recipientId of recipients) {
        await this.notifications.enqueue(
          {
            institutionId,
            recipientId,
            eventType: 'FEE_PAYMENT_SUCCESS',
            title: `Fee Receipt ${receiptNumber}`,
            body: `Received Rs. ${(Number(payAmount) / 100).toFixed(2)} for ${invoice.title}.`,
            channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH, NotificationChannel.EMAIL],
            idempotencyKey: `pmt-success:${txn.id}:${recipientId}`,
          },
          tx,
        );
      }

      await this.audit.log(
        {
          action: 'FEE_PAYMENT_CAPTURED',
          resourceType: 'PaymentTransaction',
          resourceId: txn.id,
          institutionId,
          afterState: { receiptNumber, amountPaise: payAmount.toString() },
        },
        tx,
      );

      return txn;
    }, institutionId);
  }

  // L1-13: PDF Receipt Generation
  async generateReceiptPdf(institutionId: string, paymentId: string) {
    const txn = await this.prisma.withTenant(
      (tx) =>
        tx.paymentTransaction.findFirst({
          where: { id: paymentId, institutionId },
          include: {
            institution: { select: { name: true } },
            student: true,
            invoice: true,
          },
        }),
      institutionId,
    );
    if (!txn) throw new NotFoundException('Payment receipt not found');

    await this.abac.assertCanAccessStudent(txn.studentId);

    return {
      filename: `${txn.receiptNumber}.pdf`,
      buffer: await this.docGen.generateReceiptPdf({
        institutionName: txn.institution.name,
        receiptNumber: txn.receiptNumber,
        studentName: `${txn.student.firstName} ${txn.student.lastName}`,
        admissionNumber: txn.student.admissionNumber,
        invoiceTitle: txn.invoice.title,
        amountPaise: txn.amountPaise,
        paymentMode: txn.paymentMode,
        paidAt: txn.paidAt || txn.createdAt,
        verificationUrl: `https://verify.eduops.in/receipts/${txn.receiptNumber}`,
      }),
    };
  }

  // L1-14: Pending Fee Report
  async getPendingFeeReport(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const pending = await tx.feeInvoice.findMany({
        where: {
          institutionId,
          status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] },
        },
        include: {
          student: {
            select: {
              id: true,
              admissionNumber: true,
              firstName: true,
              lastName: true,
              currentProgramClass: { select: { name: true } },
            },
          },
        },
        orderBy: { dueDate: 'asc' },
      });

      const items = pending
        .map((inv) => ({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          studentId: inv.studentId,
          admissionNumber: inv.student.admissionNumber,
          studentName: `${inv.student.firstName} ${inv.student.lastName}`,
          className: inv.student.currentProgramClass?.name || '-',
          title: inv.title,
          dueDate: inv.dueDate,
          balanceInr: Math.round(Number(inv.amountPaise - inv.paidPaise) / 100),
          status: inv.status,
        }))
        .filter((item) => item.balanceInr > 0);

      return {
        pendingCount: items.length,
        totalOutstandingInr: items.reduce((acc, i) => acc + i.balanceInr, 0),
        items,
      };
    }, institutionId);
  }

  // L1-12: Fee Reminders
  async sendFeeReminders(institutionId: string) {
    const todayKey = new Date().toISOString().slice(0, 10);
    return this.prisma.withTenant(async (tx) => {
      const unpaid = await tx.feeInvoice.findMany({
        where: {
          institutionId,
          status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] },
        },
        include: { student: { include: { parentLinks: true } } },
      });

      let sentCount = 0;
      for (const inv of unpaid) {
        const balancePaise = inv.amountPaise - inv.paidPaise;
        if (balancePaise <= 0n) continue;

        const recipients = new Set<string>([
          ...(inv.student.userId ? [inv.student.userId] : []),
          ...inv.student.parentLinks.map((p) => p.parentUserId),
        ]);
        for (const recipientId of recipients) {
          await this.notifications.enqueue(
            {
              institutionId,
              recipientId,
              eventType: 'FEE_REMINDER',
              title: `Fee Payment Reminder: ${inv.title}`,
              body: `Outstanding balance of Rs. ${(Number(balancePaise) / 100).toFixed(2)} due by ${inv.dueDate.toISOString().slice(0, 10)}.`,
              channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH, NotificationChannel.SMS],
              idempotencyKey: `fee-rem:${inv.id}:${recipientId}:${todayKey}`,
            },
            tx,
          );
          sentCount++;
        }
      }
      return { invoicesNotified: unpaid.length, remindersQueued: sentCount };
    }, institutionId);
  }
}

@ApiTags('Finance (L1-12 to L1-14)')
@ApiBearerAuth()
@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('fee-structures')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  listStructures() {
    return this.finance.listFeeStructures(requireInstitutionId());
  }

  @Post('fee-structures')
  @RequirePermissions(PERMISSIONS.FINANCE_MANAGE)
  createStructure(@Body() dto: CreateFeeStructureDto) {
    return this.finance.createFeeStructure(requireInstitutionId(), dto);
  }

  @Get('invoices')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  listInvoices(@Req() req: { user: { userId: string; role: RoleCode } }) {
    return this.finance.listInvoices(requireInstitutionId(), req.user.userId, req.user.role);
  }

  @Post('invoices')
  @RequirePermissions(PERMISSIONS.FINANCE_MANAGE)
  issueInvoice(@Body() dto: IssueInvoiceDto) {
    return this.finance.issueInvoice(requireInstitutionId(), dto);
  }

  @Post('payments/record')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  @ApiOperation({ summary: 'L1-13: Record payment and generate sequential receipt' })
  recordPayment(
    @Req() req: { user: { userId: string; role: RoleCode } },
    @Body() dto: RecordPaymentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.finance.recordPayment(
      requireInstitutionId(),
      req.user.userId,
      req.user.role,
      dto,
      idempotencyKey,
    );
  }

  @Get('payments/:id/receipt.pdf')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  @ApiOperation({ summary: 'L1-13: Download PDF digital fee receipt' })
  async downloadReceipt(@Param('id') id: string, @Res() res: Response) {
    const { filename, buffer } = await this.finance.generateReceiptPdf(requireInstitutionId(), id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('reports/pending')
  @RequirePermissions(PERMISSIONS.FINANCE_MANAGE)
  @ApiOperation({ summary: 'L1-14: Generate pending fee report' })
  getPendingReport() {
    return this.finance.getPendingFeeReport(requireInstitutionId());
  }

  @Post('reminders/send')
  @RequirePermissions(PERMISSIONS.FINANCE_MANAGE)
  @ApiOperation({ summary: 'L1-12: Send automated fee payment reminders' })
  sendReminders() {
    return this.finance.sendFeeReminders(requireInstitutionId());
  }
}

@Module({
  controllers: [FinanceController],
  providers: [FinanceService],
  exports: [FinanceService],
})
export class FinanceModule {}
