import re
from pydantic import BaseModel


class DocumentExtractRequest(BaseModel):
    document_type: str  # MARKSHEET | BIRTH_CERTIFICATE | TRANSFER_CERTIFICATE | QUOTATION | RESUME
    raw_text: str
    expected_fields: list[str] = []


class TextClassifyRequest(BaseModel):
    text: str
    subject: str = ""


DEPT_KEYWORDS = {
    "FINANCE": ["fee", "receipt", "refund", "payment", "invoice", "concession", "scholarship", "upi", "bank"],
    "ADMISSIONS": ["admission", "enquiry", "eligibility", "marksheet", "seat", "prospectus", "apply"],
    "TRANSPORT": ["bus", "route", "driver", "gps", "stop", "transport", "pickup", "drop"],
    "HOSTEL": ["hostel", "room", "mess", "warden", "bed", "dormitory", "water"],
    "EXAMINATIONS": ["exam", "hall ticket", "marks", "revaluation", "result", "invigilation", "seating"],
    "HR": ["payroll", "salary", "contract", "recruitment", "onboarding", "leave balance"],
    "MAINTENANCE": ["broken", "leak", "electrical", "projector", "fan", "repair", "plumbing", "ac"],
    "SENSITIVE_WELFARE": ["harassment", "ragging", "bullying", "medical", "disability", "assault", "safety"],
}


def extract_document_fields(req: DocumentExtractRequest) -> dict:
    text = req.raw_text.strip()
    extracted: dict[str, str | float | list[str]] = {}
    confidences: dict[str, float] = {}

    name_match = re.search(r"(?:Name|Student|Candidate)\s*[:\-]\s*([A-Za-z ]{2,60})", text, re.I)
    if name_match:
        extracted["applicantName"] = name_match.group(1).strip()
        confidences["applicantName"] = 0.92

    dob_match = re.search(r"(?:DOB|Date of Birth)\s*[:\-]\s*(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})", text, re.I)
    if dob_match:
        extracted["dob"] = dob_match.group(1).strip()
        confidences["dob"] = 0.90

    pct_match = re.search(r"(?:Percentage|Marks|Score|Aggregate)\s*[:\-]\s*(\d{1,3}(?:\.\d{1,2})?)\s*%?", text, re.I)
    if pct_match:
        extracted["percentage"] = float(pct_match.group(1))
        confidences["percentage"] = 0.93

    amt_match = re.search(r"(?:Total|Quoted|Amount|INR|Rs\.?)\s*[:\-]?\s*([\d,]+(?:\.\d{1,2})?)", text, re.I)
    if amt_match:
        extracted["quotedInr"] = float(amt_match.group(1).replace(",", ""))
        confidences["quotedInr"] = 0.89

    skills_match = re.search(r"(?:Skills|Technologies)\s*[:\-]\s*([^\n]+)", text, re.I)
    if skills_match:
        extracted["skills"] = [s.strip() for s in skills_match.group(1).split(",") if s.strip()]
        confidences["skills"] = 0.91

    missing = [f for f in req.expected_fields if f not in extracted]
    min_conf = min(confidences.values()) if confidences else 0.0
    needs_review = len(missing) > 0 or min_conf < 0.85

    return {
        "document_type": req.document_type,
        "extracted_fields": extracted,
        "field_confidences": confidences,
        "min_confidence": min_conf,
        "missing_fields": missing,
        "needs_human_review": needs_review,
    }


def classify_department_and_urgency(req: TextClassifyRequest) -> dict:
    combined = f"{req.subject} {req.text}".lower()
    scores: dict[str, int] = {}
    for dept, kws in DEPT_KEYWORDS.items():
        hits = sum(1 for kw in kws if kw in combined)
        if hits > 0:
            scores[dept] = hits

    is_sensitive = "SENSITIVE_WELFARE" in scores
    if is_sensitive:
        predicted = "SENSITIVE_WELFARE"
        urgency = "CRITICAL"
    elif scores:
        predicted = max(scores, key=lambda k: scores[k])
        urgency = "HIGH" if any(w in combined for w in ["urgent", "immediately", "broken", "failed", "today"]) else "NORMAL"
    else:
        predicted = "GENERAL_ADMIN"
        urgency = "NORMAL"

    deadlines = re.findall(r"\b(\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4})\b", req.text)
    confidence = min(0.95, 0.55 + 0.12 * max(scores.values(), default=0))

    return {
        "predicted_dept": predicted,
        "is_sensitive": is_sensitive,
        "urgency": urgency,
        "confidence": round(confidence, 2),
        "extracted_deadlines": deadlines,
        "requires_human_review": is_sensitive or confidence < 0.70,
    }
