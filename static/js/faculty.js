// Campus OS — Faculty Dashboard & Class Workspace Controller

const state = {
    page: "",
    classId: null,
    classes: [],
    currentClass: null,
    attendance: { stats: {}, student_summary: [], records: [] },
    assignments: [],
    submissions: [],
    notes: [],
    exams: [],
    selectedExamId: null,
    openMarkAfterExamCreate: false,
    examMarks: [],
    classNotices: [],
    adminNotices: [],
    timetableData: null,
    structuredTimetable: null,
    examSchedules: [],
    timetableNotifs: [],
    scheduleView: "daily",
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
    setText("statExamMarks", data.counts.exam_marks || 0);
    setText("statSubmissionsBadge", `${data.counts.submissions || 0} total`);

    const container = document.getElementById("overviewAdminNotices");
    if (!container) return;
    renderOverviewAdminNotices(data.recent_admin_notices || []);
}

function renderOverviewAdminNotices(notices) {
    const container = document.getElementById("overviewAdminNotices");
    if (!container) return;
    const latest = (notices || []).slice(0, 3);
    if (!latest.length) {
        container.innerHTML = `<p class="text-muted small mb-0">No notices from Administration right now.</p>`;
        return;
    }
    container.innerHTML = latest
        .map(
            (n) => `
            <div class="border-bottom py-2">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <strong class="small text-dark">${escapeHtml(n.title)}</strong>
                    <span class="badge bg-warning-subtle text-dark">${escapeHtml(n.target_audience)}</span>
                </div>
                <p class="small text-muted mb-1">${escapeHtml(n.content)}</p>
                <div class="d-flex justify-content-between align-items-center gap-2">
                    <small class="text-secondary">${escapeHtml(n.posted_by || "Administration")} &bull; ${escapeHtml(n.created_at)}</small>
                    ${
                        n.is_timetable
                            ? `<a href="${escapeHtml(n.timetable_url || "/faculty/timetable")}" class="small fw-semibold text-decoration-none">${n.is_exam_schedule ? "View Exam Schedule" : "View Timetable"} &rarr;</a>`
                            : ""
                    }
                </div>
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

async function loadClassExams() {
    if (!state.classId) return;
    state.exams = await apiFetch(`/api/faculty/exams?class_id=${encodeURIComponent(state.classId)}`);
    if (state.selectedExamId && !state.exams.some((ex) => ex.id === state.selectedExamId)) {
        state.selectedExamId = null;
    }
    if (!state.selectedExamId && state.exams.length) {
        state.selectedExamId = state.exams[0].id;
    }
    populateExamDropdowns();
    renderClassExams();
    renderExamMarks();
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

async function loadFacultyStructuredTimetable() {
    const host = document.getElementById("facStructuredTimetableHost");
    if (!host) return;
    try {
        const params = new URLSearchParams(window.location.search);
        const dateVal = params.get("date") || new Date().toISOString().split("T")[0];
        state.structuredTimetable = await apiFetch(`/api/faculty/structured-timetable?date=${encodeURIComponent(dateVal)}`);
        renderFacultyStructuredTimetable();
    } catch (err) {
        host.innerHTML = `<div class="saas-card saas-empty-state text-danger">${escapeHtml(err.message)}</div>`;
    }
}

async function loadFacultyExamSchedules() {
    const tbody = document.getElementById("facExamScheduleBody");
    if (!tbody) return;
    try {
        state.examSchedules = await apiFetch("/api/faculty/exam-schedules");
        renderFacultyExamSchedules();
    } catch (err) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">${escapeHtml(err.message)}</td></tr>`;
    }
}

// ================= DROPDOWNS =================

