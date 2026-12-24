/**
 * Campus OS — Simplified Examination Schedule Management Workspace
 * Clean Create / View / Edit / Publish / Delete workflow with Multi-Faculty Assignment
 * and Exact Time-Overlap Conflict Validation.
 */

const exState = {
    batches: [],
    currentBatch: null,
    faculty: [],
    classrooms: [],
    activeView: "list", // "list" | "create" | "editor"
    activeFacRow: null,
};

function exEsc(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function exAlert(message, type = "success") {
    if (typeof showAlert === "function") {
        showAlert(message, type);
        return;
    }
    const container = document.getElementById("alertContainer");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `alert alert-${type} alert-dismissible fade show`;
    el.innerHTML = `<span>${exEsc(message)}</span><button type="button" class="btn-close" data-bs-dismiss="alert"></button>`;
    container.innerHTML = "";
    container.appendChild(el);
    setTimeout(() => el.remove(), 6000);
}

async function exFetch(url, options = {}) {
    const headers = options.headers || {};
    if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
    }
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
}

function exModal(id) {
    return bootstrap.Modal.getOrCreateInstance(document.getElementById(id));
}

function exFormat12h(hhmm) {
    if (!hhmm || !String(hhmm).includes(":")) return hhmm || "";
    const [hStr, mStr] = String(hhmm).split(":");
    const h = parseInt(hStr, 10);
    if (Number.isNaN(h)) return hhmm;
    const suffix = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:${mStr} ${suffix}`;
}

function exSwitchView(view) {
    exState.activeView = view;
    document.getElementById("exListView").hidden = view !== "list";
    document.getElementById("exCreateView").hidden = view !== "create";
    document.getElementById("exEditorView").hidden = view !== "editor";
}

// ================= DATA LOADERS =================

async function exLoadMeta() {
    const [fac, rooms] = await Promise.all([
        exFetch("/api/admin/faculty"),
        exFetch("/api/admin/classrooms"),
    ]);
    exState.faculty = fac;
    exState.classrooms = rooms;

    const dl = document.getElementById("classroomDatalist");
    if (dl) {
        dl.innerHTML = rooms.map((r) => `<option value="${exEsc(r.room_number)}">${exEsc(r.room_type)}</option>`).join("");
    }
}

async function exLoadBatches() {
    exState.batches = await exFetch("/api/admin/exam-schedules");
    renderExamBatchList();
}

async function exLoadBatchDetail(batchId) {
    if (!batchId) return;
    exState.currentBatch = await exFetch(`/api/admin/exam-schedules/${batchId}`);
    updateExamEditorHeader();
    renderExamScheduleSheet();
}

// ================= VIEW 1: EXAMINATION SCHEDULES LIST =================

function renderExamBatchList() {
    const tbody = document.getElementById("exListTableBody");
    if (!tbody) return;

    if (!exState.batches.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center py-5 text-muted">
                    <i class="bi bi-calendar2-check fs-2 d-block mb-2 opacity-50"></i>
                    <div class="fw-semibold text-dark mb-1">No examination schedules created yet</div>
                    <p class="small mb-0">Click <strong>Create New Exam Schedule</strong> to schedule exams with dates, timings, rooms, and assigned faculty.</p>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = exState.batches
        .map((b) => {
            const isPub = b.status === "Published";
            const statusHtml = isPub
                ? `<span class="badge bg-success-subtle text-success"><i class="bi bi-check-circle-fill me-1"></i>Published</span>`
                : `<span class="badge bg-primary-subtle text-primary">Not Published</span>`;

            return `
                <tr>
                    <td>
                        <div class="fw-semibold text-dark">${exEsc(b.title)}</div>
                        <small class="text-muted">${b.paper_count || 0} exam(s) &bull; ${exEsc(b.academic_year)}</small>
                    </td>
                    <td>
                        <span class="fw-semibold">${exEsc(b.year_label || `Year ${b.year}`)}</span>
                        <span class="text-muted small"> &bull; ${exEsc(b.branch)} (Sem ${b.semester})</span>
                    </td>
                    <td class="small fw-semibold">${exEsc(b.date_range || b.start_date)}</td>
                    <td>${statusHtml}</td>
                    <td class="small text-muted">${exEsc(b.updated_at || "-")}</td>
                    <td class="text-end text-nowrap">
                        <button type="button" class="btn btn-sm btn-primary me-1" onclick="exOpenEditor(${b.id})">
                            <i class="bi bi-pencil-square me-1"></i>Open / Edit
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-danger" onclick="exDeleteBatch(${b.id})" title="Delete Schedule">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>
            `;
        })
        .join("");
}

window.exOpenEditor = async function (batchId) {
    try {
        await exLoadBatchDetail(batchId);
        exSwitchView("editor");
    } catch (err) {
        exAlert(err.message, "danger");
    }
};

window.exDeleteBatch = async function (batchId) {
    const b = exState.batches.find((x) => x.id === batchId) || exState.currentBatch;
    const label = b ? b.title : `#${batchId}`;
    if (!confirm(`Delete examination schedule "${label}" permanently?`)) return;
    try {
        const res = await exFetch(`/api/admin/exam-schedules/${batchId}`, { method: "DELETE" });
        exAlert(res.message);
        if (exState.currentBatch && exState.currentBatch.id === batchId) {
            exState.currentBatch = null;
        }
        await exLoadBatches();
        exSwitchView("list");
    } catch (err) {
        exAlert(err.message, "danger");
    }
};

