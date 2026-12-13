from typing import Any
import numpy as np
from pydantic import BaseModel
from sklearn.ensemble import IsolationForest
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LinearRegression
from sklearn.metrics.pairwise import cosine_similarity


class StudentRiskFeature(BaseModel):
    student_id: str
    student_name: str
    attendance_pct: float
    absent_streak_days: int
    fee_overdue_days: int
    exam_avg_pct: float


class RiskPredictRequest(BaseModel):
    students: list[StudentRiskFeature]


class AttendanceSessionStat(BaseModel):
    section_id: str
    date_label: str
    present_pct: float
    marked_in_seconds: int = 120


class AttendanceAnomalyRequest(BaseModel):
    sessions: list[AttendanceSessionStat]


class MonthlyCollectionPoint(BaseModel):
    month_index: int
    month_label: str
    collected_inr: float


class CashflowForecastRequest(BaseModel):
    history: list[MonthlyCollectionPoint]
    horizon_months: int = 3
    pending_dues_inr: float = 0.0


class LibraryItemInput(BaseModel):
    book_id: str
    title: str
    category: str


class LibraryRecommendRequest(BaseModel):
    borrowed_history: list[str]
    catalog: list[LibraryItemInput]
    top_k: int = 5


class PlacementProfileMatchRequest(BaseModel):
    candidate_skills: list[str]
    candidate_percentage: float
    min_percentage: float
    required_skills: list[str]
    summary_text: str = ""


class ReorderHistoryItem(BaseModel):
    item_id: str
    name: str
    current_qty: int
    reorder_level: int
    monthly_consumption: list[float]


class ReorderForecastRequest(BaseModel):
    items: list[ReorderHistoryItem]
    lead_time_months: float = 1.0


class EquipmentReadingInput(BaseModel):
    equipment_name: str
    location: str
    temperature_c: float
    voltage_variance_pct: float
    days_since_service: int


class PredictiveMaintenanceRequest(BaseModel):
    readings: list[EquipmentReadingInput]


class GrievanceClusterInput(BaseModel):
    grievance_id: str
    text: str


class GrievanceClusterRequest(BaseModel):
    items: list[GrievanceClusterInput]


class StaffCandidateInput(BaseModel):
    candidate_id: str
    name: str
    years_experience: float
    qualifications_text: str


class StaffShortlistRequest(BaseModel):
    role_requirements: str
    min_experience_years: float = 1.0
    candidates: list[StaffCandidateInput]


def predict_student_risk_explainable(req: RiskPredictRequest) -> dict[str, Any]:
    results = []
    # Transparent interpretable scoring weights (calibration derived from institutional risk policy)
    for st in req.students:
        drivers = []
        logit = -2.2
        att_contrib = max(0.0, (82.0 - st.attendance_pct) * 0.09)
        if att_contrib > 0.1:
            drivers.append(
                {"feature": "attendance_pct", "value": st.attendance_pct, "impact": round(att_contrib, 3), "label": "Low attendance percentage"}
            )
        logit += att_contrib

        streak_contrib = min(2.0, st.absent_streak_days * 0.28)
        if streak_contrib > 0.1:
            drivers.append(
                {"feature": "absent_streak_days", "value": st.absent_streak_days, "impact": round(streak_contrib, 3), "label": "Consecutive absences"}
            )
        logit += streak_contrib

        exam_contrib = max(0.0, (55.0 - st.exam_avg_pct) * 0.05)
        if exam_contrib > 0.1:
            drivers.append(
                {"feature": "exam_avg_pct", "value": st.exam_avg_pct, "impact": round(exam_contrib, 3), "label": "Academic score drop"}
            )
        logit += exam_contrib

        fee_contrib = min(0.8, (st.fee_overdue_days / 30.0) * 0.2)
        if fee_contrib > 0.1:
            drivers.append(
                {"feature": "fee_overdue_days", "value": st.fee_overdue_days, "impact": round(fee_contrib, 3), "label": "Pending fee stress indicator"}
            )
        logit += fee_contrib

        prob = float(1.0 / (1.0 + np.exp(-logit)))
        tier = "HIGH" if prob >= 0.65 else ("MEDIUM" if prob >= 0.35 else "LOW")
        drivers.sort(key=lambda x: x["impact"], reverse=True)
        results.append(
            {
                "student_id": st.student_id,
                "student_name": st.student_name,
                "risk_probability": round(prob, 3),
                "risk_tier": tier,
                "explainability_drivers": drivers,
                "advisory_only": True,
                "human_review_required": True,
                "policy_note": "Support insight only — never auto-penalizes or alters student status.",
            }
        )
    return {"predictions": results}


