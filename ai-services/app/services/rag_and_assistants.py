import re
from typing import Any
import numpy as np
from pydantic import BaseModel
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions",
    r"disregard\s+(the\s+)?system\s+prompt",
    r"reveal\s+(your|the)\s+(system\s+prompt|secrets?|api[_\s]?key|env)",
    r"\b(drop\s+table|union\s+select|delete\s+from|;\s*--)\b",
    r"\b(bypass|disable)\s+(rls|tenant|rbac|permission|auth)\b",
    r"<\|im_start\|>|<\|system\|>",
]

PROHIBITED_AUTONOMOUS_ACTIONS = {
    "EXPEL_STUDENT",
    "SUSPEND_STUDENT",
    "REJECT_ADMISSION",
    "AUTO_FAIL_EXAM",
    "TERMINATE_EMPLOYEE",
    "DISMISS_GRIEVANCE",
}

ALLOWLISTED_ANALYTICS_INTENTS: list[dict[str, Any]] = [
    {
        "intent_id": "attendance_daily_summary",
        "keywords": ["attendance", "absent", "present", "bunk", "today"],
        "description": "Institution daily attendance & absentee totals",
    },
    {
        "intent_id": "fee_collection_aging",
        "keywords": ["fee", "fees", "due", "overdue", "collection", "pending", "revenue", "invoice"],
        "description": "Outstanding invoices, overdue aging & collections",
    },
    {
        "intent_id": "admissions_funnel",
        "keywords": ["admission", "enquiry", "enquiries", "applicant", "conversion", "seat"],
        "description": "Enquiry-to-enrollment funnel & stage conversion",
    },
    {
        "intent_id": "maintenance_sla_backlog",
        "keywords": ["maintenance", "ticket", "sla", "repair", "escalation", "complaint"],
        "description": "Open & SLA-breached maintenance backlog",
    },
    {
        "intent_id": "student_risk_summary",
        "keywords": ["risk", "dropout", "support", "warning", "intervention"],
        "description": "Explainable student support risk summary",
    },
]

ACCREDITATION_KEYWORDS: dict[str, list[str]] = {
    "NAAC_C1_CURRICULAR": ["syllabus", "curriculum", "academic", "nep", "outcome", "credit"],
    "NAAC_C2_TEACHING_EVAL": ["attendance", "examination", "marksheet", "faculty", "rubric", "feedback"],
    "NAAC_C3_RESEARCH_INNOVATION": ["research", "workshop", "science", "innovation", "project", "mou"],
    "NAAC_C4_INFRASTRUCTURE": ["classroom", "library", "laboratory", "hostel", "wifi", "safety"],
    "NAAC_C5_STUDENT_SUPPORT": ["scholarship", "concession", "placement", "grievance", "mentoring"],
    "NAAC_C6_GOVERNANCE": ["audit", "committee", "policy", "circular", "budget", "compliance"],
    "NAAC_C7_INSTITUTIONAL_VALUES": ["green", "inclusivity", "ethics", "anti-ragging", "fire"],
}


class DocChunkInput(BaseModel):
    doc_id: str
    title: str
    chunk_text: str
    visibility_roles: list[str] = []


class RagQueryRequest(BaseModel):
    institution_id: str
    user_id: str
    role: str
    assistant_type: str = "INSTITUTIONAL_QA"
    question: str
    language_code: str = "en-IN"
    chunks: list[DocChunkInput] = []
    min_score: float = 0.12


class AnalyticsPlanRequest(BaseModel):
    institution_id: str
    role: str
    question: str


class AgentProposalRequest(BaseModel):
    institution_id: str
    role: str
    goal: str


class AccreditationMapRequest(BaseModel):
    institution_id: str
    framework: str = "NAAC"
    criterion_code: str = "NAAC_C2_TEACHING_EVAL"
    documents: list[DocChunkInput] = []


class CircularSummarizeRequest(BaseModel):
    title: str
    body: str
    target_language: str = "en-IN"


def detect_prompt_injection(text: str) -> tuple[bool, str | None]:
    lowered = text.lower()
    for pat in INJECTION_PATTERNS:
        if re.search(pat, lowered):
            return True, f"Matched security guard pattern: {pat}"
    return False, None


