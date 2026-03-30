from __future__ import annotations

import csv
import io
import json
from datetime import datetime
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from .config import settings
from .database import Base, engine, get_db
from .models import AttendanceRecord, AttendanceSession, Student
from .schemas import AttendanceRecordOut, AttendanceSessionOut, StudentOut
from .services.attendance import attendance_engine
from .services.storage import save_upload, to_relative_path

app = FastAPI(
    title="Smart Attendance Research Platform",
    description="Research-grade class attendance from whole-class photos with stochastic ML matching.",
    version="1.0.0",
)


@app.on_event("startup")
def on_startup() -> None:
    Base.metadata.create_all(bind=engine)


static_dir = Path(__file__).resolve().parent / "static"
app.mount("/static", StaticFiles(directory=static_dir), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(static_dir / "index.html")


@app.get("/manifest.webmanifest")
def manifest() -> FileResponse:
    return FileResponse(static_dir / "manifest.webmanifest")


@app.get("/service-worker.js")
def service_worker() -> FileResponse:
    return FileResponse(static_dir / "service-worker.js")


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "service": "smart-attendance",
        "time": datetime.utcnow().isoformat() + "Z",
    }


@app.get("/api/research/random-process")
def random_process_spec() -> dict:
    example_votes = 78
    example_mean_similarity = 0.83
    vote_ratio = example_votes / settings.monte_carlo_trials
    confidence = (0.6 * vote_ratio) + (0.4 * example_mean_similarity)

    return {
        "title": "Monte Carlo Randomized Face Matching",
        "applied_in": {
            "module": "app.services.attendance.AttendanceEngine._monte_carlo_match",
            "stage": "per-face identity decision after face embedding extraction",
        },
        "parameters": {
            "random_seed": settings.random_seed,
            "monte_carlo_trials": settings.monte_carlo_trials,
            "jitter_std": settings.jitter_std,
            "similarity_threshold": settings.similarity_threshold,
            "vote_threshold": settings.vote_threshold,
            "confidence_weights": {
                "vote_ratio": 0.6,
                "mean_similarity": 0.4,
            },
        },
        "formulas": {
            "sampling": "e_t = normalize(e + n_t), n_t ~ N(0, sigma^2 I)",
            "winner": "s_t(i) = e_t . p_i; i*_t = argmax_i s_t(i)",
            "vote_ratio": "r = v_w / T",
            "mean_similarity": "m = (1 / v_w) * sum_{t in W} s_t(w)",
            "confidence": "C = 0.6 * r + 0.4 * m",
            "decision": "If r >= vote_threshold => present else unknown",
        },
        "worked_example": {
            "total_trials_T": settings.monte_carlo_trials,
            "winner_votes_v_w": example_votes,
            "vote_ratio_r": round(vote_ratio, 4),
            "mean_similarity_m": example_mean_similarity,
            "confidence_C": round(confidence, 4),
            "decision": "present" if vote_ratio >= settings.vote_threshold else "unknown",
        },
    }


@app.get("/api/students", response_model=list[StudentOut])
def list_students(db: Session = Depends(get_db)) -> list[StudentOut]:
    students = db.query(Student).order_by(Student.created_at.desc()).all()
    return [
        StudentOut(
            id=student.id,
            full_name=student.full_name,
            roll_number=student.roll_number,
            created_at=student.created_at,
        )
        for student in students
    ]


@app.post("/api/students/register")
async def register_student(
    full_name: str = Form(...),
    roll_number: str = Form(...),
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
) -> dict:
    if image.content_type is None or not image.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Upload must be an image")

    content = await image.read()
    if not content:
        raise HTTPException(status_code=400, detail="Image file is empty")

    image_path = save_upload(content, folder="students", suffix=Path(image.filename or "photo.jpg").suffix or ".jpg")

    student = Student(full_name=full_name.strip(), roll_number=roll_number.strip())
    db.add(student)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Roll number already exists")

    db.refresh(student)

    try:
        enrollment_info = attendance_engine.register_student_embedding(db, student, content)
    except ValueError as exc:
        db.delete(student)
        db.commit()
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "message": "Student enrolled successfully",
        "student": {
            "id": student.id,
            "full_name": student.full_name,
            "roll_number": student.roll_number,
            "created_at": student.created_at.isoformat() + "Z",
            "image_path": to_relative_path(image_path),
        },
        "enrollment": enrollment_info,
    }


