from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np


@dataclass(frozen=True)
class DetectedFace:
    bbox: tuple[int, int, int, int]
    embedding: np.ndarray


class FacePipeline:
    """Lightweight face detection + embedding pipeline.

    The embedding head uses a fixed random projection over normalized face pixels.
    This keeps inference fast and deterministic while allowing similarity matching.
    """

    model_name = "haar-random-projection-v1"

    def __init__(self, random_seed: int = 42) -> None:
        cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
        self.detector = cv2.CascadeClassifier(cascade_path)
        if self.detector.empty():
            raise RuntimeError("Unable to load Haar cascade for face detection")

        rng = np.random.default_rng(random_seed)
        projection = rng.normal(loc=0.0, scale=1.0, size=(96 * 96, 256)).astype(np.float32)
        projection /= np.linalg.norm(projection, axis=0, keepdims=True) + 1e-8
        self._projection = projection

    @staticmethod
    def decode_image(image_bytes: bytes) -> np.ndarray:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Could not decode image bytes")
        return image

    def detect_faces(self, image_bgr: np.ndarray) -> list[tuple[int, int, int, int]]:
        gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
        gray = cv2.equalizeHist(gray)

        detections = self.detector.detectMultiScale(
            gray,
            scaleFactor=1.1,
            minNeighbors=5,
            minSize=(48, 48),
            flags=cv2.CASCADE_SCALE_IMAGE,
        )
        return [tuple(int(v) for v in det) for det in detections]

    def extract_embedding(self, image_bgr: np.ndarray, bbox: tuple[int, int, int, int]) -> np.ndarray:
        x, y, w, h = bbox
        margin = int(0.2 * max(w, h))
        x0 = max(0, x - margin)
        y0 = max(0, y - margin)
        x1 = min(image_bgr.shape[1], x + w + margin)
        y1 = min(image_bgr.shape[0], y + h + margin)

        face = image_bgr[y0:y1, x0:x1]
        if face.size == 0:
            raise ValueError("Invalid face crop")

        gray = cv2.cvtColor(face, cv2.COLOR_BGR2GRAY)
        normalized = cv2.resize(gray, (96, 96), interpolation=cv2.INTER_AREA)
        normalized = normalized.astype(np.float32) / 255.0

        flat = normalized.reshape(-1)
        embedding = flat @ self._projection
        embedding = embedding.astype(np.float32)
        embedding /= np.linalg.norm(embedding) + 1e-8
        return embedding

    def detect_and_embed(self, image_bgr: np.ndarray) -> list[DetectedFace]:
        faces: list[DetectedFace] = []
        for bbox in self.detect_faces(image_bgr):
            embedding = self.extract_embedding(image_bgr, bbox)
            faces.append(DetectedFace(bbox=bbox, embedding=embedding))
        return faces
