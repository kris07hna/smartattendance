const registerForm = document.getElementById("registerForm");
const attendanceForm = document.getElementById("attendanceForm");
const registerMsg = document.getElementById("registerMsg");
const attendanceMsg = document.getElementById("attendanceMsg");
const studentList = document.getElementById("studentList");
const resultTableBody = document.querySelector("#resultTable tbody");
const resultCards = document.getElementById("resultCards");
const resultSummary = document.getElementById("resultSummary");
const sessionMeta = document.getElementById("sessionMeta");
const studentCount = document.getElementById("studentCount");
const sessionCount = document.getElementById("sessionCount");
const trialCount = document.getElementById("trialCount");
const modeTag = document.getElementById("modeTag");
const installAppBtn = document.getElementById("installAppBtn");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const randomMeta = document.getElementById("randomMeta");
const randomParams = document.getElementById("randomParams");
const randomFormula = document.getElementById("randomFormula");
const randomExample = document.getElementById("randomExample");
const rpDocAppliedIn = document.getElementById("rpDocAppliedIn");
const rpDocFormula = document.getElementById("rpDocFormula");
const rpDocExample = document.getElementById("rpDocExample");
const sessionHistoryList = document.getElementById("sessionHistoryList");
const refreshHistoryBtn = document.getElementById("refreshHistory");
const resultSearchInput = document.getElementById("resultSearch");
const statusFilterButtons = Array.from(document.querySelectorAll(".status-filter-btn"));
const enrollFileInput = document.getElementById("enrollFileInput");
const attendanceFileInput = document.getElementById("attendanceFileInput");
const enrollFaceCount = document.getElementById("enrollFaceCount");
const attendanceFaceCount = document.getElementById("attendanceFaceCount");
const queueCountBadge = document.getElementById("queueCountBadge");
const replayQueueBtn = document.getElementById("replayQueueBtn");
const queueMsg = document.getElementById("queueMsg");

let selectedSessionId = null;
let allSessions = [];
let activeStatusFilter = "all";
let searchTerm = "";
let deferredInstallPrompt = null;
let queueDbPromise = null;
const isMobileDevice = /android|iphone|ipad|ipod/i.test(navigator.userAgent || "") || window.matchMedia("(max-width: 1024px)").matches;

function setMessage(node, text, ok = true) {
  node.textContent = text;
  node.classList.remove("text-emerald-700", "text-red-700", "text-on-surface-variant");
  node.classList.add(ok ? "text-emerald-700" : "text-red-700");
}

async function api(url, options = {}) {
  const response = await fetch(url, options);
  const isJson = (response.headers.get("content-type") || "").includes("application/json");
  const payload = isJson ? await response.json() : null;

  if (!response.ok) {
    const message = payload?.detail || payload?.message || "Request failed";
    throw new Error(message);
  }

  return payload;
}