function populateExamDropdowns() {
    const filterSel = document.getElementById("markExamFilter");
    if (filterSel) {
        filterSel.innerHTML =
            `<option value="">All Exams (${state.exams.length})</option>` +
            state.exams
                .map(
                    (ex) =>
                        `<option value="${ex.id}" ${state.selectedExamId === ex.id ? "selected" : ""}>${escapeHtml(ex.exam_name)} (Full Marks: ${ex.max_marks})</option>`
                )
                .join("");
        filterSel.value = state.selectedExamId ? String(state.selectedExamId) : "";
    }

    const modalSel = document.getElementById("markExamSelect");
    if (modalSel) {
        if (!state.exams.length) {
            modalSel.innerHTML = `<option value="">No exams created yet</option>`;
        } else {
            modalSel.innerHTML = state.exams
                .map(
                    (ex) =>
                        `<option value="${ex.id}">${escapeHtml(ex.exam_name)} (Full Marks: ${ex.max_marks})</option>`
                )
                .join("");
        }
    }
}

function populateMarkStudentsDropdown(selectedStudentId = null, examId = null) {
    const studentSelect = document.getElementById("markStudent");
    if (!studentSelect) return;

    const cls = state.currentClass;
    if (!cls || !cls.students.length) {
        studentSelect.innerHTML = `<option value="">No students enrolled in this class</option>`;
        return;
    }

    const activeExam = examId ? state.exams.find((e) => e.id === Number(examId)) : null;
    const gradedIds = new Set(
        activeExam
            ? state.examMarks
                  .filter((m) => (m.exam_name || "").trim().toLowerCase() === activeExam.exam_name.trim().toLowerCase())
                  .map((m) => m.student_id)
            : []
    );

    studentSelect.innerHTML = cls.students
        .map((s) => {
            const gradedTag = gradedIds.has(s.id) && Number(selectedStudentId) !== s.id ? " — Already Graded" : "";
            return `<option value="${s.id}">${escapeHtml(s.name)} (ID: ${s.id})${gradedTag}</option>`;
        })
        .join("");
    if (selectedStudentId) {
        studentSelect.value = String(selectedStudentId);
    } else if (activeExam) {
        const firstPending = cls.students.find((s) => !gradedIds.has(s.id));
        if (firstPending) studentSelect.value = String(firstPending.id);
    }
}

