import json
import sys
import traceback
from pathlib import Path
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from fastapi.testclient import TestClient
from backend.app.main import app

step = "initialization"

try:
    image_path = Path("backend/test_assets/lena.jpg")
    if not image_path.exists():
        raise FileNotFoundError(f"Missing test image: {image_path}")

    roll_number = f"E2E-{uuid4().hex[:10]}"
    full_name = f"E2E Student {uuid4().hex[:6]}"

    with TestClient(app) as client:
        step = "GET /api/health"
        health_resp = client.get("/api/health")
        if health_resp.status_code != 200:
            raise AssertionError(f"Health check failed: {health_resp.status_code} {health_resp.text[:300]}")
        health_json = health_resp.json()

        step = "POST /api/students/register"
        with image_path.open("rb") as f:
            register_resp = client.post(
                "/api/students/register",
                data={"full_name": full_name, "roll_number": roll_number},
                files={"image": ("lena.jpg", f.read(), "image/jpeg")},
            )
        if register_resp.status_code != 200:
            raise AssertionError(f"Register failed: {register_resp.status_code} {register_resp.text[:300]}")

        step = "POST /api/attendance/run"
        with image_path.open("rb") as f:
            attendance_resp = client.post(
                "/api/attendance/run",
                data={"label": f"e2e-{roll_number}"},
                files={"class_photo": ("lena.jpg", f.read(), "image/jpeg")},
            )
        if attendance_resp.status_code != 200:
            raise AssertionError(f"Attendance run failed: {attendance_resp.status_code} {attendance_resp.text[:300]}")
        attendance_json = attendance_resp.json()

    step = "verify attendance response records"
    records = attendance_json.get("records")
    if not isinstance(records, list) or not records:
        raise AssertionError("Attendance response has no records")

    present_records = [r for r in records if r.get("status") == "present"]
    target_present = [r for r in present_records if r.get("roll_number") == roll_number]
    if not target_present:
        raise AssertionError(f"No present record found for roll_number {roll_number}")

    summary = {
        "health_status": health_json.get("status"),
        "register_status": register_resp.status_code,
        "attendance_status": attendance_resp.status_code,
        "present_count": len(present_records),
        "target_matched": bool(target_present),
        "target_roll_number": roll_number,
    }
    print("SUMMARY:")
    print(json.dumps(summary, ensure_ascii=False))

except Exception:
    print(f"FAIL_STEP: {step}")
    tb_lines = traceback.format_exc().strip().splitlines()
    excerpt = "\n".join(tb_lines[-12:])
    print("TRACEBACK_EXCERPT:")
    print(excerpt)
    raise
