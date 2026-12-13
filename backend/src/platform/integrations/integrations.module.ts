import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../rbac/rbac.decorators';

@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async getTenantConnectors(institutionId: string) {
    const dbConfigs = await this.prisma.integrationConfig.findMany({
      where: { institutionId },
      select: {
        id: true,
        providerType: true,
        providerName: true,
        configPublic: true,
        status: true,
        lastHealthCheckAt: true,
        lastError: true,
      },
    });

    const platformDefaults = [
      {
        providerType: 'RAZORPAY',
        providerName: 'Razorpay Payment Gateway',
        status: this.config.get('RAZORPAY_KEY_ID') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
      },
      {
        providerType: 'WHATSAPP',
        providerName: 'WhatsApp Business Platform',
        status: this.config.get('WHATSAPP_ACCESS_TOKEN') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
      },
      {
        providerType: 'MSG91',
        providerName: 'MSG91 SMS Gateway',
        status: this.config.get('MSG91_AUTH_KEY') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
      },
      {
        providerType: 'S3_STORAGE',
        providerName: 'S3 Private Document Storage',
        status: this.config.get('S3_ACCESS_KEY_ID') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
      },
      {
        providerType: 'AI_LLM',
        providerName: `LLM Adapter (${this.config.get('LLM_PROVIDER', 'openai')})`,
        status: this.config.get('LLM_API_KEY') ? 'CONFIGURED' : 'AWAITING_CREDENTIALS',
      },
    ];

    return { tenantConfigs: dbConfigs, platformAdapters: platformDefaults };
  }
}

@ApiTags('Integrations')
@ApiBearerAuth()
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get('connectors')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.FINANCE_ACCOUNTANT, RoleCode.TRANSPORT_MANAGER)
  @ApiOperation({ summary: 'List integration connectors & credential readiness status' })
  listConnectors() {
    return this.integrations.getTenantConnectors(requireInstitutionId());
  }
}

@Module({
  controllers: [IntegrationsController],
  providers: [IntegrationsService],
  exports: [IntegrationsService],
})
export class IntegrationsModule {}
