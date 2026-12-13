from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel
from app.core.config import get_settings
from app.providers.llm_adapter import EnvConfiguredLlmAdapter
from app.services.extraction_nlp import (
    DocumentExtractRequest,
    TextClassifyRequest,
    classify_department_and_urgency,
    extract_document_fields,
)
from app.services.ml_analytics import (
    AttendanceAnomalyRequest,
    CashflowForecastRequest,
    GrievanceClusterRequest,
    LibraryRecommendRequest,
    PlacementProfileMatchRequest,
    PredictiveMaintenanceRequest,
    ReorderForecastRequest,
    RiskPredictRequest,
    StaffShortlistRequest,
    cluster_grievance_trends,
    detect_attendance_anomalies,
    forecast_fee_cashflow,
    forecast_procurement_reorders,
    predict_student_risk_explainable,
    recommend_library_books,
    score_placement_readiness,
    score_predictive_maintenance,
    shortlist_staff_candidates,
)
from app.services.rag_and_assistants import (
    AccreditationMapRequest,
    AgentProposalRequest,
    AnalyticsPlanRequest,
    CircularSummarizeRequest,
    RagQueryRequest,
    answer_with_grounded_rag,
    map_accreditation_evidence,
    plan_agent_workflow_proposal,
    plan_safe_analytics_query,
    summarize_circular_multilingual,
)
from app.services.solvers import (
    ExamScheduleRequest,
    ExamSeatingRequest,
    GeofenceEtaRequest,
    RouteOptimizeRequest,
    SubstituteOptimizeRequest,
    TimetableSolveRequest,
    predict_geofence_eta,
    solve_exam_schedule_csp,
    solve_exam_seating,
    solve_substitute_optimization,
    solve_timetable_csp,
    solve_transport_route_vrp,
)
from app.services.speech_vision import (
    BlueprintAuditRequest,
    FaqExtractRequest,
    FaceAttendanceRequest,
    HostelMessForecastRequest,
    IdOrInvoiceOcrRequest,
    LessonPlanRequest,
    MeetingMinutesRequest,
    RubricAssistRequest,
    VoiceSessionRequest,
    assist_rubric_grading,
    audit_exam_question_blueprint,
    extract_meeting_minutes,
    forecast_hostel_mess_demand,
    generate_admission_faq_pack,
    generate_lesson_plan_draft,
    handle_voice_session,
    verify_face_attendance_opt_in,
    verify_id_or_invoice_ocr,
)

settings = get_settings()
app = FastAPI(title=settings.app_name, version="1.0.0")
llm_adapter = EnvConfiguredLlmAdapter(settings)


def verify_internal_secret(x_internal_secret: str | None) -> None:
    if x_internal_secret != settings.internal_ai_hmac_secret:
        raise HTTPException(status_code=403, detail="Invalid internal service token")


class ScopedContext(BaseModel):
    institution_id: str
    campus_id: str | None = None
    user_id: str
    role: str


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "eduops-ai-services",
        "adapters": {
            "llm": {
                "provider": llm_adapter.provider_name(),
                "model": settings.llm_model,
                "status": "CONFIGURED" if llm_adapter.is_configured() else "AWAITING_CREDENTIALS",
            },
            "ocr": {"provider": settings.ocr_provider},
            "speech": {"stt": settings.speech_stt_provider, "tts": settings.speech_tts_provider},
            "solver": {"engine": "ortools-cp-sat", "status": "CONFIGURED"},
        },
        "safety_flags": {
            "face_recognition_enabled": settings.face_recognition_global_enabled,
            "autonomous_agent_enabled": settings.autonomous_agent_global_enabled,
        },
    }


@app.post("/internal/v1/providers/validate-context")
def validate_context(
    ctx: ScopedContext,
    x_internal_secret: str | None = Header(default=None),
):
    verify_internal_secret(x_internal_secret)
    return {"accepted": True, "scoped_institution": ctx.institution_id, "role": ctx.role}


@app.post("/internal/v1/solvers/timetable")
def solve_timetable(
    req: TimetableSolveRequest,
    x_internal_secret: str | None = Header(default=None),
):
    verify_internal_secret(x_internal_secret)
    return solve_timetable_csp(req)


@app.post("/internal/v1/solvers/exam-seating")
def solve_seating(
    req: ExamSeatingRequest,
    x_internal_secret: str | None = Header(default=None),
):
    verify_internal_secret(x_internal_secret)
    return solve_exam_seating(req)


@app.post("/internal/v1/solvers/exam-schedule")
def solve_exams(
    req: ExamScheduleRequest,
    x_internal_secret: str | None = Header(default=None),
):
    verify_internal_secret(x_internal_secret)
    return solve_exam_schedule_csp(req)


