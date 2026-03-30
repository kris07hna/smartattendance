from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel


class StudentOut(BaseModel):
    id: int
    full_name: str
    roll_number: str
    created_at: datetime


class AttendanceRecordOut(BaseModel):
    id: int
    student_id: int | None
    student_name: str | None
    roll_number: str | None
    status: str
    confidence: float
    bbox: list[int] | None


class AttendanceSessionOut(BaseModel):
    id: int
    label: str
    created_at: datetime
    image_path: str
    records: list[AttendanceRecordOut]


class MessageOut(BaseModel):
    message: str
