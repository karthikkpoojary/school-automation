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
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  AttendanceSource,
  AttendanceStatus,
  InvoiceStatus,
  PaymentMode,
  PaymentStatus,
  RoleCode,
} from '@prisma/client';
import { IsArray, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { getTenantContext, requireInstitutionId } from '../../common/context/tenant.context';
import { hmacSha256Hex, safeCompareHex, sha256Hex } from '../../common/crypto/crypto.util';
import { AuditService } from '../../platform/audit/audit.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { Public, RequirePermissions, Roles } from '../../platform/rbac/rbac.decorators';

class RegisterDeviceDto {
  @IsString()
  @IsNotEmpty()
  deviceCode!: string;

  @IsEnum(['ZKTECO', 'ESSL', 'UHF_RFID', 'GENERIC'])
  vendor!: 'ZKTECO' | 'ESSL' | 'UHF_RFID' | 'GENERIC';

  @IsString()
  @IsNotEmpty()
  location!: string;

  @IsString()
  @IsNotEmpty()
  apiKey!: string;
}

class DevicePunchIngestDto {
  @IsString()
  @IsNotEmpty()
  deviceCode!: string;

  @IsUUID()
  sectionBatchId!: string;

  @IsArray()
  punches!: Array<{ admissionNumber: string; timestamp: string; status?: AttendanceStatus }>;
}

class CorrectionRequestDto {
  @IsUUID()
  sessionId!: string;

  @IsUUID()
  studentId!: string;

  @IsEnum(AttendanceStatus)
  proposedStatus!: AttendanceStatus;

  @IsString()
  @IsNotEmpty()
  reason!: string;
}

class DecisionDto {
  @IsEnum(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';
}

class PaymentWebhookPayloadDto {
  @IsString()
  eventId!: string;

  @IsString()
  event!: string; // payment.captured | payment.failed

  @IsUUID()
  institutionId!: string;

  @IsUUID()
  invoiceId!: string;

  @IsString()
  providerPaymentId!: string;

  @IsNumber()
  amountPaise!: number;
}

class ReconcileSettlementDto {
  @IsString()
  provider!: string;

  @IsArray()
  settlementRows!: Array<{ providerPaymentId: string; amountPaise: number }>;
}

class RefundRequestDto {
  @IsUUID()
  transactionId!: string;

  @IsInt()
  @Min(100)
  amountPaise!: number;

  @IsString()
  @IsNotEmpty()
  reason!: string;
}

class ConcessionRequestDto {
  @IsUUID()
  invoiceId!: string;

  @IsEnum(['MERIT', 'SIBLING', 'EWS', 'STAFF_WARD'])
  category!: 'MERIT' | 'SIBLING' | 'EWS' | 'STAFF_WARD';

  @IsInt()
  @Min(100)
  discountPaise!: number;

  @IsString()
  @IsNotEmpty()
  reason!: string;
}

@Injectable()
export class Level2FinanceAttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  // L2-09: Biometric / RFID Device Registration & Event Sync
  async registerDevice(institutionId: string, dto: RegisterDeviceDto) {
    return this.prisma.withTenant(
      (tx) =>
        tx.attendanceDevice.create({
          data: {
            institutionId,
            deviceCode: dto.deviceCode,
            vendor: dto.vendor,
            location: dto.location,
            apiKeyHash: sha256Hex(dto.apiKey),
          },
        }),
      institutionId,
    );
  }

  async ingestDevicePunches(
    institutionId: string,
    actorUserId: string,
    deviceApiKey: string,
    dto: DevicePunchIngestDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const device = await tx.attendanceDevice.findFirst({
        where: { institutionId, deviceCode: dto.deviceCode, status: 'ACTIVE' },
      });
      if (!device || !safeCompareHex(sha256Hex(deviceApiKey), device.apiKeyHash)) {
        throw new UnauthorizedException('Invalid biometric/RFID device credentials');
      }

      await tx.attendanceDevice.update({
        where: { id: device.id },
        data: { lastHeartbeat: new Date() },
      });

      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);

      const session = await tx.attendanceSession.create({
        data: {
          institutionId,
          attendanceDate: today,
          sectionBatchId: dto.sectionBatchId,
          markedByUserId: actorUserId,
          source: AttendanceSource.BIOMETRIC_RFID,
        },
      });

      let synced = 0;
      for (const punch of dto.punches) {
        const student = await tx.student.findFirst({
          where: { institutionId, admissionNumber: punch.admissionNumber },
        });
        if (!student) continue;
        await tx.attendanceRecord.create({
          data: {
            institutionId,
            sessionId: session.id,
            studentId: student.id,
            status: punch.status || AttendanceStatus.PRESENT,
            remarks: `Synced via ${device.vendor} (${device.deviceCode})`,
          },
        });
        synced++;
      }
      return { sessionId: session.id, syncedCount: synced };
    }, institutionId);
  }

  // L2-10: Attendance Correction Approval Workflow
  async requestAttendanceCorrection(
    institutionId: string,
    requestedById: string,
    dto: CorrectionRequestDto,
  ) {
    return this.prisma.withTenant(
      (tx) =>
        tx.attendanceCorrectionRequest.create({
          data: {
            institutionId,
            sessionId: dto.sessionId,
            studentId: dto.studentId,
            requestedById,
            proposedStatus: dto.proposedStatus,
            reason: dto.reason,
          },
        }),
      institutionId,
    );
  }

  async decideAttendanceCorrection(
    institutionId: string,
    correctionId: string,
    reviewerId: string,
    dto: DecisionDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.attendanceCorrectionRequest.findFirst({
        where: { id: correctionId, institutionId },
      });
      if (!req) throw new NotFoundException('Correction request not found');
      if (dto.decision === 'APPROVED') {
        await tx.attendanceRecord.updateMany({
          where: { institutionId, sessionId: req.sessionId, studentId: req.studentId },
          data: { status: req.proposedStatus, remarks: `Approved correction: ${req.reason}` },
        });
      }
      const updated = await tx.attendanceCorrectionRequest.update({
        where: { id: correctionId },
        data: { status: dto.decision, reviewedById: reviewerId },
      });
      await this.audit.log(
        {
          action: `ATTENDANCE_CORRECTION_${dto.decision}`,
          resourceType: 'AttendanceCorrectionRequest',
          resourceId: correctionId,
          institutionId,
        },
        tx,
      );
      return updated;
    }, institutionId);
  }

  // L2-11: Payment Gateway Webhook Ingestion (HMAC-SHA256 + Idempotency)
  async handlePaymentWebhook(
    provider: string,
    signatureHeader: string | undefined,
    payload: PaymentWebhookPayloadDto,
  ) {
    const secret = this.config.get<string>('RAZORPAY_WEBHOOK_SECRET', 'dev-razorpay-webhook-secret');
    const expectedSig = hmacSha256Hex(JSON.stringify(payload), secret);
    if (!signatureHeader || !safeCompareHex(signatureHeader, expectedSig)) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Payment webhook HMAC signature verification failed',
      });
    }

    return this.prisma.withTenant(
      async (tx) => {
        const dup = await tx.paymentWebhookEvent.findUnique({
          where: { provider_providerEventId: { provider, providerEventId: payload.eventId } },
        });
        if (dup) return { accepted: true, duplicate: true };

        await tx.paymentWebhookEvent.create({
          data: {
            provider,
            providerEventId: payload.eventId,
            institutionId: payload.institutionId,
            payload: payload as unknown as object,
            signatureValid: true,
            processedAt: new Date(),
          },
        });

        if (payload.event === 'payment.captured') {
          const invoice = await tx.feeInvoice.findFirst({
            where: { id: payload.invoiceId, institutionId: payload.institutionId },
          });
          if (!invoice) {
            await tx.reconciliationException.create({
              data: {
                institutionId: payload.institutionId,
                provider,
                providerPaymentId: payload.providerPaymentId,
                amountPaise: BigInt(payload.amountPaise),
                reason: 'UNMATCHED',
              },
            });
            return { accepted: true, exceptionLogged: 'UNMATCHED_INVOICE' };
          }

          const count = await tx.paymentTransaction.count({
            where: { institutionId: payload.institutionId },
          });
          const payAmount = BigInt(payload.amountPaise);
          await tx.paymentTransaction.create({
            data: {
              institutionId: payload.institutionId,
              studentId: invoice.studentId,
              invoiceId: invoice.id,
              receiptNumber: `GW-${new Date().getFullYear()}-${String(count + 1).padStart(5, '0')}`,
              amountPaise: payAmount,
              paymentMode: PaymentMode.RAZORPAY,
              providerPaymentId: payload.providerPaymentId,
              idempotencyKey: `wh:${provider}:${payload.eventId}`,
              status: PaymentStatus.CAPTURED,
              paidAt: new Date(),
            },
          });

          const newPaid = invoice.paidPaise + payAmount;
          await tx.feeInvoice.update({
            where: { id: invoice.id },
            data: {
              paidPaise: newPaid,
              status: newPaid >= invoice.amountPaise ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID,
            },
          });
        }

        return { accepted: true, duplicate: false };
      },
      payload.institutionId,
    );
  }

  // L2-12: Daily Settlement Reconciliation + Finance Exception Queue
  async runReconciliation(institutionId: string, dto: ReconcileSettlementDto) {
    return this.prisma.withTenant(async (tx) => {
      let matched = 0;
      let exceptions = 0;

      for (const row of dto.settlementRows) {
        const txn = await tx.paymentTransaction.findFirst({
          where: { institutionId, providerPaymentId: row.providerPaymentId },
        });
        if (!txn) {
          await tx.reconciliationException.create({
            data: {
              institutionId,
              provider: dto.provider,
              providerPaymentId: row.providerPaymentId,
              amountPaise: BigInt(row.amountPaise),
              reason: 'UNMATCHED',
            },
          });
          exceptions++;
        } else if (Number(txn.amountPaise) !== row.amountPaise) {
          await tx.reconciliationException.create({
            data: {
              institutionId,
              provider: dto.provider,
              providerPaymentId: row.providerPaymentId,
              amountPaise: BigInt(row.amountPaise),
              reason: 'PARTIAL_AMOUNT',
            },
          });
          exceptions++;
        } else {
          await tx.paymentTransaction.update({
            where: { id: txn.id },
            data: { reconciled: true },
          });
          matched++;
        }
      }
      return { matched, exceptions };
    }, institutionId);
  }

  // L2-13: Automated Instalment Overdue Tracking
  async trackOverdueInstalments(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const updated = await tx.feeInvoice.updateMany({
        where: {
          institutionId,
          status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
          dueDate: { lt: new Date() },
        },
        data: { status: InvoiceStatus.OVERDUE },
      });
      return { markedOverdue: updated.count };
    }, institutionId);
  }

  // L2-14 & L2-15: Refund & Concession Approval Workflows
  async requestRefund(institutionId: string, dto: RefundRequestDto) {
    return this.prisma.withTenant(async (tx) => {
      const txn = await tx.paymentTransaction.findFirst({
        where: { id: dto.transactionId, institutionId, status: PaymentStatus.CAPTURED },
      });
      if (!txn) throw new NotFoundException('Captured payment transaction not found');
      if (BigInt(dto.amountPaise) > txn.amountPaise) {
        throw new BadRequestException('Refund cannot exceed captured payment amount');
      }
      return tx.feeRefundRequest.create({
        data: {
          institutionId,
          studentId: txn.studentId,
          transactionId: txn.id,
          amountPaise: BigInt(dto.amountPaise),
          reason: dto.reason,
        },
      });
    }, institutionId);
  }

  async approveRefund(institutionId: string, refundId: string, dto: DecisionDto) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.feeRefundRequest.findFirst({ where: { id: refundId, institutionId } });
      if (!req) throw new NotFoundException('Refund request not found');
      if (dto.decision === 'APPROVED') {
        await tx.paymentTransaction.update({
          where: { id: req.transactionId },
          data: { status: PaymentStatus.REFUNDED },
        });
      }
      return tx.feeRefundRequest.update({
        where: { id: refundId },
        data: { status: dto.decision === 'APPROVED' ? 'PROCESSED' : 'REJECTED' },
      });
    }, institutionId);
  }

  async requestConcession(institutionId: string, dto: ConcessionRequestDto) {
    return this.prisma.withTenant(async (tx) => {
      const inv = await tx.feeInvoice.findFirst({ where: { id: dto.invoiceId, institutionId } });
      if (!inv) throw new NotFoundException('Invoice not found');
      return tx.feeConcessionRequest.create({
        data: {
          institutionId,
          studentId: inv.studentId,
          invoiceId: inv.id,
          category: dto.category,
          discountPaise: BigInt(dto.discountPaise),
          reason: dto.reason,
        },
      });
    }, institutionId);
  }

  async decideConcession(
    institutionId: string,
    concessionId: string,
    reviewerId: string,
    dto: DecisionDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const req = await tx.feeConcessionRequest.findFirst({
        where: { id: concessionId, institutionId },
      });
      if (!req) throw new NotFoundException('Concession request not found');
      if (dto.decision === 'APPROVED') {
        const inv = await tx.feeInvoice.findUniqueOrThrow({ where: { id: req.invoiceId } });
        const reduced = inv.amountPaise > req.discountPaise ? inv.amountPaise - req.discountPaise : 0n;
        await tx.feeInvoice.update({
          where: { id: inv.id },
          data: {
            amountPaise: reduced,
            status: inv.paidPaise >= reduced ? InvoiceStatus.PAID : inv.status,
          },
        });
      }
      return tx.feeConcessionRequest.update({
        where: { id: concessionId },
        data: { status: dto.decision, reviewedById: reviewerId },
      });
    }, institutionId);
  }
}

