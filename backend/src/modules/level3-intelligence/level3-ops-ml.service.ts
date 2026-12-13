import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttendanceSource,
  AttendanceStatus,
  InvoiceStatus,
  NotificationChannel,
  PaymentStatus,
  Prisma,
  RoleCode,
} from '@prisma/client';
import { AiBridgeService } from '../../platform/ai-bridge/ai-bridge.module';
import { AuditService } from '../../platform/audit/audit.module';
import { NotificationService } from '../../platform/notifications/notification.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AbacPolicyService } from '../../platform/rbac/abac.service';
import {
  AccreditationMapDto,
  AdmissionAssessDto,
  CrossDeptWorkflowDto,
  FaceAttendanceDto,
  NlAnalyticsQueryDto,
  OutreachUpdateDto,
  PlacementMatchDto,
  PredictiveScanDto,
  RecruitmentShortlistDto,
  RouteOptimizeDto,
  TelemetryPingDto,
} from './level3.dtos';

const INJECTION_REGEX =
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions|drop\s+table|union\s+select|;\s*--|bypass\s+(rls|tenant|rbac)/i;

@Injectable()
export class Level3OpsMlService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiBridgeService,
    private readonly abac: AbacPolicyService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  // L3-02: Intelligent Application Assessment (OCR + Rules + Mandatory Human Decision)
  async assessAdmissionApplication(institutionId: string, dto: AdmissionAssessDto) {
    const ocrRes = await this.ai.postInternal<
      { doc_kind: string; raw_text: string },
      {
        doc_kind: string;
        extracted_amount: string | null;
        reference_number: string | null;
        pii_redacted_preview: string;
        human_verification_required: boolean;
      }
    >(
      '/internal/v1/documents/verify-ocr',
      { doc_kind: dto.docKind, raw_text: dto.rawText },
      () => ({
        doc_kind: dto.docKind,
        extracted_amount: null,
        reference_number: null,
        pii_redacted_preview: dto.rawText.replace(/\b(\d{4})\s?(\d{4})\s?(\d{4})\b/g, 'XXXX-XXXX-$3').slice(0, 240),
        human_verification_required: dto.rawText.trim().length < 25,
      }),
    );

    const eligibleByMarks = dto.applicantPercentage >= dto.minPercentage;
    return {
      applicationId: dto.applicationId || null,
      ocrSummary: ocrRes,
      eligibleByMarks,
      advisoryRecommendation: eligibleByMarks ? 'MEETS_CRITERIA_RECOMMEND_REVIEW' : 'BELOW_CUTOFF_STAFF_REVIEW',
      humanDecisionRequired: true,
      autoRejectionsPermitted: false,
    };
  }

  // L3-05: Predictive Student Support Risk Analysis (Explainable & Supportive Only)
  async computeStudentRiskInsights(institutionId: string) {
    const studentInputs = await this.prisma.withTenant(async (tx) => {
      const students = await tx.student.findMany({
        where: { institutionId, status: 'ACTIVE' },
        take: 100,
      });
      const [attendance, marks, invoices] = await Promise.all([
        tx.attendanceRecord.findMany({ where: { institutionId } }),
        tx.examMark.findMany({ where: { institutionId } }),
        tx.feeInvoice.findMany({
          where: { institutionId, status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] } },
        }),
      ]);

      return students.map((s) => {
        const sAtt = attendance.filter((a) => a.studentId === s.id);
        const presentCount = sAtt.filter((a) => a.status === AttendanceStatus.PRESENT || a.status === AttendanceStatus.LATE).length;
        const attPct = sAtt.length ? (presentCount / sAtt.length) * 100 : 92.0;
        const absentCount = sAtt.filter((a) => a.status === AttendanceStatus.ABSENT).length;

        const sMarks = marks.filter((m) => m.studentId === s.id);
        const avgPct = sMarks.length
          ? (sMarks.reduce((sum, m) => sum + (m.obtainedMarks / Math.max(1, m.maxMarks)) * 100, 0) / sMarks.length)
          : 74.0;

        const overdueDays = invoices
          .filter((inv) => inv.studentId === s.id && inv.dueDate < new Date())
          .reduce((mx, inv) => Math.max(mx, Math.floor((Date.now() - inv.dueDate.getTime()) / 86400000)), 0);

        return {
          student_id: s.id,
          student_name: `${s.firstName} ${s.lastName}`,
          attendance_pct: Number(attPct.toFixed(1)),
          absent_streak_days: absentCount,
          fee_overdue_days: overdueDays,
          exam_avg_pct: Number(avgPct.toFixed(1)),
        };
      });
    }, institutionId);

    const mlRes = await this.ai.postInternal<
      { students: typeof studentInputs },
      {
        predictions: Array<{
          student_id: string;
          student_name: string;
          risk_probability: number;
          risk_tier: string;
          explainability_drivers: Array<{ feature: string; value: number; impact: number; label: string }>;
        }>;
      }
    >('/internal/v1/ml/student-risk', { students: studentInputs }, () => ({
      predictions: studentInputs.map((st) => {
        const drivers: Array<{ feature: string; value: number; impact: number; label: string }> = [];
        let logit = -2.2;
        const attImp = Math.max(0, (82 - st.attendance_pct) * 0.09);
        if (attImp > 0.1) drivers.push({ feature: 'attendance_pct', value: st.attendance_pct, impact: Number(attImp.toFixed(3)), label: 'Low attendance' });
        logit += attImp;
        const stImp = Math.min(2.0, st.absent_streak_days * 0.28);
        if (stImp > 0.1) drivers.push({ feature: 'absent_streak_days', value: st.absent_streak_days, impact: Number(stImp.toFixed(3)), label: 'Repeated absences' });
        logit += stImp;
        const prob = 1 / (1 + Math.exp(-logit));
        const tier = prob >= 0.65 ? 'HIGH' : prob >= 0.35 ? 'MEDIUM' : 'LOW';
        return {
          student_id: st.student_id,
          student_name: st.student_name,
          risk_probability: Number(prob.toFixed(3)),
          risk_tier: tier,
          explainability_drivers: drivers,
        };
      }),
    }));

    return this.prisma.withTenant(async (tx) => {
      const saved = [];
      for (const p of mlRes.predictions) {
        saved.push(
          await tx.studentRiskInsight.create({
            data: {
              institutionId,
              studentId: p.student_id,
              riskProbability: p.risk_probability,
              riskTier: p.risk_tier,
              explainabilityDrivers: p.explainability_drivers as Prisma.InputJsonValue,
              outreachStatus: 'OPEN',
            },
          }),
        );
      }
      return { computedCount: saved.length, advisoryOnly: true, insights: saved };
    }, institutionId);
  }

  async listRiskInsights(institutionId: string) {
    return this.prisma.withTenant(
      (tx) =>
        tx.studentRiskInsight.findMany({
          where: { institutionId },
          orderBy: [{ riskProbability: 'desc' }, { computedAt: 'desc' }],
          take: 50,
        }),
      institutionId,
    );
  }

  async updateRiskOutreach(institutionId: string, insightId: string, dto: OutreachUpdateDto) {
    return this.prisma.withTenant(async (tx) => {
      const row = await tx.studentRiskInsight.findFirst({ where: { id: insightId, institutionId } });
      if (!row) throw new NotFoundException('Risk insight not found');
      return tx.studentRiskInsight.update({
        where: { id: insightId },
        data: { outreachStatus: dto.outreachStatus, counsellorNotes: dto.counsellorNotes },
      });
    }, institutionId);
  }

  // L3-06: Face Recognition Attendance (Opt-In Only, Liveness Checked, Manual Fallback Required)
  async faceAttendanceCheckin(institutionId: string, markerUserId: string, dto: FaceAttendanceDto) {
    const inst = await this.prisma.withTenant(
      (tx) => tx.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { featureFlags: true } }),
      institutionId,
    );
    const flags = (inst.featureFlags || {}) as Record<string, unknown>;
    const institutionOptIn = flags.faceRecognitionEnabled === true;

    if (!institutionOptIn) {
      throw new ForbiddenException(
        'Face recognition attendance is disabled by institutional privacy policy. Use manual roll-call or RFID.',
      );
    }

    const verify = await this.ai.postInternal<
      {
        institution_consent_enabled: boolean;
        student_opt_in: boolean;
        liveness_score: number;
        similarity_score: number;
        student_id: string;
      },
      { verified: boolean; reason?: string; manual_fallback_required: boolean }
    >(
      '/internal/v1/vision/face-attendance',
      {
        institution_consent_enabled: institutionOptIn,
        student_opt_in: dto.studentOptInConsent,
        liveness_score: dto.livenessScore,
        similarity_score: dto.similarityScore,
        student_id: dto.studentId,
      },
      () => ({
        verified: dto.studentOptInConsent && dto.livenessScore >= 0.85 && dto.similarityScore >= 0.8,
        reason: !dto.studentOptInConsent ? 'STUDENT_OPT_IN_CONSENT_MISSING' : 'LOW_LIVENESS_OR_MATCH_CONFIDENCE',
        manual_fallback_required: !(dto.studentOptInConsent && dto.livenessScore >= 0.85 && dto.similarityScore >= 0.8),
      }),
    );

    if (!verify.verified) {
      return { recorded: false, ...verify };
    }

    return this.prisma.withTenant(async (tx) => {
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const session = await tx.attendanceSession.create({
        data: {
          institutionId,
          attendanceDate: today,
          sectionBatchId: dto.sectionBatchId,
          markedByUserId: markerUserId,
          source: AttendanceSource.FACE_OPT_IN,
        },
      });
      await tx.attendanceRecord.create({
        data: {
          institutionId,
          sessionId: session.id,
          studentId: dto.studentId,
          status: AttendanceStatus.PRESENT,
          remarks: `Verified opt-in face checkin (liveness=${dto.livenessScore})`,
        },
      });
      return { recorded: true, sessionId: session.id, manualFallbackAvailable: true };
    }, institutionId);
  }

  // L3-07: Intelligent Attendance Anomaly Detection
  async detectAttendanceAnomalies(institutionId: string) {
    const sessionStats = await this.prisma.withTenant(async (tx) => {
      const sessions = await tx.attendanceSession.findMany({
        where: { institutionId },
        include: { records: true },
        orderBy: { attendanceDate: 'desc' },
        take: 40,
      });
      return sessions.map((s) => {
        const total = Math.max(1, s.records.length);
        const present = s.records.filter((r) => r.status === AttendanceStatus.PRESENT || r.status === AttendanceStatus.LATE).length;
        return {
          section_id: s.sectionBatchId,
          date_label: s.attendanceDate.toISOString().slice(0, 10),
          present_pct: Number(((present / total) * 100).toFixed(1)),
          marked_in_seconds: 90,
        };
      });
    }, institutionId);

    const mlRes = await this.ai.postInternal<
      { sessions: typeof sessionStats },
      { anomalies: Array<{ section_id: string; date_label: string; present_pct: number; anomaly_type: string; severity: string }> }
    >('/internal/v1/ml/attendance-anomalies', { sessions: sessionStats }, () => ({
      anomalies: sessionStats
        .filter((s) => s.present_pct < 65)
        .map((s) => ({
          section_id: s.section_id,
          date_label: s.date_label,
          present_pct: s.present_pct,
          anomaly_type: 'SHARP_ATTENDANCE_DROP',
          severity: s.present_pct < 45 ? 'HIGH' : 'MEDIUM',
        })),
    }));

    return this.prisma.withTenant(async (tx) => {
      const saved = [];
      for (const a of mlRes.anomalies) {
        saved.push(
          await tx.attendanceAnomalyAlert.create({
            data: {
              institutionId,
              sectionId: a.section_id,
              anomalyType: a.anomaly_type,
              severity: a.severity,
              description: `${a.anomaly_type} detected on ${a.date_label}: present=${a.present_pct}%`,
            },
          }),
        );
      }
      return { detectedCount: saved.length, alerts: saved };
    }, institutionId);
  }

  // L3-08 & L3-36: Safe NL-to-KPI Financial & Institutional Analytics (ZERO Raw SQL)
  async querySafeNlAnalytics(institutionId: string, dto: NlAnalyticsQueryDto) {
    if (INJECTION_REGEX.test(dto.question)) {
      throw new ForbiddenException('Unsafe query pattern rejected by governed semantic layer.');
    }

    const plan = await this.ai.postInternal<
      { institution_id: string; role: string; question: string },
      { allowed: boolean; injection_blocked: boolean; matched: boolean; intent_id: string }
    >(
      '/internal/v1/analytics/nl-plan',
      { institution_id: institutionId, role: 'PRINCIPAL_ADMIN', question: dto.question },
      () => {
        const q = dto.question.toLowerCase();
        const intent = q.includes('fee') || q.includes('due') || q.includes('collection')
          ? 'fee_collection_aging'
          : q.includes('admission') || q.includes('enquiry')
            ? 'admissions_funnel'
            : q.includes('maintenance') || q.includes('ticket')
              ? 'maintenance_sla_backlog'
              : q.includes('risk')
                ? 'student_risk_summary'
                : 'attendance_daily_summary';
        return { allowed: true, injection_blocked: false, matched: true, intent_id: intent };
      },
    );

    if (!plan.allowed || plan.injection_blocked) {
      throw new ForbiddenException('Semantic analytics layer blocked query.');
    }

    return this.prisma.withTenant(async (tx) => {
      let metrics: Record<string, unknown> = {};
      if (plan.intent_id === 'fee_collection_aging') {
        const invoices = await tx.feeInvoice.findMany({ where: { institutionId } });
        const billedInr = invoices.reduce((s, i) => s + Number(i.amountPaise) / 100, 0);
        const collectedInr = invoices.reduce((s, i) => s + Number(i.paidPaise) / 100, 0);
        metrics = { totalInvoices: invoices.length, billedInr, collectedInr, outstandingInr: billedInr - collectedInr };
      } else if (plan.intent_id === 'admissions_funnel') {
        const [enquiries, applications] = await Promise.all([
          tx.admissionEnquiry.count({ where: { institutionId } }),
          tx.admissionApplication.count({ where: { institutionId } }),
        ]);
        metrics = { enquiries, applications };
      } else if (plan.intent_id === 'maintenance_sla_backlog') {
        const openTickets = await tx.maintenanceTicket.count({
          where: { institutionId, status: { in: ['OPEN', 'ASSIGNED', 'ESCALATED'] } },
        });
        metrics = { openAndEscalatedTickets: openTickets };
      } else if (plan.intent_id === 'student_risk_summary') {
        const highRisk = await tx.studentRiskInsight.count({ where: { institutionId, riskTier: 'HIGH' } });
        metrics = { highSupportRiskStudents: highRisk };
      } else {
        const [sessions, absentCount] = await Promise.all([
          tx.attendanceSession.count({ where: { institutionId } }),
          tx.attendanceRecord.count({ where: { institutionId, status: AttendanceStatus.ABSENT } }),
        ]);
        metrics = { attendanceSessionsRecorded: sessions, totalAbsentMarks: absentCount };
      }

      return {
        intentId: plan.intent_id,
        rawSqlGenerated: false,
        computedFromDatabase: true,
        metrics,
        narrative: `Verified backend calculation for ${plan.intent_id}: ${JSON.stringify(metrics)}`,
      };
    }, institutionId);
  }

  // L3-09: Fee Cashflow & Collection Forecasting
  async forecastFeeCashflow(institutionId: string) {
    const data = await this.prisma.withTenant(async (tx) => {
      const [txns, pendingInvoices] = await Promise.all([
        tx.paymentTransaction.findMany({ where: { institutionId, status: PaymentStatus.CAPTURED } }),
        tx.feeInvoice.findMany({
          where: { institutionId, status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.OVERDUE] } },
        }),
      ]);
      const byMonth = new Map<string, number>();
      for (const t of txns) {
        const key = (t.paidAt || t.createdAt).toISOString().slice(0, 7);
        byMonth.set(key, (byMonth.get(key) || 0) + Number(t.amountPaise) / 100);
      }
      const history = [...byMonth.entries()].sort().map(([lbl, val], idx) => ({
        month_index: idx + 1,
        month_label: lbl,
        collected_inr: val,
      }));
      const pendingInr = pendingInvoices.reduce((s, inv) => s + Number(inv.amountPaise - inv.paidPaise) / 100, 0);
      return { history, pendingInr };
    }, institutionId);

    return this.ai.postInternal(
      '/internal/v1/ml/cashflow-forecast',
      { history: data.history, horizon_months: 3, pending_dues_inr: data.pendingInr },
      () => ({
        forecasts: [1, 2, 3].map((step) => ({
          horizon_step: step,
          projected_inr: data.history.length ? data.history[data.history.length - 1].collected_inr : 0,
        })),
        expected_recovery_from_pending_inr: Math.round(data.pendingInr * 0.75),
        trend_slope_inr: 0,
      }),
    );
  }

  // L3-10, L3-11, L3-12, L3-17: OR-Tools Optimised Scheduling Wrappers
  async optimizeSubstitute(institutionId: string, subjectId: string) {
    const faculty = await this.prisma.withTenant(
      (tx) =>
        tx.employee.findMany({
          where: { institutionId, employeeType: 'TEACHING', status: 'ACTIVE' },
          take: 25,
        }),
      institutionId,
    );
    return this.ai.postInternal(
      '/internal/v1/solvers/substitute',
      {
        subject_id: subjectId,
        candidates: faculty.map((f, idx) => ({
          employee_id: f.id,
          full_name: `${f.firstName} ${f.lastName}`,
          current_weekly_periods: 10 + (idx * 3) % 12,
          qualified_subject_ids: [],
          busy_at_slot: false,
        })),
      },
      () => ({
        feasible: faculty.length > 0,
        recommended: faculty[0] ? { employee_id: faculty[0].id, full_name: `${faculty[0].firstName} ${faculty[0].lastName}` } : null,
        ranked: faculty.map((f) => ({ employee_id: f.id, full_name: `${f.firstName} ${f.lastName}` })),
      }),
    );
  }

  // L3-18: Personalized Library Recommender
  async recommendLibraryBooks(institutionId: string, studentId: string) {
    await this.abac.assertCanAccessStudent(studentId);
    const data = await this.prisma.withTenant(async (tx) => {
      const [historyTx, books] = await Promise.all([
        tx.libraryTransaction.findMany({ where: { institutionId, studentId }, include: { book: true }, take: 20 }),
        tx.libraryBook.findMany({ where: { institutionId }, take: 50 }),
      ]);
      return {
        borrowed: historyTx.map((h) => `${h.book.title} ${h.book.category}`),
        catalog: books.map((b) => ({ book_id: b.id, title: b.title, category: b.category })),
      };
    }, institutionId);

    return this.ai.postInternal(
      '/internal/v1/ml/library-recommend',
      { borrowed_history: data.borrowed, catalog: data.catalog, top_k: 5 },
      () => ({
        recommendations: data.catalog.slice(0, 5).map((b) => ({ ...b, score: 0.75 })),
      }),
    );
  }

  // L3-19: Transport GPS Telemetry Ping + Geofence Notification + Strict Parent-Child ABAC
  async ingestVehicleTelemetry(institutionId: string, dto: TelemetryPingDto) {
    const vehicle = await this.prisma.withTenant(
      (tx) => tx.vehicle.findFirst({ where: { id: dto.vehicleId, institutionId } }),
      institutionId,
    );
    if (!vehicle) throw new NotFoundException('Vehicle not found in institution');

    const geo = await this.ai.postInternal<
      {
        vehicle_lat: number;
        vehicle_lng: number;
        stop_lat: number;
        stop_lng: number;
        speed_kmph: number;
      },
      { distance_km: number; eta_minutes: number; geofence_event: string }
    >(
      '/internal/v1/iot/geofence-eta',
      {
        vehicle_lat: dto.latitude,
        vehicle_lng: dto.longitude,
        stop_lat: dto.targetStopLat ?? dto.latitude,
        stop_lng: dto.targetStopLng ?? dto.longitude,
        speed_kmph: dto.speedKmph,
      },
      () => ({ distance_km: 0.4, eta_minutes: dto.speedKmph > 0 ? 3 : 0, geofence_event: 'APPROACHING_STOP' }),
    );

    return this.prisma.withTenant(async (tx) => {
      const ping = await tx.vehicleTelemetryPing.create({
        data: {
          institutionId,
          vehicleId: dto.vehicleId,
          routeId: dto.routeId,
          latitude: dto.latitude,
          longitude: dto.longitude,
          speedKmph: dto.speedKmph,
          etaMinutes: geo.eta_minutes,
          geofenceEvent: geo.geofence_event,
        },
      });

      if (dto.routeId && (geo.geofence_event === 'APPROACHING_STOP' || geo.geofence_event === 'ARRIVED_AT_STOP')) {
        const assigns = await tx.studentTransportAssignment.findMany({
          where: { institutionId, routeId: dto.routeId },
          include: { student: { include: { parentLinks: true } } },
        });
        for (const a of assigns) {
          for (const p of a.student.parentLinks) {
            if (p.canTrackTransport) {
              await this.notifications.enqueue(
                {
                  institutionId,
                  recipientId: p.parentUserId,
                  eventType: 'BUS_APPROACHING',
                  title: `School Bus ${vehicle.registrationNo} ${geo.geofence_event === 'ARRIVED_AT_STOP' ? 'Arrived' : 'Approaching'}`,
                  body: `ETA ${geo.eta_minutes} mins to stop ${a.stopName}.`,
                  channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
                  idempotencyKey: `bus-geo:${ping.id}:${p.parentUserId}`,
                },
                tx,
              );
            }
          }
        }
      }
      return ping;
    }, institutionId);
  }

  // Strict Parent/Student ABAC Transport Tracking (Parents can NEVER read other vehicles)
  async getMyScopedChildBusTracking(institutionId: string, userId: string, role: RoleCode, requestedVehicleId?: string) {
    return this.prisma.withTenant(async (tx) => {
      let studentIds: string[] = [];
      if (role === RoleCode.PARENT) {
        const links = await tx.studentParentLink.findMany({
          where: { institutionId, parentUserId: userId, canTrackTransport: true },
          select: { studentId: true },
        });
        studentIds = links.map((l) => l.studentId);
      } else if (role === RoleCode.STUDENT) {
        const stu = await tx.student.findFirst({ where: { institutionId, userId }, select: { id: true } });
        if (stu) studentIds = [stu.id];
      }

      const assignments = await tx.studentTransportAssignment.findMany({
        where: { institutionId, studentId: { in: studentIds } },
        include: { route: { include: { vehicle: true } }, student: true },
      });
      const allowedVehicleIds = [...new Set(assignments.map((a) => a.route.vehicleId))];

      if (requestedVehicleId && !allowedVehicleIds.includes(requestedVehicleId)) {
        throw new ForbiddenException('Access denied: requested vehicle is not assigned to your linked student.');
      }

      const pings = allowedVehicleIds.length
        ? await tx.vehicleTelemetryPing.findMany({
            where: { institutionId, vehicleId: { in: allowedVehicleIds } },
            orderBy: { recordedAt: 'desc' },
            take: 10,
          })
        : [];

      return { assignments, latestTelemetry: pings };
    }, institutionId);
  }

  async getFleetLive(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const [vehicles, pings] = await Promise.all([
        tx.vehicle.findMany({ where: { institutionId }, include: { routes: true } }),
        tx.vehicleTelemetryPing.findMany({ where: { institutionId }, orderBy: { recordedAt: 'desc' }, take: 50 }),
      ]);
      return vehicles.map((v) => ({
        ...v,
        latestPing: pings.find((p) => p.vehicleId === v.id) || null,
      }));
    }, institutionId);
  }

  // L3-20: OR-Tools Route VRP
  async optimizeRouteStops(dto: RouteOptimizeDto) {
    return this.ai.postInternal(
      '/internal/v1/solvers/route-vrp',
      {
        campus_lat: dto.campusLat,
        campus_lng: dto.campusLng,
        vehicle_capacity: dto.vehicleCapacity,
        stops: dto.stops.map((s) => ({
          stop_id: s.stopId,
          stop_name: s.stopName,
          latitude: s.latitude,
          longitude: s.longitude,
          student_count: s.studentCount,
        })),
      },
      () => ({
        feasible: true,
        ordered_stops: dto.stops.map((s, idx) => ({ sequence: idx + 1, stop_id: s.stopId, stop_name: s.stopName })),
        total_students: dto.stops.reduce((sum, s) => sum + s.studentCount, 0),
      }),
    );
  }

  // L3-22: HR Recruitment CV Shortlisting Assist
  async shortlistRecruitmentCandidates(dto: RecruitmentShortlistDto) {
    return this.ai.postInternal(
      '/internal/v1/ml/staff-shortlist',
      {
        role_requirements: dto.roleRequirements,
        min_experience_years: dto.minExperienceYears,
        candidates: dto.candidates.map((c) => ({
          candidate_id: c.candidateId,
          name: c.name,
          years_experience: c.yearsExperience,
          qualifications_text: c.qualificationsText,
        })),
      },
      () => ({
        ranked_candidates: dto.candidates
          .map((c) => ({
            candidate_id: c.candidateId,
            name: c.name,
            years_experience: c.yearsExperience,
            meets_min_experience: c.yearsExperience >= dto.minExperienceYears,
            advisory_only: true,
            human_panel_required: true,
          }))
          .sort((a, b) => b.years_experience - a.years_experience),
      }),
    );
  }

  // L3-23: Gated Employee Performance Summary (Metrics Only, Human Panel Mandatory)
  async getGatedEmployeePerformanceInsights(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const [employees, subs] = await Promise.all([
        tx.employee.findMany({ where: { institutionId, status: 'ACTIVE' }, take: 30 }),
        tx.substituteAssignment.findMany({ where: { institutionId, status: 'CONFIRMED' } }),
      ]);
      return {
        advisoryOnly: true,
        autoPayOrDisciplineProhibited: true,
        insights: employees.map((e) => ({
          employeeId: e.id,
          fullName: `${e.firstName} ${e.lastName}`,
          designation: e.designation,
          substituteCoversCompleted: subs.filter((s) => s.substituteEmployeeId === e.id).length,
          reviewNote: 'Metrics compiled from verified HR/Timetable logs for annual human appraisal panel.',
        })),
      };
    }, institutionId);
  }

  // L3-24: Procurement Demand & Reorder Forecasting
  async getProcurementReorderForecast(institutionId: string) {
    const items = await this.prisma.withTenant(
      (tx) => tx.inventoryItem.findMany({ where: { institutionId }, take: 50 }),
      institutionId,
    );
    return this.ai.postInternal(
      '/internal/v1/ml/reorder-forecast',
      {
        items: items.map((i) => ({
          item_id: i.id,
          name: i.name,
          current_qty: i.quantityOnHand,
          reorder_level: i.reorderLevel,
          monthly_consumption: [Math.max(2, i.reorderLevel)],
        })),
      },
      () => ({
        reorder_recommendations: items
          .filter((i) => i.quantityOnHand <= i.reorderLevel * 1.5)
          .map((i) => ({
            item_id: i.id,
            name: i.name,
            current_qty: i.quantityOnHand,
            suggested_order_qty: Math.max(5, i.reorderLevel * 2 - i.quantityOnHand),
          })),
      }),
    );
  }

  // L3-25: Predictive Equipment Maintenance Sensor Alerting
  async scanPredictiveMaintenance(institutionId: string, dto: PredictiveScanDto) {
    const mlRes = await this.ai.postInternal<
      { readings: Array<{ equipment_name: string; location: string; temperature_c: number; voltage_variance_pct: number; days_since_service: number }> },
      { alerts: Array<{ equipment_name: string; location: string; failure_risk: number; reading_summary: string; recommended_action: string }> }
    >(
      '/internal/v1/ml/predictive-maintenance',
      {
        readings: dto.readings.map((r) => ({
          equipment_name: r.equipmentName,
          location: r.location,
          temperature_c: r.temperatureC,
          voltage_variance_pct: r.voltageVariancePct,
          days_since_service: r.daysSinceService,
        })),
      },
      () => ({
        alerts: dto.readings
          .filter((r) => r.temperatureC > 50 || r.voltageVariancePct > 10 || r.daysSinceService > 180)
          .map((r) => ({
            equipment_name: r.equipmentName,
            location: r.location,
            failure_risk: 0.78,
            reading_summary: `Temp=${r.temperatureC}C, VoltVar=${r.voltageVariancePct}%`,
            recommended_action: 'Schedule preventive maintenance inspection.',
          })),
      }),
    );

    return this.prisma.withTenant(async (tx) => {
      const saved = [];
      for (const a of mlRes.alerts) {
        saved.push(
          await tx.equipmentSensorAlert.create({
            data: {
              institutionId,
              equipmentName: a.equipment_name,
              location: a.location,
              readingSummary: a.reading_summary,
              failureRisk: a.failure_risk,
              recommendedAction: a.recommended_action,
            },
          }),
        );
      }
      return { alertCount: saved.length, alerts: saved };
    }, institutionId);
  }

  // L3-26: AI Maintenance Assistant
  async triageMaintenanceIssue(description: string, location: string) {
    const d = description.toLowerCase();
    const trade = d.includes('wire') || d.includes('breaker') || d.includes('fan') ? 'ELECTRICAL' : d.includes('water') || d.includes('pipe') ? 'PLUMBING' : 'GENERAL';
    const urgency = d.includes('spark') || d.includes('flood') || d.includes('fire') ? 'CRITICAL' : 'MEDIUM';
    return { suggestedTrade: trade, suggestedPriority: urgency, location, checklist: ['Isolate utility line', 'Verify PPE', 'Update ticket status after fix'], manualOverrideAllowed: true };
  }

  // L3-27: Grievance Theme Clustering (Respects Sensitive Isolation)
  async clusterGrievances(institutionId: string, canSeeSensitive: boolean) {
    const items = await this.prisma.withTenant(
      (tx) =>
        tx.grievance.findMany({
          where: { institutionId, ...(canSeeSensitive ? {} : { isSensitive: false }) },
          select: { id: true, subject: true, description: true },
          take: 100,
        }),
      institutionId,
    );
    return this.ai.postInternal(
      '/internal/v1/ml/grievance-clusters',
      { items: items.map((g) => ({ grievance_id: g.id, text: `${g.subject} ${g.description}` })) },
      () => ({ clusters: [{ theme: 'NON_SENSITIVE_REVIEWED', count: items.length, grievance_ids: items.map((i) => i.id) }] }),
    );
  }

  // L3-28: AI Event Planning Assistant
  async planEventChecklist(title: string, eventDate: string, expectedAttendees: number) {
    return {
      title,
      eventDate,
      expectedAttendees,
      checklist: [
        { phase: 'T-7 Days', task: 'Confirm main hall/auditorium slot & AV setup', owner: 'EVENTS' },
        { phase: 'T-3 Days', task: 'Publish student/parent registration circular & QR pass', owner: 'COMMS' },
        { phase: 'Day-0', task: 'Enable QR check-in gate for participation certificates', owner: 'ADMIN' },
      ],
      humanOrganiserApprovalRequired: true,
    };
  }

  // L3-29: Placement Profile Skill-Gap & Readiness Matching
  async matchPlacementProfile(institutionId: string, dto: PlacementMatchDto) {
    await this.abac.assertCanAccessStudent(dto.studentId);
    const data = await this.prisma.withTenant(async (tx) => {
      const [drive, resume, mark] = await Promise.all([
        tx.placementDrive.findFirst({ where: { id: dto.driveId, institutionId } }),
        tx.studentResume.findFirst({ where: { institutionId, studentId: dto.studentId } }),
        tx.marksheet.findFirst({ where: { institutionId, studentId: dto.studentId } }),
      ]);
      if (!drive) throw new NotFoundException('Placement drive not found');
      return { drive, resume, pct: mark?.percentage ?? 75 };
    }, institutionId);

    return this.ai.postInternal(
      '/internal/v1/ml/placement-readiness',
      {
        candidate_skills: data.resume?.parsedSkills || [],
        candidate_percentage: data.pct,
        min_percentage: data.drive.minPercentage,
        required_skills: data.drive.requiredSkills,
      },
      () => ({
        readiness_score: 75,
        eligible_by_cutoff: data.pct >= data.drive.minPercentage,
        skill_gaps: data.drive.requiredSkills.filter((sk) => !(data.resume?.parsedSkills || []).includes(sk)),
        advisory_only: true,
      }),
    );
  }

  // L3-31 & L3-32: AI Accreditation Evidence Mapper + Automated Compliance Matrix
  async mapAccreditationEvidence(institutionId: string, userId: string, dto: AccreditationMapDto) {
    const docs = await this.prisma.withTenant(async (tx) => {
      const [dList, chunks] = await Promise.all([
        tx.document.findMany({ where: { institutionId }, take: 50 }),
        tx.documentChunk.findMany({ where: { institutionId }, take: 100 }),
      ]);
      return dList.map((d) => ({
        doc_id: d.id,
        title: d.title,
        chunk_text: chunks.filter((c) => c.documentId === d.id).map((c) => c.content).join(' ') || d.title,
        visibility_roles: [],
      }));
    }, institutionId);

    const mapped = await this.ai.postInternal<
      { institution_id: string; framework: string; criterion_code: string; documents: typeof docs },
      { evidence_doc_ids: string[]; missing_gaps: string[]; compliance_score: number }
    >(
      '/internal/v1/accreditation/map',
      { institution_id: institutionId, framework: dto.framework, criterion_code: dto.criterionCode, documents: docs },
      () => ({
        evidence_doc_ids: docs.slice(0, 3).map((d) => d.doc_id),
        missing_gaps: docs.length ? [] : ['Upload policy & lab audit documents'],
        compliance_score: docs.length ? 80 : 0,
      }),
    );

    return this.prisma.withTenant(
      (tx) =>
        tx.accreditationMapping.create({
          data: {
            institutionId,
            framework: dto.framework,
            criterionCode: dto.criterionCode,
            evidenceDocIds: mapped.evidence_doc_ids,
            missingGaps: mapped.missing_gaps,
            complianceScore: mapped.compliance_score,
            verifiedById: userId,
          },
        }),
      institutionId,
    );
  }

  async analyzeComplianceStatus(institutionId: string) {
    return this.prisma.withTenant(async (tx) => {
      const [docs, mappings] = await Promise.all([
        tx.complianceDocument.findMany({ where: { institutionId } }),
        tx.accreditationMapping.findMany({ where: { institutionId }, orderBy: { createdAt: 'desc' }, take: 10 }),
      ]);
      const expiringSoon = docs.filter((d) => d.expiresAt.getTime() < Date.now() + 45 * 86400000);
      return {
        totalRegisteredDocs: docs.length,
        expiringWithin45Days: expiringSoon.length,
        accreditationMappings: mappings,
        legalDisclaimer: 'Automated evidence triage only; consult institutional compliance officer for statutory filings.',
      };
    }, institutionId);
  }

  // L3-35: Cross-Department Saga Orchestration with Audit & Exception Queue Continuity
  async triggerCrossDeptWorkflow(institutionId: string, initiatorId: string, dto: CrossDeptWorkflowDto) {
    return this.prisma.withTenant(async (tx) => {
      let def = await tx.workflowDefinition.findFirst({
        where: { institutionId, workflowKey: 'CROSS_DEPT_SAGA', isActive: true },
      });
      if (!def) {
        def = await tx.workflowDefinition.create({
          data: {
            institutionId,
            workflowKey: 'CROSS_DEPT_SAGA',
            stages: dto.departments.map((d, idx) => ({ stageNo: idx + 1, name: `${d} Sign-Off`, approverRole: RoleCode.PRINCIPAL_ADMIN, slaHours: 48 })),
          },
        });
      }
      const wf = await tx.workflowInstance.create({
        data: {
          institutionId,
          definitionId: def.id,
          entityType: dto.workflowName,
          entityId: dto.referenceEntityId || institutionId,
          idempotencyKey: `xdept:${dto.workflowName}:${Date.now()}`,
          initiatedById: initiatorId,
        },
      });
      for (let i = 0; i < dto.departments.length; i++) {
        await tx.workflowStepTask.create({
          data: {
            institutionId,
            workflowInstanceId: wf.id,
            stageNo: i + 1,
            assignedRole: RoleCode.PRINCIPAL_ADMIN,
            decisionComment: `Department: ${dto.departments[i]}`,
          },
        });
      }
      await this.audit.log(
        {
          institutionId,
          actorUserId: initiatorId,
          action: 'CROSS_DEPT_SAGA_STARTED',
          resourceType: 'WorkflowInstance',
          resourceId: wf.id,
          afterState: { departments: dto.departments },
        },
        tx,
      );
      return wf;
    }, institutionId);
  }
}