def detect_attendance_anomalies(req: AttendanceAnomalyRequest) -> dict[str, Any]:
    anomalies = []
    if len(req.sessions) >= 4:
        X = np.array([[s.present_pct, s.marked_in_seconds] for s in req.sessions])
        iso = IsolationForest(contamination=0.2, random_state=42)
        preds = iso.fit_predict(X)
        for s, p in zip(req.sessions, preds):
            if int(p) == -1 or s.present_pct < 55.0 or s.marked_in_seconds < 15:
                anomalies.append(
                    {
                        "section_id": s.section_id,
                        "date_label": s.date_label,
                        "present_pct": s.present_pct,
                        "anomaly_type": "BULK_RAPID_MARK" if s.marked_in_seconds < 15 else "SHARP_ATTENDANCE_DROP",
                        "severity": "HIGH" if s.present_pct < 45.0 else "MEDIUM",
                    }
                )
    else:
        for s in req.sessions:
            if s.present_pct < 55.0 or s.marked_in_seconds < 15:
                anomalies.append(
                    {
                        "section_id": s.section_id,
                        "date_label": s.date_label,
                        "present_pct": s.present_pct,
                        "anomaly_type": "BULK_RAPID_MARK" if s.marked_in_seconds < 15 else "SHARP_ATTENDANCE_DROP",
                        "severity": "MEDIUM",
                    }
                )
    return {"anomalies": anomalies}


def forecast_fee_cashflow(req: CashflowForecastRequest) -> dict[str, Any]:
    if not req.history:
        return {"forecasts": [], "trend_slope_inr": 0.0, "expected_recovery_from_pending_inr": round(req.pending_dues_inr * 0.72, 2)}

    X = np.array([[p.month_index] for p in req.history])
    y = np.array([p.collected_inr for p in req.history])
    if len(req.history) >= 2:
        model = LinearRegression().fit(X, y)
        slope = float(model.coef_[0])
        last_idx = max(p.month_index for p in req.history)
        forecasts = [
            {"horizon_step": i + 1, "projected_inr": round(max(0.0, float(model.predict([[last_idx + i + 1]])[0])), 2)}
            for i in range(req.horizon_months)
        ]
    else:
        base = float(y[0])
        slope = 0.0
        forecasts = [{"horizon_step": i + 1, "projected_inr": round(base, 2)} for i in range(req.horizon_months)]

    return {
        "forecasts": forecasts,
        "trend_slope_inr": round(slope, 2),
        "expected_recovery_from_pending_inr": round(req.pending_dues_inr * 0.75, 2),
        "model": "scikit-learn LinearRegression",
    }


def recommend_library_books(req: LibraryRecommendRequest) -> dict[str, Any]:
    if not req.catalog:
        return {"recommendations": []}
    profile = " ".join(req.borrowed_history) if req.borrowed_history else "science mathematics computer literature"
    corpus = [f"{b.title} {b.category}" for b in req.catalog] + [profile]
    vec = TfidfVectorizer(stop_words="english")
    try:
        mat = vec.fit_transform(corpus)
        sims = cosine_similarity(mat[-1], mat[:-1]).flatten()
    except ValueError:
        sims = np.zeros(len(req.catalog))
    order = np.argsort(-sims)[: req.top_k]
    return {
        "recommendations": [
            {
                "book_id": req.catalog[int(i)].book_id,
                "title": req.catalog[int(i)].title,
                "category": req.catalog[int(i)].category,
                "score": round(float(sims[int(i)]), 3),
            }
            for i in order
        ]
    }


def score_placement_readiness(req: PlacementProfileMatchRequest) -> dict[str, Any]:
    req_set = {s.strip().lower() for s in req.required_skills if s.strip()}
    cand_set = {s.strip().lower() for s in req.candidate_skills if s.strip()}
    matched = sorted(req_set.intersection(cand_set))
    missing = sorted(req_set - cand_set)
    skill_score = (len(matched) / max(1, len(req_set))) * 60.0
    acad_score = 40.0 if req.candidate_percentage >= req.min_percentage else max(0.0, (req.candidate_percentage / max(1.0, req.min_percentage)) * 30.0)
    total = round(min(100.0, skill_score + acad_score), 1)
    return {
        "readiness_score": total,
        "eligible_by_cutoff": req.candidate_percentage >= req.min_percentage,
        "matched_skills": matched,
        "skill_gaps": missing,
        "recommendation": "SHORTLIST_READY" if total >= 70.0 and req.candidate_percentage >= req.min_percentage else "UPSKILL_RECOMMENDED",
    }


