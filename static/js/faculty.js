// Campus OS — Faculty Dashboard Controller

const state = {
    classes: [],
    attendance: { stats: {}, student_summary: [], records: [] },
    assignments: [],
    notes: [],
    examMarks: [],
    classNotices: [],
    adminNotices: [],
};

const SECTION_TITLES = {
    overview: "Overview",
    attendance: "Take Attendance",
    assignments: "Assignments",
    notes: "Upload Notes",
    "exam-marks": "Exam Marks & Exam Copies",
    "class-notices": "Class Notices (To Students)",
    "admin-notices": "Notices from Admin",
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
        <div class="alert alert-${type} alert-dismissible fade show py-2 px-3 mb-0" role="alert">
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

function switchSection(sectionName) {
    document.querySelectorAll(".faculty-section").forEach((sec) => {
        const active = sec.id === `section-${sectionName}`;
        sec.hidden = !active;
        sec.classList.toggle("active", active);
    });

    document.querySelectorAll(".sidebar-link").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.section === sectionName);
    });

    const titleEl = document.getElementById("pageTitle");
    if (titleEl) {
        titleEl.textContent = SECTION_TITLES[sectionName] || "Faculty Dashboard";
    }

    document.getElementById("facultySidebar")?.classList.remove("open");
    document.getElementById("sidebarBackdrop")?.classList.remove("show");
}

// ================= LOADERS =================

