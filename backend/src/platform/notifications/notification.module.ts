import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { NotificationChannel, NotificationStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import { v4 as uuidv4 } from 'uuid';

export interface DispatchNotificationInput {
  institutionId: string;
  recipientId: string;
  eventType: string;
  title: string;
  body: string;
  channels?: NotificationChannel[];
  data?: Record<string, unknown>;
  idempotencyKey?: string;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  getProviderStatuses() {
    return {
      inApp: 'CONFIGURED',
      push: this.config.get('EXPO_ACCESS_TOKEN') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
      email: this.config.get('AWS_SES_FROM_EMAIL') ? 'CONFIGURED_SANDBOX' : 'AWAITING_CREDENTIALS',
      sms: this.config.get('MSG91_AUTH_KEY') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
      whatsapp: this.config.get('WHATSAPP_ACCESS_TOKEN') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
    };
  }

  /**
   * Persists in-app notifications and writes outbox dispatch events inside the caller's TX
   * so notifications are never silently dropped on transient network/provider outages.
   */
  async enqueue(
    input: DispatchNotificationInput,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const channels = input.channels?.length ? input.channels : [NotificationChannel.IN_APP];
    const exec = async (client: Prisma.TransactionClient) => {
      const pref = await client.notificationPreference.findUnique({
        where: {
          userId_institutionId: {
            userId: input.recipientId,
            institutionId: input.institutionId,
          },
        },
      });

      for (const channel of channels) {
        const permitted = this.isChannelPermitted(channel, pref);
        const status = permitted
          ? channel === NotificationChannel.IN_APP
            ? NotificationStatus.DELIVERED
            : NotificationStatus.QUEUED
          : NotificationStatus.SKIPPED_NO_CONSENT;

        const created = await client.notification.create({
          data: {
            institutionId: input.institutionId,
            recipientId: input.recipientId,
            channel,
            eventType: input.eventType,
            title: input.title,
            body: input.body,
            data: (input.data || {}) as Prisma.InputJsonValue,
            status,
          },
        });

        if (permitted && channel !== NotificationChannel.IN_APP) {
          const outboxKey = `${input.idempotencyKey || uuidv4()}:${channel}`;
          const existingOutbox = input.idempotencyKey
            ? await client.outboxEvent.findUnique({ where: { idempotencyKey: outboxKey } })
            : null;
          if (!existingOutbox) {
            await client.outboxEvent.create({
              data: {
                institutionId: input.institutionId,
                aggregateType: 'Notification',
                aggregateId: created.id,
                eventType: `notification.dispatch.${channel.toLowerCase()}`,
                payload: {
                  notificationId: created.id,
                  recipientId: input.recipientId,
                  channel,
                  title: input.title,
                  body: input.body,
                },
                idempotencyKey: outboxKey,
              },
            });
          }
        }
      }
    };

    if (tx) {
      await exec(tx);
    } else {
      await this.prisma.withTenant(exec, input.institutionId);
    }
  }

  private isChannelPermitted(
    channel: NotificationChannel,
    pref: {
      pushEnabled: boolean;
      emailEnabled: boolean;
      smsEnabled: boolean;
      whatsappOptIn: boolean;
    } | null,
  ): boolean {
    if (!pref || channel === NotificationChannel.IN_APP) return true;
    switch (channel) {
      case NotificationChannel.PUSH:
        return pref.pushEnabled;
      case NotificationChannel.EMAIL:
        return pref.emailEnabled;
      case NotificationChannel.SMS:
        return pref.smsEnabled;
      case NotificationChannel.WHATSAPP:
        return pref.whatsappOptIn;
      default:
        return false;
    }
  }

  async listForUser(institutionId: string, userId: string, limit = 30) {
    return this.prisma.withTenant(
      (tx) =>
        tx.notification.findMany({
          where: { institutionId, recipientId: userId, channel: NotificationChannel.IN_APP },
          orderBy: { createdAt: 'desc' },
          take: limit,
        }),
      institutionId,
    );
  }

  async markRead(institutionId: string, userId: string, notificationId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.notification.updateMany({
          where: { id: notificationId, institutionId, recipientId: userId },
          data: { status: NotificationStatus.READ, readAt: new Date() },
        }),
      institutionId,
    );
  }
}

@Global()
@Module({
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationModule {}
