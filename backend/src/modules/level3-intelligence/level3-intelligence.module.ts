import { Body, Controller, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { getTenantContext, requireInstitutionId } from '../../common/context/tenant.context';
import { PERMISSIONS } from '../../platform/rbac/permissions.catalog';
import { RequirePermissions, Roles } from '../../platform/rbac/rbac.decorators';
import { Level3AssistantsService } from './level3-assistants.service';
import { Level3OpsMlService } from './level3-ops-ml.service';
import {
  AccreditationMapDto,
  AdmissionAssessDto,
  AgentProposeDto,
  AiChatDto,
  CircularSummarizeDto,
  CrossDeptWorkflowDto,
  EmailAssistDto,
  FaceAttendanceDto,
  MeetingMinutesDto,
  NlAnalyticsQueryDto,
  OutreachUpdateDto,
  PlacementMatchDto,
  PredictiveScanDto,
  RecruitmentShortlistDto,
  RouteOptimizeDto,
  TelemetryPingDto,
  VoiceSessionDto,
} from './level3.dtos';

@ApiTags('Level 3: AI Assistants, Predictive ML, Voice, Vision, OR-Tools & IoT (L3-01 to L3-37)')
@ApiBearerAuth()
@Controller('l3')
export class Level3IntelligenceController {
  constructor(
    private readonly assistants: Level3AssistantsService,
    private readonly opsMl: Level3OpsMlService,
  ) {}

  // --- AI Assistants, Voice, Agentic Confirmation & Comms ---

  @Post('ai/chat')
  @RequirePermissions(PERMISSIONS.AI_ASSISTANT_USE)
  @ApiOperation({ summary: 'L3-01,04,13,16,21,30: Grounded permission-aware RAG chat' })
  chat(@Body() dto: AiChatDto) {
    const ctx = getTenantContext()!;
    return this.assistants.chat(requireInstitutionId(), ctx.userId!, ctx.role as RoleCode, dto);
  }

  @Get('ai/conversations')
  @RequirePermissions(PERMISSIONS.AI_ASSISTANT_USE)
  listMyConversations() {
    return this.assistants.listMyConversations(requireInstitutionId(), getTenantContext()!.userId!);
  }

  @Post('ai/agents/propose')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.FINANCE_ACCOUNTANT, RoleCode.HR_ADMIN)
  @ApiOperation({ summary: 'L3-33,37: Propose bounded agent workflow requiring human confirmation' })
  proposeAgent(@Body() dto: AgentProposeDto) {
    const ctx = getTenantContext()!;
    return this.assistants.proposeAgentWorkflow(requireInstitutionId(), ctx.userId!, ctx.role as RoleCode, dto);
  }

  @Post('ai/agents/proposals/:conversationId/confirm')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @RequirePermissions(PERMISSIONS.WORKFLOWS_APPROVE)
  @ApiOperation({ summary: 'L3-33,37: Explicit human confirmation gate to execute agent action' })
  confirmAgent(@Param('conversationId') conversationId: string) {
    return this.assistants.confirmAgentProposal(requireInstitutionId(), getTenantContext()!.userId!, conversationId);
  }

  @Post('voice/session')
  @RequirePermissions(PERMISSIONS.AI_ASSISTANT_USE)
  @ApiOperation({ summary: 'L3-03,14: Consent-gated multilingual voice assistant session' })
  voiceSession(@Body() dto: VoiceSessionDto) {
    return this.assistants.handleVoiceSession(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }

  @Post('comms/email-assist')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L3-15: Inbound request triage and human-reviewed draft reply' })
  emailAssist(@Body() dto: EmailAssistDto) {
    return this.assistants.assistEmailTriage(requireInstitutionId(), dto);
  }

  @Post('comms/circular-summarize')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_READ)
  @ApiOperation({ summary: 'L3-16: Multilingual parent circular summarization' })
  summarizeCircular(@Body() dto: CircularSummarizeDto) {
    return this.assistants.summarizeCircular(dto);
  }

  @Post('meetings/minutes')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L3-34: Extract structured decisions & action items from meeting transcript' })
  meetingMinutes(@Body() dto: MeetingMinutesDto) {
    return this.assistants.extractMeetingMinutes(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }

  // --- Admissions Assessment, Predictive Analytics, Safe NL Queries & Vision ---

  @Post('admissions/assess')
  @RequirePermissions(PERMISSIONS.ADMISSIONS_MANAGE)
  @ApiOperation({ summary: 'L3-02: OCR + deterministic admissions assessment (human decision required)' })
  assessApplication(@Body() dto: AdmissionAssessDto) {
    return this.opsMl.assessAdmissionApplication(requireInstitutionId(), dto);
  }

  @Post('analytics/student-risk/compute')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.TEACHER_FACULTY)
  @ApiOperation({ summary: 'L3-05: Compute explainable supportive student risk insights' })
  computeRisk() {
    return this.opsMl.computeStudentRiskInsights(requireInstitutionId());
  }

  @Get('analytics/student-risk')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.TEACHER_FACULTY)
  listRiskInsights() {
    return this.opsMl.listRiskInsights(requireInstitutionId());
  }

  @Patch('analytics/student-risk/:id/outreach')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.TEACHER_FACULTY)
  updateRiskOutreach(@Param('id') id: string, @Body() dto: OutreachUpdateDto) {
    return this.opsMl.updateRiskOutreach(requireInstitutionId(), id, dto);
  }

  @Post('analytics/attendance-anomalies/detect')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.TEACHER_FACULTY)
  @ApiOperation({ summary: 'L3-07: IsolationForest attendance drop & rapid mark detector' })
  detectAttendanceAnomalies() {
    return this.opsMl.detectAttendanceAnomalies(requireInstitutionId());
  }

  @Post('analytics/nl-query')
  @RequirePermissions(PERMISSIONS.AI_ANALYTICS_READ)
  @ApiOperation({ summary: 'L3-08,36: Governed semantic NL-to-KPI query (zero LLM SQL)' })
  nlAnalytics(@Body() dto: NlAnalyticsQueryDto) {
    return this.opsMl.querySafeNlAnalytics(requireInstitutionId(), dto);
  }

  @Get('analytics/fee-forecast')
  @RequirePermissions(PERMISSIONS.FINANCE_READ, PERMISSIONS.AI_ANALYTICS_READ)
  @ApiOperation({ summary: 'L3-09: LinearRegression fee cashflow & recovery projection' })
  feeForecast() {
    return this.opsMl.forecastFeeCashflow(requireInstitutionId());
  }

  @Post('attendance/face-checkin')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_MARK)
  @ApiOperation({ summary: 'L3-06: Strict opt-in liveness face recognition checkin' })
  faceCheckin(@Body() dto: FaceAttendanceDto) {
    return this.opsMl.faceAttendanceCheckin(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }

  // --- Scheduling Optimisers, Library, Transport GPS Telemetry & VRP ---

  @Post('scheduling/substitute-optimize')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.HR_ADMIN)
  @ApiOperation({ summary: 'L3-11,17: OR-Tools workload-balanced substitute selection' })
  optimizeSubstitute(@Body() body: { subjectId: string }) {
    return this.opsMl.optimizeSubstitute(requireInstitutionId(), body.subjectId || 'GENERAL');
  }

  @Get('library/recommendations/:studentId')
  @RequirePermissions(PERMISSIONS.LIBRARY_READ)
  @ApiOperation({ summary: 'L3-18: Personalized library book recommendations' })
  recommendBooks(@Param('studentId') studentId: string) {
    return this.opsMl.recommendLibraryBooks(requireInstitutionId(), studentId);
  }

  @Post('transport/telemetry')
  @RequirePermissions(PERMISSIONS.TRANSPORT_MANAGE)
  @ApiOperation({ summary: 'L3-19: Ingest GPS ping + compute ETA & geofence notification' })
  ingestTelemetry(@Body() dto: TelemetryPingDto) {
    return this.opsMl.ingestVehicleTelemetry(requireInstitutionId(), dto);
  }

  @Get('transport/my-child-bus')
  @RequirePermissions(PERMISSIONS.TRANSPORT_READ_OWN)
  @ApiOperation({ summary: 'L3-19: Parent/student ABAC-isolated live transport tracking' })
  myChildBus(@Query('vehicleId') vehicleId?: string) {
    const ctx = getTenantContext()!;
    return this.opsMl.getMyScopedChildBusTracking(
      requireInstitutionId(),
      ctx.userId!,
      ctx.role as RoleCode,
      vehicleId,
    );
  }

  @Get('transport/fleet-live')
  @RequirePermissions(PERMISSIONS.TRANSPORT_MANAGE)
  fleetLive() {
    return this.opsMl.getFleetLive(requireInstitutionId());
  }

  @Post('transport/route-optimize')
  @RequirePermissions(PERMISSIONS.TRANSPORT_MANAGE)
  @ApiOperation({ summary: 'L3-20: OR-Tools/Haversine bus stop route optimizer' })
  optimizeRoute(@Body() dto: RouteOptimizeDto) {
    return this.opsMl.optimizeRouteStops(dto);
  }

  // --- HR, Procurement, Maintenance, Grievances, Events, Placements, Compliance & Saga ---

  @Post('hr/recruitment-shortlist')
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  @ApiOperation({ summary: 'L3-22: Explainable HR candidate shortlisting assist' })
  shortlistRecruitment(@Body() dto: RecruitmentShortlistDto) {
    return this.opsMl.shortlistRecruitmentCandidates(dto);
  }

  @Get('hr/performance-insights')
  @Roles(RoleCode.HR_ADMIN, RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L3-23: Gated advisory-only employee performance metrics summary' })
  performanceInsights() {
    return this.opsMl.getGatedEmployeePerformanceInsights(requireInstitutionId());
  }

  @Get('procurement/reorder-forecast')
  @RequirePermissions(PERMISSIONS.INVENTORY_PROCUREMENT_MANAGE)
  @ApiOperation({ summary: 'L3-24: Inventory demand & reorder quantity forecast' })
  reorderForecast() {
    return this.opsMl.getProcurementReorderForecast(requireInstitutionId());
  }

  @Post('maintenance/predictive-scan')
  @RequirePermissions(PERMISSIONS.MAINTENANCE_MANAGE)
  @ApiOperation({ summary: 'L3-25: Equipment sensor anomaly & predictive failure alert' })
  predictiveMaintenance(@Body() dto: PredictiveScanDto) {
    return this.opsMl.scanPredictiveMaintenance(requireInstitutionId(), dto);
  }

  @Post('maintenance/ai-triage')
  @Roles(RoleCode.PRINCIPAL_ADMIN, RoleCode.TEACHER_FACULTY, RoleCode.STUDENT, RoleCode.TRANSPORT_MANAGER)
  @ApiOperation({ summary: 'L3-26: NLP maintenance fault trade & checklist triage' })
  triageMaintenance(@Body() body: { description: string; location: string }) {
    return this.opsMl.triageMaintenanceIssue(body.description || '', body.location || 'Campus');
  }

  @Get('grievances/clusters')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L3-27: Privacy-respecting grievance theme clustering' })
  clusterGrievances() {
    const canSeeSensitive = Boolean(getTenantContext()?.abacScope?.sensitiveGrievanceAccess);
    return this.opsMl.clusterGrievances(requireInstitutionId(), canSeeSensitive);
  }

  @Post('events/plan-assist')
  @RequirePermissions(PERMISSIONS.COMMUNICATION_PUBLISH)
  @ApiOperation({ summary: 'L3-28: AI event planning checklist draft' })
  planEvent(@Body() body: { title: string; eventDate: string; expectedAttendees: number }) {
    return this.opsMl.planEventChecklist(body.title, body.eventDate, body.expectedAttendees || 100);
  }

  @Post('placements/match-profile')
  @RequirePermissions(PERMISSIONS.INSTITUTION_READ)
  @ApiOperation({ summary: 'L3-29: Student skill-gap & readiness matching' })
  matchPlacement(@Body() dto: PlacementMatchDto) {
    return this.opsMl.matchPlacementProfile(requireInstitutionId(), dto);
  }

  @Post('compliance/accreditation-map')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L3-31: Map institutional evidence to NAAC/NBA/CBSE criteria' })
  mapAccreditation(@Body() dto: AccreditationMapDto) {
    return this.opsMl.mapAccreditationEvidence(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }

  @Get('compliance/analysis')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  @ApiOperation({ summary: 'L3-32: Automated statutory compliance evidence triage' })
  analyzeCompliance() {
    return this.opsMl.analyzeComplianceStatus(requireInstitutionId());
  }

  @Post('workflows/cross-department')
  @Roles(RoleCode.PRINCIPAL_ADMIN)
  @ApiOperation({ summary: 'L3-35: Multi-department exception-monitored saga workflow' })
  crossDeptWorkflow(@Body() dto: CrossDeptWorkflowDto) {
    return this.opsMl.triggerCrossDeptWorkflow(requireInstitutionId(), getTenantContext()!.userId!, dto);
  }
}

@Module({
  controllers: [Level3IntelligenceController],
  providers: [Level3AssistantsService, Level3OpsMlService],
})
export class Level3IntelligenceModule {}
