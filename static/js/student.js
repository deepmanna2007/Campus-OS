// Campus OS — Student SaaS Dashboard & Class Workspace Controller

const state = {
    page: "",
    classId: null,
    profile: {},
    classes: [],
    attendance: { stats: {}, class_summary: [], records: [] },
    assignments: [],
    notes: [],
    examMarks: [],
    notices: [],
    routines: { class_routines: [], exam_routines: [] },
};

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

async function apiFetch(url, options = {}) {
    const isFormData = options.body instanceof FormData;
    const config = {
        ...options,
        headers: isFormData
            ? { ...(options.headers || {}) }
            : { "Content-Type": "application/json", ...(options.headers || {}) },
    };
    const response = await fetch(url, config);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status})`);
    }
    return data;
}

function showAlert(message, type = "success") {
    const host = document.getElementById("alertHost");
    if (!host) return;
    host.innerHTML = `
        <div class="alert alert-${type} alert-dismissible fade show saas-alert py-2 px-3 mb-0" role="alert">
            ${escapeHtml(message)}
            <button type="button" class="btn-close py-2" data-bs-dismiss="alert"></button>
        </div>
    `;
    setTimeout(() => {
        const el = host.querySelector(".alert");
        if (el && typeof bootstrap !== "undefined") {
            bootstrap.Alert.getOrCreateInstance(el).close();
        }
    }, 4500);
}

function getModal(id) {
    return bootstrap.Modal.getOrCreateInstance(document.getElementById(id));
}

function switchWorkspaceTab(tabName) {
    const target = document.getElementById(`tab-${tabName}`);
    if (!target) return;
    document.querySelectorAll(".workspace-pane").forEach((pane) => {
        pane.hidden = pane.id !== `tab-${tabName}`;
    });
    document.querySelectorAll(".workspace-tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
}

// ================= LOADERS =================

async function loadOverview() {
    const data = await apiFetch("/api/student/overview");
    state.profile = data.profile || {};
    state.classes = data.classes || [];

    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };
    setText("statClasses", data.counts.classes);
    setText("statAttendance", `${data.counts.attendance_rate}%`);
    setText("statAssignments", `${data.counts.submitted_assignments} / ${data.counts.assignments}`);
    setText("statNotices", data.counts.notices);
    setText("noticeCountBadge", data.counts.notices);
    setText("statNotesCount", data.counts.notes || 0);
    setText("statMarksCount", data.counts.exam_marks || 0);

    renderProfile();
    renderStudentClassesGrid();
    renderOverviewNotices(data.recent_notices || []);
}

async function loadAttendance() {
    const dateVal = document.getElementById("attFilterDate")?.value || "";
    const params = new URLSearchParams();
    if (state.classId) params.set("class_id", state.classId);
    if (dateVal) params.set("date", dateVal);
    const qs = params.toString() ? `?${params.toString()}` : "";

    state.attendance = await apiFetch(`/api/student/attendance${qs}`);
    renderAttendance();
}

async function loadAssignments() {
    const all = await apiFetch("/api/student/assignments");
    state.assignments = state.classId ? all.filter((a) => Number(a.class_id) === state.classId) : all;
    renderAssignments();
}

async function loadNotes() {
    const all = await apiFetch("/api/student/notes");
    state.notes = state.classId ? all.filter((n) => Number(n.class_id) === state.classId) : all;
    renderNotes();
}

async function loadExamMarks() {
    const all = await apiFetch("/api/student/exam-marks");
    state.examMarks = state.classId ? all.filter((m) => Number(m.class_id) === state.classId) : all;
    renderExamMarks();
}

async function loadNotices() {
    if (state.classId) {
        state.notices = await apiFetch(`/api/student/classes/${state.classId}/notices`);
    } else {
        state.notices = await apiFetch("/api/student/admin-notices");
    }
    renderNotices();
}

async function loadRoutines() {
    const data = await apiFetch("/api/student/routines");
    if (state.classId) {
        state.routines = {
            class_routines: (data.class_routines || []).filter((r) => Number(r.class_id) === state.classId),
            exam_routines: [],
        };
    } else {
        state.routines = {
            class_routines: data.class_routines || [],
            exam_routines: data.exam_routines || [],
        };
    }
    renderRoutines();
}

// ================= RENDERERS =================

function renderProfile() {
    const box = document.getElementById("studentProfileBox");
    if (!box) return;
    const p = state.profile;
    if (!p.id) {
        box.innerHTML = `<p class="text-muted small mb-0">Profile unavailable.</p>`;
        return;
    }
    box.innerHTML = `
        <div class="profile-grid">
            <div class="profile-item"><small>Student ID</small><strong>${p.id}</strong></div>
            <div class="profile-item"><small>Full Name</small><strong>${escapeHtml(p.name)}</strong></div>
            <div class="profile-item"><small>Department</small><strong>${escapeHtml(p.department || "-")}</strong></div>
            <div class="profile-item"><small>Year / Semester</small><strong>${p.year ? `Year ${p.year}` : "-"} / ${p.semester ? `Sem ${p.semester}` : "-"}</strong></div>
            <div class="profile-item"><small>Email</small><strong>${escapeHtml(p.email)}</strong></div>
            <div class="profile-item"><small>Phone</small><strong>${escapeHtml(p.phoneno || "-")}</strong></div>
        </div>
    `;
}

function renderStudentClassesGrid() {
    const grid = document.getElementById("studentClassesGrid");
    if (!grid) return;

    if (!state.classes.length) {
        grid.innerHTML = `
            <div class="col-12">
                <div class="saas-card saas-empty-state">
                    <i class="bi bi-journal-x"></i>
                    <div class="fw-semibold text-dark mb-1">No classes assigned yet</div>
                    <p class="small mb-0">Once Administration enrolls you into courses, your class workspaces will appear here.</p>
                </div>
            </div>
        `;
        return;
    }

    grid.innerHTML = state.classes
        .map(
            (c) => `
            <div class="col-md-6 col-xl-4">
                <a href="/student/classes/${c.id}" class="workspace-card">
                    <div class="d-flex align-items-center justify-content-between gap-2">
                        <span class="workspace-card-code">${escapeHtml(c.class_code)}</span>
                        ${c.semester ? `<span class="small text-muted fw-medium">Sem ${c.semester}</span>` : ""}
                    </div>
                    <h3 class="workspace-card-title">${escapeHtml(c.class_name)}</h3>
                    <div class="student-class-meta">
                        <span><i class="bi bi-person-video3 me-1"></i>${escapeHtml(c.faculty_name)}</span>
                        ${c.department ? `<span><i class="bi bi-diagram-3 me-1"></i>${escapeHtml(c.department)}</span>` : ""}
                        ${c.room_no ? `<span><i class="bi bi-door-open me-1"></i>${escapeHtml(c.room_no)}</span>` : ""}
                    </div>
                    <div class="workspace-card-footer mt-auto">
                        <span>Attendance, Notes &amp; Marks</span>
                        <span class="workspace-card-cta">Open Workspace <i class="bi bi-arrow-right"></i></span>
                    </div>
                </a>
            </div>
        `
        )
        .join("");
}

function renderOverviewNotices(notices) {
    const container = document.getElementById("overviewNoticesList");
    if (!container) return;
    if (!notices.length) {
        container.innerHTML = `<p class="text-muted small mb-0">No notices available yet.</p>`;
        return;
    }
    container.innerHTML = notices
        .map(
            (n) => `
            <div class="border-bottom py-2">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <strong class="small text-dark">${escapeHtml(n.title)}</strong>
                    <span class="badge ${n.source === "Admin" ? "bg-warning-subtle text-dark" : "bg-primary-subtle text-primary"}">
                        ${escapeHtml(n.source)}
                    </span>
                </div>
                <p class="small text-muted mb-1">${escapeHtml(n.content)}</p>
                <small class="text-secondary">${escapeHtml(n.posted_by)} &bull; ${escapeHtml(n.created_at)}</small>
            </div>
        `
        )
        .join("");
}

function renderAttendance() {
    const { stats, records } = state.attendance;
    const setText = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };
    setText("attTotal", stats.total || 0);
    setText("attPresent", stats.present || 0);
    setText("attAbsent", stats.absent || 0);
    setText("attPercent", `${stats.percentage || 0}%`);

    const tbody = document.getElementById("studentAttTableBody");
    if (!tbody) return;
    if (!records.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">No attendance records found for this class yet.</td></tr>`;
        return;
    }

    const badgeClass = (status) => {
        if (status === "Present") return "bg-success-subtle text-success";
        if (status === "Absent") return "bg-danger-subtle text-danger";
        return "bg-warning-subtle text-warning";
    };

    tbody.innerHTML = records
        .map(
            (r) => `
            <tr>
                <td>${escapeHtml(r.date)}</td>
                <td class="fw-semibold">${escapeHtml(r.class_label)}</td>
                <td><span class="badge ${badgeClass(r.status)}">${escapeHtml(r.status)}</span></td>
                <td class="small text-muted">${escapeHtml(r.marked_by)}</td>
            </tr>
        `
        )
        .join("");
}

