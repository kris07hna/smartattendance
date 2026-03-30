from __future__ import annotations

import json
from collections import defaultdict
from dataclasses import dataclass

import numpy as np
from sqlalchemy.orm import Session

from ..config import settings
from ..ml.pipeline import FacePipeline
from ..models import AttendanceRecord, AttendanceSession, FaceEmbedding, Student


@dataclass(frozen=True)
class MatchResult:
    student_id: int | None
    confidence: float


class AttendanceEngine:
    def __init__(self) -> None:
        self.pipeline = FacePipeline(random_seed=settings.random_seed)

    def register_student_embedding(self, db: Session, student: Student, image_bytes: bytes) -> dict:
        image = self.pipeline.decode_image(image_bytes)
        detections = self.pipeline.detect_and_embed(image)
        if not detections:
            raise ValueError("No face detected in the uploaded student image")

        # Prefer the largest detected face for identity enrollment.
        selected = max(detections, key=lambda d: d.bbox[2] * d.bbox[3])
        embedding = FaceEmbedding(
            student_id=student.id,
            vector_json=json.dumps(selected.embedding.tolist()),
            model_name=self.pipeline.model_name,
        )
        db.add(embedding)
        db.commit()

        return {
            "faces_detected": len(detections),
            "bbox": list(selected.bbox),
            "model_name": self.pipeline.model_name,
        }

    def process_class_photo(self, db: Session, image_bytes: bytes, image_path: str, label: str) -> AttendanceSession:
        image = self.pipeline.decode_image(image_bytes)
        detections = self.pipeline.detect_and_embed(image)

        session = AttendanceSession(label=label, image_path=image_path)
        db.add(session)
        db.flush()

        prototypes, student_by_id = self._build_student_prototypes(db)

        best_for_student: dict[int, tuple[float, tuple[int, int, int, int]]] = {}
        unknown_faces: list[tuple[float, tuple[int, int, int, int]]] = []

        for detected in detections:
            match = self._monte_carlo_match(detected.embedding, prototypes)
            if match.student_id is None:
                unknown_faces.append((match.confidence, detected.bbox))
                continue

            current = best_for_student.get(match.student_id)
            if current is None or match.confidence > current[0]:
                best_for_student[match.student_id] = (match.confidence, detected.bbox)

        for student_id, (confidence, bbox) in best_for_student.items():
            record = AttendanceRecord(
                session_id=session.id,
                student_id=student_id,
                status="present",
                confidence=float(confidence),
                bbox_json=json.dumps(list(bbox)),
            )
            db.add(record)

        matched_ids = set(best_for_student.keys())
        for student_id in student_by_id:
            if student_id in matched_ids:
                continue

            record = AttendanceRecord(
                session_id=session.id,
                student_id=student_id,
                status="absent",
                confidence=0.0,
                bbox_json=None,
            )
            db.add(record)

        for confidence, bbox in unknown_faces:
            record = AttendanceRecord(
                session_id=session.id,
                student_id=None,
                status="unknown",
                confidence=float(confidence),
                bbox_json=json.dumps(list(bbox)),
            )
            db.add(record)

        db.commit()
        db.refresh(session)
        return session

    def _build_student_prototypes(self, db: Session) -> tuple[dict[int, np.ndarray], dict[int, Student]]:
        students = db.query(Student).all()
        prototypes: dict[int, np.ndarray] = {}
        by_id: dict[int, Student] = {student.id: student for student in students}

        for student in students:
            vectors = [
                np.array(json.loads(embedding.vector_json), dtype=np.float32)
                for embedding in student.embeddings
                if embedding.model_name == self.pipeline.model_name
            ]
            if not vectors:
                continue

            mean_vec = np.mean(vectors, axis=0)
            mean_vec /= np.linalg.norm(mean_vec) + 1e-8
            prototypes[student.id] = mean_vec

        return prototypes, by_id

    def _monte_carlo_match(self, query_embedding: np.ndarray, prototypes: dict[int, np.ndarray]) -> MatchResult:
        if not prototypes:
            return MatchResult(student_id=None, confidence=0.0)

        votes: dict[int, int] = defaultdict(int)
        similarity_acc: dict[int, float] = defaultdict(float)

        rng = np.random.default_rng()
        for _ in range(settings.monte_carlo_trials):
            noise = rng.normal(0.0, settings.jitter_std, size=query_embedding.shape).astype(np.float32)
            sampled = query_embedding + noise
            sampled /= np.linalg.norm(sampled) + 1e-8

            best_id = None
            best_similarity = -1.0
            for student_id, prototype in prototypes.items():
                similarity = float(np.dot(sampled, prototype))
                if similarity > best_similarity:
                    best_similarity = similarity
                    best_id = student_id

            if best_id is not None and best_similarity >= settings.similarity_threshold:
                votes[best_id] += 1
                similarity_acc[best_id] += best_similarity

        if not votes:
            return MatchResult(student_id=None, confidence=0.0)

        winner_id, winner_votes = max(votes.items(), key=lambda item: item[1])
        vote_ratio = winner_votes / settings.monte_carlo_trials
        mean_similarity = similarity_acc[winner_id] / winner_votes

        confidence = float((0.6 * vote_ratio) + (0.4 * mean_similarity))
        if vote_ratio < settings.vote_threshold:
            return MatchResult(student_id=None, confidence=confidence)

        return MatchResult(student_id=winner_id, confidence=confidence)


attendance_engine = AttendanceEngine()
