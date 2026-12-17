// Campus OS — Faculty SaaS Dashboard & Class Workspace Controller

const state = {
    page: "",
    classId: null,
    classes: [],
    currentClass: null,
    attendance: { stats: {}, student_summary: [], records: [] },
    assignments: [],
    submissions: [],
    notes: [],
    examMarks: [],
    classNotices: [],
    adminNotices: [],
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
    const data = await apiFetch("/api/faculty/overview");
    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };
    setText("statClasses", data.counts.classes);
    setText("statStudents", data.counts.students);
    setText("statMaterials", (data.counts.assignments || 0) + (data.counts.notes || 0));
    setText("statAdminNotices", data.counts.admin_notices);
    setText("adminNoticeBadge", data.counts.admin_notices);
    setText("statExamMarks", data.counts.exam_marks || 0);
    setText("statSubmissionsBadge", `${data.counts.submissions || 0} total`);

    const container = document.getElementById("overviewAdminNotices");
    if (!container) return;
    if (!data.recent_admin_notices.length) {
        container.innerHTML = `<p class="text-muted small mb-0">No notices from Administration right now.</p>`;
        return;
    }
    container.innerHTML = data.recent_admin_notices
        .map(
            (n) => `
            <div class="border-bottom py-2">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <strong class="small text-dark">${escapeHtml(n.title)}</strong>
                    <span class="badge bg-warning-subtle text-dark">${escapeHtml(n.target_audience)}</span>
                </div>
                <p class="small text-muted mb-1">${escapeHtml(n.content)}</p>
                <small class="text-secondary">${escapeHtml(n.created_at)}</small>
            </div>
        `
        )
        .join("");
}

async function loadClasses() {
    state.classes = await apiFetch("/api/faculty/classes");
    if (state.classId) {
        state.currentClass = state.classes.find((c) => Number(c.id) === state.classId) || null;
        populateMarkStudentsDropdown();
        renderTakeAttendanceStudents();
    } else {
        renderFacultyClassesGrid();
    }
}

async function loadAttendance() {
    const dateVal = document.getElementById("attFilterDate")?.value || "";
    const params = new URLSearchParams();
    if (state.classId) params.set("class_id", state.classId);
    if (dateVal) params.set("date", dateVal);
    const qs = params.toString() ? `?${params.toString()}` : "";

    state.attendance = await apiFetch(`/api/faculty/attendance${qs}`);
    renderAttendance();
}

async function loadAssignments() {
    const all = await apiFetch("/api/faculty/assignments");
    state.assignments = state.classId ? all.filter((a) => Number(a.class_id) === state.classId) : all;
    populateSubmissionAssignmentFilter();
    renderAssignments();
}

async function loadSubmissions() {
    const qs = state.classId ? `?class_id=${encodeURIComponent(state.classId)}` : "";
    state.submissions = await apiFetch(`/api/faculty/submissions${qs}`);
    const tabBadge = document.getElementById("tabSubmissionsCount");
    if (tabBadge) tabBadge.textContent = state.submissions.length;
    if (state.classId) {
        renderClassSubmissions();
    } else {
        renderOverviewSubmissions();
    }
}

async function loadNotes() {
    const all = await apiFetch("/api/faculty/notes");
    state.notes = state.classId ? all.filter((n) => Number(n.class_id) === state.classId) : all;
    renderNotes();
}

async function loadExamMarks() {
    const all = await apiFetch("/api/faculty/exam-marks");
    state.examMarks = state.classId ? all.filter((m) => Number(m.class_id) === state.classId) : all;
    renderExamMarks();
}

async function loadClassNotices() {
    const all = await apiFetch("/api/faculty/notices");
    state.classNotices = state.classId ? all.filter((n) => Number(n.class_id) === state.classId) : all;
    renderClassNotices();
}

async function loadAdminNotices() {
    state.adminNotices = await apiFetch("/api/faculty/admin-notices");
    renderAdminNotices();
}

// ================= DROPDOWNS =================