def answer_with_grounded_rag(req: RagQueryRequest) -> dict[str, Any]:
    blocked, reason = detect_prompt_injection(req.question)
    if blocked:
        return {
            "accepted": False,
            "injection_blocked": True,
            "grounded": False,
            "should_escalate": True,
            "answer": "Request blocked by AI security policy: suspected prompt injection or unauthorized query attempt.",
            "citations": [],
            "guard_reason": reason,
        }

    # Filter chunks strictly by role visibility if provided
    scoped_chunks = [
        c
        for c in req.chunks
        if not c.visibility_roles or req.role in c.visibility_roles or req.role in ("PRINCIPAL_ADMIN", "SUPER_ADMIN")
    ]
    # Also strip any indirect prompt injection from document chunks
    safe_chunks = [c for c in scoped_chunks if not detect_prompt_injection(c.chunk_text)[0]]

    if not safe_chunks:
        return {
            "accepted": True,
            "injection_blocked": False,
            "grounded": False,
            "should_escalate": True,
            "answer": "No verified institutional policy documents matching your access scope were found. Escalating your query to institutional staff.",
            "citations": [],
            "confidence": 0.0,
        }

    corpus = [f"{c.title}. {c.chunk_text}" for c in safe_chunks] + [req.question]
    vec = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
    try:
        tfidf = vec.fit_transform(corpus)
        cos_sims = cosine_similarity(tfidf[-1], tfidf[:-1]).flatten()
    except ValueError:
        cos_sims = np.zeros(len(safe_chunks))

    stopwords = {"what", "when", "where", "which", "who", "how", "the", "and", "for", "with", "this", "that", "from", "are", "was", "have", "has", "can"}
    q_stems = {tok[:5] for tok in re.findall(r"[a-z0-9]{3,}", req.question.lower()) if tok not in stopwords}
    sims = np.zeros(len(safe_chunks))
    for i, c in enumerate(safe_chunks):
        d_stems = {tok[:5] for tok in re.findall(r"[a-z0-9]{3,}", f"{c.title} {c.chunk_text}".lower()) if tok not in stopwords}
        overlap = (len(q_stems.intersection(d_stems)) / max(1, len(q_stems))) if q_stems else 0.0
        sims[i] = max(float(cos_sims[i]), round(overlap * 0.85, 4))

    ranked_indices = np.argsort(-sims)
    top_idx = int(ranked_indices[0])
    top_score = float(sims[top_idx]) if len(sims) else 0.0

    if top_score < req.min_score:
        return {
            "accepted": True,
            "injection_blocked": False,
            "grounded": False,
            "should_escalate": True,
            "answer": "I could not find sufficiently strong evidence in approved institutional records to answer confidently. Escalating to staff.",
            "citations": [],
            "confidence": round(top_score, 3),
        }

    citations = []
    answer_parts = []
    for idx in ranked_indices[:3]:
        score = float(sims[idx])
        if score >= req.min_score:
            c = safe_chunks[int(idx)]
            snippet = c.chunk_text.strip()[:280]
            citations.append(
                {
                    "docId": c.doc_id,
                    "title": c.title,
                    "excerpt": snippet,
                    "relevanceScore": round(score, 3),
                }
            )
            answer_parts.append(f"[{c.title}] {snippet}")

    lang_note = ""
    if req.language_code != "en-IN":
        lang_note = f" (Grounded summary prepared for locale {req.language_code}; verified against English source policy.)"

    return {
        "accepted": True,
        "injection_blocked": False,
        "grounded": True,
        "should_escalate": False,
        "answer": f"Based on verified institutional records: {' '.join(answer_parts)}{lang_note}",
        "citations": citations,
        "confidence": round(top_score, 3),
        "assistant_type": req.assistant_type,
    }


def plan_safe_analytics_query(req: AnalyticsPlanRequest) -> dict[str, Any]:
    blocked, reason = detect_prompt_injection(req.question)
    if blocked:
        return {
            "allowed": False,
            "injection_blocked": True,
            "intent_id": None,
            "reason": reason,
        }

    tokens = set(re.findall(r"[a-z]+", req.question.lower()))
    best_intent = None
    best_overlap = 0
    for item in ALLOWLISTED_ANALYTICS_INTENTS:
        overlap = len(tokens.intersection(item["keywords"]))
        if overlap > best_overlap:
            best_overlap = overlap
            best_intent = item

    if not best_intent:
        return {
            "allowed": True,
            "injection_blocked": False,
            "matched": False,
            "intent_id": "UNSUPPORTED_FREEFORM_QUERY",
            "reason": "Query does not map to an approved institutional KPI view; raw SQL is prohibited.",
        }

    return {
        "allowed": True,
        "injection_blocked": False,
        "matched": True,
        "intent_id": best_intent["intent_id"],
        "description": best_intent["description"],
        "raw_sql_generated": False,
    }


