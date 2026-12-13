import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';
import { requireInstitutionId } from '../../common/context/tenant.context';
import { AuditService } from '../../platform/audit/audit.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions } from '../../platform/rbac/rbac.decorators';
import { StorageService } from '../../platform/storage/storage.module';

export class CreateEmployeeDto {
  @IsString()
  @IsNotEmpty()
  firstName!: string;

  @IsString()
  @IsNotEmpty()
  lastName!: string;

  @IsString()
  @IsNotEmpty()
  designation!: string;

  @IsString()
  @IsNotEmpty()
  employeeType!: string; // TEACHING | NON_TEACHING | DRIVER

  @IsDateString()
  joiningDate!: string;

  @IsOptional()
  @IsDateString()
  contractEndAt?: string;
}

export class AllocateLeaveBalanceDto {
  @IsInt()
  year!: number;

  @IsString()
  @IsNotEmpty()
  leaveType!: string;

  @IsInt()
  @Min(1)
  allocatedDays!: number;
}

export class CreateEmployeeDocumentDto {
  @IsString()
  @IsNotEmpty()
  docType!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  filename!: string;

  @IsString()
  @IsNotEmpty()
  mimeType!: string;
}

@Injectable()
export class HrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  // L1-33: Employee Record Management
  async listEmployees(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.employee.findMany({
          where: { institutionId },
          orderBy: { employeeCode: 'asc' },
          take: 200,
        }),
      institutionId,
    );
  }

  async createEmployee(institutionId: string, dto: CreateEmployeeDto) {
    return this.prisma.withTenant(async (tx) => {
      const count = await tx.employee.count({ where: { institutionId } });
      const employeeCode = `EMP-${String(count + 1).padStart(4, '0')}`;

      const emp = await tx.employee.create({
        data: {
          institutionId,
          employeeCode,
          firstName: dto.firstName,
          lastName: dto.lastName,
          designation: dto.designation,
          employeeType: dto.employeeType,
          joiningDate: new Date(dto.joiningDate),
          contractEndAt: dto.contractEndAt ? new Date(dto.contractEndAt) : null,
        },
      });

      // Seed default annual leave balances (CL: 12, SL: 8)
      const year = new Date().getFullYear();
      await tx.employeeLeaveBalance.createMany({
        data: [
          { institutionId, employeeId: emp.id, year, leaveType: 'CASUAL', allocatedDays: 12 },
          { institutionId, employeeId: emp.id, year, leaveType: 'SICK', allocatedDays: 8 },
        ],
      });

      await this.audit.log(
        {
          action: 'EMPLOYEE_CREATED',
          resourceType: 'Employee',
          resourceId: emp.id,
          institutionId,
          afterState: { employeeCode },
        },
        tx,
      );

      return emp;
    }, institutionId);
  }

  // L1-34: Employee Leave Balance Tracking
  async getLeaveBalances(institutionId: string, employeeId: string, year?: number) {
    const targetYear = year || new Date().getFullYear();
    return this.prisma.withTenant(
      (tx) =>
        tx.employeeLeaveBalance.findMany({
          where: { institutionId, employeeId, year: targetYear },
          orderBy: { leaveType: 'asc' },
        }),
      institutionId,
    );
  }

  async upsertLeaveBalance(
    institutionId: string,
    employeeId: string,
    dto: AllocateLeaveBalanceDto,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const emp = await tx.employee.findFirst({ where: { id: employeeId, institutionId } });
      if (!emp) throw new NotFoundException('Employee not found');

      return tx.employeeLeaveBalance.upsert({
        where: {
          institutionId_employeeId_year_leaveType: {
            institutionId,
            employeeId,
            year: dto.year,
            leaveType: dto.leaveType,
          },
        },
        update: { allocatedDays: dto.allocatedDays },
        create: {
          institutionId,
          employeeId,
          year: dto.year,
          leaveType: dto.leaveType,
          allocatedDays: dto.allocatedDays,
        },
      });
    }, institutionId);
  }

  async consumeLeaveBalance(
    institutionId: string,
    employeeId: string,
    year: number,
    leaveType: string,
    days: number,
  ) {
    return this.prisma.withTenant(async (tx) => {
      const bal = await tx.employeeLeaveBalance.findUnique({
        where: {
          institutionId_employeeId_year_leaveType: { institutionId, employeeId, year, leaveType },
        },
      });
      if (!bal) throw new NotFoundException('Leave balance allocation not found');
      if (bal.usedDays + days > bal.allocatedDays) {
        throw new BadRequestException('Insufficient leave balance');
      }
      return tx.employeeLeaveBalance.update({
        where: { id: bal.id },
        data: { usedDays: { increment: days } },
      });
    }, institutionId);
  }

  // L1-35: Employee Document Management (Private S3 signed URLs)
  async registerEmployeeDocument(
    institutionId: string,
    employeeId: string,
    dto: CreateEmployeeDocumentDto,
  ) {
    const signedUpload = await this.storage.getUploadSignedUrl(
      institutionId,
      `hr/${employeeId}`,
      dto.filename,
      dto.mimeType,
    );

    const doc = await this.prisma.withTenant(
      async (tx) => {
        const emp = await tx.employee.findFirst({ where: { id: employeeId, institutionId } });
        if (!emp) throw new NotFoundException('Employee not found');
        return tx.employeeDocument.create({
          data: {
            institutionId,
            employeeId,
            docType: dto.docType,
            title: dto.title,
            s3Key: signedUpload.key,
          },
        });
      },
      institutionId,
    );

    return { document: doc, uploadTarget: signedUpload };
  }

  async listEmployeeDocuments(institutionId: string, employeeId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.employeeDocument.findMany({
          where: { institutionId, employeeId },
          orderBy: { uploadedAt: 'desc' },
        }),
      institutionId,
    );
  }
}