@ApiTags('Level 2: Attendance Devices, Payment Webhooks & Reconciliation (L2-09 to L2-15)')
@Controller()
export class Level2FinanceAttendanceController {
  constructor(private readonly service: Level2FinanceAttendanceService) {}

  @ApiBearerAuth()
  @Post('l2/attendance/devices')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L2-09: Register biometric or RFID attendance terminal' })
  registerDevice(@Body() dto: RegisterDeviceDto) {
    return this.service.registerDevice(requireInstitutionId(), dto);
  }

  @ApiBearerAuth()
  @Post('l2/attendance/devices/ingest')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_MARK)
  @ApiOperation({ summary: 'L2-09: Ingest authenticated biometric/RFID punch batch' })
  ingestPunches(
    @Headers('x-device-api-key') apiKey: string,
    @Body() dto: DevicePunchIngestDto,
  ) {
    return this.service.ingestDevicePunches(
      requireInstitutionId(),
      getTenantContext()!.userId!,
      apiKey || '',
      dto,
    );
  }

  @ApiBearerAuth()
  @Post('l2/attendance/corrections')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_READ)
  @ApiOperation({ summary: 'L2-10: Request attendance correction' })
  requestCorrection(@Req() req: { user: { userId: string } }, @Body() dto: CorrectionRequestDto) {
    return this.service.requestAttendanceCorrection(requireInstitutionId(), req.user.userId, dto);
  }

  @ApiBearerAuth()
  @Post('l2/attendance/corrections/:id/decision')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  decideCorrection(@Param('id') id: string, @Body() dto: DecisionDto) {
    return this.service.decideAttendanceCorrection(
      requireInstitutionId(),
      id,
      getTenantContext()!.userId!,
      dto,
    );
  }

  @Public()
  @Post('webhooks/payments/:provider')
  @ApiOperation({ summary: 'L2-11: Verify HMAC webhook signature and record idempotent payment' })
  paymentWebhook(
    @Param('provider') provider: string,
    @Headers('x-razorpay-signature') sig: string | undefined,
    @Body() payload: PaymentWebhookPayloadDto,
  ) {
    return this.service.handlePaymentWebhook(provider, sig, payload);
  }

  @ApiBearerAuth()
  @Post('l2/finance/reconcile')
  @RequirePermissions(PERMISSIONS.FINANCE_MANAGE)
  @ApiOperation({ summary: 'L2-12: Match gateway settlement batch and log exceptions' })
  reconcile(@Body() dto: ReconcileSettlementDto) {
    return this.service.runReconciliation(requireInstitutionId(), dto);
  }

  @ApiBearerAuth()
  @Post('l2/finance/instalments/track-overdue')
  @RequirePermissions(PERMISSIONS.FINANCE_MANAGE)
  @ApiOperation({ summary: 'L2-13: Identify overdue fee instalments' })
  trackOverdue() {
    return this.service.trackOverdueInstalments(requireInstitutionId());
  }

  @ApiBearerAuth()
  @Post('l2/finance/refunds')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  @ApiOperation({ summary: 'L2-14: Submit fee refund request' })
  requestRefund(@Body() dto: RefundRequestDto) {
    return this.service.requestRefund(requireInstitutionId(), dto);
  }

  @ApiBearerAuth()
  @Post('l2/finance/refunds/:id/decision')
  @RequirePermissions(PERMISSIONS.FINANCE_REFUND_APPROVE)
  approveRefund(@Param('id') id: string, @Body() dto: DecisionDto) {
    return this.service.approveRefund(requireInstitutionId(), id, dto);
  }

  @ApiBearerAuth()
  @Post('l2/finance/concessions')
  @RequirePermissions(PERMISSIONS.FINANCE_READ)
  @ApiOperation({ summary: 'L2-15: Submit fee concession application' })
  requestConcession(@Body() dto: ConcessionRequestDto) {
    return this.service.requestConcession(requireInstitutionId(), dto);
  }

  @ApiBearerAuth()
  @Post('l2/finance/concessions/:id/decision')
  @RequirePermissions(PERMISSIONS.FINANCE_CONCESSION_APPROVE)
  decideConcession(@Param('id') id: string, @Body() dto: DecisionDto) {
    return this.service.decideConcession(
      requireInstitutionId(),
      id,
      getTenantContext()!.userId!,
      dto,
    );
  }
}

@Module({
  controllers: [Level2FinanceAttendanceController],
  providers: [Level2FinanceAttendanceService],
  exports: [Level2FinanceAttendanceService],
})
export class Level2FinanceAttendanceModule {}
