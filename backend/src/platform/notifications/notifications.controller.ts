import { Controller, Get, Param, Patch, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { NotificationService } from './notification.module';

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationService: NotificationService) {}

  @Get()
  @ApiOperation({ summary: 'List in-app notifications for current user in active tenant' })
  list(@Req() req: { user: { userId: string } }, @Query('limit') limit?: string) {
    return this.notificationService.listForUser(
      requireInstitutionId(),
      req.user.userId,
      limit ? Number(limit) : 30,
    );
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark a notification as read' })
  markRead(@Req() req: { user: { userId: string } }, @Param('id') id: string) {
    return this.notificationService.markRead(requireInstitutionId(), req.user.userId, id);
  }

  @Get('providers/status')
  @ApiOperation({ summary: 'Get configuration status of Push/Email/SMS/WhatsApp adapters' })
  getProviderStatuses() {
    return this.notificationService.getProviderStatuses();
  }
}
