import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { PlatformOnly, Roles } from '../../platform/rbac/rbac.decorators';
import { DashboardsService } from './dashboards.service';

@ApiTags('Role Dashboards (Live PostgreSQL Queries)')
@ApiBearerAuth()
@Controller('dashboards')
export class DashboardsController {
  constructor(private readonly dashboards: DashboardsService) {}

  @PlatformOnly()
  @Roles(RoleCode.SUPER_ADMIN)
  @Get('super-admin')
  @ApiOperation({ summary: 'Super Admin platform-wide live dashboard' })
  getSuperAdmin() {
    return this.dashboards.getSuperAdminDashboard();
  }

  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @Get('principal')
  @ApiOperation({ summary: 'Principal / Institution Admin live dashboard' })
  getPrincipal() {
    return this.dashboards.getPrincipalDashboard(requireInstitutionId());
  }

  @Roles(RoleCode.TEACHER_FACULTY)
  @Get('teacher')
  @ApiOperation({ summary: 'Teacher / Faculty assigned classes live dashboard' })
  getTeacher(@Req() req: { user: { userId: string } }) {
    return this.dashboards.getTeacherDashboard(requireInstitutionId(), req.user.userId);
  }

  @Roles(RoleCode.STUDENT)
  @Get('student')
  @ApiOperation({ summary: 'Student personal live dashboard' })
  getStudent(@Req() req: { user: { userId: string } }) {
    return this.dashboards.getStudentDashboard(requireInstitutionId(), req.user.userId);
  }

  @Roles(RoleCode.PARENT)
  @Get('parent')
  @ApiOperation({ summary: 'Parent linked-children live dashboard' })
  getParent(@Req() req: { user: { userId: string } }, @Query('studentId') studentId?: string) {
    return this.dashboards.getParentDashboard(requireInstitutionId(), req.user.userId, studentId);
  }

  @Roles(RoleCode.FINANCE_ACCOUNTANT, RoleCode.PRINCIPAL_ADMIN)
  @Get('finance')
  @ApiOperation({ summary: 'Finance & Accountant live dashboard' })
  getFinance() {
    return this.dashboards.getFinanceDashboard(requireInstitutionId());
  }

  @Roles(RoleCode.HR_ADMIN, RoleCode.PRINCIPAL_ADMIN)
  @Get('hr')
  @ApiOperation({ summary: 'HR & Staff Admin live dashboard' })
  getHr() {
    return this.dashboards.getHrDashboard(requireInstitutionId());
  }

  @Roles(RoleCode.TRANSPORT_MANAGER, RoleCode.PRINCIPAL_ADMIN)
  @Get('transport')
  @ApiOperation({ summary: 'Transport Manager fleet & route live dashboard' })
  getTransport() {
    return this.dashboards.getTransportDashboard(requireInstitutionId());
  }

  @Roles(RoleCode.LIBRARIAN, RoleCode.PRINCIPAL_ADMIN)
  @Get('library')
  @ApiOperation({ summary: 'Librarian inventory & circulation live dashboard' })
  getLibrary() {
    return this.dashboards.getLibraryDashboard(requireInstitutionId());
  }
}