// ================= MULTI-FACULTY CHECKLIST HELPERS =================

function renderFacultyChecklist(containerId, selectedIds = [], searchTerm = "", onChangeCb = null) {
    const host = document.getElementById(containerId);
    if (!host) return;
    const selectedSet = new Set((selectedIds || []).map(Number));
    const q = (searchTerm || "").trim().toLowerCase();

    if (!exState.faculty.length) {
        host.innerHTML = `<div class="text-muted small p-2">No faculty profiles available. Add faculty in Admin &rarr; Faculty first.</div>`;
        return;
    }

    host.innerHTML = exState.faculty
        .map((f) => {
            const hay = `${f.name} ${f.department || ""} ${f.designation || ""} ${f.id}`.toLowerCase();
            const hiddenAttr = q && !hay.includes(q) ? "hidden" : "";
            const checked = selectedSet.has(Number(f.id)) ? "checked" : "";
            return `
                <label class="d-flex align-items-center justify-content-between gap-2 px-2 py-1 rounded ex-fac-item"
                       data-search="${exEsc(hay)}" ${hiddenAttr} style="cursor: pointer;">
                    <span class="d-flex align-items-center gap-2 small">
                        <input type="checkbox" class="form-check-input m-0 ex-fac-cb" value="${f.id}" ${checked}>
                        <strong class="text-dark">${exEsc(f.name)}</strong>
                        ${f.department ? `<span class="badge bg-light text-secondary border">${exEsc(f.department)}</span>` : ""}
                    </span>
                    <small class="text-muted">${exEsc(f.designation || "")}</small>
                </label>
            `;
        })
        .join("");

    if (onChangeCb) {
        host.querySelectorAll(".ex-fac-cb").forEach((cb) => cb.addEventListener("change", onChangeCb));
    }
}

function getCheckedFacultyIds(containerId) {
    return Array.from(document.querySelectorAll(`#${containerId} .ex-fac-cb:checked`)).map((cb) => Number(cb.value));
}