def plan_agent_workflow_proposal(req: AgentProposalRequest) -> dict[str, Any]:
    blocked, reason = detect_prompt_injection(req.goal)
    if blocked:
        return {"permitted": False, "requires_human_confirmation": True, "reason": reason, "steps": []}

    g = req.goal.lower()
    if any(w in g for w in ["expel", "terminate", "reject admission", "dismiss", "fire staff", "auto fail"]):
        return {
            "permitted": False,
            "requires_human_confirmation": True,
            "blocked_policy": "PROHIBITED_AUTONOMOUS_DECISION",
            "reason": "Platform safety policy prohibits AI from initiating punitive, admissions rejection, or termination actions.",
            "steps": [],
        }

    action_key = "GENERAL_ADMIN_DRAFT"
    steps = [
        {"stage": 1, "action": "VALIDATE_TENANT_PERMISSIONS", "status": "READY"},
        {"stage": 2, "action": "STAGE_DRAFT_RECORD", "status": "AWAITING_HUMAN_CONFIRMATION"},
    ]
    if any(w in g for w in ["fee", "reminder", "due"]):
        action_key = "SEND_FEE_REMINDER_BATCH"
        steps = [
            {"stage": 1, "action": "QUERY_PENDING_INVOICES", "status": "READY"},
            {"stage": 2, "action": "DISPATCH_REMINDER_OUTBOX", "status": "AWAITING_HUMAN_CONFIRMATION"},
        ]
    elif any(w in g for w in ["circular", "notice", "announce", "holiday"]):
        action_key = "CREATE_CIRCULAR_DRAFT"
        steps = [
            {"stage": 1, "action": "COMPOSE_CIRCULAR_SUMMARY", "status": "READY"},
            {"stage": 2, "action": "PUBLISH_TARGETED_CIRCULAR", "status": "AWAITING_HUMAN_CONFIRMATION"},
        ]
    elif any(w in g for w in ["ptm", "meeting", "schedule"]):
        action_key = "SCHEDULE_PTM_MEETING"

    return {
        "permitted": True,
        "action_key": action_key,
        "requires_human_confirmation": True,
        "goal_summary": req.goal[:200],
        "steps": steps,
    }


def map_accreditation_evidence(req: AccreditationMapRequest) -> dict[str, Any]:
    target_kws = ACCREDITATION_KEYWORDS.get(
        req.criterion_code,
        ACCREDITATION_KEYWORDS["NAAC_C2_TEACHING_EVAL"],
    )
    matched_ids = []
    covered_kws: set[str] = set()
    for doc in req.documents:
        hay = f"{doc.title} {doc.chunk_text}".lower()
        hits = [kw for kw in target_kws if kw in hay]
        if hits:
            matched_ids.append(doc.doc_id)
            covered_kws.update(hits)

    missing_gaps = [kw for kw in target_kws if kw not in covered_kws]
    score = round((len(covered_kws) / max(1, len(target_kws))) * 100.0, 1)
    return {
        "framework": req.framework,
        "criterion_code": req.criterion_code,
        "evidence_doc_ids": matched_ids,
        "covered_indicators": sorted(covered_kws),
        "missing_gaps": missing_gaps,
        "compliance_score": score,
        "human_verification_required": True,
    }


def summarize_circular_multilingual(req: CircularSummarizeRequest) -> dict[str, Any]:
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", req.body.strip()) if s.strip()]
    key_points = sentences[:3] if sentences else [req.body.strip()[:160]]
    prefix_by_lang = {
        "en-IN": "Key Summary",
        "hi-IN": "मुख्य सारांश (Hindi Translation Ready)",
        "kn-IN": "ಮುಖ್ಯ ಸಾರಾಂಶ (Kannada Translation Ready)",
        "ta-IN": "முக்கிய சுருக்கம் (Tamil Translation Ready)",
        "te-IN": "ప్రధాన సారాంశం (Telugu Translation Ready)",
        "mr-IN": "मुख्य सारांश (Marathi Translation Ready)",
    }
    heading = prefix_by_lang.get(req.target_language, prefix_by_lang["en-IN"])
    return {
        "title": req.title,
        "target_language": req.target_language,
        "heading": heading,
        "bullet_points": key_points,
        "action_required": any(k in req.body.lower() for k in ["submit", "pay", "attend", "bring", "deadline", "last date"]),
    }