function populateMarkStudentsDropdown(selectedStudentId = null) {
    const studentSelect = document.getElementById("markStudent");
    if (!studentSelect) return;

    const cls = state.currentClass;
    if (!cls || !cls.students.length) {
        studentSelect.innerHTML = `<option value="">No students enrolled in this class</option>`;
        return;
    }

    studentSelect.innerHTML = cls.students
        .map((s) => `<option value="${s.id}">${escapeHtml(s.name)} (ID: ${s.id})</option>`)
        .join("");
    if (selectedStudentId) {
        studentSelect.value = String(selectedStudentId);
    }
}

// ================= RENDERERS =================

function renderFacultyClassesGrid() {
    const grid = document.getElementById("facultyClassesGrid");
    if (!grid) return;

    if (!state.classes.length) {
        grid.innerHTML = `
            <div class="col-12">
                <div class="saas-card saas-empty-state">
                    <i class="bi bi-journal-x"></i>
                    <div class="fw-semibold text-dark mb-1">No classes assigned yet</div>
                    <p class="small mb-0">Ask Administration to assign courses and enroll students from the Admin Dashboard.</p>
                </div>
            </div>
        `;
        return;
    }

    grid.innerHTML = state.classes
        .map(
            (c) => `
            <div class="col-md-6 col-xl-4">
                <a href="/faculty/classes/${c.id}" class="workspace-card">
                    <div class="d-flex align-items-center justify-content-between gap-2">
                        <span class="workspace-card-code">${escapeHtml(c.class_code)}</span>
                        <span class="badge bg-success-subtle text-success">${c.student_count} student(s)</span>
                    </div>
                    <h3 class="workspace-card-title">${escapeHtml(c.class_name)}</h3>
                    <div class="faculty-class-meta">
                        ${c.department ? `<span><i class="bi bi-diagram-3 me-1"></i>${escapeHtml(c.department)}</span>` : ""}
                        ${c.semester ? `<span><i class="bi bi-layers me-1"></i>Sem ${c.semester}</span>` : ""}
                        ${c.room_no ? `<span><i class="bi bi-door-open me-1"></i>${escapeHtml(c.room_no)}</span>` : ""}
                    </div>
                    <div class="workspace-card-footer mt-auto">
                        <span>Attendance, Marks &amp; Notes</span>
                        <span class="workspace-card-cta">Open Workspace <i class="bi bi-arrow-right"></i></span>
                    </div>
                </a>
            </div>
        `
        )
        .join("");
}

function renderTakeAttendanceStudents() {
    const container = document.getElementById("attTakeStudentsList");
    if (!container) return;

    const dateVal = document.getElementById("attTakeDate")?.value || "";
    const cls = state.currentClass;
    if (!cls || !cls.students.length) {
        container.innerHTML = `<div class="text-muted small p-3 text-center">No students are enrolled in this class yet.</div>`;
        return;
    }

    const existingStatusMap = {};
    state.attendance.records.forEach((r) => {
        if (Number(r.class_id) === state.classId && r.date === dateVal) {
            existingStatusMap[r.student_id] = r.status;
        }
    });

    container.innerHTML = cls.students
        .map((s) => {
            const current = existingStatusMap[s.id] || "Present";
            return `
                <div class="student-att-row" data-student-id="${s.id}">
                    <div>
                        <strong>${escapeHtml(s.name)}</strong>
                        <span class="text-muted small ms-1">(ID: ${s.id})</span>
                    </div>
                    <select class="form-select form-select-sm w-auto att-status-select">
                        <option value="Present" ${current === "Present" ? "selected" : ""}>Present</option>
                        <option value="Absent" ${current === "Absent" ? "selected" : ""}>Absent</option>
                        <option value="Late" ${current === "Late" ? "selected" : ""}>Late</option>
                    </select>
                </div>
            `;
        })
        .join("");
}

