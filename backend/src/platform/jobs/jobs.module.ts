import { BullModule, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { AdmissionsModule, AdmissionsService } from '../../modules/admissions/admissions.module';
import { AttendanceModule, AttendanceService } from '../../modules/attendance/attendance.module';
import { FinanceModule, FinanceService } from '../../modules/finance/finance.module';
import {
  AdministrationModule,
  AdministrationService,
} from '../../modules/administration/administration.module';

export const OUTBOX_QUEUE_NAME = 'eduops-outbox';

@Processor(OUTBOX_QUEUE_NAME)
export class OutboxProcessor extends WorkerHost {
  private readonly logger = new Logger(OutboxProcessor.name);

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async process(job: Job<{ eventId: string; institutionId: string }>): Promise<{ dispatched: boolean }> {
    const { eventId, institutionId } = job.data;
    await this.prisma.withTenant(
      (tx) =>
        tx.outboxEvent.updateMany({
          where: { id: eventId, institutionId, status: 'PENDING' },
          data: { status: 'DISPATCHED', attempts: { increment: 1 } },
        }),
      institutionId,
    );
    this.logger.debug(`Processed outbox event ${eventId} (${job.name})`);
    return { dispatched: true };
  }
}

@Injectable()
export class ScheduledAutomationsService {
  private readonly logger = new Logger(ScheduledAutomationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly admissions: AdmissionsService,
    private readonly attendance: AttendanceService,
    private readonly finance: FinanceService,
    private readonly admin: AdministrationService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_8AM, { timeZone: 'Asia/Kolkata' })
  async runMorningInstitutionJobs(): Promise<void> {
    const institutions = await this.prisma.institution.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, code: true },
    });

    for (const inst of institutions) {
      try {
        await this.admissions.dispatchDueFollowupReminders(inst.id);
        await this.finance.sendFeeReminders(inst.id);
        await this.admin.sendDailyTaskReminders(inst.id);
      } catch (err) {
        this.logger.error(`Scheduled morning job error for ${inst.code}: ${(err as Error).message}`);
      }
    }
  }

  @Cron(CronExpression.EVERY_WEEKDAY, { timeZone: 'Asia/Kolkata' })
  async runWeeklyLowAttendanceSweep(): Promise<void> {
    const institutions = await this.prisma.institution.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true },
    });
    for (const inst of institutions) {
      await this.attendance.runLowAttendanceAlerts(inst.id, 75).catch(() => {});
    }
  }
}

@Module({
  imports: [
    AdmissionsModule,
    AttendanceModule,
    FinanceModule,
    AdministrationModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        connection: {
          host: config.get<string>('REDIS_HOST', 'localhost'),
          port: Number(config.get<string>('REDIS_PORT', '6379')),
          maxRetriesPerRequest: null,
        },
      }),
    }),
    BullModule.registerQueue({ name: OUTBOX_QUEUE_NAME }),
  ],
  providers: [OutboxProcessor, ScheduledAutomationsService],
  exports: [BullModule],
})
export class JobsModule {}
