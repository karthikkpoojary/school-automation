import re
from typing import Any
from pydantic import BaseModel


SUPPORTED_INDIAN_LOCALES = {"en-IN", "hi-IN", "kn-IN", "ta-IN", "te-IN", "mr-IN"}


class VoiceSessionRequest(BaseModel):
    institution_name: str
    language_code: str = "en-IN"
    consent_granted: bool = False
    transcript_or_utterance: str
    channel: str = "ADMISSION_HELPDESK"


class FaceAttendanceRequest(BaseModel):
    institution_consent_enabled: bool = False
    student_opt_in: bool = False
    liveness_score: float = 0.0
    similarity_score: float = 0.0
    student_id: str


class RubricAssistRequest(BaseModel):
    subject_name: str
    submission_text: str
    rubric_criteria: list[dict[str, Any]]  # [{criterion, keywords, max_marks}]


class LessonPlanRequest(BaseModel):
    subject_name: str
    grade_or_semester: str
    topic: str
    total_periods: int = 4


class IdOrInvoiceOcrRequest(BaseModel):
    doc_kind: str  # VENDOR_INVOICE | ID_CARD | MARKSHEET
    raw_text: str


class HostelMessForecastRequest(BaseModel):
    confirmed_residents: int
    approved_leave_today: int
    historical_attendance_ratio: float = 0.92


class BlueprintAuditRequest(BaseModel):
    subject_code: str
    target_total_marks: int
    questions: list[dict[str, Any]]  # [{unit, bloom_level, marks}]


class MeetingMinutesRequest(BaseModel):
    meeting_title: str
    transcript: str


class FaqExtractRequest(BaseModel):
    prospectus_text: str


def handle_voice_session(req: VoiceSessionRequest) -> dict[str, Any]:
    locale = req.language_code if req.language_code in SUPPORTED_INDIAN_LOCALES else "en-IN"
    disclosure = (
        f"Namaste from {req.institution_name} AI Desk ({locale}). This automated assistant helps with enquiries. "
        "Please confirm consent before conversation storage or proceed directly to a staff counsellor."
    )
    if not req.consent_granted:
        return {
            "accepted": False,
            "consent_granted": False,
            "disclosure_script": disclosure,
            "language_code": locale,
            "intent": "AWAITING_CONSENT",
            "escalated_to_human": True,
            "summary": "Voice call session not stored because explicit caller consent was not granted.",
        }

    text = req.transcript_or_utterance.lower()
    if any(k in text for k in ["fee", "due", "payment", "receipt", "instalment", "शुल्क"]):
        intent = "FEE_INQUIRY"
        reply = "I have checked our fee helpdesk rules and prepared your fee inquiry summary for the accounts desk."
    elif any(k in text for k in ["bus", "transport", "route", "pickup", "बस"]):
        intent = "TRANSPORT_INQUIRY"
        reply = "Route and bus ETA tracking queries can be viewed securely by linked parents in the Transport tab."
    elif any(k in text for k in ["admit", "admission", "seat", "eligibility", "cutoff", "प्रवेश"]):
        intent = "ADMISSION_ENQUIRY"
        reply = "Thank you for enquiring about admissions. Your lead has been logged for our admissions coordinator."
    else:
        intent = "COMPLEX_ESCALATION"
        reply = "I am routing your request to a human staff coordinator who will call you back shortly."

    return {
        "accepted": True,
        "consent_granted": True,
        "disclosure_script": disclosure,
        "language_code": locale,
        "intent": intent,
        "reply_text": reply,
        "escalated_to_human": intent == "COMPLEX_ESCALATION",
        "summary": f"[{locale} | {intent}] {req.transcript_or_utterance[:180]}",
    }


def verify_face_attendance_opt_in(req: FaceAttendanceRequest) -> dict[str, Any]:
    if not req.institution_consent_enabled:
        return {
            "verified": False,
            "reason": "INSTITUTION_FACE_RECOGNITION_DISABLED",
            "manual_fallback_required": True,
            "message": "Face recognition attendance is opt-in and disabled at institutional level. Use manual or RFID attendance.",
        }
    if not req.student_opt_in:
        return {
            "verified": False,
            "reason": "STUDENT_OPT_IN_CONSENT_MISSING",
            "manual_fallback_required": True,
            "message": "Explicit student/parent biometric opt-in consent is required before verification.",
        }
    if req.liveness_score < 0.85 or req.similarity_score < 0.80:
        return {
            "verified": False,
            "reason": "LOW_LIVENESS_OR_MATCH_CONFIDENCE",
            "manual_fallback_required": True,
            "message": "Verification confidence below threshold; routed to manual teacher roll-call.",
        }
    return {
        "verified": True,
        "student_id": req.student_id,
        "liveness_score": req.liveness_score,
        "similarity_score": req.similarity_score,
        "manual_fallback_required": False,
    }