def _serialize_session(session: AttendanceSession) -> AttendanceSessionOut:
    records: list[AttendanceRecordOut] = []
    for record in session.records:
        bbox = json.loads(record.bbox_json) if record.bbox_json else None
        student_name = record.student.full_name if record.student else None
        roll_number = record.student.roll_number if record.student else None

        records.append(
            AttendanceRecordOut(
                id=record.id,
                student_id=record.student_id,
                student_name=student_name,
                roll_number=roll_number,
                status=record.status,
                confidence=round(float(record.confidence), 4),
                bbox=bbox,
            )
        )

    records.sort(
        key=lambda r: (
            0 if r.status == "present" else 1 if r.status == "absent" else 2,
            r.student_name or "",
        )
    )

    return AttendanceSessionOut(
        id=session.id,
        label=session.label,
        created_at=session.created_at,
        image_path=to_relative_path(session.image_path),
        records=records,
    )


@app.post("/api/attendance/run", response_model=AttendanceSessionOut)
async def run_attendance(
    class_photo: UploadFile = File(...),
    label: str | None = Form(default=None),
    db: Session = Depends(get_db),
) -> AttendanceSessionOut:
    if class_photo.content_type is None or not class_photo.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Upload must be an image")

    content = await class_photo.read()
    if not content:
        raise HTTPException(status_code=400, detail="Class photo is empty")

    image_path = save_upload(content, folder="sessions", suffix=Path(class_photo.filename or "session.jpg").suffix or ".jpg")
    final_label = label.strip() if label and label.strip() else f"Session {datetime.utcnow().strftime('%Y-%m-%d %H:%M UTC')}"

    try:
        session = attendance_engine.process_class_photo(db, content, image_path=image_path, label=final_label)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    hydrated = (
        db.query(AttendanceSession)
        .options(joinedload(AttendanceSession.records).joinedload(AttendanceRecord.student))
        .filter(AttendanceSession.id == session.id)
        .first()
    )
    if hydrated is None:
        raise HTTPException(status_code=500, detail="Could not load processed session")

    return _serialize_session(hydrated)


@app.get("/api/attendance/sessions", response_model=list[AttendanceSessionOut])
def list_sessions(db: Session = Depends(get_db)) -> list[AttendanceSessionOut]:
    sessions = (
        db.query(AttendanceSession)
        .options(joinedload(AttendanceSession.records).joinedload(AttendanceRecord.student))
        .order_by(AttendanceSession.created_at.desc())
        .limit(20)
        .all()
    )
    return [_serialize_session(session) for session in sessions]


@app.get("/api/attendance/sessions/{session_id}", response_model=AttendanceSessionOut)
def get_session(session_id: int, db: Session = Depends(get_db)) -> AttendanceSessionOut:
    session = (
        db.query(AttendanceSession)
        .options(joinedload(AttendanceSession.records).joinedload(AttendanceRecord.student))
        .filter(AttendanceSession.id == session_id)
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    return _serialize_session(session)


@app.get("/api/attendance/sessions/{session_id}/export.csv")
def export_session_csv(session_id: int, db: Session = Depends(get_db)) -> StreamingResponse:
    session = (
        db.query(AttendanceSession)
        .options(joinedload(AttendanceSession.records).joinedload(AttendanceRecord.student))
        .filter(AttendanceSession.id == session_id)
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    content = io.StringIO()
    writer = csv.writer(content)
    writer.writerow(["session_id", "session_label", "session_time_utc", "status", "student_name", "roll_number", "confidence", "bbox"])

    for record in session.records:
        writer.writerow(
            [
                session.id,
                session.label,
                session.created_at.isoformat() + "Z",
                record.status,
                record.student.full_name if record.student else "Unknown",
                record.student.roll_number if record.student else "",
                round(float(record.confidence), 4),
                record.bbox_json or "",
            ]
        )

    filename = f"attendance_session_{session.id}.csv"
    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    return StreamingResponse(iter([content.getvalue()]), media_type="text/csv", headers=headers)
