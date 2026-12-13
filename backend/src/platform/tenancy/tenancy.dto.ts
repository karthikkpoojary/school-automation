import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ConsentPurpose,
  ConsentStatus,
  InstitutionStatus,
  InstitutionType,
} from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class RegisterInstitutionDto {
  @ApiProperty({ example: 'sunrise-public-school' })
  @IsString()
  @IsNotEmpty()
  code!: string;

  @ApiProperty({ example: 'Sunrise Public School' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ enum: InstitutionType })
  @IsEnum(InstitutionType)
  institutionType!: InstitutionType;

  @ApiPropertyOptional({ example: 'CBSE' })
  @IsOptional()
  @IsString()
  boardOrAffiliation?: string;

  @ApiProperty({ example: 'admin@sunrise.edu.in' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: '+919876543210' })
  @IsString()
  @IsNotEmpty()
  phone!: string;

  @ApiProperty({ example: 'Bengaluru' })
  @IsString()
  @IsNotEmpty()
  city!: string;

  @ApiProperty({ example: 'Karnataka' })
  @IsString()
  @IsNotEmpty()
  state!: string;

  @ApiProperty({ example: '560001' })
  @IsString()
  @IsNotEmpty()
  pincode!: string;

  @ApiProperty({ example: 'Dr. Kavita Rao' })
  @IsString()
  @IsNotEmpty()
  principalName!: string;

  @ApiProperty({ example: 'EduOps@2026!' })
  @IsString()
  @MinLength(8)
  principalPassword!: string;
}

export class UpdateInstitutionStatusDto {
  @ApiProperty({ enum: InstitutionStatus })
  @IsEnum(InstitutionStatus)
  status!: InstitutionStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class UpdateInstitutionSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  brandingConfig?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  featureFlags?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  dpdpSettings?: Record<string, unknown>;
}

export class CreateCampusDto {
  @ApiProperty({ example: 'MAIN' })
  @IsString()
  @IsNotEmpty()
  code!: string;

  @ApiProperty({ example: 'Main Campus' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  address!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  city!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  state!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  pincode!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class UpdateRolePermissionsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  permissionCodes!: string[];
}

export class RecordConsentDto {
  @ApiProperty({ enum: ConsentPurpose })
  @IsEnum(ConsentPurpose)
  purpose!: ConsentPurpose;

  @ApiProperty({ enum: ConsentStatus })
  @IsEnum(ConsentStatus)
  status!: ConsentStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  studentId?: string;
}