function formatRowFacButtonLabel(facIds) {
    const ids = (facIds || []).map(Number).filter(Boolean);
    if (!ids.length) return `<i class="bi bi-people me-1"></i>Select Faculty`;
    const names = ids
        .map((id) => exState.faculty.find((f) => Number(f.id) === id)?.name)
        .filter(Boolean);
    if (names.length <= 2) {
        return `<i class="bi bi-people-fill me-1 text-primary"></i>${exEsc(names.join(", "))}`;
    }
    return `<i class="bi bi-people-fill me-1 text-primary"></i>${exEsc(names[0])} +${names.length - 1}`;
}

// ================= VIEW 2: SIMPLE CREATE EXAMINATION SCHEDULE =================

function buildCreateExamRow(defaults = {}) {
    const today = defaults.exam_date || new Date().toISOString().split("T")[0];
    const start = defaults.start_time || "10:00";
    const end = defaults.end_time || "11:00";
    const facIds = defaults.faculty_ids || [];

    return `
        <tr class="ex-create-row" data-faculty-ids="${exEsc(JSON.stringify(facIds))}">
            <td><input type="date" class="form-control form-control-sm ex-r-date" value="${exEsc(today)}" required></td>
            <td><input type="time" class="form-control form-control-sm ex-r-start" value="${exEsc(start)}" required></td>
            <td><input type="time" class="form-control form-control-sm ex-r-end" value="${exEsc(end)}" required></td>
            <td><input type="text" class="form-control form-control-sm ex-r-subject" value="${exEsc(defaults.subject || "")}" placeholder="e.g. Software Engineering" style="min-width: 170px;" required></td>
            <td><input type="text" class="form-control form-control-sm ex-r-room" list="classroomDatalist" value="${exEsc(defaults.room_no || "")}" placeholder="e.g. LH 124" style="min-width: 110px;"></td>
            <td>
                <button type="button" class="btn btn-sm btn-outline-secondary ex-r-fac-btn text-nowrap" onclick="exOpenRowFacPicker(this)">
                    ${formatRowFacButtonLabel(facIds)}
                </button>
            </td>
            <td class="text-end">
                <button type="button" class="btn btn-sm btn-outline-danger" onclick="this.closest('tr').remove(); checkCreateFormConflicts();"><i class="bi bi-x"></i></button>
            </td>
        </tr>
    `;
}

function initCreateExamForm() {
    document.getElementById("exCreateForm").reset();
    document.getElementById("exCfgYear").value = "3";
    document.getElementById("exCfgBranch").value = "CSE";
    document.getElementById("exCfgSemester").value = "5";
    document.getElementById("exCfgAcademicYear").value = "2026-2027";
    document.getElementById("exCfgTitle").value = "";
    const banner = document.getElementById("exCreateConflictBanner");
    if (banner) {
        banner.hidden = true;
        banner.innerHTML = "";
    }
    const today = new Date().toISOString().split("T")[0];
    document.getElementById("exCreateRowsBody").innerHTML = buildCreateExamRow({
        exam_date: today,
        start_time: "10:00",
        end_time: "11:00",
    });
}

window.exOpenRowFacPicker = function (btnEl) {
    const tr = btnEl.closest("tr");
    exState.activeFacRow = tr;
    let currentIds = [];
    try {
        currentIds = JSON.parse(tr.dataset.facultyIds || "[]");
    } catch {
        currentIds = [];
    }
    const searchEl = document.getElementById("exRowFacSearch");
    if (searchEl) searchEl.value = "";
    renderFacultyChecklist("exRowFacChecklist", currentIds, "");
    exModal("exRowFacModal").show();
};

function collectCreateRows() {
    return Array.from(document.querySelectorAll("#exCreateRowsBody .ex-create-row")).map((tr) => {
        let facIds = [];
        try {
            facIds = JSON.parse(tr.dataset.facultyIds || "[]");
        } catch {
            facIds = [];
        }
        return {
            exam_date: tr.querySelector(".ex-r-date").value,
            start_time: tr.querySelector(".ex-r-start").value,
            end_time: tr.querySelector(".ex-r-end").value,
            subject: tr.querySelector(".ex-r-subject").value.trim(),
            room_no: tr.querySelector(".ex-r-room").value.trim(),
            faculty_ids: facIds,
        };
    });
}

