// Campus OS — Student Dashboard Controller

const state = {
    profile: {},
    classes: [],
    attendance: { stats: {}, class_summary: [], records: [] },
    assignments: [],
    notes: [],
    examMarks: [],
    notices: [],
    routines: { class_routines: [], exam_routines: [] },
};

const SECTION_TITLES = {
    overview: "Overview",
    attendance: "Attendance",
    assignments: "Assignments",
    notes: "Study Notes",
    "exam-marks": "Exam Marks & Exam Copies",
    notices: "Notices",
    routines: "Class & Exam Routine",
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
    document.querySelectorAll(".student-section").forEach((sec) => {
        const active = sec.id === `section-${sectionName}`;
        sec.hidden = !active;
        sec.classList.toggle("active", active);
    });

    document.querySelectorAll(".sidebar-link").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.section === sectionName);
    });

    const titleEl = document.getElementById("pageTitle");
    if (titleEl) {
        titleEl.textContent = SECTION_TITLES[sectionName] || "Student Dashboard";
    }

    document.getElementById("studentSidebar")?.classList.remove("open");
    document.getElementById("sidebarBackdrop")?.classList.remove("show");
}

// ================= LOADERS =================

async function loadOverview() {
    const data = await apiFetch("/api/student/overview");
    state.profile = data.profile || {};
    state.classes = data.classes || [];

    document.getElementById("statClasses").textContent = data.counts.classes;
    document.getElementById("statAttendance").textContent = `${data.counts.attendance_rate}%`;
    document.getElementById("statAssignments").textContent =
        `${data.counts.submitted_assignments} / ${data.counts.assignments}`;
    document.getElementById("statNotices").textContent = data.counts.notices;
    document.getElementById("noticeCountBadge").textContent = data.counts.notices;

    populateClassDropdowns();
    renderProfile();
    renderOverviewClasses();
    renderOverviewNotices(data.recent_notices || []);
}

async function loadAttendance() {
    const classId = document.getElementById("attFilterClass")?.value || "";
    const dateVal = document.getElementById("attFilterDate")?.value || "";
    const params = new URLSearchParams();
    if (classId) params.set("class_id", classId);
    if (dateVal) params.set("date", dateVal);
    const qs = params.toString() ? `?${params.toString()}` : "";

    state.attendance = await apiFetch(`/api/student/attendance${qs}`);
    renderAttendance();
}

async function loadAssignments() {
    state.assignments = await apiFetch("/api/student/assignments");
    renderAssignments();
}

async function loadNotes() {
    state.notes = await apiFetch("/api/student/notes");
    renderNotes();
}

async function loadExamMarks() {
    state.examMarks = await apiFetch("/api/student/exam-marks");
    renderExamMarks();
}

async function loadNotices() {
    state.notices = await apiFetch("/api/student/notices");
    renderNotices();
}

async function loadRoutines() {
    state.routines = await apiFetch("/api/student/routines");
    renderRoutines();
}

async function loadAllData() {
    try {
        await loadOverview();
        await Promise.all([
            loadAttendance(),
            loadAssignments(),
            loadNotes(),
            loadExamMarks(),
            loadNotices(),
            loadRoutines(),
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
        "asgFilterClass",
        "noteFilterClass",
        "markFilterClass",
        "noticeFilterClass",
    ].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = el.value;
            el.innerHTML = filterOptions;
            if (current) el.value = current;
        }
    });

    const giveEl = document.getElementById("attGiveClass");
    if (giveEl) {
        const current = giveEl.value;
        giveEl.innerHTML = state.classes.length
            ? state.classes
                  .map((c) => `<option value="${c.id}">${escapeHtml(c.class_code)} - ${escapeHtml(c.class_name)}</option>`)
                  .join("")
            : `<option value="">Not enrolled in any class yet</option>`;
        if (current) giveEl.value = current;
    }
}

// ================= RENDERERS =================

function renderProfile() {
    const p = state.profile;
    const box = document.getElementById("studentProfileBox");
    if (!p.id) {
        box.innerHTML = `<p class="text-muted small mb-0">Profile unavailable.</p>`;
        return;
    }
    box.innerHTML = `
        <div class="profile-grid">
            <div class="profile-item"><small>Student ID</small><strong>${p.id}</strong></div>
            <div class="profile-item"><small>Name</small><strong>${escapeHtml(p.name)}</strong></div>
            <div class="profile-item"><small>Department</small><strong>${escapeHtml(p.department || "-")}</strong></div>
            <div class="profile-item"><small>Year / Semester</small><strong>${p.year ? `Year ${p.year}` : "-"} / ${p.semester ? `Sem ${p.semester}` : "-"}</strong></div>
            <div class="profile-item"><small>Email</small><strong>${escapeHtml(p.email)}</strong></div>
            <div class="profile-item"><small>Phone</small><strong>${escapeHtml(p.phoneno || "-")}</strong></div>
        </div>
    `;
}

