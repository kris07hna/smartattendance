from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    base_dir: Path = Path(__file__).resolve().parents[2]
    db_url: str = os.getenv(
        "SMARTATTENDANCE_DB_URL",
        f"sqlite:///{(Path(__file__).resolve().parents[1] / 'smartattendance.db').as_posix()}",
    )
    upload_dir: Path = Path(os.getenv("SMARTATTENDANCE_UPLOAD_DIR", str(Path(__file__).resolve().parents[1] / "uploads")))
    random_seed: int = int(os.getenv("SMARTATTENDANCE_RANDOM_SEED", "42"))
    monte_carlo_trials: int = int(os.getenv("SMARTATTENDANCE_MONTE_CARLO_TRIALS", "120"))
    similarity_threshold: float = float(os.getenv("SMARTATTENDANCE_SIMILARITY_THRESHOLD", "0.72"))
    vote_threshold: float = float(os.getenv("SMARTATTENDANCE_VOTE_THRESHOLD", "0.55"))
    jitter_std: float = float(os.getenv("SMARTATTENDANCE_JITTER_STD", "0.025"))


settings = Settings()