function syncMarkModalExamSelection(preserveStudentId = null) {
    const examSel = document.getElementById("markExamSelect");
    const fullDisp = document.getElementById("markFullMarksDisplay");
    const obtInput = document.getElementById("markObtained");
    if (!examSel) return;

    const ex = state.exams.find((e) => e.id === Number(examSel.value));
    if (ex) {
        if (fullDisp) fullDisp.value = `/ ${ex.max_marks}`;
        if (obtInput) obtInput.max = String(ex.max_marks);
        populateMarkStudentsDropdown(preserveStudentId, ex.id);
    } else {
        if (fullDisp) fullDisp.value = "";
        if (obtInput) obtInput.removeAttribute("max");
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

function updateTakeAttendanceSummary() {
    const summaryEl = document.getElementById("attLiveSummary");
    if (!summaryEl) return;
    const rows = document.querySelectorAll("#attTakeStudentsList .student-att-row");
    if (!rows.length) {
        summaryEl.innerHTML = "";
        return;
    }
    let presentCount = 0;
    let absentCount = 0;
    rows.forEach((row) => {
        const checked = row.querySelector('input[type="radio"]:checked');
        if (checked && checked.value === "Absent") {
            absentCount += 1;
        } else {
            presentCount += 1;
        }
    });
    summaryEl.innerHTML = `<span class="text-success">Present: ${presentCount}</span> &bull; <span class="text-danger">Absent: ${absentCount}</span>`;
}

function renderTakeAttendanceStudents() {
    const container = document.getElementById("attTakeStudentsList");
    if (!container) return;

    const dateVal = document.getElementById("attTakeDate")?.value || "";
    const cls = state.currentClass;
    if (!cls || !cls.students.length) {
        container.innerHTML = `<div class="text-muted small p-3 text-center">No students are enrolled in this class yet.</div>`;
        updateTakeAttendanceSummary();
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
            const rawStatus = existingStatusMap[s.id] || "Present";
            const current = rawStatus === "Absent" ? "Absent" : "Present";
            const groupName = `att_status_${s.id}`;
            return `
                <div class="student-att-row" data-student-id="${s.id}">
                    <div>
                        <strong>${escapeHtml(s.name)}</strong>
                        <span class="text-muted small ms-1">(ID: ${s.id})</span>
                    </div>
                    <div class="att-toggle-group" role="group" aria-label="Attendance status for ${escapeHtml(s.name)}">
                        <input type="radio" class="btn-check att-status-radio" name="${groupName}" id="attPresent_${s.id}" value="Present" ${current === "Present" ? "checked" : ""}>
                        <label class="btn btn-outline-success att-toggle-btn" for="attPresent_${s.id}">
                            <i class="bi bi-check-lg"></i>Present
                        </label>

                        <input type="radio" class="btn-check att-status-radio" name="${groupName}" id="attAbsent_${s.id}" value="Absent" ${current === "Absent" ? "checked" : ""}>
                        <label class="btn btn-outline-danger att-toggle-btn" for="attAbsent_${s.id}">
                            <i class="bi bi-x-lg"></i>Absent
                        </label>
                    </div>
                </div>
            `;
        })
        .join("");

    container.querySelectorAll(".att-status-radio").forEach((radio) => {
        radio.addEventListener("change", updateTakeAttendanceSummary);
    });
    updateTakeAttendanceSummary();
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
            sumBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-3">No attendance summary yet.</td></tr>`;
        } else {
            sumBody.innerHTML = student_summary
                .map(
                    (s) => `
                    <tr>
                        <td>${s.student_id}</td>
                        <td class="fw-semibold">${escapeHtml(s.student_name)}</td>
                        <td class="text-success">${s.present}</td>
                        <td class="text-danger">${s.absent}</td>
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

function renderClassExams() {
    const container = document.getElementById("classExamsList");
    if (!container) return;

    if (!state.exams.length) {
        container.innerHTML = `
            <div class="col-12">
                <div class="text-center py-3 text-muted small border rounded-3 bg-light">
                    No exams created for this subject yet. Click <strong>Create Exam</strong> or <strong>Give Marks / Upload Copy</strong> to add an exam with its Full Marks first.
                </div>
            </div>
        `;
        return;
    }

    container.innerHTML = state.exams
        .map((ex) => {
            const isSelected = state.selectedExamId === ex.id;
            return `
                <div class="col-md-6 col-xl-4">
                    <div class="border rounded-3 p-3 h-100 d-flex flex-column justify-content-between ${isSelected ? "border-primary bg-primary-subtle bg-opacity-10 shadow-sm" : "bg-white"}"
                         style="cursor:pointer;"
                         onclick="selectClassExam(${ex.id})">
                        <div>
                            <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
                                <div class="fw-bold text-dark">${escapeHtml(ex.exam_name)}</div>
                                <span class="badge ${isSelected ? "bg-primary" : "bg-light text-dark border"}">Full Marks: ${ex.max_marks}</span>
                            </div>
                            <div class="small text-muted mb-2">
                                <i class="bi bi-people me-1"></i>${ex.evaluated_count} / ${ex.total_students} student${ex.total_students === 1 ? "" : "s"} evaluated
                            </div>
                        </div>
                        <div class="d-flex justify-content-between align-items-center pt-2 border-top" onclick="event.stopPropagation()">
                            <button type="button" class="btn btn-sm btn-primary py-0 px-2" onclick="openAddExamMark(${ex.id})">
                                <i class="bi bi-plus-lg me-1"></i>Enter Marks
                            </button>
                            <div class="d-flex gap-1">
                                <button type="button" class="btn btn-sm btn-outline-secondary py-0 px-2" onclick="openEditExamModal(${ex.id})" title="Edit exam name or full marks">
                                    <i class="bi bi-pencil"></i>
                                </button>
                                <button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="deleteClassExam(${ex.id})" title="Delete exam and its marks">
                                    <i class="bi bi-trash"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        })
        .join("");
}

