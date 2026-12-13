import { Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import {
  PlatformOnly,
  Public,
  RequirePermissions,
  Roles,
} from '../rbac/rbac.decorators';
import { PERMISSIONS } from '../rbac/permissions.catalog';
import {
  CreateCampusDto,
  RecordConsentDto,
  RegisterInstitutionDto,
  UpdateInstitutionSettingsDto,
  UpdateInstitutionStatusDto,
  UpdateRolePermissionsDto,
} from './tenancy.dto';
import { TenancyService } from './tenancy.service';

@ApiTags('Institutions & Platform Governance')
@Controller()
export class TenancyController {
  constructor(private readonly tenancy: TenancyService) {}

  @Public()
  @Get('institutions/directory')
  @ApiOperation({ summary: 'Public active institution directory for mobile login picker' })
  listDirectory(@Query('q') q?: string) {
    return this.tenancy.listPublicDirectory(q);
  }

  @Public()
  @Post('institutions/register')
  @ApiOperation({ summary: 'Onboard a new school or college tenant' })
  registerInstitution(@Body() dto: RegisterInstitutionDto) {
    return this.tenancy.registerInstitution(dto);
  }

  @ApiBearerAuth()
  @PlatformOnly()
  @Roles(RoleCode.SUPER_ADMIN)
  @Get('platform/institutions')
  @ApiOperation({ summary: 'Super Admin: list all registered institutions' })
  listAllInstitutions() {
    return this.tenancy.listAllInstitutions();
  }

  @ApiBearerAuth()
  @PlatformOnly()
  @Roles(RoleCode.SUPER_ADMIN)
  @Patch('platform/institutions/:id/status')
  @ApiOperation({ summary: 'Super Admin: approve, suspend or archive an institution' })
  updateStatus(@Param('id') id: string, @Body() dto: UpdateInstitutionStatusDto) {
    return this.tenancy.updateInstitutionStatus(id, dto);
  }

  @ApiBearerAuth()
  @Get('institutions/current')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'Get active institution details and campuses' })
  getCurrent() {
    return this.tenancy.getCurrentInstitution();
  }

  @ApiBearerAuth()
  @Patch('institutions/current/settings')
  @RequirePermissions(PERMISSIONS.INSTITUTION_SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Update institution branding, School/College flags & DPDP config' })
  updateSettings(@Body() dto: UpdateInstitutionSettingsDto) {
    return this.tenancy.updateInstitutionSettings(dto);
  }

  @ApiBearerAuth()
  @Post('institutions/current/campuses')
  @RequirePermissions(PERMISSIONS.INSTITUTION_SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Add a campus to the active institution' })
  createCampus(@Body() dto: CreateCampusDto) {
    return this.tenancy.createCampus(dto);
  }

  @ApiBearerAuth()
  @Get('institutions/current/roles')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  @ApiOperation({ summary: 'List institution roles and resolved permissions' })
  listRoles() {
    return this.tenancy.listRoles();
  }

  @ApiBearerAuth()
  @Put('institutions/current/roles/:roleId/permissions')
  @RequirePermissions(PERMISSIONS.ROLES_MANAGE)
  @ApiOperation({ summary: 'Update custom permissions for an institution role' })
  updateRolePermissions(@Param('roleId') roleId: string, @Body() dto: UpdateRolePermissionsDto) {
    return this.tenancy.updateRolePermissions(roleId, dto);
  }

  @ApiBearerAuth()
  @Get('privacy/consents')
  @ApiOperation({ summary: 'List DPDP consent records for current user or linked children' })
  listConsents() {
    return this.tenancy.listMyConsents();
  }

  @ApiBearerAuth()
  @Post('privacy/consents')
  @ApiOperation({ summary: 'Grant or withdraw DPDP consent' })
  recordConsent(@Body() dto: RecordConsentDto) {
    return this.tenancy.recordConsent(dto);
  }
}
