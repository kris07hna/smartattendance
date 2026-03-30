# Smart Attendance Research Platform

A mobile-friendly and laptop-friendly web application for automated class attendance from a single whole-class photo.

This implementation follows the standard face-recognition attendance workflow described in the referenced Scaler article and extends it with a research-style stochastic matching process.

## What It Does

- Register students using face images.
- Register students from file upload or live webcam capture.
- Extract and store face embeddings for each student.
- Process a full class photo to detect faces and identify students.
- Process class attendance from file upload or live webcam capture.
- Switch front/back camera on supported mobile browsers.
- Show real-time face-box overlay preview while camera stream is active (browser support required).
- Mark each student as `present`, `absent`, or `unknown`.
- Use a Monte Carlo random process to stabilize identity decisions.
- Export attendance in CSV format (Excel-ready).
- Show in-app random-process formulas, parameters, and worked example for transparency.
- Install as a PWA for classroom tablets/phones.
- Queue attendance captures while offline and replay them automatically when connectivity returns.

## Research-Style Extension (Random Process)

Instead of a single deterministic face-match decision, each detected face goes through multiple randomized trials:

- Trials: 120 (configurable)
- Process: add Gaussian jitter to the query embedding each trial
- Vote: nearest prototype student above similarity threshold votes
- Decision: final student is accepted only if vote ratio passes threshold
- Confidence: weighted by vote ratio and mean similarity

This provides more robust decisions when class photos have blur, pose changes, or partial occlusions.

## Tech Stack

- Backend: FastAPI + SQLAlchemy + SQLite
- CV/ML: OpenCV + NumPy
- Frontend: HTML/CSS/JavaScript (responsive)

## Project Structure

- `backend/app/main.py` API and web server
- `backend/app/ml/pipeline.py` face detection + embedding extraction
- `backend/app/services/attendance.py` stochastic matching and attendance logic
- `backend/app/static/` responsive frontend
- `docs/UI_INTERFACE_PROMPT.md` production UI prompt and checklist
- `docs/RANDOM_PROCESS_MATH.md` formal stochastic process documentation

## Run Locally

1. Create and activate a Python virtual environment.
2. Install dependencies:

```bash
pip install -r backend/requirements.txt
```

3. Start server:

```bash
uvicorn backend.app.main:app --reload
```

4. Open in browser:

- http://127.0.0.1:8000

## Brutal Test Suite

Run the aggressive API + workflow checks:

```bash
python backend/test_assets/brutal_api_tests.py
```

This script validates:

- health and static page availability
- input validation (invalid and empty uploads)
- valid enrollment and duplicate roll-number blocking
- attendance run success and target-student matching
- session list/detail endpoints
- CSV export endpoint
- random-process specification endpoint
- camera control UI rendering
- PWA manifest and service-worker endpoints

The script exits with non-zero status if any check fails.

## Deploy on Render

This repository includes [render.yaml](render.yaml) for one-click Blueprint deploy.

1. Push this repo to GitHub.
2. In Render, choose New + Blueprint and select the repo.
3. Render will use:
	- Build: `pip install -r backend/requirements.txt`
	- Start: `uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`
	- Health check: `/api/health`

Optional environment overrides supported by backend:

- `SMARTATTENDANCE_DB_URL`
- `SMARTATTENDANCE_UPLOAD_DIR`
- `SMARTATTENDANCE_RANDOM_SEED`
- `SMARTATTENDANCE_MONTE_CARLO_TRIALS`
- `SMARTATTENDANCE_SIMILARITY_THRESHOLD`
- `SMARTATTENDANCE_VOTE_THRESHOLD`
- `SMARTATTENDANCE_JITTER_STD`

## APIs

- `GET /api/health`
- `GET /api/students`
- `POST /api/students/register` (multipart form)
- `POST /api/attendance/run` (multipart form)
- `GET /api/attendance/sessions`
- `GET /api/attendance/sessions/{session_id}`
- `GET /api/attendance/sessions/{session_id}/export.csv`
- `GET /api/research/random-process`
- `GET /manifest.webmanifest`
- `GET /service-worker.js`

## Documentation

- UI Prompt and interface requirements: `docs/UI_INTERFACE_PROMPT.md`
- Mathematical random-process documentation with worked examples: `docs/RANDOM_PROCESS_MATH.md`

## Notes

- For best enrollment quality, use clear single-face photos.
- Class photo should include visible frontal faces when possible.
- The current embedding model is lightweight and deterministic for portability. You can swap it for a deep embedding model (FaceNet/ArcFace) later without changing the app flow.