async function loadOverview() {
    const data = await apiFetch("/api/faculty/overview");
    document.getElementById("statClasses").textContent = data.counts.classes;
    document.getElementById("statStudents").textContent = data.counts.students;
    document.getElementById("statMaterials").textContent =
        (data.counts.assignments || 0) + (data.counts.notes || 0);
    document.getElementById("statAdminNotices").textContent = data.counts.admin_notices;
    document.getElementById("adminNoticeBadge").textContent = data.counts.admin_notices;

    const container = document.getElementById("overviewAdminNotices");
    if (!data.recent_admin_notices.length) {
        container.innerHTML = `<p class="text-muted small mb-0">No notices from Admin right now.</p>`;
        return;
    }
    container.innerHTML = data.recent_admin_notices
        .map(
            (n) => `
            <div class="border-bottom py-2">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <strong class="small">${escapeHtml(n.title)}</strong>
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
    populateClassDropdowns();
    renderOverviewClasses();
    renderTakeAttendanceStudents();
}

async function loadAttendance() {
    const classId = document.getElementById("attFilterClass")?.value || "";
    const dateVal = document.getElementById("attFilterDate")?.value || "";
    const params = new URLSearchParams();
    if (classId) params.set("class_id", classId);
    if (dateVal) params.set("date", dateVal);
    const qs = params.toString() ? `?${params.toString()}` : "";

    state.attendance = await apiFetch(`/api/faculty/attendance${qs}`);
    renderAttendance();
}

async function loadAssignments() {
    state.assignments = await apiFetch("/api/faculty/assignments");
    renderAssignments();
}

async function loadNotes() {
    state.notes = await apiFetch("/api/faculty/notes");
    renderNotes();
}

async function loadExamMarks() {
    state.examMarks = await apiFetch("/api/faculty/exam-marks");
    renderExamMarks();
}

async function loadClassNotices() {
    state.classNotices = await apiFetch("/api/faculty/notices");
    renderClassNotices();
}

async function loadAdminNotices() {
    state.adminNotices = await apiFetch("/api/faculty/admin-notices");
    renderAdminNotices();
}

async function loadAllData() {
    try {
        await loadClasses();
        await Promise.all([
            loadOverview(),
            loadAttendance(),
            loadAssignments(),
            loadNotes(),
            loadExamMarks(),
            loadClassNotices(),
            loadAdminNotices(),
        ]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
}

// ================= DROPDOWNS =================

function populateClassDropdowns() {
    const filterOptions =
        `<option value="">All My Classes</option>` +
        state.classes
            .map((c) => `<option value="${c.id}">${escapeHtml(c.class_code)} - ${escapeHtml(c.class_name)}</option>`)
            .join("");

    [
        "attFilterClass",
        "assignmentFilterClass",
        "noteFilterClass",
        "markFilterClass",
        "classNoticeFilterClass",
    ].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = el.value;
            el.innerHTML = filterOptions;
            if (current) el.value = current;
        }
    });

    const requiredOptions = state.classes.length
        ? state.classes
              .map((c) => `<option value="${c.id}">${escapeHtml(c.class_code)} - ${escapeHtml(c.class_name)}</option>`)
              .join("")
        : `<option value="">No classes assigned by Admin yet</option>`;

    ["attTakeClass", "assignmentClass", "noteClass", "markClass", "classNoticeClass"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = el.value;
            el.innerHTML = requiredOptions;
            if (current) el.value = current;
        }
    });

    populateMarkStudentsDropdown();
}

function populateMarkStudentsDropdown(selectedStudentId = null) {
    const classId = Number(document.getElementById("markClass")?.value);
    const studentSelect = document.getElementById("markStudent");
    if (!studentSelect) return;

    const cls = state.classes.find((c) => c.id === classId);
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

function renderOverviewClasses() {
    const container = document.getElementById("overviewClassesList");
    if (!state.classes.length) {
        container.innerHTML = `
            <div class="alert alert-info mb-0 small">
                No classes are assigned to you yet. Ask Admin to assign classes and students from the Admin Dashboard.
            </div>
        `;
        return;
    }

    container.innerHTML = state.classes
        .map(
            (c) => `
            <div class="class-summary-row">
                <div>
                    <span class="badge bg-success-subtle text-success me-2">${escapeHtml(c.class_code)}</span>
                    <strong>${escapeHtml(c.class_name)}</strong>
                    <div class="small text-muted">
                        ${escapeHtml(c.department || "-")} ${c.semester ? `• Sem ${c.semester}` : ""} ${c.room_no ? `• Room ${escapeHtml(c.room_no)}` : ""}
                    </div>
                </div>
                <span class="badge bg-light text-dark border">${c.student_count} student(s)</span>
            </div>
        `
        )
        .join("");
}

function renderTakeAttendanceStudents() {
    const classId = Number(document.getElementById("attTakeClass")?.value);
    const dateVal = document.getElementById("attTakeDate")?.value || "";
    const container = document.getElementById("attTakeStudentsList");
    if (!container) return;

    const cls = state.classes.find((c) => c.id === classId);
    if (!cls) {
        container.innerHTML = `<div class="text-muted small p-2">No class assigned to you yet.</div>`;
        return;
    }
    if (!cls.students.length) {
        container.innerHTML = `<div class="text-muted small p-2">No students are enrolled in ${escapeHtml(cls.class_code)} yet.</div>`;
        return;
    }

    // Pre-fill existing status if already recorded for this class + date
    const existingStatusMap = {};
    state.attendance.records.forEach((r) => {
        if (r.class_id === classId && r.date === dateVal) {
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

    if (!records.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No attendance records found.</td></tr>`;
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
                    <td>${escapeHtml(r.class_label)}</td>
                    <td class="fw-semibold">${escapeHtml(r.student_name)} <small class="text-muted">(#${r.student_id})</small></td>
                    <td><span class="badge ${badgeClass(r.status)}">${escapeHtml(r.status)}</span></td>
                    <td>${escapeHtml(r.marked_by)}</td>
                </tr>
            `
            )
            .join("");
    }

    const sumBody = document.getElementById("facultyAttSummaryBody");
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

    renderTakeAttendanceStudents();
}

function renderAssignments() {
    const filter = document.getElementById("assignmentFilterClass")?.value || "";
    const tbody = document.getElementById("assignmentsTableBody");
    const rows = state.assignments.filter((a) => !filter || String(a.class_id) === filter);

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No assignments posted yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (a) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${escapeHtml(a.class_label)}</span></td>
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

function renderNotes() {
    const filter = document.getElementById("noteFilterClass")?.value || "";
    const tbody = document.getElementById("notesTableBody");
    const rows = state.notes.filter((n) => !filter || String(n.class_id) === filter);

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No study notes uploaded yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (n) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${escapeHtml(n.class_label)}</span></td>
                <td class="fw-semibold">${escapeHtml(n.title)}</td>
                <td class="small text-muted">${escapeHtml(n.description || "-")}</td>
                <td>
                    <a href="${escapeHtml(n.file_url)}" target="_blank" class="btn btn-sm btn-outline-success">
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
    const classFilter = document.getElementById("markFilterClass")?.value || "";
    const q = (document.getElementById("markSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("examMarksTableBody");

    const rows = state.examMarks.filter((m) => {
        if (classFilter && String(m.class_id) !== classFilter) return false;
        return `${m.student_id} ${m.student_name} ${m.exam_name} ${m.subject} ${m.class_label}`
            .toLowerCase()
            .includes(q);
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No exam marks recorded yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (m) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${escapeHtml(m.class_label)}</span></td>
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
    const filter = document.getElementById("classNoticeFilterClass")?.value || "";
    const container = document.getElementById("classNoticesContainer");
    const rows = state.classNotices.filter((n) => !filter || String(n.class_id) === filter);

    if (!rows.length) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">No class notices published yet.</div>`;
        return;
    }

    container.innerHTML = rows
        .map(
            (n) => `
            <div class="col-md-6">
                <div class="notice-card">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge bg-success-subtle text-success">${escapeHtml(n.class_label)}</span>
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
    if (!state.adminNotices.length) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">No notices from Admin yet.</div>`;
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

function requireAssignedClass() {
    if (!state.classes.length) {
        showAlert("No classes are assigned to you yet. Ask Admin to assign classes first.", "warning");
        return false;
    }
    return true;
}

function openAddAssignment() {
    if (!requireAssignedClass()) return;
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
    document.getElementById("assignmentClass").value = a.class_id;
    document.getElementById("assignmentTitle").value = a.title;
    document.getElementById("assignmentDesc").value = a.description;
    document.getElementById("assignmentDueDate").value = a.due_date;
    document.getElementById("assignmentFile").value = "";
    getModal("assignmentModal").show();
};

window.deleteAssignment = async function (id) {
    if (!confirm("Delete this assignment?")) return;
    try {
        const res = await apiFetch(`/api/faculty/assignments/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadAssignments(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddNote() {
    if (!requireAssignedClass()) return;
    document.getElementById("noteForm").reset();
    getModal("noteModal").show();
}

window.deleteNote = async function (id) {
    if (!confirm("Delete this study note?")) return;
    try {
        const res = await apiFetch(`/api/faculty/notes/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadNotes(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddExamMark() {
    if (!requireAssignedClass()) return;
    document.getElementById("examMarkForm").reset();
    document.getElementById("markEditId").value = "";
    document.getElementById("examMarkModalTitle").textContent = "Give Exam Marks & Upload Copy";
    document.getElementById("markClass").disabled = false;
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
    document.getElementById("markClass").value = m.class_id;
    populateMarkStudentsDropdown(m.student_id);
    document.getElementById("markClass").disabled = true;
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
        await Promise.all([loadExamMarks(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddClassNotice() {
    if (!requireAssignedClass()) return;
    document.getElementById("classNoticeForm").reset();
    document.getElementById("classNoticeEditId").value = "";
    document.getElementById("classNoticeModalTitle").textContent = "Post Notice for Class";
    getModal("classNoticeModal").show();
}

window.openEditClassNotice = function (id) {
    const n = state.classNotices.find((x) => x.id === id);
    if (!n) return;
    document.getElementById("classNoticeEditId").value = n.id;
    document.getElementById("classNoticeModalTitle").textContent = "Edit Class Notice";
    document.getElementById("classNoticeClass").value = n.class_id;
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

// ================= EVENT BINDINGS =================

document.addEventListener("DOMContentLoaded", () => {
    // Default attendance date to today
    const today = new Date().toISOString().split("T")[0];
    const attDateInput = document.getElementById("attTakeDate");
    if (attDateInput) attDateInput.value = today;

    // Navigation
    document.querySelectorAll(".sidebar-link, .quick-nav").forEach((btn) => {
        btn.addEventListener("click", () => switchSection(btn.dataset.section));
    });

    // Mobile sidebar
    const sidebar = document.getElementById("facultySidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    document.getElementById("sidebarToggle")?.addEventListener("click", () => {
        sidebar.classList.toggle("open");
        backdrop.classList.toggle("show");
    });
    backdrop?.addEventListener("click", () => {
        sidebar.classList.remove("open");
        backdrop.classList.remove("show");
    });

    // Attendance controls
    document.getElementById("attTakeClass")?.addEventListener("change", renderTakeAttendanceStudents);
    document.getElementById("attTakeDate")?.addEventListener("change", renderTakeAttendanceStudents);
    document.getElementById("markAllPresentBtn")?.addEventListener("click", () => {
        document.querySelectorAll("#attTakeStudentsList .att-status-select").forEach((sel) => {
            sel.value = "Present";
        });
    });

    document.getElementById("attFilterClass")?.addEventListener("change", loadAttendance);
    document.getElementById("attFilterDate")?.addEventListener("change", loadAttendance);
    document.getElementById("attClearFilter")?.addEventListener("click", () => {
        document.getElementById("attFilterClass").value = "";
        document.getElementById("attFilterDate").value = "";
        loadAttendance();
    });

    // Filters
    document.getElementById("assignmentFilterClass")?.addEventListener("change", renderAssignments);
    document.getElementById("noteFilterClass")?.addEventListener("change", renderNotes);
    document.getElementById("markFilterClass")?.addEventListener("change", renderExamMarks);
    document.getElementById("markSearch")?.addEventListener("input", renderExamMarks);
    document.getElementById("classNoticeFilterClass")?.addEventListener("change", renderClassNotices);
    document.getElementById("markClass")?.addEventListener("change", () => populateMarkStudentsDropdown());

    // Buttons
    document.getElementById("addAssignmentBtn")?.addEventListener("click", openAddAssignment);
    document.getElementById("addNoteBtn")?.addEventListener("click", openAddNote);
    document.getElementById("addExamMarkBtn")?.addEventListener("click", openAddExamMark);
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
            showAlert("No enrolled students found for the selected class.", "warning");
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

    // 2. Submit Assignment (FormData for optional file)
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
            await Promise.all([loadAssignments(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // 3. Submit Study Note (FormData)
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
            await Promise.all([loadNotes(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // 4. Submit Exam Mark & Exam Copy (FormData)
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
            await Promise.all([loadExamMarks(), loadOverview()]);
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

    loadAllData();
});