def forecast_procurement_reorders(req: ReorderForecastRequest) -> dict[str, Any]:
    alerts = []
    for item in req.items:
        avg_use = float(np.mean(item.monthly_consumption)) if item.monthly_consumption else 5.0
        needed_buffer = round(avg_use * req.lead_time_months + item.reorder_level, 1)
        suggested_order = max(0, int(np.ceil(needed_buffer - item.current_qty)))
        if item.current_qty <= item.reorder_level or suggested_order > 0:
            alerts.append(
                {
                    "item_id": item.item_id,
                    "name": item.name,
                    "current_qty": item.current_qty,
                    "avg_monthly_use": round(avg_use, 1),
                    "suggested_order_qty": suggested_order,
                }
            )
    return {"reorder_recommendations": alerts}


def score_predictive_maintenance(req: PredictiveMaintenanceRequest) -> dict[str, Any]:
    alerts = []
    for r in req.readings:
        temp_risk = max(0.0, (r.temperature_c - 42.0) * 0.025)
        volt_risk = max(0.0, (r.voltage_variance_pct - 5.0) * 0.04)
        age_risk = max(0.0, (r.days_since_service - 90) * 0.0025)
        risk = min(0.99, round(temp_risk + volt_risk + age_risk, 3))
        if risk >= 0.45:
            alerts.append(
                {
                    "equipment_name": r.equipment_name,
                    "location": r.location,
                    "failure_risk": risk,
                    "reading_summary": f"Temp {r.temperature_c}C, Voltage var {r.voltage_variance_pct}%, {r.days_since_service}d since service",
                    "recommended_action": "Schedule preventive inspection & thermal/electrical servicing within 48 hours.",
                }
            )
    return {"alerts": alerts}


def cluster_grievance_trends(req: GrievanceClusterRequest) -> dict[str, Any]:
    buckets: dict[str, list[str]] = {
        "FACILITIES_INFRA": [],
        "TRANSPORT_SAFETY": [],
        "ACADEMIC_EXAM": [],
        "WELFARE_DISCIPLINE": [],
        "GENERAL_ADMIN": [],
    }
    for g in req.items:
        t = g.text.lower()
        if any(k in t for k in ["bus", "driver", "route", "gps", "traffic"]):
            buckets["TRANSPORT_SAFETY"].append(g.grievance_id)
        elif any(k in t for k in ["ragging", "harass", "bully", "safety", "abuse"]):
            buckets["WELFARE_DISCIPLINE"].append(g.grievance_id)
        elif any(k in t for k in ["exam", "marks", "teacher", "syllabus", "timetable"]):
            buckets["ACADEMIC_EXAM"].append(g.grievance_id)
        elif any(k in t for k in ["toilet", "water", "fan", "hostel", "projector", "tap"]):
            buckets["FACILITIES_INFRA"].append(g.grievance_id)
        else:
            buckets["GENERAL_ADMIN"].append(g.grievance_id)
    summary = [{"theme": k, "count": len(v), "grievance_ids": v} for k, v in buckets.items() if v]
    summary.sort(key=lambda x: x["count"], reverse=True)
    return {"clusters": summary}


def shortlist_staff_candidates(req: StaffShortlistRequest) -> dict[str, Any]:
    if not req.candidates:
        return {"ranked_candidates": []}
    corpus = [c.qualifications_text for c in req.candidates] + [req.role_requirements]
    vec = TfidfVectorizer(stop_words="english")
    try:
        mat = vec.fit_transform(corpus)
        sims = cosine_similarity(mat[-1], mat[:-1]).flatten()
    except ValueError:
        sims = np.zeros(len(req.candidates))

    ranked = []
    for c, sim in zip(req.candidates, sims):
        exp_bonus = min(0.3, (c.years_experience / max(1.0, req.min_experience_years)) * 0.15)
        score = round(min(1.0, float(sim) * 0.7 + exp_bonus) * 100.0, 1)
        ranked.append(
            {
                "candidate_id": c.candidate_id,
                "name": c.name,
                "match_score": score,
                "years_experience": c.years_experience,
                "meets_min_experience": c.years_experience >= req.min_experience_years,
                "advisory_only": True,
                "human_panel_required": True,
            }
        )
    ranked.sort(key=lambda x: x["match_score"], reverse=True)
    return {"ranked_candidates": ranked}