function createCameraController({
  startButton,
  toggleButton,
  captureButton,
  stopButton,
  video,
  overlayCanvas,
  snapshot,
  messageNode,
  label,
  initialFacingMode = "user",
  faceCountNode,
}) {
  let stream = null;
  let capturedFile = null;
  let facingMode = initialFacingMode;
  let detector = null;
  let detectorBusy = false;
  let detectLoopId = null;
  let lastDetectAt = 0;

  if ("FaceDetector" in window) {
    detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 10 });
  }

  const overlayCtx = overlayCanvas.getContext("2d");

  function setMsg(text, ok = true) {
    messageNode.textContent = text;
    messageNode.classList.remove("text-emerald-700", "text-red-700", "text-on-surface-variant");
    messageNode.classList.add(ok ? "text-emerald-700" : "text-red-700");
  }

  function syncOverlayCanvas() {
    const vw = video.videoWidth || 0;
    const vh = video.videoHeight || 0;
    if (!vw || !vh) {
      return;
    }

    if (overlayCanvas.width !== vw || overlayCanvas.height !== vh) {
      overlayCanvas.width = vw;
      overlayCanvas.height = vh;
    }
  }

  function clearOverlay() {
    overlayCtx.clearRect(0, 0, overlayCanvas.width || 1, overlayCanvas.height || 1);
    if (faceCountNode) {
      faceCountNode.textContent = "0";
    }
  }

  function drawFaceBoxes(faces) {
    syncOverlayCanvas();
    clearOverlay();

    if (faceCountNode) {
      faceCountNode.textContent = String(faces.length);
    }

    if (!faces.length) {
      return;
    }

    overlayCtx.lineWidth = 3;
    overlayCtx.strokeStyle = "#4edea3";
    overlayCtx.fillStyle = "rgba(78, 222, 163, 0.15)";
    overlayCtx.font = "12px Inter";

    faces.forEach((face, idx) => {
      const box = face.boundingBox;
      overlayCtx.fillRect(box.x, box.y, box.width, box.height);
      overlayCtx.strokeRect(box.x, box.y, box.width, box.height);
      const labelText = `Face ${idx + 1}`;
      overlayCtx.fillStyle = "#4edea3";
      overlayCtx.fillRect(box.x, Math.max(0, box.y - 18), 58, 16);
      overlayCtx.fillStyle = "#0d1a38";
      overlayCtx.fillText(labelText, box.x + 4, Math.max(12, box.y - 6));
      overlayCtx.fillStyle = "rgba(78, 222, 163, 0.15)";
    });
  }

  async function detectFacesFrame() {
    if (!stream || !detector || detectorBusy || video.readyState < 2) {
      return;
    }

    const now = Date.now();
    if (now - lastDetectAt < 180) {
      return;
    }
    lastDetectAt = now;

    try {
      detectorBusy = true;
      const faces = await detector.detect(video);
      drawFaceBoxes(faces);
      if (faces.length > 0) {
        setMsg(`Live detection: ${faces.length} face(s).`, true);
      }
    } catch {
      setMsg("Live face detection unavailable on this browser.", true);
    } finally {
      detectorBusy = false;
    }
  }

  function startDetectLoop() {
    if (detectLoopId) {
      cancelAnimationFrame(detectLoopId);
      detectLoopId = null;
    }

    const tick = async () => {
      await detectFacesFrame();
      if (stream) {
        detectLoopId = requestAnimationFrame(tick);
      }
    };
    detectLoopId = requestAnimationFrame(tick);
  }

  function stopDetectLoop() {
    if (detectLoopId) {
      cancelAnimationFrame(detectLoopId);
      detectLoopId = null;
    }
    clearOverlay();
  }

  async function start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMsg("Camera API is not supported in this browser.", false);
      return;
    }

    try {
      stop();
      const desiredFacing = facingMode;
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: { ideal: desiredFacing },
        },
        audio: false,
      });

      video.srcObject = stream;
      video.classList.remove("hidden");
      overlayCanvas.classList.remove("hidden");
      if (detector) {
        setMsg(`Camera started (${desiredFacing === "user" ? "front" : "back"}) with live face boxes.`, true);
      } else {
        setMsg(`Camera started (${desiredFacing === "user" ? "front" : "back"}). Live face-box overlay is not supported on this browser.`, true);
      }
      startDetectLoop();
    } catch (error) {
      if (facingMode === "environment") {
        facingMode = "user";
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: { ideal: "user" },
            },
            audio: false,
          });
          video.srcObject = stream;
          video.classList.remove("hidden");
          overlayCanvas.classList.remove("hidden");
          setMsg("Back camera unavailable. Switched to front camera.", true);
          startDetectLoop();
          return;
        } catch {
          // ignore and emit original error below
        }
      }
      setMsg(`Camera access failed: ${error.message}`, false);
    }
  }

  async function toggleFacing() {
    facingMode = facingMode === "user" ? "environment" : "user";
    setMsg(`Switching to ${facingMode === "user" ? "front" : "back"} camera...`, true);
    await start();
  }

  async function capture() {
    if (!stream) {
      setMsg("Start camera first.", false);
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!blob) {
      setMsg("Could not capture frame.", false);
      return;
    }

    capturedFile = new File([blob], `${label}_${Date.now()}.jpg`, { type: "image/jpeg" });
    snapshot.src = URL.createObjectURL(blob);
    snapshot.classList.remove("hidden");
    setMsg("Captured successfully. This image will be used on submit.", true);
  }

  function stop() {
    stopDetectLoop();
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    video.srcObject = null;
    video.classList.add("hidden");
    overlayCanvas.classList.add("hidden");
  }

  function clearCapture() {
    capturedFile = null;
    snapshot.src = "";
    snapshot.classList.add("hidden");
  }

  function getCapturedFile() {
    return capturedFile;
  }

  startButton.addEventListener("click", start);
  toggleButton.addEventListener("click", () => {
    toggleFacing().catch((error) => setMsg(`Switch failed: ${error.message}`, false));
  });
  captureButton.addEventListener("click", () => {
    capture().catch((error) => setMsg(`Capture failed: ${error.message}`, false));
  });
  stopButton.addEventListener("click", () => {
    stop();
    setMsg("Camera stopped.", true);
  });

  video.addEventListener("loadedmetadata", () => {
    syncOverlayCanvas();
  });

  return { start, stop, clearCapture, getCapturedFile };
}