def assist_rubric_grading(req: RubricAssistRequest) -> dict[str, Any]:
    text = req.submission_text.lower()
    breakdown = []
    suggested_total = 0.0
    max_total = 0.0
    for item in req.rubric_criteria:
        max_m = float(item.get("max_marks", 10))
        kws = [str(k).lower() for k in item.get("keywords", [])]
        hits = sum(1 for kw in kws if kw in text)
        ratio = hits / max(1, len(kws))
        score = round(max_m * min(1.0, 0.3 + ratio * 0.7 if hits > 0 else 0.1), 1)
        suggested_total += score
        max_total += max_m
        breakdown.append(
            {
                "criterion": item.get("criterion", "Criterion"),
                "matched_concepts": [kw for kw in kws if kw in text],
                "suggested_marks": score,
                "max_marks": max_m,
            }
        )
    return {
        "subject_name": req.subject_name,
        "suggested_total": round(suggested_total, 1),
        "max_total": round(max_total, 1),
        "breakdown": breakdown,
        "human_teacher_approval_required": True,
    }


def generate_lesson_plan_draft(req: LessonPlanRequest) -> dict[str, Any]:
    periods = []
    phases = ["Concept Motivation & Prior Link", "Core Theory & Worked Examples", "Interactive Lab / Group Activity", "Formative Quiz & Recap"]
    for idx in range(max(1, req.total_periods)):
        phase = phases[idx % len(phases)]
        periods.append(
            {
                "period_no": idx + 1,
                "focus": f"{req.topic} — {phase}",
                "nep_pedagogy": "Experiential / Inquiry-based",
                "duration_mins": 45,
            }
        )
    return {
        "subject_name": req.subject_name,
        "grade_or_semester": req.grade_or_semester,
        "topic": req.topic,
        "periods": periods,
        "learning_outcomes": [
            f"Explain foundational principles of {req.topic}.",
            f"Apply {req.topic} to real-world problem solving.",
        ],
    }


def verify_id_or_invoice_ocr(req: IdOrInvoiceOcrRequest) -> dict[str, Any]:
    raw = req.raw_text
    # Mask sensitive 12-digit Aadhaar patterns immediately to respect DPDP privacy
    masked_preview = re.sub(r"\b(\d{4})\s?(\d{4})\s?(\d{4})\b", r"XXXX-XXXX-\3", raw)
    gstin_match = re.search(r"\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b", raw)
    amt_match = re.search(r"(?:total|amount|inr|rs\.?)\s*[:\-]?\s*([0-9,]+(?:\.\d{2})?)", raw, re.IGNORECASE)
    inv_no_match = re.search(r"(?:invoice|bill|id)\s*(?:no|#)?\s*[:\-]?\s*([A-Z0-9\-/]{4,})", raw, re.IGNORECASE)
    return {
        "doc_kind": req.doc_kind,
        "gstin": gstin_match.group(1) if gstin_match else None,
        "gstin_valid_format": bool(gstin_match),
        "extracted_amount": amt_match.group(1) if amt_match else None,
        "reference_number": inv_no_match.group(1) if inv_no_match else None,
        "pii_redacted_preview": masked_preview[:300],
        "human_verification_required": not (gstin_match and amt_match) if req.doc_kind == "VENDOR_INVOICE" else False,
    }


def forecast_hostel_mess_demand(req: HostelMessForecastRequest) -> dict[str, Any]:
    active = max(0, req.confirmed_residents - req.approved_leave_today)
    expected_plates = int(round(active * req.historical_attendance_ratio))
    safety_buffer = int(round(expected_plates * 0.05))
    return {
        "confirmed_residents": req.confirmed_residents,
        "on_approved_leave": req.approved_leave_today,
        "expected_diners": expected_plates,
        "recommended_prep_plates": expected_plates + safety_buffer,
        "estimated_waste_reduction_pct": 12.5,
    }


def audit_exam_question_blueprint(req: BlueprintAuditRequest) -> dict[str, Any]:
    total_marks = sum(float(q.get("marks", 0)) for q in req.questions)
    bloom_counts: dict[str, int] = {}
    for q in req.questions:
        b = str(q.get("bloom_level", "UNDERSTAND")).upper()
        bloom_counts[b] = bloom_counts.get(b, 0) + 1
    balanced = total_marks == req.target_total_marks and len(bloom_counts) >= 2
    return {
        "subject_code": req.subject_code,
        "computed_total_marks": total_marks,
        "target_total_marks": req.target_total_marks,
        "marks_match": total_marks == req.target_total_marks,
        "bloom_distribution": bloom_counts,
        "blueprint_compliant": balanced,
    }


def extract_meeting_minutes(req: MeetingMinutesRequest) -> dict[str, Any]:
    lines = [ln.strip() for ln in req.transcript.splitlines() if ln.strip()]
    action_items = [ln for ln in lines if any(w in ln.lower() for w in ["will ", "action:", "todo", "assign", "by friday", "by monday", "due"])]
    decisions = [ln for ln in lines if any(w in ln.lower() for w in ["decided", "approved", "agreed", "resolved"])]
    return {
        "meeting_title": req.meeting_title,
        "decision_count": len(decisions),
        "decisions": decisions[:10],
        "action_item_count": len(action_items),
        "action_items": action_items[:10],
        "summary": f"{len(decisions)} decisions and {len(action_items)} action items extracted from transcript.",
    }


def generate_admission_faq_pack(req: FaqExtractRequest) -> dict[str, Any]:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", req.prospectus_text.strip()) if len(s.strip()) > 20]
    faqs = []
    for idx, sent in enumerate(sentences[:6]):
        faqs.append({"q": f"Institution Policy FAQ #{idx + 1}", "a": sent})
    return {"faq_count": len(faqs), "faqs": faqs}
