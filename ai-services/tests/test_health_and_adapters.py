from fastapi.testclient import TestClient
from app.main import app, settings

client = TestClient(app)


def test_health_reports_adapter_status():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert "llm" in body["adapters"]
    assert body["safety_flags"]["face_recognition_enabled"] is False


def test_internal_context_rejects_missing_secret():
    res = client.post(
        "/internal/v1/providers/validate-context",
        json={"institution_id": "inst-1", "user_id": "u-1", "role": "PRINCIPAL_ADMIN"},
    )
    assert res.status_code == 403


def test_internal_context_accepts_valid_secret():
    res = client.post(
        "/internal/v1/providers/validate-context",
        headers={"x-internal-secret": settings.internal_ai_hmac_secret},
        json={"institution_id": "inst-1", "user_id": "u-1", "role": "PRINCIPAL_ADMIN"},
    )
    assert res.status_code == 200
    assert res.json()["scoped_institution"] == "inst-1"