function norm(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setQueueMessage(text, ok = true) {
  queueMsg.textContent = text;
  queueMsg.classList.remove("text-emerald-700", "text-red-700", "text-on-surface-variant");
  queueMsg.classList.add(ok ? "text-emerald-700" : "text-red-700");
}

function openQueueDb() {
  if (queueDbPromise) {
    return queueDbPromise;
  }

  queueDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open("smartattendance-offline", 1);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains("attendanceQueue")) {
        db.createObjectStore("attendanceQueue", { keyPath: "id", autoIncrement: true });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open queue DB"));
  });

  return queueDbPromise;
}

async function withQueueStore(mode, runner) {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("attendanceQueue", mode);
    const store = tx.objectStore("attendanceQueue");

    let result;
    try {
      result = runner(store);
    } catch (error) {
      reject(error);
      return;
    }

    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error("Queue transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("Queue transaction aborted"));
  });
}

async function queueAttendanceUpload({ label, file }) {
  await withQueueStore("readwrite", (store) => {
    store.add({
      label,
      fileBlob: file,
      fileName: file.name || `queued_${Date.now()}.jpg`,
      mimeType: file.type || "image/jpeg",
      queuedAt: new Date().toISOString(),
    });
  });
}

async function requestQueueBackgroundSync() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    if (registration.sync) {
      await registration.sync.register("attendance-queue-sync");
    }
  } catch {
    // Ignore if background sync is unavailable.
  }
}

async function getQueuedAttendanceItems() {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("attendanceQueue", "readonly");
    const store = tx.objectStore("attendanceQueue");
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = Array.isArray(req.result) ? req.result : [];
      rows.sort((a, b) => a.id - b.id);
      resolve(rows);
    };
    req.onerror = () => reject(req.error || new Error("Queue read failed"));
  });
}

async function deleteQueuedAttendanceItem(id) {
  await withQueueStore("readwrite", (store) => store.delete(id));
}

async function updateQueueBadge() {
  try {
    const items = await getQueuedAttendanceItems();
    queueCountBadge.textContent = `${items.length} queued`;
  } catch {
    queueCountBadge.textContent = "queue err";
  }
}

function isOfflineSubmitError(error) {
  const msg = String(error?.message || "");
  return !navigator.onLine || /failed to fetch|networkerror|load failed|fetch failed/i.test(msg);
}

async function replayQueuedAttendance() {
  const items = await getQueuedAttendanceItems();
  if (!items.length) {
    setQueueMessage("Queue is empty.", true);
    return { sent: 0, failed: 0 };
  }

  let sent = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const file = new File([item.fileBlob], item.fileName || `queued_${item.id}.jpg`, {
        type: item.mimeType || "image/jpeg",
      });

      const formData = new FormData();
      formData.append("label", item.label || "Queued Attendance Session");
      formData.append("class_photo", file, file.name);
      await api("/api/attendance/run", { method: "POST", body: formData });

      await deleteQueuedAttendanceItem(item.id);
      sent += 1;
    } catch {
      failed += 1;
      break;
    }
  }

  await updateQueueBadge();
  await loadSessions();

  if (failed > 0) {
    setQueueMessage(`Queue replay partial: sent ${sent}, remaining ${failed}+`, false);
  } else {
    setQueueMessage(`Queue replay complete: sent ${sent}.`, true);
  }

  return { sent, failed };
}