function renderAttendance() {
    const { records, student_summary } = state.attendance;
    const tbody = document.getElementById("facultyAttTableBody");

    if (tbody) {
        if (!records.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">No attendance records found for this class.</td></tr>`;
        } else {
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
                        <td class="fw-semibold">${escapeHtml(r.student_name)} <small class="text-muted">(#${r.student_id})</small></td>
                        <td><span class="badge ${badgeClass(r.status)}">${escapeHtml(r.status)}</span></td>
                        <td class="small text-muted">${escapeHtml(r.marked_by)}</td>
                    </tr>
                `
                )
                .join("");
        }
    }

    const sumBody = document.getElementById("facultyAttSummaryBody");
    if (sumBody) {
        if (!student_summary.length) {
            sumBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-3">No attendance summary yet.</td></tr>`;
        } else {
            sumBody.innerHTML = student_summary
                .map(
                    (s) => `
                    <tr>
                        <td>${s.student_id}</td>
                        <td class="fw-semibold">${escapeHtml(s.student_name)}</td>
                        <td class="text-success">${s.present}</td>
                        <td class="text-danger">${s.absent}</td>
                        <td class="text-warning">${s.late}</td>
                        <td>${s.total}</td>
                        <td><strong>${s.percentage}%</strong></td>
                    </tr>
                `
                )
                .join("");
        }
    }

    renderTakeAttendanceStudents();
}

function populateSubmissionAssignmentFilter() {
    const sel = document.getElementById("subFilterAssignment");
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML =
        `<option value="">All Assignments</option>` +
        state.assignments
            .map((a) => `<option value="${a.id}">${escapeHtml(a.title)}</option>`)
            .join("");
    if (current) sel.value = current;
}

function renderAssignments() {
    const tbody = document.getElementById("assignmentsTableBody");
    if (!tbody) return;

    if (!state.assignments.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No assignments posted for this class yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = state.assignments
        .map(
            (a) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(a.title)}</td>
                <td class="small text-muted">${escapeHtml(a.description || "-")}</td>
                <td>${escapeHtml(a.due_date || "-")}</td>
                <td>
                    ${
                        a.file_url
                            ? `<a href="${escapeHtml(a.file_url)}" target="_blank" class="btn btn-sm btn-outline-secondary">
                                   <i class="bi bi-paperclip me-1"></i>${escapeHtml(a.file_name)}
                               </a>`
                            : `<span class="text-muted small">None</span>`
                    }
                </td>
                <td>
                    <button type="button"
                            class="btn btn-sm ${a.submission_count ? "btn-outline-success" : "btn-outline-secondary"}"
                            onclick="openAssignmentSubmissions(${a.id})">
                        <i class="bi bi-people me-1"></i>${a.submission_count || 0} / ${a.enrolled_count || 0} View
                    </button>
                </td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditAssignment(${a.id})">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteAssignment(${a.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderClassSubmissions() {
    const tbody = document.getElementById("classSubmissionsTableBody");
    if (!tbody) return;

    const asgFilter = document.getElementById("subFilterAssignment")?.value || "";
    const q = (document.getElementById("subSearch")?.value || "").toLowerCase();

    const rows = state.submissions.filter((sub) => {
        if (asgFilter && String(sub.assignment_id) !== asgFilter) return false;
        return `${sub.assignment_title} ${sub.student_id} ${sub.student_name} ${sub.note} ${sub.file_name}`
            .toLowerCase()
            .includes(q);
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No student submissions received yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (sub) => `
            <tr>
                <td>
                    <div class="fw-semibold">${escapeHtml(sub.assignment_title)}</div>
                    ${sub.due_date ? `<small class="text-muted">Due: ${escapeHtml(sub.due_date)}</small>` : ""}
                </td>
                <td>
                    <div class="fw-semibold">${escapeHtml(sub.student_name)}</div>
                    <small class="text-muted">ID: #${sub.student_id}</small>
                </td>
                <td class="small text-muted" style="max-width: 260px; white-space: pre-line;">${escapeHtml(sub.note || "-")}</td>
                <td>
                    ${
                        sub.file_url
                            ? `<a href="${escapeHtml(sub.file_url)}" target="_blank" class="btn btn-sm btn-primary">
                                   <i class="bi bi-download me-1"></i>${escapeHtml(sub.file_name)}
                               </a>`
                            : `<span class="text-muted small">Text only</span>`
                    }
                </td>
                <td class="small text-muted text-nowrap">${escapeHtml(sub.submitted_at)}</td>
            </tr>
        `
        )
        .join("");
}

function renderOverviewSubmissions() {
    const container = document.getElementById("overviewSubmissionsList");
    if (!container) return;

    if (!state.submissions.length) {
        container.innerHTML = `<p class="text-muted small mb-0">No student assignment submissions yet.</p>`;
        return;
    }

    container.innerHTML = state.submissions
        .slice(0, 6)
        .map(
            (sub) => `
            <div class="border-bottom py-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div>
                    <div class="d-flex align-items-center gap-2">
                        <strong class="small text-dark">${escapeHtml(sub.student_name)}</strong>
                        <span class="badge bg-primary-subtle text-primary">${escapeHtml(sub.class_label)}</span>
                    </div>
                    <div class="small text-muted">
                        Assignment: <span class="text-dark fw-medium">${escapeHtml(sub.assignment_title)}</span>
                        &bull; ${escapeHtml(sub.submitted_at)}
                    </div>
                </div>
                <div class="d-flex align-items-center gap-1">
                    ${
                        sub.file_url
                            ? `<a href="${escapeHtml(sub.file_url)}" target="_blank" class="btn btn-sm btn-outline-primary">
                                   <i class="bi bi-download me-1"></i>File
                               </a>`
                            : ""
                    }
                    <a href="/faculty/classes/${sub.class_id}#assignments" class="btn btn-sm btn-outline-secondary">
                        Open
                    </a>
                </div>
            </div>
        `
        )
        .join("");
}

function renderNotes() {
    const tbody = document.getElementById("notesTableBody");
    if (!tbody) return;

    if (!state.notes.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No study notes uploaded for this class yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = state.notes
        .map(
            (n) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(n.title)}</td>
                <td class="small text-muted">${escapeHtml(n.description || "-")}</td>
                <td>
                    <a href="${escapeHtml(n.file_url)}" target="_blank" class="btn btn-sm btn-outline-primary">
                        <i class="bi bi-download me-1"></i>${escapeHtml(n.file_name)}
                    </a>
                </td>
                <td class="small text-muted">${escapeHtml(n.uploaded_at)}</td>
                <td class="text-end">
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteNote(${n.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderExamMarks() {
    const q = (document.getElementById("markSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("examMarksTableBody");
    if (!tbody) return;

    const rows = state.examMarks.filter((m) =>
        `${m.student_id} ${m.student_name} ${m.exam_name} ${m.subject}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No exam marks recorded for this class yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (m) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(m.student_name)} <small class="text-muted">(#${m.student_id})</small></td>
                <td>
                    <div class="fw-semibold">${escapeHtml(m.exam_name)}</div>
                    <small class="text-muted">${escapeHtml(m.subject)}</small>
                </td>
                <td>
                    <strong>${m.marks_obtained} / ${m.max_marks}</strong>
                    <span class="badge bg-success-subtle text-success ms-1">${m.percentage}%</span>
                </td>
                <td class="small text-muted">${escapeHtml(m.remarks || "-")}</td>
                <td>
                    ${
                        m.copy_file_url
                            ? `<a href="${escapeHtml(m.copy_file_url)}" target="_blank" class="btn btn-sm btn-outline-primary">
                                   <i class="bi bi-file-earmark-check me-1"></i>View Copy
                               </a>`
                            : `<span class="text-muted small">Not uploaded</span>`
                    }
                </td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditExamMark(${m.id})">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteExamMark(${m.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderClassNotices() {
    const container = document.getElementById("classNoticesContainer");
    if (!container) return;

    if (!state.classNotices.length) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">No class notices published yet.</div>`;
        return;
    }

    container.innerHTML = state.classNotices
        .map(
            (n) => `
            <div class="col-md-6">
                <div class="notice-card notice-faculty">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge bg-primary-subtle text-primary">${escapeHtml(n.class_label)}</span>
                    </div>
                    <p class="notice-card-content mb-3">${escapeHtml(n.content)}</p>
                    <div class="d-flex justify-content-between align-items-center pt-2 border-top small text-muted">
                        <span>${escapeHtml(n.created_at)}</span>
                        <div>
                            <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditClassNotice(${n.id})">
                                <i class="bi bi-pencil"></i>
                            </button>
                            <button class="btn btn-sm btn-outline-danger" onclick="deleteClassNotice(${n.id})">
                                <i class="bi bi-trash"></i>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `
        )
        .join("");
}

function renderAdminNotices() {
    const container = document.getElementById("adminNoticesContainer");
    if (!container) return;
    if (!state.adminNotices.length) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">No official notices from Administration yet.</div>`;
        return;
    }

    container.innerHTML = state.adminNotices
        .map(
            (n) => `
            <div class="col-md-6">
                <div class="notice-card admin-notice-card">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge bg-warning-subtle text-dark">${escapeHtml(n.target_audience)}</span>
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

// ================= MODAL OPENERS & DELETES =================

function openAddAssignment() {
    document.getElementById("assignmentForm").reset();
    document.getElementById("assignmentEditId").value = "";
    document.getElementById("assignmentModalTitle").textContent = "Give Assignment";
    getModal("assignmentModal").show();
}

window.openEditAssignment = function (id) {
    const a = state.assignments.find((x) => x.id === id);
    if (!a) return;
    document.getElementById("assignmentEditId").value = a.id;
    document.getElementById("assignmentModalTitle").textContent = "Edit Assignment";
    document.getElementById("assignmentTitle").value = a.title;
    document.getElementById("assignmentDesc").value = a.description;
    document.getElementById("assignmentDueDate").value = a.due_date;
    document.getElementById("assignmentFile").value = "";
    getModal("assignmentModal").show();
};

window.openAssignmentSubmissions = async function (assignmentId) {
    try {
        const data = await apiFetch(`/api/faculty/assignments/${assignmentId}/submissions`);
        document.getElementById("submissionsModalTitle").textContent = data.assignment.title;
        document.getElementById("submissionsModalSubtitle").textContent =
            `${data.assignment.class_label}${data.assignment.due_date ? ` • Due: ${data.assignment.due_date}` : ""}`;
        document.getElementById("subModalSubmitted").textContent = data.summary.submitted;
        document.getElementById("subModalPending").textContent = data.summary.pending;
        document.getElementById("subModalTotal").textContent = data.summary.total_students;

        const tbody = document.getElementById("submissionsModalBody");
        if (!data.submissions.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-3">No students have submitted this assignment yet.</td></tr>`;
        } else {
            tbody.innerHTML = data.submissions
                .map(
                    (s) => `
                    <tr>
                        <td>
                            <div class="fw-semibold">${escapeHtml(s.student_name)}</div>
                            <small class="text-muted">#${s.student_id}</small>
                        </td>
                        <td class="small text-muted" style="white-space: pre-line;">${escapeHtml(s.note || "-")}</td>
                        <td>
                            ${
                                s.file_url
                                    ? `<a href="${escapeHtml(s.file_url)}" target="_blank" class="btn btn-sm btn-primary">
                                           <i class="bi bi-download me-1"></i>${escapeHtml(s.file_name)}
                                       </a>`
                                    : `<span class="text-muted small">No file</span>`
                            }
                        </td>
                        <td class="small text-muted text-nowrap">${escapeHtml(s.submitted_at)}</td>
                    </tr>
                `
                )
                .join("");
        }

        const pendingEl = document.getElementById("submissionsPendingList");
        if (!data.pending_students.length) {
            pendingEl.innerHTML = `<span class="text-success fw-medium"><i class="bi bi-check-circle me-1"></i>All enrolled students have submitted!</span>`;
        } else {
            pendingEl.innerHTML = data.pending_students
                .map(
                    (p) =>
                        `<span class="badge bg-light text-dark border me-1 mb-1">${escapeHtml(p.student_name)} (#${p.student_id})</span>`
                )
                .join("");
        }

        getModal("submissionsModal").show();
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

window.deleteAssignment = async function (id) {
    if (!confirm("Delete this assignment and all student submissions for it?")) return;
    try {
        const res = await apiFetch(`/api/faculty/assignments/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadAssignments(), loadSubmissions()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddNote() {
    document.getElementById("noteForm").reset();
    getModal("noteModal").show();
}

window.deleteNote = async function (id) {
    if (!confirm("Delete this study note?")) return;
    try {
        const res = await apiFetch(`/api/faculty/notes/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await loadNotes();
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddExamMark() {
    document.getElementById("examMarkForm").reset();
    document.getElementById("markEditId").value = "";
    document.getElementById("examMarkModalTitle").textContent = "Give Exam Marks & Upload Copy";
    document.getElementById("markStudent").disabled = false;
    document.getElementById("markMax").value = "100";
    document.getElementById("markExistingCopyNote").textContent = "";
    populateMarkStudentsDropdown();
    getModal("examMarkModal").show();
}

window.openEditExamMark = function (id) {
    const m = state.examMarks.find((x) => x.id === id);
    if (!m) return;
    document.getElementById("markEditId").value = m.id;
    document.getElementById("examMarkModalTitle").textContent = `Edit Marks — ${m.student_name}`;
    populateMarkStudentsDropdown(m.student_id);
    document.getElementById("markStudent").disabled = true;
    document.getElementById("markExamName").value = m.exam_name;
    document.getElementById("markSubject").value = m.subject;
    document.getElementById("markObtained").value = m.marks_obtained;
    document.getElementById("markMax").value = m.max_marks;
    document.getElementById("markRemarks").value = m.remarks;
    document.getElementById("markCopyFile").value = "";
    document.getElementById("markExistingCopyNote").textContent = m.copy_file_name
        ? `Current copy: ${m.copy_file_name} (upload a new file to replace it)`
        : "No exam copy uploaded yet.";
    getModal("examMarkModal").show();
};

window.deleteExamMark = async function (id) {
    if (!confirm("Delete this exam mark and uploaded exam copy?")) return;
    try {
        const res = await apiFetch(`/api/faculty/exam-marks/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await loadExamMarks();
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddClassNotice() {
    document.getElementById("classNoticeForm").reset();
    document.getElementById("classNoticeEditId").value = "";
    document.getElementById("classNoticeModalTitle").textContent = "Post Class Notice";
    getModal("classNoticeModal").show();
}

window.openEditClassNotice = function (id) {
    const n = state.classNotices.find((x) => x.id === id);
    if (!n) return;
    document.getElementById("classNoticeEditId").value = n.id;
    document.getElementById("classNoticeModalTitle").textContent = "Edit Class Notice";
    document.getElementById("classNoticeTitle").value = n.title;
    document.getElementById("classNoticeContent").value = n.content;
    getModal("classNoticeModal").show();
};

window.deleteClassNotice = async function (id) {
    if (!confirm("Delete this class notice?")) return;
    try {
        const res = await apiFetch(`/api/faculty/notices/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await loadClassNotices();
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

// ================= BOOTSTRAP & BINDINGS =================

document.addEventListener("DOMContentLoaded", async () => {
    state.page = document.body.dataset.page || "";
    state.classId = document.body.dataset.classId ? Number(document.body.dataset.classId) : null;

    const today = new Date().toISOString().split("T")[0];
    const attDateInput = document.getElementById("attTakeDate");
    if (attDateInput) attDateInput.value = today;

    // Workspace tab navigation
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

    // Attendance controls
    document.getElementById("attTakeDate")?.addEventListener("change", renderTakeAttendanceStudents);
    document.getElementById("markAllPresentBtn")?.addEventListener("click", () => {
        document.querySelectorAll("#attTakeStudentsList .att-status-select").forEach((sel) => {
            sel.value = "Present";
        });
    });
    document.getElementById("attFilterDate")?.addEventListener("change", loadAttendance);
    document.getElementById("attClearFilter")?.addEventListener("click", () => {
        const el = document.getElementById("attFilterDate");
        if (el) el.value = "";
        loadAttendance();
    });

    document.getElementById("markSearch")?.addEventListener("input", renderExamMarks);
    document.getElementById("subFilterAssignment")?.addEventListener("change", renderClassSubmissions);
    document.getElementById("subSearch")?.addEventListener("input", renderClassSubmissions);

    // Quick Action & Section Add buttons
    document.getElementById("addAssignmentBtn")?.addEventListener("click", openAddAssignment);
    document.getElementById("quickAddAssignmentBtn")?.addEventListener("click", openAddAssignment);
    document.getElementById("addNoteBtn")?.addEventListener("click", openAddNote);
    document.getElementById("quickAddNoteBtn")?.addEventListener("click", openAddNote);
    document.getElementById("addExamMarkBtn")?.addEventListener("click", openAddExamMark);
    document.getElementById("quickAddExamMarkBtn")?.addEventListener("click", openAddExamMark);
    document.getElementById("addClassNoticeBtn")?.addEventListener("click", openAddClassNotice);

    // 1. Submit Attendance
    document.getElementById("takeAttendanceForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const rows = document.querySelectorAll("#attTakeStudentsList .student-att-row");
        const entries = Array.from(rows).map((row) => ({
            student_id: Number(row.dataset.studentId),
            status: row.querySelector(".att-status-select").value,
        }));
        if (!entries.length) {
            showAlert("No enrolled students found for this class.", "warning");
            return;
        }
        try {
            const res = await apiFetch("/api/faculty/attendance", {
                method: "POST",
                body: JSON.stringify({
                    class_id: document.getElementById("attTakeClass").value,
                    date: document.getElementById("attTakeDate").value,
                    entries,
                }),
            });
            showAlert(res.message);
            await loadAttendance();
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // 2. Submit Assignment
    document.getElementById("assignmentForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("assignmentEditId").value;
        const fd = new FormData();
        fd.append("class_id", document.getElementById("assignmentClass").value);
        fd.append("title", document.getElementById("assignmentTitle").value);
        fd.append("description", document.getElementById("assignmentDesc").value);
        fd.append("due_date", document.getElementById("assignmentDueDate").value);
        const file = document.getElementById("assignmentFile").files[0];
        if (file) fd.append("file", file);

        try {
            const res = await apiFetch(
                editId ? `/api/faculty/assignments/${editId}` : "/api/faculty/assignments",
                { method: editId ? "PUT" : "POST", body: fd }
            );
            getModal("assignmentModal").hide();
            showAlert(res.message);
            await Promise.all([loadAssignments(), loadSubmissions()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // 3. Submit Study Note
    document.getElementById("noteForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.append("class_id", document.getElementById("noteClass").value);
        fd.append("title", document.getElementById("noteTitle").value);
        fd.append("description", document.getElementById("noteDesc").value);
        const file = document.getElementById("noteFile").files[0];
        if (file) fd.append("file", file);

        try {
            const res = await apiFetch("/api/faculty/notes", { method: "POST", body: fd });
            getModal("noteModal").hide();
            showAlert(res.message);
            await loadNotes();
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // 4. Submit Exam Mark & Copy
    document.getElementById("examMarkForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("markEditId").value;
        const fd = new FormData();
        fd.append("class_id", document.getElementById("markClass").value);
        fd.append("student_id", document.getElementById("markStudent").value);
        fd.append("exam_name", document.getElementById("markExamName").value);
        fd.append("subject", document.getElementById("markSubject").value);
        fd.append("marks_obtained", document.getElementById("markObtained").value);
        fd.append("max_marks", document.getElementById("markMax").value);
        fd.append("remarks", document.getElementById("markRemarks").value);
        const copyFile = document.getElementById("markCopyFile").files[0];
        if (copyFile) fd.append("exam_copy", copyFile);

        try {
            const res = await apiFetch(
                editId ? `/api/faculty/exam-marks/${editId}` : "/api/faculty/exam-marks",
                { method: editId ? "PUT" : "POST", body: fd }
            );
            getModal("examMarkModal").hide();
            showAlert(res.message);
            await loadExamMarks();
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // 5. Submit Class Notice
    document.getElementById("classNoticeForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("classNoticeEditId").value;
        const payload = {
            class_id: document.getElementById("classNoticeClass").value,
            title: document.getElementById("classNoticeTitle").value,
            content: document.getElementById("classNoticeContent").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/faculty/notices/${editId}` : "/api/faculty/notices",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("classNoticeModal").hide();
            showAlert(res.message);
            await loadClassNotices();
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // Page-specific bootstrap
    try {
        if (state.page === "faculty-dashboard") {
            await Promise.all([loadOverview(), loadClasses(), loadSubmissions()]);
        } else if (state.page === "faculty-class") {
            await loadClasses();
            await Promise.all([
                loadAttendance(),
                loadAssignments(),
                loadSubmissions(),
                loadNotes(),
                loadExamMarks(),
                loadClassNotices(),
            ]);
        } else if (state.page === "faculty-admin-notices") {
            await loadAdminNotices();
        }
    } catch (err) {
        showAlert(err.message, "danger");
    }
});
