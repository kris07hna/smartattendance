# Best Prompt for Smart Attendance UI Interface

Use the prompt below when you want an LLM or designer to generate a complete, research-grade interface for this project.

## Master Prompt

Design a mobile-first and laptop-first web interface for a research-grade Smart Attendance platform that marks attendance from one whole-class photo.

The UI must feel premium, clear, and operationally useful for real classrooms and research demos. Keep layout responsive, touch-friendly, and keyboard accessible.

Required information architecture:
1. Hero area with project identity, one-line value proposition, and live counters.
2. Student Enrollment panel with full name, roll number, image upload, validation messages, and success/error feedback.
3. Attendance Processing panel with class photo upload, optional session label, process button, and live progress text.
4. Result panel showing present/absent/unknown counts, sortable table, confidence, and face bounding box metadata.
5. Session management tools including refresh, session history snapshot, and CSV/Excel-ready export action.
6. Research transparency panel that explains where random process is used, current parameters, formulas, and worked numeric example.
7. Operational checklist panel with best-practice capture guidance (lighting, frontal faces, no blur, no heavy occlusion).

Functional requirements:
1. Integrate with these APIs: /api/students, /api/students/register, /api/attendance/run, /api/attendance/sessions, /api/attendance/sessions/{id}/export.csv, /api/research/random-process.
2. Show robust empty states and error states for all sections.
3. Provide optimistic but safe user messaging during long-running inference.
4. Keep controls disabled when action is invalid (for example, export button before a session exists).

Data and trust requirements:
1. Always display confidence values with 3 decimals.
2. Clearly separate unknown detections from absent registered students.
3. Display random-process parameters used in current run (trials, jitter std, thresholds, confidence weights).

Visual direction:
1. Use a distinctive style (not generic dashboard defaults).
2. Use typographic hierarchy with expressive display font and readable body font.
3. Use color coding for status chips: present, absent, unknown.
4. Use subtle motion for panel reveal and hover actions.

Accessibility and UX quality bar:
1. Contrast ratio >= WCAG AA.
2. Touch targets >= 44px on mobile.
3. Semantic HTML labels and keyboard navigability.
4. Loading, success, and failure states are explicit and concise.

Output format expected from the designer/LLM:
1. Component map and interaction flows.
2. Final HTML/CSS/JS implementation plan.
3. API binding map (request/response fields per component).
4. Edge-case behavior matrix.

## Quick UI Audit Checklist

Use this before publishing a new UI version:

1. Can a teacher finish enrollment in under 30 seconds per student?
2. Can attendance from class photo be triggered in 2 clicks after upload?
3. Are present, absent, unknown visually and semantically distinct?
4. Is the random process explained in human terms and formulas?
5. Is CSV export one click from latest processed result?
6. Does the same workflow work on 375px mobile width and 1366px laptop width?