async function checkCreateFormConflicts() {
    const banner = document.getElementById("exCreateConflictBanner");
    if (!banner) return;
    const rows = collectCreateRows();
    const year = Number(document.getElementById("exCfgYear").value) || 3;
    const branch = document.getElementById("exCfgBranch").value.trim().toUpperCase();
    const title = document.getElementById("exCfgTitle").value.trim() || "New Schedule";

    const errors = [];
    const peers = [];
    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!r.exam_date || !r.start_time || !r.end_time) continue;
        try {
            const res = await exFetch("/api/admin/exam-schedules/check-conflicts", {
                method: "POST",
                body: JSON.stringify({
                    exam_date: r.exam_date,
                    start_time: r.start_time,
                    end_time: r.end_time,
                    room_no: r.room_no,
                    faculty_ids: r.faculty_ids,
                    year,
                    branch,
                    peers,
                }),
            });
            if (!res.ok && res.error) {
                errors.push(`Row ${i + 1}${r.subject ? ` (${r.subject})` : ""}: ${res.error}`);
            }
        } catch {
            // Non-blocking
        }
        peers.push({
            ...r,
            year,
            department: branch,
            exam_name: title,
            subject: r.subject || `Row ${i + 1}`,
        });
    }

    if (errors.length) {
        banner.hidden = false;
        banner.innerHTML =
            `<div class="fw-bold mb-1"><i class="bi bi-flag-fill text-danger me-1"></i>Scheduling Conflict Detected</div>` +
            errors.map((e) => `<div class="small">${exEsc(e)}</div>`).join("");
    } else {
        banner.hidden = true;
        banner.innerHTML = "";
    }
}

// ================= VIEW 3: EDITOR & OFFICIAL SHEET =================

function updateExamEditorHeader() {
    const b = exState.currentBatch;
    if (!b) return;
    document.getElementById("exEditorTitle").textContent = b.title;
    const badge = document.getElementById("exStatusBadge");
    const pubBtn = document.getElementById("exPublishBtn");
    const isPub = b.status === "Published";
    badge.className = isPub ? "badge bg-success-subtle text-success" : "badge bg-primary-subtle text-primary";
    badge.textContent = isPub ? "Published (Editable)" : "Not Published";
    pubBtn.hidden = isPub;
}

