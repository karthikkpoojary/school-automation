import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class AiChatDto {
  @IsOptional()
  @IsUUID()
  conversationId?: string;

  @IsString()
  assistantType!: string; // INSTITUTIONAL | ADMISSION | STUDENT | FINANCE | HOSTEL | CAREER | ADMIN

  @IsString()
  question!: string;

  @IsOptional()
  @IsString()
  languageCode?: string;

  @IsOptional()
  @IsBoolean()
  createEnquiryIfRequested?: boolean;

  @IsOptional()
  @IsString()
  enquiryName?: string;

  @IsOptional()
  @IsString()
  enquiryPhone?: string;
}

export class AgentProposeDto {
  @IsString()
  goal!: string;

  @IsOptional()
  @IsObject()
  contextParams?: Record<string, unknown>;
}

export class VoiceSessionDto {
  @IsString()
  languageCode!: string;

  @IsBoolean()
  consentGranted!: boolean;

  @IsString()
  transcript!: string;

  @IsOptional()
  @IsString()
  callerPhone?: string;

  @IsOptional()
  @IsString()
  callerName?: string;
}

export class EmailAssistDto {
  @IsString()
  senderEmail!: string;

  @IsString()
  subject!: string;

  @IsString()
  body!: string;
}

export class CircularSummarizeDto {
  @IsString()
  title!: string;

  @IsString()
  body!: string;

  @IsString()
  targetLanguage!: string;
}

export class MeetingMinutesDto {
  @IsString()
  meetingTitle!: string;

  @IsString()
  transcript!: string;
}

export class NlAnalyticsQueryDto {
  @IsString()
  question!: string;
}

export class OutreachUpdateDto {
  @IsString()
  outreachStatus!: string;

  @IsOptional()
  @IsString()
  counsellorNotes?: string;
}

export class FaceAttendanceDto {
  @IsUUID()
  studentId!: string;

  @IsUUID()
  sectionBatchId!: string;

  @IsBoolean()
  studentOptInConsent!: boolean;

  @IsNumber()
  @Min(0)
  @Max(1)
  livenessScore!: number;

  @IsNumber()
  @Min(0)
  @Max(1)
  similarityScore!: number;
}

export class AdmissionAssessDto {
  @IsOptional()
  @IsUUID()
  applicationId?: string;

  @IsString()
  docKind!: string;

  @IsString()
  rawText!: string;

  @IsNumber()
  applicantPercentage!: number;

  @IsNumber()
  minPercentage!: number;
}

export class TelemetryPingDto {
  @IsUUID()
  vehicleId!: string;

  @IsOptional()
  @IsUUID()
  routeId?: string;

  @IsNumber()
  latitude!: number;

  @IsNumber()
  longitude!: number;

  @IsNumber()
  speedKmph!: number;

  @IsOptional()
  @IsNumber()
  targetStopLat?: number;

  @IsOptional()
  @IsNumber()
  targetStopLng?: number;
}

export class RouteStopDto {
  @IsString()
  stopId!: string;

  @IsString()
  stopName!: string;

  @IsNumber()
  latitude!: number;

  @IsNumber()
  longitude!: number;

  @IsNumber()
  studentCount!: number;
}

export class RouteOptimizeDto {
  @IsNumber()
  campusLat!: number;

  @IsNumber()
  campusLng!: number;

  @IsNumber()
  vehicleCapacity!: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RouteStopDto)
  stops!: RouteStopDto[];
}

export class StaffCandidateDto {
  @IsString()
  candidateId!: string;

  @IsString()
  name!: string;

  @IsNumber()
  yearsExperience!: number;

  @IsString()
  qualificationsText!: string;
}

export class RecruitmentShortlistDto {
  @IsString()
  roleRequirements!: string;

  @IsNumber()
  minExperienceYears!: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StaffCandidateDto)
  candidates!: StaffCandidateDto[];
}

export class EquipmentSensorDto {
  @IsString()
  equipmentName!: string;

  @IsString()
  location!: string;

  @IsNumber()
  temperatureC!: number;

  @IsNumber()
  voltageVariancePct!: number;

  @IsNumber()
  daysSinceService!: number;
}

export class PredictiveScanDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EquipmentSensorDto)
  readings!: EquipmentSensorDto[];
}

export class PlacementMatchDto {
  @IsUUID()
  studentId!: string;

  @IsUUID()
  driveId!: string;
}

export class AccreditationMapDto {
  @IsString()
  framework!: string;

  @IsString()
  criterionCode!: string;
}

export class CrossDeptWorkflowDto {
  @IsString()
  workflowName!: string;

  @IsArray()
  @IsString({ each: true })
  departments!: string[];

  @IsOptional()
  @IsString()
  referenceEntityId?: string;
}
