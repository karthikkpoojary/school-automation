import { Body, Controller, Get, Injectable, Module, Param, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { RequirePermissions } from '../rbac/rbac.decorators';
import { PERMISSIONS } from '../rbac/permissions.catalog';

class WorkflowDecisionDto {
  @IsEnum(['APPROVE', 'REJECT', 'REQUEST_CHANGES'])
  decision!: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES';

  @IsOptional()
  @IsString()
  comment?: string;
}

@Injectable()
export class WorkflowsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getInbox(institutionId: string, role: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.workflowStepTask.findMany({
          where: { institutionId, status: 'PENDING', assignedRole: role },
          include: { workflowInstance: { include: { definition: true } } },
          orderBy: { createdAt: 'desc' },
        }),
      institutionId,
    );
  }

  async actOnTask(
    institutionId: string,
    taskId: string,
    actorUserId: string,
    actorRole: string,
    dto: WorkflowDecisionDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const task = await tx.workflowStepTask.findFirstOrThrow({
        where: { id: taskId, institutionId, status: 'PENDING' },
        include: { workflowInstance: { include: { definition: true } } },
      });

      const nextStatus =
        dto.decision === 'APPROVE'
          ? 'APPROVED'
          : dto.decision === 'REJECT'
            ? 'REJECTED'
            : 'CHANGES_REQUESTED';

      const updatedTask = await tx.workflowStepTask.update({
        where: { id: task.id },
        data: {
          status: nextStatus,
          decisionById: actorUserId,
          decisionComment: dto.comment,
          decidedAt: new Date(),
        },
      });

      const stages = (task.workflowInstance.definition.stages as Array<{
        stageNo: number;
        approverRole: string;
        slaHours?: number;
      }>) || [];
      const nextStage = stages.find((s) => s.stageNo === task.stageNo + 1);

      if (dto.decision === 'APPROVE' && nextStage) {
        await tx.workflowInstance.update({
          where: { id: task.workflowInstanceId },
          data: { currentStageNo: nextStage.stageNo, status: 'IN_PROGRESS' },
        });
        await tx.workflowStepTask.create({
          data: {
            institutionId,
            workflowInstanceId: task.workflowInstanceId,
            stageNo: nextStage.stageNo,
            assignedRole: nextStage.approverRole,
            slaDueAt: nextStage.slaHours
              ? new Date(Date.now() + nextStage.slaHours * 3600 * 1000)
              : null,
          },
        });
      } else {
        await tx.workflowInstance.update({
          where: { id: task.workflowInstanceId },
          data: {
            status:
              dto.decision === 'APPROVE'
                ? 'APPROVED'
                : dto.decision === 'REJECT'
                  ? 'REJECTED'
                  : 'CHANGES_REQUESTED',
          },
        });
      }

      await this.audit.log(
        {
          action: `WORKFLOW_TASK_${dto.decision}`,
          resourceType: 'WorkflowStepTask',
          resourceId: task.id,
          institutionId,
          actorUserId,
          actorRole,
          afterState: { decision: dto.decision, comment: dto.comment },
        },
        tx,
      );

      return updatedTask;
    }, institutionId);
  }

  async listExceptions(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.exceptionQueueItem.findMany({
          where: { institutionId },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      institutionId,
    );
  }

  async resolveException(institutionId: string, exceptionId: string, actorUserId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.exceptionQueueItem.updateMany({
          where: { id: exceptionId, institutionId },
          data: { status: 'RESOLVED_MANUAL', resolvedById: actorUserId },
        }),
      institutionId,
    );
  }
}

@ApiTags('Workflows & Approvals')
@ApiBearerAuth()
@Controller('workflows')
export class WorkflowsController {
  constructor(private readonly workflows: WorkflowsService) {}

  @Get('inbox')
  @RequirePermissions(PERMISSIONS.WORKFLOWS_APPROVE)
  @ApiOperation({ summary: 'List pending approval tasks for active role' })
  getInbox(@Req() req: { user: { role: string } }) {
    return this.workflows.getInbox(requireInstitutionId(), req.user.role);
  }

  @Post('tasks/:taskId/act')
  @RequirePermissions(PERMISSIONS.WORKFLOWS_APPROVE)
  @ApiOperation({ summary: 'Approve, reject or request changes on a workflow task' })
  actOnTask(
    @Param('taskId') taskId: string,
    @Req() req: { user: { userId: string; role: string } },
    @Body() dto: WorkflowDecisionDto,
  ) {
    return this.workflows.actOnTask(
      requireInstitutionId(),
      taskId,
      req.user.userId,
      req.user.role,
      dto,
    );
  }

  @Get('exceptions')
  @RequirePermissions(PERMISSIONS.WORKFLOWS_APPROVE)
  @ApiOperation({ summary: 'List failed workflow/integration exception queue items' })
  listExceptions() {
    return this.workflows.listExceptions(requireInstitutionId());
  }

  @Post('exceptions/:id/resolve')
  @RequirePermissions(PERMISSIONS.WORKFLOWS_APPROVE)
  @ApiOperation({ summary: 'Resolve an exception queue item manually' })
  resolveException(@Param('id') id: string, @Req() req: { user: { userId: string } }) {
    return this.workflows.resolveException(requireInstitutionId(), id, req.user.userId);
  }
}

@Module({
  controllers: [WorkflowsController],
  providers: [WorkflowsService],
  exports: [WorkflowsService],
})
export class WorkflowsModule {}