function renderExamScheduleSheet() {
    const host = document.getElementById("exScheduleSheetHost");
    if (!host) return;
    const b = exState.currentBatch;
    if (!b) return;

    const papers = b.papers || [];
    const rowsHtml = !papers.length
        ? `<tr><td colspan="6" class="text-center text-muted py-4">No examinations added yet. Click <strong>Add Exam</strong> above.</td></tr>`
        : papers
              .map((p) => {
                  const facBadges = (p.faculty_names || []).length
                      ? p.faculty_names
                            .map((fn) => `<span class="badge bg-primary-subtle text-primary me-1 mb-1">${exEsc(fn)}</span>`)
                            .join("")
                      : `<span class="text-muted small fst-italic">Unassigned</span>`;
                  const subjTitle = p.subject_code ? `${p.subject_code} — ${p.subject}` : p.subject;
                  const secLine = p.section ? `<div class="small text-muted">${exEsc(p.section)}</div>` : "";
                  return `
                    <tr>
                        <td>
                            <div class="fw-bold text-dark">${exEsc(p.exam_date)}</div>
                            <small class="text-muted">${exEsc(p.day_of_week)}</small>
                        </td>
                        <td class="text-nowrap fw-semibold">${exEsc(p.time_display || `${exFormat12h(p.start_time)} – ${exFormat12h(p.end_time)}`)}</td>
                        <td>
                            <div class="fw-semibold text-dark">${exEsc(subjTitle)}</div>
                            ${secLine}
                        </td>
                        <td class="fw-semibold">${exEsc(p.room_no || "TBA")}</td>
                        <td>${facBadges}</td>
                        <td class="text-end text-nowrap no-print">
                            <button type="button" class="btn btn-sm btn-outline-primary me-1" onclick="exOpenEditPaper(${p.id})">
                                <i class="bi bi-pencil me-1"></i>Edit
                            </button>
                            <button type="button" class="btn btn-sm btn-outline-danger" onclick="exDeletePaper(${p.id})" title="Remove">
                                <i class="bi bi-trash"></i>
                            </button>
                        </td>
                    </tr>
                `;
              })
              .join("");

    host.innerHTML = `
        <div class="routine-sheet-header">
            <h2 class="routine-sheet-title">CAMPUS OS &mdash; EXAMINATION SCHEDULE</h2>
            <p class="routine-sheet-meta">
                <strong>${exEsc(b.title)}</strong> &bull;
                <strong>${exEsc(b.year_label || `Year ${b.year}`)}</strong> &bull;
                Department: <strong>${exEsc(b.branch)}</strong> &bull;
                Semester ${b.semester} &bull;
                Session: <strong>${exEsc(b.academic_year)}</strong>
            </p>
        </div>
        <div class="table-responsive">
            <table class="table table-bordered table-hover align-middle mb-0">
                <thead class="table-light">
                    <tr>
                        <th>Date &amp; Day</th>
                        <th>Time</th>
                        <th>Subject</th>
                        <th>Room / Hall</th>
                        <th>Assigned Faculty</th>
                        <th class="text-end no-print">Actions</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>
        </div>
    `;
}

// ================= SINGLE EXAM ADD / EDIT MODAL =================

async function populatePaperSections(selectedSection = "") {
    const secSel = document.getElementById("exPaperSection");
    if (!secSel) return;
    const b = exState.currentBatch;
    let secs = ["SEC-A", "SEC-B", "SEC-C"];
    try {
        const params = new URLSearchParams();
        if (b?.academic_year) params.set("academic_year", b.academic_year);
        if (b?.branch) params.set("department", b.branch);
        if (b?.year) params.set("year", b.year);
        if (b?.semester) params.set("semester", b.semester);
        const res = await exFetch(`/api/admin/available-sections?${params.toString()}`);
        if (Array.isArray(res.sections) && res.sections.length) secs = res.sections;
    } catch {
        // Fallback defaults
    }
    if (selectedSection && !secs.includes(selectedSection)) secs = [selectedSection, ...secs];
    secSel.innerHTML =
        `<option value="">All Sections</option>` +
        secs.map((s) => `<option value="${exEsc(s)}">${exEsc(s)}</option>`).join("");
    secSel.value = selectedSection || "";
}

function updatePaperFacCountBadge() {
    const count = getCheckedFacultyIds("exPaperFacChecklist").length;
    const badge = document.getElementById("exPaperFacCount");
    if (badge) badge.textContent = `${count} selected`;
}

async function exOpenAddPaperModal() {
    const b = exState.currentBatch;
    if (!b) return;
    document.getElementById("exPaperForm").reset();
    document.getElementById("exPaperEditId").value = "";
    document.getElementById("exPaperModalTitle").textContent = "Add Examination";
    document.getElementById("exPaperModalSubtitle").textContent = `${b.title} • ${b.year_label || `Year ${b.year}`} (${b.branch})`;
    document.getElementById("exPaperDeleteBtn").hidden = true;
    document.getElementById("exPaperDate").value = b.start_date || new Date().toISOString().split("T")[0];
    document.getElementById("exPaperStart").value = "10:00";
    document.getElementById("exPaperEnd").value = "11:00";
    document.getElementById("exPaperFacSearch").value = "";
    document.getElementById("exConflictFlag").hidden = true;

    await populatePaperSections("");
    renderFacultyChecklist("exPaperFacChecklist", [], "", () => {
        updatePaperFacCountBadge();
        runLiveExamConflictCheck();
    });
    updatePaperFacCountBadge();
    exModal("exPaperModal").show();
}