@ApiTags('HR (L1-33 to L1-35)')
@ApiBearerAuth()
@Controller('hr')
export class HrController {
  constructor(private readonly hr: HrService) {}

  @Get('employees')
  @RequirePermissions(PERMISSIONS.HR_READ)
  @ApiOperation({ summary: 'L1-33: List employee master records' })
  listEmployees() {
    return this.hr.listEmployees(requireInstitutionId());
  }

  @Post('employees')
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  @ApiOperation({ summary: 'L1-33: Create employee record with default leave ledger' })
  createEmployee(@Body() dto: CreateEmployeeDto) {
    return this.hr.createEmployee(requireInstitutionId(), dto);
  }

  @Get('employees/:id/leave-balances')
  @RequirePermissions(PERMISSIONS.HR_READ)
  @ApiOperation({ summary: 'L1-34: Get employee leave balance and usage history' })
  getLeaveBalances(@Param('id') id: string, @Query('year') year?: string) {
    return this.hr.getLeaveBalances(requireInstitutionId(), id, year ? Number(year) : undefined);
  }

  @Post('employees/:id/leave-balances')
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  upsertLeaveBalance(@Param('id') id: string, @Body() dto: AllocateLeaveBalanceDto) {
    return this.hr.upsertLeaveBalance(requireInstitutionId(), id, dto);
  }

  @Get('employees/:id/documents')
  @RequirePermissions(PERMISSIONS.HR_READ)
  @ApiOperation({ summary: 'L1-35: List employee documents' })
  listDocs(@Param('id') id: string) {
    return this.hr.listEmployeeDocuments(requireInstitutionId(), id);
  }

  @Post('employees/:id/documents')
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  @ApiOperation({ summary: 'L1-35: Register employee document and issue private S3 upload URL' })
  addDoc(@Param('id') id: string, @Body() dto: CreateEmployeeDocumentDto) {
    return this.hr.registerEmployeeDocument(requireInstitutionId(), id, dto);
  }
}

@Module({
  controllers: [HrController],
  providers: [HrService],
  exports: [HrService],
})
export class HrModule {}