function renderOverviewClasses() {
    const container = document.getElementById("overviewClassesList");
    if (!state.classes.length) {
        container.innerHTML = `
            <div class="alert alert-info mb-0 small">
                You are not enrolled in any classes yet. Contact Admin to get assigned to your classes.
            </div>
        `;
        return;
    }

    container.innerHTML = state.classes
        .map(
            (c) => `
            <div class="class-summary-row">
                <div>
                    <span class="badge badge-student me-2">${escapeHtml(c.class_code)}</span>
                    <strong>${escapeHtml(c.class_name)}</strong>
                    <div class="small text-muted">
                        Faculty: ${escapeHtml(c.faculty_name)} ${c.room_no ? `• Room ${escapeHtml(c.room_no)}` : ""}
                    </div>
                </div>
                <span class="badge bg-light text-dark border">${escapeHtml(c.department || "-")} ${c.semester ? `Sem ${c.semester}` : ""}</span>
            </div>
        `
        )
        .join("");
}

function renderOverviewNotices(notices) {
    const container = document.getElementById("overviewNoticesList");
    if (!notices.length) {
        container.innerHTML = `<p class="text-muted small mb-0">No notices available yet.</p>`;
        return;
    }
    container.innerHTML = notices
        .map(
            (n) => `
            <div class="border-bottom py-2">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <strong class="small">${escapeHtml(n.title)}</strong>
                    <span class="badge ${n.source === "Admin" ? "bg-warning-subtle text-dark" : "badge-student"}">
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
    const { stats, class_summary, records } = state.attendance;
    document.getElementById("attTotal").textContent = stats.total || 0;
    document.getElementById("attPresent").textContent = stats.present || 0;
    document.getElementById("attAbsent").textContent = stats.absent || 0;
    document.getElementById("attPercent").textContent = `${stats.percentage || 0}%`;

    const sumBody = document.getElementById("attClassSummaryBody");
    if (!class_summary.length) {
        sumBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-3">No attendance records yet.</td></tr>`;
    } else {
        sumBody.innerHTML = class_summary
            .map(
                (c) => `
                <tr>
                    <td class="fw-semibold">${escapeHtml(c.class_label)}</td>
                    <td class="text-success">${c.present}</td>
                    <td class="text-danger">${c.absent}</td>
                    <td class="text-warning">${c.late}</td>
                    <td>${c.total}</td>
                    <td><strong>${c.percentage}%</strong></td>
                </tr>
            `
            )
            .join("");
    }

    const tbody = document.getElementById("studentAttTableBody");
    if (!records.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">No attendance entries found.</td></tr>`;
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
    const classFilter = document.getElementById("asgFilterClass")?.value || "";
    const statusFilter = document.getElementById("asgFilterStatus")?.value || "";
    const tbody = document.getElementById("studentAssignmentsBody");

    const rows = state.assignments.filter((a) => {
        if (classFilter && String(a.class_id) !== classFilter) return false;
        if (statusFilter === "submitted" && !a.submitted) return false;
        if (statusFilter === "pending" && a.submitted) return false;
        return true;
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No assignments found.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (a) => `
            <tr>
                <td>
                    <span class="badge bg-light text-dark border">${escapeHtml(a.class_label)}</span>
                    <div class="small text-muted mt-1">${escapeHtml(a.faculty_name)}</div>
                </td>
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
                    <button class="btn btn-sm ${a.submitted ? "btn-outline-primary" : "btn-student"}"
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
    const classFilter = document.getElementById("noteFilterClass")?.value || "";
    const q = (document.getElementById("noteSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("studentNotesBody");

    const rows = state.notes.filter((n) => {
        if (classFilter && String(n.class_id) !== classFilter) return false;
        return `${n.title} ${n.description} ${n.faculty_name} ${n.class_label}`.toLowerCase().includes(q);
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No study notes available yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (n) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${escapeHtml(n.class_label)}</span></td>
                <td class="fw-semibold">${escapeHtml(n.title)}</td>
                <td class="small text-muted">${escapeHtml(n.description || "-")}</td>
                <td>${escapeHtml(n.faculty_name)}</td>
                <td class="small text-muted">${escapeHtml(n.uploaded_at)}</td>
                <td class="text-end">
                    <a href="${escapeHtml(n.file_url)}" target="_blank" class="btn btn-sm btn-student">
                        <i class="bi bi-download me-1"></i>Download
                    </a>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderExamMarks() {
    const classFilter = document.getElementById("markFilterClass")?.value || "";
    const q = (document.getElementById("markSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("studentMarksBody");

    const rows = state.examMarks.filter((m) => {
        if (classFilter && String(m.class_id) !== classFilter) return false;
        return `${m.exam_name} ${m.subject} ${m.class_label} ${m.remarks}`.toLowerCase().includes(q);
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No exam marks or copies available yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (m) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${escapeHtml(m.class_label)}</span></td>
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
                            ? `<a href="${escapeHtml(m.copy_file_url)}" target="_blank" class="btn btn-sm btn-student">
                                   <i class="bi bi-file-earmark-check me-1"></i>View Exam Copy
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
    const sourceFilter = document.getElementById("noticeFilterSource")?.value || "";
    const classFilter = document.getElementById("noticeFilterClass")?.value || "";
    const container = document.getElementById("studentNoticesContainer");

    const rows = state.notices.filter((n) => {
        if (sourceFilter && n.source !== sourceFilter) return false;
        if (classFilter && String(n.class_id || "") !== classFilter) return false;
        return true;
    });

    if (!rows.length) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">No notices found.</div>`;
        return;
    }

    container.innerHTML = rows
        .map(
            (n) => `
            <div class="col-md-6">
                <div class="notice-card ${n.source === "Admin" ? "notice-admin" : "notice-faculty"}">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge ${n.source === "Admin" ? "bg-warning-subtle text-dark" : "badge-student"}">
                            ${n.source === "Admin" ? "Admin" : escapeHtml(n.class_label || "Faculty")}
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

    if (!state.routines.class_routines.length) {
        crBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No class routine scheduled yet.</td></tr>`;
    } else {
        crBody.innerHTML = state.routines.class_routines
            .map(
                (r) => `
                <tr>
                    <td class="fw-semibold">${escapeHtml(r.class_label)}</td>
                    <td><span class="badge bg-light text-dark border">${escapeHtml(r.day_of_week)}</span></td>
                    <td>${escapeHtml(r.start_time)} &ndash; ${escapeHtml(r.end_time)}</td>
                    <td>${escapeHtml(r.subject)}</td>
                    <td>${escapeHtml(r.faculty_name)}</td>
                    <td>${escapeHtml(r.room_no || "-")}</td>
                </tr>
            `
            )
            .join("");
    }

    if (!state.routines.exam_routines.length) {
        erBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No exam routine scheduled yet.</td></tr>`;
    } else {
        erBody.innerHTML = state.routines.exam_routines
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

// ================= EVENT BINDINGS =================

document.addEventListener("DOMContentLoaded", () => {
    const today = new Date().toISOString().split("T")[0];
    const giveDateEl = document.getElementById("attGiveDate");
    if (giveDateEl) giveDateEl.value = today;

    // Sidebar navigation
    document.querySelectorAll(".sidebar-link, .quick-nav").forEach((btn) => {
        btn.addEventListener("click", () => switchSection(btn.dataset.section));
    });

    // Mobile sidebar toggle
    const sidebar = document.getElementById("studentSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    document.getElementById("sidebarToggle")?.addEventListener("click", () => {
        sidebar.classList.toggle("open");
        backdrop.classList.toggle("show");
    });
    backdrop?.addEventListener("click", () => {
        sidebar.classList.remove("open");
        backdrop.classList.remove("show");
    });

    // Give Attendance (Self Check-In)
    document.getElementById("giveAttendanceForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const classId = document.getElementById("attGiveClass").value;
        const dateVal = document.getElementById("attGiveDate").value;
        if (!classId) {
            showAlert("You are not enrolled in any class yet.", "warning");
            return;
        }
        try {
            const res = await apiFetch("/api/student/attendance", {
                method: "POST",
                body: JSON.stringify({ class_id: classId, date: dateVal }),
            });
            showAlert(res.message);
            await Promise.all([loadAttendance(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // Attendance Filters
    document.getElementById("attFilterClass")?.addEventListener("change", loadAttendance);
    document.getElementById("attFilterDate")?.addEventListener("change", loadAttendance);
    document.getElementById("attClearFilter")?.addEventListener("click", () => {
        document.getElementById("attFilterClass").value = "";
        document.getElementById("attFilterDate").value = "";
        loadAttendance();
    });

    // Other Filters
    document.getElementById("asgFilterClass")?.addEventListener("change", renderAssignments);
    document.getElementById("asgFilterStatus")?.addEventListener("change", renderAssignments);
    document.getElementById("noteFilterClass")?.addEventListener("change", renderNotes);
    document.getElementById("noteSearch")?.addEventListener("input", renderNotes);
    document.getElementById("markFilterClass")?.addEventListener("change", renderExamMarks);
    document.getElementById("markSearch")?.addEventListener("input", renderExamMarks);
    document.getElementById("noticeFilterSource")?.addEventListener("change", renderNotices);
    document.getElementById("noticeFilterClass")?.addEventListener("change", renderNotices);

    // Submit Assignment Form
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
            await Promise.all([loadAssignments(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    loadAllData();
});