window.exOpenEditPaper = async function (paperId) {
    const b = exState.currentBatch;
    if (!b) return;
    const p = (b.papers || []).find((x) => x.id === paperId);
    if (!p) return;

    document.getElementById("exPaperForm").reset();
    document.getElementById("exPaperEditId").value = p.id;
    document.getElementById("exPaperModalTitle").textContent = `Edit Examination — ${p.subject}`;
    document.getElementById("exPaperModalSubtitle").textContent = `${b.title} • ${b.year_label || `Year ${b.year}`} (${b.branch})`;
    document.getElementById("exPaperDeleteBtn").hidden = false;
    document.getElementById("exPaperSubject").value = p.subject || "";
    document.getElementById("exPaperCode").value = p.subject_code || "";
    document.getElementById("exPaperDate").value = p.exam_date || "";
    document.getElementById("exPaperStart").value = p.start_time || "";
    document.getElementById("exPaperEnd").value = p.end_time || "";
    document.getElementById("exPaperRoom").value = p.room_no || "";
    document.getElementById("exPaperFacSearch").value = "";
    document.getElementById("exConflictFlag").hidden = true;

    await populatePaperSections(p.section || "");
    renderFacultyChecklist("exPaperFacChecklist", p.faculty_ids || [], "", () => {
        updatePaperFacCountBadge();
        runLiveExamConflictCheck();
    });
    updatePaperFacCountBadge();
    exModal("exPaperModal").show();
};

window.exDeletePaper = async function (paperId) {
    if (!confirm("Remove this examination from the schedule?")) return;
    try {
        const res = await exFetch(`/api/admin/exam-schedules/papers/${paperId}`, { method: "DELETE" });
        exAlert(res.message);
        await Promise.all([exLoadBatches(), exLoadBatchDetail(exState.currentBatch.id)]);
    } catch (err) {
        exAlert(err.message, "danger");
    }
};

async function runLiveExamConflictCheck() {
    const b = exState.currentBatch;
    const flagEl = document.getElementById("exConflictFlag");
    if (!b || !flagEl) return;

    const payload = {
        paper_id: document.getElementById("exPaperEditId").value || null,
        exam_date: document.getElementById("exPaperDate").value,
        start_time: document.getElementById("exPaperStart").value,
        end_time: document.getElementById("exPaperEnd").value,
        room_no: document.getElementById("exPaperRoom").value.trim(),
        section: document.getElementById("exPaperSection").value,
        faculty_ids: getCheckedFacultyIds("exPaperFacChecklist"),
    };
    if (!payload.exam_date || !payload.start_time || !payload.end_time) {
        flagEl.hidden = true;
        return;
    }

    try {
        const res = await exFetch(`/api/admin/exam-schedules/${b.id}/check-conflicts`, {
            method: "POST",
            body: JSON.stringify(payload),
        });
        if (!res.ok && res.error) {
            flagEl.hidden = false;
            flagEl.innerHTML = `<i class="bi bi-flag-fill text-danger me-1"></i><strong>CONFLICT DETECTED:</strong> ${exEsc(res.error)}`;
        } else {
            flagEl.hidden = true;
            flagEl.innerHTML = "";
        }
    } catch {
        flagEl.hidden = true;
    }
}

// ================= BOOTSTRAP & EVENT BINDINGS =================

