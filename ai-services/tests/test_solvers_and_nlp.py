from fastapi.testclient import TestClient
from app.main import app, settings

client = TestClient(app)
HEADERS = {"x-internal-secret": settings.internal_ai_hmac_secret}


def test_ortools_timetable_solver_zero_clashes():
    res = client.post(
        "/internal/v1/solvers/timetable",
        headers=HEADERS,
        json={
            "days_per_week": 5,
            "periods_per_day": 4,
            "rooms": [
                {"room_id": "R101", "room_type": "CLASSROOM", "capacity": 40},
                {"room_id": "LAB1", "room_type": "LAB", "capacity": 30},
            ],
            "requirements": [
                {"section_id": "SEC-A", "subject_id": "MATH", "faculty_id": "FAC-1", "periods_per_week": 4},
                {"section_id": "SEC-B", "subject_id": "MATH", "faculty_id": "FAC-1", "periods_per_week": 4},
                {"section_id": "SEC-A", "subject_id": "CS-LAB", "faculty_id": "FAC-2", "periods_per_week": 2, "requires_lab": True},
            ],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["feasible"] is True
    assert body["hardConstraintViolations"] == 0
    assert len(body["slots"]) == 10

    # Assert zero faculty double-booking in same (dayOfWeek, periodNo)
    fac_slots = [(s["facultyId"], s["dayOfWeek"], s["periodNo"]) for s in body["slots"]]
    assert len(fac_slots) == len(set(fac_slots))


def test_ortools_exam_seating_and_schedule():
    seat_res = client.post(
        "/internal/v1/solvers/exam-seating",
        headers=HEADERS,
        json={
            "rooms": [{"room_id": "HALL-A", "capacity": 3}, {"room_id": "HALL-B", "capacity": 3}],
            "student_ids": ["S1", "S2", "S3", "S4", "S5"],
            "subject_by_student": {"S1": "CS101", "S2": "CS101", "S3": "ME101", "S4": "EC101", "S5": "CS101"},
        },
    )
    assert seat_res.status_code == 200
    assert seat_res.json()["feasible"] is True
    assert seat_res.json()["totalSeated"] == 5

    sched_res = client.post(
        "/internal/v1/solvers/exam-schedule",
        headers=HEADERS,
        json={
            "days": 3,
            "sessions_per_day": 2,
            "subjects": ["MATH", "PHYSICS", "CHEM"],
            "enrollments": [{"student_id": "S1", "subject_codes": ["MATH", "PHYSICS", "CHEM"]}],
            "rooms": [{"room_id": "HALL-A", "capacity": 40}],
            "faculty_ids": ["FAC-1", "FAC-2"],
        },
    )
    assert sched_res.status_code == 200
    assert sched_res.json()["feasible"] is True
    slots = [(s["day"], s["session"]) for s in sched_res.json()["schedule"]]
    assert len(slots) == len(set(slots))


def test_document_extraction_and_grievance_classification():
    ext = client.post(
        "/internal/v1/documents/extract",
        headers=HEADERS,
        json={
            "document_type": "MARKSHEET",
            "raw_text": "Student Name: Ananya Rao\nDOB: 2008-05-12\nPercentage: 92.4%",
            "expected_fields": ["applicantName", "dob", "percentage"],
        },
    )
    assert ext.status_code == 200
    assert ext.json()["needs_human_review"] is False
    assert ext.json()["extracted_fields"]["percentage"] == 92.4

    cls = client.post(
        "/internal/v1/nlp/classify",
        headers=HEADERS,
        json={"subject": "Urgent", "text": "Reporting a harassment safety issue near hostel gate before 2026-12-20"},
    )
    assert cls.status_code == 200
    assert cls.json()["is_sensitive"] is True
    assert cls.json()["urgency"] == "CRITICAL"
    assert "2026-12-20" in cls.json()["extracted_deadlines"]