function statusChipClass(status) {
  return {
    present: "bg-secondary-container text-on-secondary-container",
    absent: "bg-tertiary-fixed text-on-tertiary-fixed-variant",
    unknown: "bg-amber-100 text-amber-900",
  }[status] || "bg-surface-container-high text-primary";
}

function renderStudents(students) {
  studentCount.textContent = String(students.length);

  if (!students.length) {
    studentList.innerHTML = "<p class=\"text-sm text-outline italic\">No students enrolled yet.</p>";
    return;
  }

  studentList.innerHTML = students
    .map(
      (s) => `
        <article class="flex justify-between items-start p-3 bg-white/50 rounded hover:bg-white transition-all border border-outline-variant/10">
          <div>
            <p class="text-sm font-bold text-primary">${escapeHtml(s.full_name)}</p>
            <p class="text-[11px] text-outline uppercase tracking-tight">${escapeHtml(s.roll_number)}</p>
            <p class="text-[10px] text-outline mt-1">Added: ${new Date(s.created_at).toLocaleString()}</p>
          </div>
          <span class="material-symbols-outlined text-primary/40 text-base">person</span>
        </article>
      `
    )
    .join("");
}

function summarize(records, filteredCount) {
  const counts = {
    present: 0,
    absent: 0,
    unknown: 0,
  };

  records.forEach((record) => {
    if (counts[record.status] !== undefined) {
      counts[record.status] += 1;
    }
  });

  resultSummary.innerHTML = `
    <article class="rounded-lg bg-white/70 border border-outline-variant/20 p-3"><p class="text-[10px] uppercase tracking-widest text-outline">Present</p><p class="display-num text-xl font-extrabold text-primary">${counts.present}</p></article>
    <article class="rounded-lg bg-white/70 border border-outline-variant/20 p-3"><p class="text-[10px] uppercase tracking-widest text-outline">Absent</p><p class="display-num text-xl font-extrabold text-primary">${counts.absent}</p></article>
    <article class="rounded-lg bg-white/70 border border-outline-variant/20 p-3"><p class="text-[10px] uppercase tracking-widest text-outline">Unknown</p><p class="display-num text-xl font-extrabold text-primary">${counts.unknown}</p></article>
    <article class="rounded-lg bg-white/70 border border-outline-variant/20 p-3"><p class="text-[10px] uppercase tracking-widest text-outline">Showing</p><p class="display-num text-xl font-extrabold text-primary">${filteredCount} / ${records.length}</p></article>
  `;
}

function applySessionFilters(records) {
  return records.filter((record) => {
    const statusOk = activeStatusFilter === "all" ? true : record.status === activeStatusFilter;
    const q = norm(searchTerm);
    const text = `${record.student_name || "unknown"} ${record.roll_number || ""} ${record.status} ${record.bbox ? record.bbox.join(" ") : ""}`;
    const searchOk = !q || norm(text).includes(q);
    return statusOk && searchOk;
  });
}