document.addEventListener("DOMContentLoaded", async () => {
    if (!document.getElementById("examScheduleApp")) return;

    // View Navigation
    document.getElementById("exCreateNewBtn")?.addEventListener("click", () => {
        exState.currentBatch = null;
        initCreateExamForm();
        exSwitchView("create");
    });

    document.getElementById("exCreateBackBtn")?.addEventListener("click", async () => {
        await exLoadBatches();
        exSwitchView("list");
    });

    document.getElementById("exCreateCancelBtn")?.addEventListener("click", async () => {
        await exLoadBatches();
        exSwitchView("list");
    });

    document.getElementById("exEditorBackBtn")?.addEventListener("click", async () => {
        await exLoadBatches();
        exSwitchView("list");
    });

    // Auto-suggest matching semester when selecting First/Second/Third/Fourth Year
    document.getElementById("exCfgYear")?.addEventListener("change", (e) => {
        const yr = Number(e.target.value) || 1;
        const semEl = document.getElementById("exCfgSemester");
        if (semEl) semEl.value = String(yr * 2 - 1);
        checkCreateFormConflicts();
    });
    document.getElementById("exCfgBranch")?.addEventListener("change", checkCreateFormConflicts);

    // Add Exam Row (defaults to same date as previous row with next non-overlapping hour!)
    document.getElementById("exAddRowBtn")?.addEventListener("click", () => {
        const rows = document.querySelectorAll("#exCreateRowsBody .ex-create-row");
        const lastRow = rows[rows.length - 1];
        let nextDate = new Date().toISOString().split("T")[0];
        let nextStart = "10:00";
        let nextEnd = "11:00";
        if (lastRow) {
            nextDate = lastRow.querySelector(".ex-r-date").value || nextDate;
            const prevEnd = lastRow.querySelector(".ex-r-end").value || "11:00";
            const [hStr, mStr] = prevEnd.split(":");
            const h = parseInt(hStr, 10);
            if (!Number.isNaN(h) && h < 22) {
                nextStart = `${String(h).padStart(2, "0")}:${mStr || "00"}`;
                nextEnd = `${String(Math.min(23, h + 1)).padStart(2, "0")}:${mStr || "00"}`;
            }
        }
        document.getElementById("exCreateRowsBody").insertAdjacentHTML(
            "beforeend",
            buildCreateExamRow({ exam_date: nextDate, start_time: nextStart, end_time: nextEnd })
        );
    });

    // Live conflict check when editing any create row's date, time, or room
    document.getElementById("exCreateRowsBody")?.addEventListener("change", (e) => {
        if (e.target.matches(".ex-r-date, .ex-r-start, .ex-r-end, .ex-r-room")) {
            checkCreateFormConflicts();
        }
    });

    // Row Multi-Faculty Picker
    document.getElementById("exRowFacSearch")?.addEventListener("input", (e) => {
        const q = e.target.value.trim().toLowerCase();
        document.querySelectorAll("#exRowFacChecklist .ex-fac-item").forEach((el) => {
            el.hidden = Boolean(q && !el.dataset.search.includes(q));
        });
    });

    document.getElementById("exRowFacApplyBtn")?.addEventListener("click", () => {
        const tr = exState.activeFacRow;
        if (!tr) return;
        const selected = getCheckedFacultyIds("exRowFacChecklist");
        tr.dataset.facultyIds = JSON.stringify(selected);
        const btn = tr.querySelector(".ex-r-fac-btn");
        if (btn) btn.innerHTML = formatRowFacButtonLabel(selected);
        exModal("exRowFacModal").hide();
        checkCreateFormConflicts();
    });

    // Save New Examination Schedule
    document.getElementById("exCreateForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const papers = collectCreateRows();
        if (!papers.length) {
            exAlert("Please add at least one examination.", "warning");
            return;
        }
        const payload = {
            year: Number(document.getElementById("exCfgYear").value) || 3,
            branch: document.getElementById("exCfgBranch").value.trim().toUpperCase(),
            semester: Number(document.getElementById("exCfgSemester").value) || 5,
            academic_year: document.getElementById("exCfgAcademicYear").value.trim() || "2026-2027",
            title: document.getElementById("exCfgTitle").value.trim(),
            papers,
        };

        const btn = document.getElementById("exSaveScheduleBtn");
        const origHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Saving...`;
        }
        try {
            const res = await exFetch("/api/admin/exam-schedules", {
                method: "POST",
                body: JSON.stringify(payload),
            });
            exAlert(res.message, "success");
            await exLoadBatches();
            await exLoadBatchDetail(res.id);
            exSwitchView("editor");
        } catch (err) {
            exAlert(err.message, "danger");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
        }
    });

    // Editor Top Controls
    document.getElementById("exAddPaperBtn")?.addEventListener("click", exOpenAddPaperModal);

    document.getElementById("exPublishBtn")?.addEventListener("click", async () => {
        if (!exState.currentBatch) return;
        try {
            const res = await exFetch(`/api/admin/exam-schedules/${exState.currentBatch.id}/publish`, {
                method: "POST",
                body: JSON.stringify({}),
            });
            exAlert(res.message, "success");
            await Promise.all([exLoadBatches(), exLoadBatchDetail(exState.currentBatch.id)]);
        } catch (err) {
            exAlert(err.message, "danger");
        }
    });

    document.getElementById("exPrintBtn")?.addEventListener("click", () => window.print());

    document.getElementById("exDeleteBatchBtn")?.addEventListener("click", () => {
        if (exState.currentBatch) exDeleteBatch(exState.currentBatch.id);
    });

    // Single Exam Edit/Add Modal Controls
    document.getElementById("exPaperFacSearch")?.addEventListener("input", (e) => {
        const q = e.target.value.trim().toLowerCase();
        document.querySelectorAll("#exPaperFacChecklist .ex-fac-item").forEach((el) => {
            el.hidden = Boolean(q && !el.dataset.search.includes(q));
        });
    });

    ["exPaperDate", "exPaperStart", "exPaperEnd", "exPaperRoom", "exPaperSection"].forEach((id) => {
        document.getElementById(id)?.addEventListener("change", runLiveExamConflictCheck);
    });

    document.getElementById("exPaperDeleteBtn")?.addEventListener("click", async () => {
        const paperId = document.getElementById("exPaperEditId").value;
        if (!paperId || !confirm("Remove this examination from the schedule?")) return;
        try {
            const res = await exFetch(`/api/admin/exam-schedules/papers/${paperId}`, { method: "DELETE" });
            exModal("exPaperModal").hide();
            exAlert(res.message);
            await Promise.all([exLoadBatches(), exLoadBatchDetail(exState.currentBatch.id)]);
        } catch (err) {
            exAlert(err.message, "danger");
        }
    });

    document.getElementById("exPaperForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const paperId = document.getElementById("exPaperEditId").value;
        const payload = {
            subject: document.getElementById("exPaperSubject").value.trim(),
            subject_code: document.getElementById("exPaperCode").value.trim(),
            section: document.getElementById("exPaperSection").value,
            exam_date: document.getElementById("exPaperDate").value,
            start_time: document.getElementById("exPaperStart").value,
            end_time: document.getElementById("exPaperEnd").value,
            room_no: document.getElementById("exPaperRoom").value.trim(),
            faculty_ids: getCheckedFacultyIds("exPaperFacChecklist"),
        };

        try {
            const res = await exFetch(
                paperId
                    ? `/api/admin/exam-schedules/papers/${paperId}`
                    : `/api/admin/exam-schedules/${exState.currentBatch.id}/papers`,
                { method: paperId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            exModal("exPaperModal").hide();
            exAlert(res.message, "success");
            await Promise.all([exLoadBatches(), exLoadBatchDetail(exState.currentBatch.id)]);
        } catch (err) {
            exAlert(err.message, "danger");
        }
    });

    // Initial Load
    try {
        await exLoadMeta();
        await exLoadBatches();
        exSwitchView("list");
    } catch (err) {
        exAlert(err.message, "danger");
    }
});