@app.post("/internal/v1/documents/extract")
def extract_document(
    req: DocumentExtractRequest,
    x_internal_secret: str | None = Header(default=None),
):
    verify_internal_secret(x_internal_secret)
    return extract_document_fields(req)


@app.post("/internal/v1/nlp/classify")
def classify_text(
    req: TextClassifyRequest,
    x_internal_secret: str | None = Header(default=None),
):
    verify_internal_secret(x_internal_secret)
    return classify_department_and_urgency(req)


# --- Phase 5 Level 3 Endpoints ---

@app.post("/internal/v1/rag/query")
def rag_query(req: RagQueryRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return answer_with_grounded_rag(req)


@app.post("/internal/v1/analytics/nl-plan")
def nl_analytics_plan(req: AnalyticsPlanRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return plan_safe_analytics_query(req)


@app.post("/internal/v1/agents/propose")
def agent_propose(req: AgentProposalRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return plan_agent_workflow_proposal(req)


@app.post("/internal/v1/accreditation/map")
def accreditation_map(req: AccreditationMapRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return map_accreditation_evidence(req)


@app.post("/internal/v1/circulars/summarize")
def circular_summarize(req: CircularSummarizeRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return summarize_circular_multilingual(req)


@app.post("/internal/v1/ml/student-risk")
def ml_student_risk(req: RiskPredictRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return predict_student_risk_explainable(req)


@app.post("/internal/v1/ml/attendance-anomalies")
def ml_attendance_anomalies(req: AttendanceAnomalyRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return detect_attendance_anomalies(req)


@app.post("/internal/v1/ml/cashflow-forecast")
def ml_cashflow_forecast(req: CashflowForecastRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return forecast_fee_cashflow(req)


@app.post("/internal/v1/ml/library-recommend")
def ml_library_recommend(req: LibraryRecommendRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return recommend_library_books(req)


@app.post("/internal/v1/ml/placement-readiness")
def ml_placement_readiness(req: PlacementProfileMatchRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return score_placement_readiness(req)


@app.post("/internal/v1/ml/reorder-forecast")
def ml_reorder_forecast(req: ReorderForecastRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return forecast_procurement_reorders(req)


@app.post("/internal/v1/ml/predictive-maintenance")
def ml_predictive_maintenance(req: PredictiveMaintenanceRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return score_predictive_maintenance(req)


@app.post("/internal/v1/ml/grievance-clusters")
def ml_grievance_clusters(req: GrievanceClusterRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return cluster_grievance_trends(req)


@app.post("/internal/v1/ml/staff-shortlist")
def ml_staff_shortlist(req: StaffShortlistRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return shortlist_staff_candidates(req)


@app.post("/internal/v1/solvers/substitute")
def solve_substitute(req: SubstituteOptimizeRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return solve_substitute_optimization(req)


@app.post("/internal/v1/solvers/route-vrp")
def solve_route_vrp(req: RouteOptimizeRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return solve_transport_route_vrp(req)


@app.post("/internal/v1/iot/geofence-eta")
def iot_geofence_eta(req: GeofenceEtaRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return predict_geofence_eta(req)


@app.post("/internal/v1/voice/session")
def voice_session(req: VoiceSessionRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return handle_voice_session(req)


@app.post("/internal/v1/vision/face-attendance")
def face_attendance(req: FaceAttendanceRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return verify_face_attendance_opt_in(req)


@app.post("/internal/v1/academic/rubric-assist")
def rubric_assist(req: RubricAssistRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return assist_rubric_grading(req)


@app.post("/internal/v1/academic/lesson-plan")
def lesson_plan(req: LessonPlanRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return generate_lesson_plan_draft(req)


@app.post("/internal/v1/documents/verify-ocr")
def verify_ocr_doc(req: IdOrInvoiceOcrRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return verify_id_or_invoice_ocr(req)


@app.post("/internal/v1/hostel/mess-forecast")
def mess_forecast(req: HostelMessForecastRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return forecast_hostel_mess_demand(req)


@app.post("/internal/v1/exams/blueprint-audit")
def blueprint_audit(req: BlueprintAuditRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return audit_exam_question_blueprint(req)


@app.post("/internal/v1/meetings/minutes")
def meeting_minutes(req: MeetingMinutesRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return extract_meeting_minutes(req)


@app.post("/internal/v1/admissions/faq-pack")
def admission_faqs(req: FaqExtractRequest, x_internal_secret: str | None = Header(default=None)):
    verify_internal_secret(x_internal_secret)
    return generate_admission_faq_pack(req)