function renderLedgerRows(records) {
  if (!records.length) {
    resultTableBody.innerHTML = `
      <tr class="bg-surface-container-low rounded-xl overflow-hidden">
        <td class="px-6 py-6 text-on-surface-variant" colspan="5">No records match the selected filter/search.</td>
      </tr>
    `;
    resultCards.innerHTML = "<article class=\"rounded-xl border border-outline-variant/20 bg-white p-4 text-sm text-on-surface-variant\">No records match the selected filter/search.</article>";
    return;
  }

  resultTableBody.innerHTML = records
    .map((record) => {
      const bbox = record.bbox ? `[${record.bbox.join(", ")}]` : "-";
      const safeName = escapeHtml(record.student_name || "Unknown");
      const safeRoll = escapeHtml(record.roll_number || "-");
      const safeStatus = escapeHtml(record.status);

      return `
        <tr class="bg-surface-container-low hover:bg-surface-container-highest transition-colors rounded-xl overflow-hidden">
          <td class="px-6 py-4 rounded-l-xl"><span class="px-3 py-1 rounded text-[10px] font-bold uppercase tracking-wider ${statusChipClass(record.status)}">${safeStatus}</span></td>
          <td class="px-6 py-4 font-bold text-primary">${safeName}</td>
          <td class="px-6 py-4 text-on-surface-variant">${safeRoll}</td>
          <td class="px-6 py-4 font-mono font-medium text-primary-container">${record.confidence.toFixed(3)}</td>
          <td class="px-6 py-4 rounded-r-xl text-on-surface-variant">${escapeHtml(bbox)}</td>
        </tr>
      `;
    })
    .join("");

  resultCards.innerHTML = records
    .map((record) => {
      const bbox = record.bbox ? `[${record.bbox.join(", ")}]` : "-";
      const safeName = escapeHtml(record.student_name || "Unknown");
      const safeRoll = escapeHtml(record.roll_number || "-");
      const safeStatus = escapeHtml(record.status);

      return `
        <article class="rounded-xl border border-outline-variant/20 bg-white p-4 shadow-sm">
          <div class="flex items-center justify-between gap-3">
            <p class="font-bold text-primary">${safeName}</p>
            <span class="px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider ${statusChipClass(record.status)}">${safeStatus}</span>
          </div>
          <div class="mt-2 grid grid-cols-2 gap-2 text-xs text-on-surface-variant">
            <p><span class="font-semibold text-primary">Roll:</span> ${safeRoll}</p>
            <p><span class="font-semibold text-primary">Confidence:</span> ${record.confidence.toFixed(3)}</p>
            <p class="col-span-2"><span class="font-semibold text-primary">BBox:</span> ${escapeHtml(bbox)}</p>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderSession(session) {
  if (!session) {
    selectedSessionId = null;
    exportCsvBtn.href = "#";
    exportCsvBtn.classList.add("opacity-50", "pointer-events-none");
    exportCsvBtn.setAttribute("aria-disabled", "true");
    sessionMeta.textContent = "No sessions yet.";
    resultSummary.innerHTML = "";
    resultTableBody.innerHTML = "";
    resultCards.innerHTML = "";
    return;
  }

  selectedSessionId = session.id;
  exportCsvBtn.href = `/api/attendance/sessions/${selectedSessionId}/export.csv`;
  exportCsvBtn.classList.remove("opacity-50", "pointer-events-none");
  exportCsvBtn.setAttribute("aria-disabled", "false");

  sessionMeta.textContent = `${session.label} | ${new Date(session.created_at).toLocaleString()}`;
  const filtered = applySessionFilters(session.records);
  summarize(session.records, filtered.length);
  renderLedgerRows(filtered);
}

async function loadStudents() {
  const students = await api("/api/students");
  renderStudents(students);
}

async function loadSessions() {
  const sessions = await api("/api/attendance/sessions");
  allSessions = sessions;
  sessionCount.textContent = String(sessions.length);
  renderHistory(sessions);

  if (!sessions.length) {
    renderSession(null);
    return;
  }

  const selected = sessions.find((session) => session.id === selectedSessionId) || sessions[0];
  renderSession(selected);
}

function renderHistory(sessions) {
  if (!sessions.length) {
    sessionHistoryList.innerHTML = "<p class=\"text-sm text-outline italic\">No sessions available yet.</p>";
    return;
  }

  sessionHistoryList.innerHTML = sessions
    .map((session) => {
      const isActive = session.id === selectedSessionId;
      const present = session.records.filter((r) => r.status === "present").length;
      return `
        <article class="w-full p-3 rounded border transition-all ${
          isActive
            ? "bg-white border-primary/40 shadow-sm"
            : "bg-white/50 border-outline-variant/10 hover:bg-white"
        }">
          <div class="flex justify-between items-start gap-3">
            <button data-session-id="${session.id}" class="session-select text-left flex-1" type="button">
              <p class="text-sm font-bold text-primary">${escapeHtml(session.label)}</p>
              <p class="text-[10px] text-outline uppercase tracking-tight">${new Date(session.created_at).toLocaleDateString()} • ${present} present • ${session.records.length} records</p>
            </button>
            <a href="/api/attendance/sessions/${session.id}/export.csv" class="inline-flex items-center justify-center w-8 h-8 rounded bg-surface-container-highest text-primary hover:bg-primary hover:text-white transition-all" title="Download CSV">
              <span class="material-symbols-outlined text-base">download</span>
            </a>
          </div>
        </article>
      `;
    })
    .join("");
}

function setActiveStatusFilter(nextFilter) {
  activeStatusFilter = nextFilter;
  statusFilterButtons.forEach((btn) => {
    const active = btn.dataset.statusFilter === nextFilter;
    btn.classList.toggle("bg-primary", active);
    btn.classList.toggle("text-on-primary", active);
    btn.classList.toggle("rounded", active);
    btn.classList.toggle("shadow-sm", active);
    btn.classList.toggle("text-outline", !active);
  });

  const activeSession = allSessions.find((session) => session.id === selectedSessionId) || null;
  renderSession(activeSession);
}

function renderResearchSpec(spec) {
  trialCount.textContent = String(spec.parameters.monte_carlo_trials);
  modeTag.textContent = "MC-RP";

  randomMeta.innerHTML = `
    <div class="flex justify-between items-center py-2 border-b border-on-primary/10"><span class="opacity-70">Applied In</span><span class="font-mono text-[11px] text-right max-w-[60%]">${spec.applied_in.module}</span></div>
    <div class="flex justify-between items-center py-2 border-b border-on-primary/10"><span class="opacity-70">Stage</span><span class="font-mono text-[11px] text-right max-w-[60%]">${spec.applied_in.stage}</span></div>
  `;

  const params = spec.parameters;
  randomParams.innerHTML = `
    <article class="bg-white/10 rounded p-2 text-[11px]">Trials: ${params.monte_carlo_trials}</article>
    <article class="bg-white/10 rounded p-2 text-[11px]">Jitter STD: ${params.jitter_std}</article>
    <article class="bg-white/10 rounded p-2 text-[11px]">Similarity Threshold: ${params.similarity_threshold}</article>
    <article class="bg-white/10 rounded p-2 text-[11px]">Vote Threshold: ${params.vote_threshold}</article>
    <article class="bg-white/10 rounded p-2 text-[11px]">Weight (Vote): ${params.confidence_weights.vote_ratio}</article>
    <article class="bg-white/10 rounded p-2 text-[11px]">Weight (Similarity): ${params.confidence_weights.mean_similarity}</article>
  `;

  randomFormula.innerHTML = Object.entries(spec.formulas)
    .map(
      ([name, expression]) => `
        <article class="bg-white/10 rounded p-2">
          <small class="block opacity-70 text-[10px] mb-1">${name}</small>
          <code class="font-mono text-[11px]">${expression}</code>
        </article>
      `
    )
    .join("");

  const ex = spec.worked_example;
  randomExample.innerHTML = `
    <strong>Worked Example</strong><br>
    T=${ex.total_trials_T}, v_w=${ex.winner_votes_v_w}, r=${ex.vote_ratio_r}, m=${ex.mean_similarity_m}, C=${ex.confidence_C}.<br>
    Final decision: <strong>${ex.decision.toUpperCase()}</strong>
  `;

  rpDocAppliedIn.innerHTML = `
    <p class="text-xs uppercase tracking-widest text-outline mb-2">Where RP Is Applied</p>
    <p><strong>Module:</strong> ${spec.applied_in.module}</p>
    <p class="mt-2"><strong>Stage:</strong> ${spec.applied_in.stage}</p>
  `;

  rpDocFormula.innerHTML = `
    <p class="text-xs uppercase tracking-widest text-outline mb-2">Core Formula</p>
    <p><code class="font-mono text-[12px]">${spec.formulas.sampling}</code></p>
    <p class="mt-2"><code class="font-mono text-[12px]">${spec.formulas.confidence}</code></p>
    <p class="mt-2 text-xs">Decision: ${spec.formulas.decision}</p>
  `;

  rpDocExample.innerHTML = `
    <p class="text-xs uppercase tracking-widest opacity-70 mb-2">Worked Example</p>
    <p>T=${ex.total_trials_T}, winner votes=${ex.winner_votes_v_w}, r=${ex.vote_ratio_r}</p>
    <p>m=${ex.mean_similarity_m}, C=${ex.confidence_C}</p>
    <p class="mt-1 font-bold">Decision: ${ex.decision.toUpperCase()}</p>
  `;
}

async function loadResearchSpec() {
  const spec = await api("/api/research/random-process");
  renderResearchSpec(spec);
}

const enrollmentCamera = createCameraController({
  startButton: document.getElementById("startEnrollCamera"),
  toggleButton: document.getElementById("toggleEnrollCamera"),
  captureButton: document.getElementById("captureEnrollPhoto"),
  stopButton: document.getElementById("stopEnrollCamera"),
  video: document.getElementById("enrollVideo"),
  overlayCanvas: document.getElementById("enrollOverlay"),
  snapshot: document.getElementById("enrollSnapshot"),
  messageNode: document.getElementById("enrollCameraMsg"),
  label: "enroll_capture",
  initialFacingMode: "user",
  faceCountNode: enrollFaceCount,
});

const attendanceCamera = createCameraController({
  startButton: document.getElementById("startAttendanceCamera"),
  toggleButton: document.getElementById("toggleAttendanceCamera"),
  captureButton: document.getElementById("captureAttendancePhoto"),
  stopButton: document.getElementById("stopAttendanceCamera"),
  video: document.getElementById("attendanceVideo"),
  overlayCanvas: document.getElementById("attendanceOverlay"),
  snapshot: document.getElementById("attendanceSnapshot"),
  messageNode: document.getElementById("attendanceCameraMsg"),
  label: "class_capture",
  initialFacingMode: isMobileDevice ? "environment" : "user",
  faceCountNode: attendanceFaceCount,
});

enrollFileInput.addEventListener("change", () => {
  if (enrollFileInput.files && enrollFileInput.files.length > 0) {
    enrollmentCamera.clearCapture();
  }
});

attendanceFileInput.addEventListener("change", () => {
  if (attendanceFileInput.files && attendanceFileInput.files.length > 0) {
    attendanceCamera.clearCapture();
  }
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  registerMsg.textContent = "Registering...";
  registerMsg.classList.remove("text-emerald-700", "text-red-700");
  registerMsg.classList.add("text-on-surface-variant");

  const selectedImage = enrollFileInput.files?.[0] || enrollmentCamera.getCapturedFile();
  if (!selectedImage) {
    setMessage(registerMsg, "Please upload or capture a student image.", false);
    return;
  }

  const formData = new FormData();
  formData.append("full_name", registerForm.elements.full_name.value);
  formData.append("roll_number", registerForm.elements.roll_number.value);
  formData.append("image", selectedImage, selectedImage.name || "enroll.jpg");

  try {
    const data = await api("/api/students/register", {
      method: "POST",
      body: formData,
    });

    setMessage(
      registerMsg,
      `${data.student.full_name} enrolled. Faces detected: ${data.enrollment.faces_detected}.`,
      true
    );
    registerForm.reset();
    enrollmentCamera.clearCapture();
    enrollmentCamera.stop();
    await loadStudents();
  } catch (error) {
    setMessage(registerMsg, error.message, false);
  }
});

attendanceForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  attendanceMsg.textContent = "Processing class photo...";
  attendanceMsg.classList.remove("text-emerald-700", "text-red-700");
  attendanceMsg.classList.add("text-on-surface-variant");

  const selectedClassPhoto = attendanceFileInput.files?.[0] || attendanceCamera.getCapturedFile();
  if (!selectedClassPhoto) {
    setMessage(attendanceMsg, "Please upload or capture a class photo.", false);
    return;
  }

  const sessionLabel = attendanceForm.elements.label.value || "";
  const formData = new FormData();
  formData.append("label", sessionLabel);
  formData.append("class_photo", selectedClassPhoto, selectedClassPhoto.name || "class.jpg");

  if (!navigator.onLine) {
    try {
      await queueAttendanceUpload({ label: sessionLabel, file: selectedClassPhoto });
      await requestQueueBackgroundSync();
      await updateQueueBadge();
      setQueueMessage("Offline: attendance queued successfully.", true);
      setMessage(attendanceMsg, "Offline mode: session queued and will sync later.", true);
      attendanceForm.reset();
      attendanceCamera.clearCapture();
      attendanceCamera.stop();
      return;
    } catch (queueError) {
      setMessage(attendanceMsg, `Queue failed: ${queueError.message}`, false);
      return;
    }
  }

  try {
    const session = await api("/api/attendance/run", {
      method: "POST",
      body: formData,
    });

    setMessage(attendanceMsg, `Attendance generated for ${session.label}.`, true);
    attendanceForm.reset();
    attendanceCamera.clearCapture();
    attendanceCamera.stop();
    await loadSessions();
  } catch (error) {
    if (isOfflineSubmitError(error)) {
      try {
        await queueAttendanceUpload({ label: sessionLabel, file: selectedClassPhoto });
        await requestQueueBackgroundSync();
        await updateQueueBadge();
        setQueueMessage("Network issue: attendance queued for replay.", true);
        setMessage(attendanceMsg, "Network issue detected: session queued.", true);
        attendanceForm.reset();
        attendanceCamera.clearCapture();
        attendanceCamera.stop();
        return;
      } catch (queueError) {
        setMessage(attendanceMsg, `Queue failed: ${queueError.message}`, false);
        return;
      }
    }

    setMessage(attendanceMsg, error.message, false);
  }
});

document.getElementById("refreshStudents").addEventListener("click", () => {
  loadStudents().catch((error) => setMessage(registerMsg, error.message, false));
});

document.getElementById("refreshSessions").addEventListener("click", () => {
  loadSessions().catch((error) => setMessage(attendanceMsg, error.message, false));
});

refreshHistoryBtn.addEventListener("click", () => {
  loadSessions().catch((error) => setMessage(attendanceMsg, error.message, false));
});

replayQueueBtn.addEventListener("click", () => {
  replayQueuedAttendance().catch((error) => {
    setQueueMessage(`Replay failed: ${error.message}`, false);
  });
});

sessionHistoryList.addEventListener("click", (event) => {
  const target = event.target.closest(".session-select");
  if (!target) {
    return;
  }

  const sessionId = Number(target.dataset.sessionId);
  if (!Number.isFinite(sessionId)) {
    return;
  }

  selectedSessionId = sessionId;
  const session = allSessions.find((item) => item.id === sessionId) || null;
  renderHistory(allSessions);
  renderSession(session);
});

statusFilterButtons.forEach((button) => {
  button.addEventListener("click", () => {
    setActiveStatusFilter(button.dataset.statusFilter || "all");
  });
});

resultSearchInput.addEventListener("input", (event) => {
  searchTerm = event.target.value || "";
  const session = allSessions.find((item) => item.id === selectedSessionId) || null;
  renderSession(session);
});

document.querySelectorAll('a[href^="#"]').forEach((anchor) => {
  anchor.addEventListener("click", (event) => {
    const href = anchor.getAttribute("href") || "";
    if (!href || href === "#") {
      return;
    }

    const target = document.querySelector(href);
    if (!target) {
      return;
    }

    event.preventDefault();
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch(() => {
      // Keep app functional even if SW registration fails.
    });
  });

  navigator.serviceWorker.addEventListener("message", (event) => {
    if (event.data?.type === "attendance-queue-sync") {
      replayQueuedAttendance().catch((error) => {
        setQueueMessage(`Replay failed: ${error.message}`, false);
      });
    }
  });
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  installAppBtn.classList.remove("hidden");
});

installAppBtn.addEventListener("click", async () => {
  if (!deferredInstallPrompt) {
    return;
  }

  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installAppBtn.classList.add("hidden");
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  installAppBtn.classList.add("hidden");
});

window.addEventListener("online", () => {
  setQueueMessage("Back online. Replaying queue...", true);
  replayQueuedAttendance().catch((error) => {
    setQueueMessage(`Replay failed: ${error.message}`, false);
  });
});

setActiveStatusFilter("all");

openQueueDb()
  .then(() => updateQueueBadge())
  .catch(() => setQueueMessage("Queue database unavailable.", false));

window.addEventListener("beforeunload", () => {
  enrollmentCamera.stop();
  attendanceCamera.stop();
});

Promise.all([loadStudents(), loadSessions(), loadResearchSpec()]).catch((error) => {
  setMessage(attendanceMsg, error.message, false);
});