function renderAssignments() {
    const statusFilter = document.getElementById("asgFilterStatus")?.value || "";
    const tbody = document.getElementById("studentAssignmentsBody");
    if (!tbody) return;

    const rows = state.assignments.filter((a) => {
        if (statusFilter === "submitted" && !a.submitted) return false;
        if (statusFilter === "pending" && a.submitted) return false;
        return true;
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No assignments posted for this class yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (a) => `
            <tr>
                <td>
                    <div class="fw-semibold">${escapeHtml(a.title)}</div>
                    <div class="small text-muted">${escapeHtml(a.description || "-")}</div>
                </td>
                <td>${escapeHtml(a.due_date || "-")}</td>
                <td>
                    ${
                        a.file_url
                            ? `<a href="${escapeHtml(a.file_url)}" target="_blank" class="btn btn-sm btn-outline-secondary">
                                   <i class="bi bi-download me-1"></i>${escapeHtml(a.file_name)}
                               </a>`
                            : `<span class="text-muted small">None</span>`
                    }
                </td>
                <td>
                    ${
                        a.submitted
                            ? `<span class="badge bg-success-subtle text-success">Submitted</span>
                               <div class="small text-muted mt-1">${escapeHtml(a.submission.submitted_at)}</div>
                               ${
                                   a.submission.file_url
                                       ? `<a href="${escapeHtml(a.submission.file_url)}" target="_blank" class="small text-decoration-none">
                                              <i class="bi bi-paperclip"></i> ${escapeHtml(a.submission.file_name)}
                                          </a>`
                                       : ""
                               }`
                            : `<span class="badge bg-warning-subtle text-dark">Pending</span>`
                    }
                </td>
                <td class="text-end">
                    <button class="btn btn-sm ${a.submitted ? "btn-outline-primary" : "btn-primary"}"
                            onclick="openSubmitModal(${a.id})">
                        <i class="bi bi-upload me-1"></i>${a.submitted ? "Resubmit" : "Submit"}
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderNotes() {
    const q = (document.getElementById("noteSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("studentNotesBody");
    if (!tbody) return;

    const rows = state.notes.filter((n) =>
        `${n.title} ${n.description} ${n.faculty_name} ${n.class_label}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No study notes uploaded for this class yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (n) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(n.title)}</td>
                <td class="small text-muted">${escapeHtml(n.description || "-")}</td>
                <td>${escapeHtml(n.faculty_name)}</td>
                <td class="small text-muted">${escapeHtml(n.uploaded_at)}</td>
                <td class="text-end">
                    <a href="${escapeHtml(n.file_url)}" target="_blank" class="btn btn-sm btn-primary">
                        <i class="bi bi-download me-1"></i>Download
                    </a>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderExamMarks() {
    const q = (document.getElementById("markSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("studentMarksBody");
    if (!tbody) return;

    const rows = state.examMarks.filter((m) =>
        `${m.exam_name} ${m.subject} ${m.remarks}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No exam marks or evaluated copies uploaded yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (m) => `
            <tr>
                <td>
                    <div class="fw-semibold">${escapeHtml(m.exam_name)}</div>
                    <small class="text-muted">${escapeHtml(m.subject)}</small>
                </td>
                <td>
                    <strong>${m.marks_obtained} / ${m.max_marks}</strong>
                    <span class="badge bg-success-subtle text-success ms-1">${m.percentage}%</span>
                </td>
                <td class="small text-muted">${escapeHtml(m.remarks || "-")}</td>
                <td class="small text-muted">${escapeHtml(m.updated_at)}</td>
                <td class="text-end">
                    ${
                        m.copy_file_url
                            ? `<a href="${escapeHtml(m.copy_file_url)}" target="_blank" class="btn btn-sm btn-primary">
                                   <i class="bi bi-file-earmark-check me-1"></i>View Copy
                               </a>`
                            : `<span class="text-muted small">Not uploaded</span>`
                    }
                </td>
            </tr>
        `
        )
        .join("");
}

function renderNotices() {
    const container = document.getElementById("studentNoticesContainer");
    if (!container) return;

    const searchQuery = (document.getElementById("adminNoticeSearch")?.value || "").toLowerCase();
    const rows = state.notices.filter((n) => {
        if (!searchQuery) return true;
        return `${n.title} ${n.content} ${n.posted_by} ${n.target_audience}`.toLowerCase().includes(searchQuery);
    });

    if (!rows.length) {
        const emptyText = state.classId
            ? "No notices have been posted by the faculty for this class yet."
            : "No admin notices published yet.";
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">${emptyText}</div>`;
        return;
    }

    container.innerHTML = rows
        .map(
            (n) => `
            <div class="col-md-6">
                <div class="notice-card ${n.source === "Admin" ? "notice-admin" : "notice-faculty"}">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge ${n.source === "Admin" ? "bg-warning-subtle text-dark" : "bg-primary-subtle text-primary"}">
                            ${n.source === "Admin" ? escapeHtml(n.target_audience || "Admin") : escapeHtml(n.class_label || "Class Faculty")}
                        </span>
                    </div>
                    <p class="notice-card-content mb-3">${escapeHtml(n.content)}</p>
                    <div class="pt-2 border-top small text-muted">
                        ${escapeHtml(n.posted_by)} &bull; ${escapeHtml(n.created_at)}
                    </div>
                </div>
            </div>
        `
        )
        .join("");
}

function renderRoutines() {
    const crBody = document.getElementById("studentClassRoutineBody");
    const erBody = document.getElementById("studentExamRoutineBody");
    const isScoped = Boolean(state.classId);

    if (crBody) {
        if (!state.routines.class_routines.length) {
            crBody.innerHTML = `<tr><td colspan="${isScoped ? 5 : 6}" class="text-center text-muted py-4">No class routine scheduled yet.</td></tr>`;
        } else {
            crBody.innerHTML = state.routines.class_routines
                .map(
                    (r) => `
                    <tr>
                        ${isScoped ? "" : `<td class="fw-semibold">${escapeHtml(r.class_label)}</td>`}
                        <td><span class="badge bg-light text-dark border">${escapeHtml(r.day_of_week)}</span></td>
                        <td>${escapeHtml(r.start_time)} &ndash; ${escapeHtml(r.end_time)}</td>
                        <td class="fw-semibold">${escapeHtml(r.subject)}</td>
                        <td>${escapeHtml(r.faculty_name)}</td>
                        <td>${escapeHtml(r.room_no || "-")}</td>
                    </tr>
                `
                )
                .join("");
        }
    }

    if (erBody) {
        const examQuery = (document.getElementById("examRoutineSearch")?.value || "").toLowerCase();
        const examRows = (state.routines.exam_routines || []).filter((r) =>
            `${r.exam_name} ${r.class_label} ${r.subject} ${r.exam_date} ${r.room_no}`.toLowerCase().includes(examQuery)
        );

        if (!examRows.length) {
            erBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No exam routine published by Admin yet.</td></tr>`;
        } else {
            erBody.innerHTML = examRows
                .map(
                    (r) => `
                    <tr>
                        <td class="fw-semibold">${escapeHtml(r.exam_name)}</td>
                        <td>${escapeHtml(r.class_label)}</td>
                        <td>${escapeHtml(r.subject)}</td>
                        <td>${escapeHtml(r.exam_date)}</td>
                        <td>${escapeHtml(r.start_time)} &ndash; ${escapeHtml(r.end_time)}</td>
                        <td>${escapeHtml(r.room_no || "-")}</td>
                    </tr>
                `
                )
                .join("");
        }
    }
}

// ================= ACTIONS =================

window.openSubmitModal = function (assignmentId) {
    const asg = state.assignments.find((a) => a.id === assignmentId);
    if (!asg) return;
    document.getElementById("submitAssignmentForm").reset();
    document.getElementById("submitAssignmentId").value = asg.id;
    document.getElementById("submitModalTitle").textContent = `${asg.submitted ? "Resubmit" : "Submit"}: ${asg.title}`;
    document.getElementById("submitAssignmentNote").value = asg.submission?.note || "";
    document.getElementById("existingSubmissionHint").textContent = asg.submission?.file_name
        ? `Current submitted file: ${asg.submission.file_name} (choose a new file to replace)`
        : "Upload your completed assignment file or add notes below.";
    getModal("submitAssignmentModal").show();
};

// ================= BOOTSTRAP & BINDINGS =================

document.addEventListener("DOMContentLoaded", async () => {
    state.page = document.body.dataset.page || "";
    state.classId = document.body.dataset.classId ? Number(document.body.dataset.classId) : null;

    const today = new Date().toISOString().split("T")[0];
    const giveDateEl = document.getElementById("attGiveDate");
    if (giveDateEl) giveDateEl.value = today;

    // Workspace tabs (in Class Workspace)
    document.querySelectorAll(".workspace-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            switchWorkspaceTab(btn.dataset.tab);
            if (history.replaceState) {
                history.replaceState(null, "", `#${btn.dataset.tab}`);
            }
        });
    });

    const initialHash = window.location.hash.replace("#", "").trim();
    if (initialHash && document.getElementById(`tab-${initialHash}`)) {
        switchWorkspaceTab(initialHash);
    }

    // Give Attendance (Self Check-In)
    document.getElementById("giveAttendanceForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const classId = document.getElementById("attGiveClass").value;
        const dateVal = document.getElementById("attGiveDate").value;
        try {
            const res = await apiFetch("/api/student/attendance", {
                method: "POST",
                body: JSON.stringify({ class_id: classId, date: dateVal }),
            });
            showAlert(res.message);
            await loadAttendance();
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // Filters
    document.getElementById("attFilterDate")?.addEventListener("change", loadAttendance);
    document.getElementById("attClearFilter")?.addEventListener("click", () => {
        const el = document.getElementById("attFilterDate");
        if (el) el.value = "";
        loadAttendance();
    });
    document.getElementById("asgFilterStatus")?.addEventListener("change", renderAssignments);
    document.getElementById("noteSearch")?.addEventListener("input", renderNotes);
    document.getElementById("markSearch")?.addEventListener("input", renderExamMarks);
    document.getElementById("adminNoticeSearch")?.addEventListener("input", renderNotices);
    document.getElementById("examRoutineSearch")?.addEventListener("input", renderRoutines);

    // Submit Assignment
    document.getElementById("submitAssignmentForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const assignmentId = document.getElementById("submitAssignmentId").value;
        const fd = new FormData();
        fd.append("note", document.getElementById("submitAssignmentNote").value);
        const file = document.getElementById("submitAssignmentFile").files[0];
        if (file) fd.append("file", file);

        try {
            const res = await apiFetch(`/api/student/assignments/${assignmentId}/submit`, {
                method: "POST",
                body: fd,
            });
            getModal("submitAssignmentModal").hide();
            showAlert(res.message);
            await loadAssignments();
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // Load data for the active page
    try {
        if (state.page === "student-dashboard") {
            await loadOverview();
        } else if (state.page === "student-class") {
            await Promise.all([
                loadAttendance(),
                loadAssignments(),
                loadNotes(),
                loadExamMarks(),
                loadNotices(),
                loadRoutines(),
            ]);
        } else if (state.page === "student-notices") {
            await loadNotices();
        } else if (state.page === "student-routines") {
            await loadRoutines();
        }
    } catch (err) {
        showAlert(err.message, "danger");
    }
});