window.selectClassExam = function (examId) {
    state.selectedExamId = examId ? Number(examId) : null;
    const filterSel = document.getElementById("markExamFilter");
    if (filterSel) filterSel.value = state.selectedExamId ? String(state.selectedExamId) : "";
    renderClassExams();
    renderExamMarks();
};

function renderExamMarks() {
    const q = (document.getElementById("markSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("examMarksTableBody");
    const summaryBar = document.getElementById("selectedExamSummaryBar");
    if (!tbody) return;

    const selectedExam = state.selectedExamId
        ? state.exams.find((ex) => ex.id === state.selectedExamId) || null
        : null;

    if (summaryBar) {
        if (selectedExam) {
            summaryBar.hidden = false;
            summaryBar.innerHTML = `
                <div>
                    <span class="fw-bold text-primary"><i class="bi bi-award me-1"></i>${escapeHtml(selectedExam.exam_name)}</span>
                    <span class="badge bg-white text-dark border ms-2">Full Marks: ${selectedExam.max_marks}</span>
                    <span class="text-muted ms-2">${selectedExam.evaluated_count} of ${selectedExam.total_students} student${selectedExam.total_students === 1 ? "" : "s"} evaluated</span>
                </div>
                <button type="button" class="btn btn-link btn-sm p-0 text-decoration-none" onclick="selectClassExam(null)">Show All Exams</button>
            `;
        } else {
            summaryBar.hidden = true;
            summaryBar.innerHTML = "";
        }
    }

    const rows = state.examMarks.filter((m) => {
        if (selectedExam) {
            const matchById = m.exam_id && Number(m.exam_id) === selectedExam.id;
            const matchByName = (m.exam_name || "").trim().toLowerCase() === selectedExam.exam_name.trim().toLowerCase();
            if (!matchById && !matchByName) return false;
        }
        return `${m.student_id} ${m.student_name} ${m.exam_name} ${m.remarks}`.toLowerCase().includes(q);
    });

    if (!rows.length) {
        const emptyMsg = selectedExam
            ? `No student marks recorded for "${escapeHtml(selectedExam.exam_name)}" yet. Click "Give Marks / Upload Copy" to enter marks.`
            : "No exam marks recorded for this class yet.";
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">${emptyMsg}</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (m) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(m.student_name)} <small class="text-muted">(#${m.student_id})</small></td>
                <td>
                    <div class="fw-semibold">${escapeHtml(m.exam_name)}</div>
                    <small class="text-muted">Full Marks: ${m.max_marks}</small>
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
            <div class="col-12">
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
            <div class="col-12">
                <div class="notice-card admin-notice-card">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge bg-warning-subtle text-dark">${escapeHtml(n.target_audience)}</span>
                    </div>
                    <p class="notice-card-content mb-3">${escapeHtml(n.content)}</p>
                    <div class="d-flex justify-content-between align-items-center gap-2 pt-2 border-top small text-muted">
                        <span>${escapeHtml(n.posted_by)} &bull; ${escapeHtml(n.created_at)}</span>
                        ${
                            n.is_timetable
                                ? `<a href="${escapeHtml(n.timetable_url || "/faculty/timetable")}" class="fw-semibold text-decoration-none">${n.is_exam_schedule ? "View Exam Schedule" : "View Timetable"} &rarr;</a>`
                                : ""
                        }
                    </div>
                </div>
            </div>
        `
        )
        .join("");
}

function renderFacultyStructuredTimetable() {
    const host = document.getElementById("facStructuredTimetableHost");
    if (!host) return;
    const timetables = state.structuredTimetable?.timetables || [];

    if (!timetables.length) {
        host.innerHTML = `
            <div class="saas-card saas-empty-state">
                <i class="bi bi-calendar-week"></i>
                <div class="fw-semibold text-dark mb-1">No published class timetable assigned to you yet</div>
                <p class="small mb-0">Once Administration publishes a class timetable with your teaching periods, it will appear here automatically.</p>
            </div>
        `;
        return;
    }

    const fmt12 = (hhmm) => {
        if (!hhmm || !String(hhmm).includes(":")) return hhmm || "";
        const [hStr, mStr] = String(hhmm).split(":");
        const h = parseInt(hStr, 10);
        if (Number.isNaN(h)) return hhmm;
        const suffix = h >= 12 ? "PM" : "AM";
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${String(h12).padStart(2, "0")}:${mStr} ${suffix}`;
    };

    host.innerHTML = timetables
        .map((tb) => {
            const periods = (tb.periods || []).slice().sort((a, b) => a.number - b.number);
            const workingDays = tb.working_days || [];
            const sections = tb.sections || [];
            const entryIndex = {};
            (tb.entries || []).forEach((e) => {
                entryIndex[`${e.section_code}|${e.day_of_week}|${e.period_number}`] = e;
            });

            const totalRows = sections.length * workingDays.length;
            const lunchRendered = new Set();

            const headerCols = periods
                .map(
                    (p) => `
                    <th class="col-period">
                        <div class="period-num">${p.number}</div>
                        <div class="period-time">${escapeHtml(fmt12(p.start))} - ${escapeHtml(fmt12(p.end))}</div>
                    </th>`
                )
                .join("");

            let bodyRows = "";
            sections.forEach((sec) => {
                const secLabel = `${tb.branch} SEM-${tb.semester}<br>${sec.code}${sec.room_no ? `<br>${sec.room_no}` : ""}`;
                workingDays.forEach((day, dIdx) => {
                    bodyRows += "<tr>";
                    if (dIdx === 0) {
                        bodyRows += `<td rowspan="${workingDays.length}" class="col-section-band"><div class="section-band-text">${secLabel}</div></td>`;
                    }
                    bodyRows += `<td class="col-day">${escapeHtml(day.slice(0, 3).toUpperCase())}</td>`;

                    let skipUntil = -1;
                    periods.forEach((p) => {
                        if (p.number <= skipUntil) return;
                        if (p.is_break) {
                            if (!lunchRendered.has(p.number)) {
                                lunchRendered.add(p.number);
                                const letters = (p.label || "LUNCH").toUpperCase().split("").join("<br>");
                                bodyRows += `<td rowspan="${totalRows}" class="col-lunch"><div class="lunch-vertical">${letters}</div></td>`;
                            }
                            return;
                        }

                        const e = entryIndex[`${sec.code}|${day}|${p.number}`];
                        if (!e) {
                            bodyRows += `<td class="slot-cell slot-empty"><span class="text-muted small">&mdash;</span></td>`;
                            return;
                        }

                        const span = Math.max(1, Number(e.span || 1));
                        if (span > 1) skipUntil = p.number + span - 1;

                        let cellClass = "slot-cell";
                        if (e.session_type === "Practical") cellClass += " slot-practical";
                        else if (e.session_type === "Activity") cellClass += " slot-activity";

                        const myStyle = e.is_my_class
                            ? `style="background: #eff6ff; box-shadow: inset 0 0 0 2px #2563eb;"`
                            : "";
                        const myBadge = e.is_my_class
                            ? `<div class="mt-1"><span class="badge bg-primary" style="font-size:0.65rem;">Your Class</span></div>`
                            : "";

                        const subjLine =
                            e.subject_name && e.subject_name.toLowerCase() !== (e.subject_code || "").toLowerCase()
                                ? `<div class="slot-subj-name">${escapeHtml(e.subject_name)}</div>`
                                : "";
                        const facShort = e.faculty_short && e.faculty_short !== "TBA" ? e.faculty_short : "";
                        const facFull = e.all_faculty_names && e.all_faculty_names !== "Unassigned" ? e.all_faculty_names : "";
                        const facText = facShort || facFull
                            ? `<div class="slot-fac" title="${escapeHtml(facFull || facShort)}">${escapeHtml(facShort || facFull)}</div>`
                            : `<div class="slot-fac text-muted fst-italic">TBA</div>`;
                        const roomText = e.room_no ? `<div class="slot-room">${escapeHtml(e.room_no)}</div>` : "";

                        bodyRows += `
                            <td colspan="${span}" class="${cellClass}" ${myStyle}>
                                <div class="slot-code">${escapeHtml(e.subject_code || e.subject_name)}</div>
                                ${subjLine}
                                ${facText}
                                ${roomText}
                                ${myBadge}
                            </td>
                        `;
                    });
                    bodyRows += "</tr>";
                });
            });

            return `
                <div class="routine-sheet mb-4">
                    <div class="routine-sheet-header">
                        <h2 class="routine-sheet-title">${escapeHtml(tb.title)}</h2>
                        <p class="routine-sheet-meta">
                            Department: <strong>${escapeHtml(tb.branch)}</strong> &bull;
                            Year ${tb.year} &bull; Semester ${tb.semester} (${escapeHtml(tb.term || "Odd")} Sem) &bull;
                            Academic Year: <strong>${escapeHtml(tb.academic_year)}</strong>
                        </p>
                    </div>
                    <div class="table-responsive">
                        <table class="college-routine-table">
                            <thead>
                                <tr>
                                    <th style="width: 66px;">${escapeHtml((tb.term || "ODD").toUpperCase())}<br>SEM</th>
                                    <th style="width: 68px;">Time &rarr;<br>Day &darr;</th>
                                    ${headerCols}
                                </tr>
                            </thead>
                            <tbody>${bodyRows}</tbody>
                        </table>
                    </div>
                </div>
            `;
        })
        .join("");
}

function renderFacultyExamSchedules() {
    const tbody = document.getElementById("facExamScheduleBody");
    if (!tbody) return;
    const q = (document.getElementById("facExamSearch")?.value || "").trim().toLowerCase();
    const rows = (state.examSchedules || []).filter((r) =>
        !q || `${r.exam_name} ${r.subject_code} ${r.subject} ${r.exam_date} ${r.room_no} ${r.department} ${r.section}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No published examination duties assigned to you yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map((r) => {
            const subjTitle = r.subject_code ? `${r.subject_code} — ${r.subject}` : r.subject;
            const metaParts = [r.year_label, r.department, r.semester ? `Sem ${r.semester}` : "", r.section || "All Sections"].filter(Boolean);
            const facBadges = (r.faculty_names || [])
                .map((fn) => `<span class="badge bg-primary-subtle text-primary me-1 mb-1">${escapeHtml(fn)}</span>`)
                .join("");
            return `
                <tr>
                    <td>
                        <div class="fw-bold text-dark">${escapeHtml(r.exam_date)}</div>
                        <small class="text-muted">${escapeHtml(r.day_of_week)}</small>
                    </td>
                    <td class="text-nowrap fw-semibold">${escapeHtml(r.time_display)}</td>
                    <td>
                        <div class="fw-semibold text-dark">${escapeHtml(subjTitle)}</div>
                        <small class="text-muted">${escapeHtml(r.exam_name)}</small>
                    </td>
                    <td class="small">${escapeHtml(metaParts.join(" • "))}</td>
                    <td class="fw-semibold">${escapeHtml(r.room_no || "TBA")}</td>
                    <td>${facBadges || `<span class="text-muted small">-</span>`}</td>
                </tr>
            `;
        })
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

function openCreateExamModal(openMarkNext = false, showHint = false) {
    state.openMarkAfterExamCreate = openMarkNext;
    document.getElementById("createExamForm").reset();
    document.getElementById("examEditId").value = "";
    document.getElementById("examCreateMaxMarks").value = "100";
    document.getElementById("createExamModalTitle").textContent = "Create Exam";
    document.getElementById("createExamSubmitBtn").textContent = openMarkNext
        ? "Create Exam & Enter Marks"
        : "Create Exam";
    const hint = document.getElementById("createExamPromptHint");
    if (hint) hint.hidden = !showHint;
    getModal("createExamModal").show();
}

window.openEditExamModal = function (examId) {
    const ex = state.exams.find((e) => e.id === Number(examId));
    if (!ex) return;
    state.openMarkAfterExamCreate = false;
    document.getElementById("examEditId").value = ex.id;
    document.getElementById("examCreateName").value = ex.exam_name;
    document.getElementById("examCreateMaxMarks").value = ex.max_marks;
    document.getElementById("createExamModalTitle").textContent = "Edit Exam";
    document.getElementById("createExamSubmitBtn").textContent = "Update Exam";
    const hint = document.getElementById("createExamPromptHint");
    if (hint) hint.hidden = true;
    getModal("createExamModal").show();
};

window.deleteClassExam = async function (examId) {
    const ex = state.exams.find((e) => e.id === Number(examId));
    const label = ex ? ex.exam_name : "this exam";
    if (!confirm(`Delete exam "${label}" and all student marks recorded under it?`)) return;
    try {
        const res = await apiFetch(`/api/faculty/exams/${examId}`, { method: "DELETE" });
        showAlert(res.message);
        if (state.selectedExamId === Number(examId)) state.selectedExamId = null;
        await Promise.all([loadClassExams(), loadExamMarks()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

window.openAddExamMark = function (preselectedExamId = null) {
    // If no exam has been created yet, first prompt Faculty to create the exam (Exam Name + Full Marks)
    if (!state.exams.length) {
        openCreateExamModal(true, true);
        return;
    }

    document.getElementById("examMarkForm").reset();
    document.getElementById("markEditId").value = "";
    document.getElementById("examMarkModalTitle").textContent = "Give Exam Marks & Upload Copy";
    document.getElementById("markStudent").disabled = false;
    document.getElementById("markExamSelect").disabled = false;
    document.getElementById("markExistingCopyNote").textContent = "";

    populateExamDropdowns();
    const validPreselected =
        typeof preselectedExamId === "number" || typeof preselectedExamId === "string"
            ? Number(preselectedExamId)
            : null;
    const targetExamId = validPreselected || state.selectedExamId || state.exams[0].id;
    document.getElementById("markExamSelect").value = String(targetExamId);
    syncMarkModalExamSelection();
    getModal("examMarkModal").show();
};

window.openEditExamMark = function (id) {
    const m = state.examMarks.find((x) => x.id === id);
    if (!m) return;
    document.getElementById("markEditId").value = m.id;
    document.getElementById("examMarkModalTitle").textContent = `Edit Marks — ${m.student_name}`;
    populateExamDropdowns();
    const matchedExam = state.exams.find(
        (ex) =>
            (m.exam_id && ex.id === Number(m.exam_id)) ||
            ex.exam_name.trim().toLowerCase() === (m.exam_name || "").trim().toLowerCase()
    );
    const examSel = document.getElementById("markExamSelect");
    if (matchedExam && examSel) {
        examSel.value = String(matchedExam.id);
    }
    if (examSel) examSel.disabled = true;
    syncMarkModalExamSelection(m.student_id);
    document.getElementById("markStudent").disabled = true;
    document.getElementById("markObtained").value = m.marks_obtained;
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
        await Promise.all([loadClassExams(), loadExamMarks()]);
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
        document.querySelectorAll('#attTakeStudentsList input[type="radio"][value="Present"]').forEach((radio) => {
            radio.checked = true;
        });
        updateTakeAttendanceSummary();
    });
    document.getElementById("markAllAbsentBtn")?.addEventListener("click", () => {
        document.querySelectorAll('#attTakeStudentsList input[type="radio"][value="Absent"]').forEach((radio) => {
            radio.checked = true;
        });
        updateTakeAttendanceSummary();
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
    document.getElementById("addExamMarkBtn")?.addEventListener("click", () => openAddExamMark());
    document.getElementById("quickAddExamMarkBtn")?.addEventListener("click", () => openAddExamMark());
    document.getElementById("addClassNoticeBtn")?.addEventListener("click", openAddClassNotice);

    // 1. Submit Attendance
    document.getElementById("takeAttendanceForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const rows = document.querySelectorAll("#attTakeStudentsList .student-att-row");
        const entries = Array.from(rows).map((row) => {
            const checked = row.querySelector('input[type="radio"]:checked');
            return {
                student_id: Number(row.dataset.studentId),
                status: checked ? checked.value : "Present",
            };
        });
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

    // 4a. Create / Edit Exam (Entered once per exam)
    document.getElementById("createExamBtn")?.addEventListener("click", () => openCreateExamModal(true, false));
    document.getElementById("btnNewExamFromMarkModal")?.addEventListener("click", () => {
        getModal("examMarkModal").hide();
        openCreateExamModal(true, false);
    });
    document.getElementById("markExamFilter")?.addEventListener("change", (e) => {
        selectClassExam(e.target.value ? Number(e.target.value) : null);
    });
    document.getElementById("markExamSelect")?.addEventListener("change", () => syncMarkModalExamSelection());

    document.getElementById("createExamForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("examEditId").value;
        const payload = {
            class_id: document.getElementById("examCreateClass").value,
            exam_name: document.getElementById("examCreateName").value.trim(),
            max_marks: document.getElementById("examCreateMaxMarks").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/faculty/exams/${editId}` : "/api/faculty/exams",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("createExamModal").hide();
            showAlert(res.message);
            if (!editId && res.id) {
                state.selectedExamId = res.id;
            }
            await Promise.all([loadClassExams(), loadExamMarks()]);
            if (!editId && state.openMarkAfterExamCreate && res.id) {
                openAddExamMark(res.id);
            }
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // 4b. Submit Exam Mark & Copy (Exam-wise, Subject auto-resolved from class)
    document.getElementById("examMarkForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("markEditId").value;
        const examId = document.getElementById("markExamSelect").value;
        if (!examId) {
            showAlert("Please create or select an exam first.", "warning");
            return;
        }
        const fd = new FormData();
        fd.append("class_id", document.getElementById("markClass").value);
        fd.append("exam_id", examId);
        fd.append("student_id", document.getElementById("markStudent").value);
        fd.append("marks_obtained", document.getElementById("markObtained").value);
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
            state.selectedExamId = Number(examId);
            await Promise.all([loadClassExams(), loadExamMarks()]);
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

    // 6. Faculty Timetable & Exam Search / Print
    document.getElementById("facExamSearch")?.addEventListener("input", renderFacultyExamSchedules);
    document.getElementById("btnFacPrintTimetable")?.addEventListener("click", () => window.print());

    // Page-specific bootstrap
    try {
        if (state.page === "faculty-dashboard") {
            await Promise.all([
                loadOverview(),
                loadClasses(),
                loadSubmissions(),
            ]);
            // Dynamically refresh latest 3 notices when new timetable/exam/admin notices arrive
            setInterval(async () => {
                if (document.visibilityState === "visible") {
                    try {
                        const fresh = await apiFetch("/api/faculty/admin-notices");
                        renderOverviewAdminNotices((fresh || []).slice(0, 3));
                    } catch {
                        // Silent refresh
                    }
                }
            }, 15000);
        } else if (state.page === "faculty-class") {
            await loadClasses();
            await Promise.all([
                loadAttendance(),
                loadAssignments(),
                loadSubmissions(),
                loadNotes(),
                loadExamMarks(),
                loadClassExams(),
                loadClassNotices(),
            ]);
        } else if (state.page === "faculty-admin-notices") {
            await loadAdminNotices();
            apiFetch("/api/notifications/mark-all-read", { method: "POST", body: JSON.stringify({}) })
                .then(() => {
                    if (typeof window.refreshCampusNotifications === "function") {
                        window.refreshCampusNotifications();
                    }
                })
                .catch(() => {});
        } else if (state.page === "faculty-timetable") {
            await Promise.all([
                loadFacultyStructuredTimetable(),
                loadFacultyExamSchedules(),
            ]);
            apiFetch("/api/timetable/notifications/mark-read", { method: "POST", body: JSON.stringify({}) })
                .then(() => {
                    if (typeof window.refreshCampusNotifications === "function") {
                        window.refreshCampusNotifications();
                    }
                })
                .catch(() => {});
        }
    } catch (err) {
        showAlert(err.message, "danger");
    }
});
