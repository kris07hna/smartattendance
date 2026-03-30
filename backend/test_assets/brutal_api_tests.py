from __future__ import annotations

import json
import os
import sys
import uuid
from pathlib import Path
from urllib.request import urlretrieve

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = ROOT / "backend"
RUNTIME_DIR = BACKEND_DIR / "test_assets" / "runtime"
RUNTIME_DB = RUNTIME_DIR / "brutal_test.db"
RUNTIME_UPLOADS = RUNTIME_DIR / "uploads"

RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
if RUNTIME_DB.exists():
    RUNTIME_DB.unlink()

os.environ["SMARTATTENDANCE_DB_URL"] = f"sqlite:///{RUNTIME_DB.as_posix()}"
os.environ["SMARTATTENDANCE_UPLOAD_DIR"] = str(RUNTIME_UPLOADS)

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app, on_startup  # noqa: E402

ASSET_DIR = BACKEND_DIR / "test_assets"
IMAGE_PATH = ASSET_DIR / "lena.jpg"
IMAGE_URL = "https://raw.githubusercontent.com/opencv/opencv/master/samples/data/lena.jpg"


def ensure_image() -> None:
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    if not IMAGE_PATH.exists() or IMAGE_PATH.stat().st_size < 1000:
        urlretrieve(IMAGE_URL, IMAGE_PATH)


def main() -> None:
    ensure_image()
    image_bytes = IMAGE_PATH.read_bytes()

    # Ensure schema exists for isolated runtime DB before tests run.
    on_startup()

    client = TestClient(app)

    summary: dict[str, object] = {
        "checks": [],
        "failed": False,
    }

    def check(name: str, condition: bool, detail: str) -> None:
        summary["checks"].append({"name": name, "ok": condition, "detail": detail})
        if not condition:
            summary["failed"] = True

    health = client.get("/api/health")
    check("health endpoint", health.status_code == 200 and health.json().get("status") == "ok", f"status={health.status_code}")

    homepage = client.get("/")
    check("homepage served", homepage.status_code == 200 and "Scholar Metric" in homepage.text, f"status={homepage.status_code}")

    has_camera_ui = all(
        key in homepage.text
        for key in [
            "startEnrollCamera",
            "toggleEnrollCamera",
            "captureEnrollPhoto",
            "enrollOverlay",
            "startAttendanceCamera",
            "toggleAttendanceCamera",
            "captureAttendancePhoto",
            "attendanceOverlay",
            "installAppBtn",
            "queueCountBadge",
            "replayQueueBtn",
        ]
    )
    check("camera controls rendered", has_camera_ui, "camera control IDs must exist in homepage")

    manifest = client.get("/manifest.webmanifest")
    check("manifest served", manifest.status_code == 200 and "short_name" in manifest.text, f"status={manifest.status_code}")

    service_worker = client.get("/service-worker.js")
    check(
        "service worker served",
        service_worker.status_code == 200 and "addEventListener" in service_worker.text,
        f"status={service_worker.status_code}",
    )

    rp_page = client.get("/static/research-rp.html")
    check("rp doc served", rp_page.status_code == 200 and "Random Process" in rp_page.text, f"status={rp_page.status_code}")

    bad_register = client.post(
        "/api/students/register",
        files={"image": ("file.txt", b"not-image", "text/plain")},
        data={"full_name": "Bad Input", "roll_number": f"BAD-{uuid.uuid4().hex[:6]}"},
    )
    check("reject non-image enroll", bad_register.status_code == 400, f"status={bad_register.status_code}")

    empty_register = client.post(
        "/api/students/register",
        files={"image": ("face.jpg", b"", "image/jpeg")},
        data={"full_name": "Empty Input", "roll_number": f"EMP-{uuid.uuid4().hex[:6]}"},
    )
    check("reject empty image enroll", empty_register.status_code == 400, f"status={empty_register.status_code}")

    roll = f"BRUTAL-{uuid.uuid4().hex[:8]}"
    register = client.post(
        "/api/students/register",
        files={"image": ("lena.jpg", image_bytes, "image/jpeg")},
        data={"full_name": "Brutal Test Student", "roll_number": roll},
    )
    check("valid enroll", register.status_code == 200, f"status={register.status_code}")

    dup_register = client.post(
        "/api/students/register",
        files={"image": ("lena.jpg", image_bytes, "image/jpeg")},
        data={"full_name": "Duplicate Test", "roll_number": roll},
    )
    check("duplicate roll blocked", dup_register.status_code == 409, f"status={dup_register.status_code}")

    bad_attendance = client.post(
        "/api/attendance/run",
        files={"class_photo": ("file.txt", b"not-image", "text/plain")},
        data={"label": "Bad Session"},
    )
    check("reject non-image attendance", bad_attendance.status_code == 400, f"status={bad_attendance.status_code}")

    empty_attendance = client.post(
        "/api/attendance/run",
        files={"class_photo": ("empty.jpg", b"", "image/jpeg")},
        data={"label": "Empty Session"},
    )
    check("reject empty attendance image", empty_attendance.status_code == 400, f"status={empty_attendance.status_code}")

    attendance = client.post(
        "/api/attendance/run",
        files={"class_photo": ("lena.jpg", image_bytes, "image/jpeg")},
        data={"label": "Brutal Test Session"},
    )
    check("attendance run", attendance.status_code == 200, f"status={attendance.status_code}")

    session_payload = attendance.json() if attendance.status_code == 200 else {}
    records = session_payload.get("records", []) if isinstance(session_payload, dict) else []
    target_present = any(r.get("status") == "present" and r.get("roll_number") == roll for r in records)
    check("target student matched", target_present, f"records={len(records)}")

    sessions = client.get("/api/attendance/sessions")
    check("session list", sessions.status_code == 200 and isinstance(sessions.json(), list), f"status={sessions.status_code}")

    if sessions.status_code == 200 and sessions.json():
        session_id = sessions.json()[0]["id"]
        detail = client.get(f"/api/attendance/sessions/{session_id}")
        check("session detail", detail.status_code == 200, f"status={detail.status_code}")

        export_csv = client.get(f"/api/attendance/sessions/{session_id}/export.csv")
        has_csv = export_csv.status_code == 200 and "session_id" in export_csv.text
        check("csv export", has_csv, f"status={export_csv.status_code}")

    rp_spec = client.get("/api/research/random-process")
    has_formula = rp_spec.status_code == 200 and "formulas" in rp_spec.json()
    check("rp spec endpoint", has_formula, f"status={rp_spec.status_code}")

    print(json.dumps(summary, indent=2))
    if summary["failed"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
