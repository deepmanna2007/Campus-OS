// Campus OS — Student Dashboard & Class Workspace Controller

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
    structuredTimetable: null,
    timetableNotifs: [],
};

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatTime12(hhmm) {
    if (!hhmm || !String(hhmm).includes(":")) return hhmm || "";
    const [hStr, mStr] = String(hhmm).split(":");
    let h = parseInt(hStr, 10);
    const suffix = h >= 12 ? "PM" : "AM";
    if (h === 0) h = 12;
    else if (h > 12) h -= 12;
    return `${String(h).padStart(2, "0")}:${mStr} ${suffix}`;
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

async function loadStudentTimetableNotifications(autoMarkReadAfterShow = false) {
    try {
        const res = await apiFetch("/api/timetable/notifications");
        state.timetableNotifs = res.notifications || [];
        const unreadCount = res.unread_count || 0;

        if (state.page === "student-dashboard") {
            renderStudentTimetableAlerts(unreadCount);
        } else if (state.page === "student-notices") {
            renderStudentTimetableNoticesSection();
        }

        // Automatically mark unread notifications as read once displayed so they never repeat on future logins
        if (autoMarkReadAfterShow && unreadCount > 0) {
            apiFetch("/api/timetable/notifications/mark-read", {
                method: "POST",
                body: JSON.stringify({}),
            }).catch(() => { });
        }
    } catch {
        // Non-blocking
    }
}

async function loadStudentStructuredTimetable() {
    const host = document.getElementById("stuCollegeRoutineHost");
    if (!host) return;
    const dateInput = document.getElementById("stuTimetableDate");
    const urlDate = new URLSearchParams(window.location.search).get("date") || "";
    const defaultDate = /^\d{4}-\d{2}-\d{2}$/.test(urlDate)
        ? urlDate
        : new Date().toISOString().split("T")[0];
    if (dateInput && !dateInput.value) dateInput.value = defaultDate;
    const dateVal = dateInput?.value || defaultDate;
    try {
        state.structuredTimetable = await apiFetch(`/api/student/timetable?date=${encodeURIComponent(dateVal)}`);
        renderStudentStructuredTimetable();
    } catch (err) {
        host.innerHTML = `<p class="text-danger small mb-0">${escapeHtml(err.message)}</p>`;
    }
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
            <div class="profile-item"><small>Year / Semester / Section</small><strong>${p.year ? `Year ${p.year}` : "-"} / ${p.semester ? `Sem ${p.semester}` : "-"}${p.section ? ` (${escapeHtml(p.section)})` : ""}</strong></div>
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
    const latest = (notices || []).slice(0, 3);
    if (!latest.length) {
        container.innerHTML = `<p class="text-muted small mb-0">No notices available yet.</p>`;
        return;
    }
    container.innerHTML = latest
        .map(
            (n) => `
            <div class="border-bottom py-2">
                <div class="d-flex justify-content-between align-items-start gap-2">
                    <strong class="small text-dark">${escapeHtml(n.title)}</strong>
                    <span class="badge ${n.source === "Admin" ? "bg-warning-subtle text-dark" : "bg-primary-subtle text-primary"}">
                        ${escapeHtml(n.is_timetable ? n.target_audience || "Timetable" : n.source)}
                    </span>
                </div>
                <p class="small text-muted mb-1">${escapeHtml(n.content)}</p>
                <div class="d-flex justify-content-between align-items-center gap-2">
                    <small class="text-secondary">${escapeHtml(n.posted_by)} &bull; ${escapeHtml(n.created_at)}</small>
                    ${n.is_timetable
                    ? `<a href="${escapeHtml(n.timetable_url || "/student/routines")}" class="small fw-semibold text-decoration-none">${n.is_exam_schedule ? "View Exam Schedule" : "View Timetable"} &rarr;</a>`
                    : ""
                }
                </div>
            </div>
        `
        )
        .join("");
}

async function refreshOverviewNotices() {
    try {
        const notices = await apiFetch("/api/student/admin-notices");
        renderOverviewNotices((notices || []).slice(0, 3));
    } catch {
        // Silent background refresh
    }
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
                    ${a.file_url
                    ? `<a href="${escapeHtml(a.file_url)}" target="_blank" class="btn btn-sm btn-outline-secondary">
                                   <i class="bi bi-download me-1"></i>${escapeHtml(a.file_name)}
                               </a>`
                    : `<span class="text-muted small">None</span>`
                }
                </td>
                <td>
                    ${a.submitted
                    ? `<span class="badge bg-success-subtle text-success">Submitted</span>
                               <div class="small text-muted mt-1">${escapeHtml(a.submission.submitted_at)}</div>
                               ${a.submission.file_url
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
                    ${m.copy_file_url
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
            <div class="col-12">
                <div class="notice-card ${n.source === "Admin" ? "notice-admin" : "notice-faculty"}">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge ${n.source === "Admin" ? "bg-warning-subtle text-dark" : "bg-primary-subtle text-primary"}">
                            ${n.source === "Admin" ? escapeHtml(n.target_audience || "Admin") : escapeHtml(n.class_label || "Class Faculty")}
                        </span>
                    </div>
                    <p class="notice-card-content mb-3">${escapeHtml(n.content)}</p>
                    <div class="d-flex justify-content-between align-items-center gap-2 pt-2 border-top small text-muted">
                        <span>${escapeHtml(n.posted_by)} &bull; ${escapeHtml(n.created_at)}</span>
                        ${n.is_timetable
                    ? `<a href="${escapeHtml(n.timetable_url || "/student/routines")}" class="fw-semibold text-decoration-none">${n.is_exam_schedule ? "View Exam Schedule" : "View Timetable"} &rarr;</a>`
                    : ""
                }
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
            `${r.exam_name} ${r.subject_code || ""} ${r.subject} ${r.exam_date} ${r.room_no} ${(r.faculty_names || []).join(" ")}`.toLowerCase().includes(examQuery)
        );

        const fmt12 = (t) => {
            if (!t || !String(t).includes(":")) return t || "";
            const [hStr, mStr] = String(t).split(":");
            const h = parseInt(hStr, 10);
            if (Number.isNaN(h)) return t;
            const suffix = h >= 12 ? "PM" : "AM";
            const h12 = h % 12 === 0 ? 12 : h % 12;
            return `${String(h12).padStart(2, "0")}:${mStr} ${suffix}`;
        };

        if (!examRows.length) {
            erBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No exam routine published by Admin yet.</td></tr>`;
        } else {
            erBody.innerHTML = examRows
                .map((r) => {
                    const subjLabel = r.subject_code ? `${r.subject_code} — ${r.subject}` : r.subject;
                    const facText = (r.faculty_names || []).length
                        ? r.faculty_names.map((fn) => `<span class="badge bg-primary-subtle text-primary me-1">${escapeHtml(fn)}</span>`).join("")
                        : `<span class="text-muted small">-</span>`;
                    return `
                    <tr>
                        <td class="fw-semibold">${escapeHtml(r.exam_name)}</td>
                        <td>
                            <div class="fw-semibold text-dark">${escapeHtml(subjLabel)}</div>
                            ${r.section ? `<small class="text-muted">${escapeHtml(r.section)}</small>` : ""}
                        </td>
                        <td class="fw-semibold">${escapeHtml(r.exam_date)}</td>
                        <td class="text-nowrap">${escapeHtml(fmt12(r.start_time))} &ndash; ${escapeHtml(fmt12(r.end_time))}</td>
                        <td>${escapeHtml(r.room_no || "-")}</td>
                        <td>${facText}</td>
                    </tr>
                `;
                })
                .join("");
        }
    }
}

function renderStudentTimetableAlerts(unreadCount) {
    const banner = document.getElementById("studentTimetableAlerts");
    if (!banner) return;
    const items = state.timetableNotifs.filter((n) => !n.is_read).slice(0, 5);
    if (!items.length) {
        banner.hidden = true;
        banner.innerHTML = "";
        return;
    }

    banner.hidden = false;
    banner.innerHTML = `
        <div class="saas-card border-warning-subtle" style="border-left: 4px solid #f59e0b;">
            <div class="saas-card-header bg-warning-subtle bg-opacity-25">
                <h2 class="saas-card-title text-dark">
                    <i class="bi bi-bell-fill text-warning me-2"></i>
                    New Timetable Notification${unreadCount === 1 ? "" : `s (${unreadCount})`}
                </h2>
                <div class="d-flex gap-2">
                    <a href="/student/routines" class="btn btn-sm btn-warning text-dark fw-semibold">View Timetable</a>
                    <a href="/student/notices" class="btn btn-sm btn-outline-secondary">All Notices</a>
                    <button type="button" class="btn btn-sm btn-outline-secondary" onclick="markStudentTimetableNotifsRead()">
                        Dismiss
                    </button>
                </div>
            </div>
            <div class="saas-card-body py-2">
                ${items
            .map((n) => {
                const cls =
                    n.change_type === "cancelled"
                        ? "tt-notif-cancelled"
                        : n.change_type === "substitute"
                            ? "tt-notif-substitute"
                            : "tt-notif-update";
                return `
                        <div class="tt-notif-item ${cls}">
                            <div class="d-flex justify-content-between align-items-start gap-2">
                                <strong class="small text-dark">${escapeHtml(n.title)}</strong>
                                <span class="badge bg-light text-secondary border">${escapeHtml(n.affected_date || n.created_at)}</span>
                            </div>
                            <div class="small text-secondary mt-1">${escapeHtml(n.message)}</div>
                        </div>`;
            })
            .join("")}
            </div>
        </div>
    `;
}

function renderStudentTimetableNoticesSection() {
    const card = document.getElementById("studentTimetableNoticesCard");
    const container = document.getElementById("studentTimetableNoticesContainer");
    if (!card || !container) return;

    const searchQuery = (document.getElementById("adminNoticeSearch")?.value || "").toLowerCase();
    const rows = (state.timetableNotifs || []).filter((n) => {
        if (!searchQuery) return true;
        return `${n.title} ${n.message} ${n.affected_date} ${n.change_type}`.toLowerCase().includes(searchQuery);
    });

    if (!rows.length) {
        card.hidden = !(state.timetableNotifs || []).length;
        if (!card.hidden) {
            container.innerHTML = `<div class="col-12 text-center text-muted py-3 small">No matching timetable notifications.</div>`;
        }
        return;
    }

    card.hidden = false;
    container.innerHTML = rows
        .map((n) => {
            const typeBadge =
                n.change_type === "cancelled"
                    ? `<span class="badge bg-danger-subtle text-danger">Cancelled</span>`
                    : n.change_type === "substitute"
                        ? `<span class="badge bg-warning-subtle text-dark">Substitute</span>`
                        : n.change_type === "published"
                            ? `<span class="badge bg-success-subtle text-success">Published</span>`
                            : `<span class="badge bg-primary-subtle text-primary">Updated</span>`;
            const newBadge = !n.is_read ? `<span class="badge bg-warning text-dark ms-1">New</span>` : "";
            const dayTag = n.affected_date ? ` &bull; Affected: <strong>${escapeHtml(n.affected_date)}</strong>` : "";
            return `
                <div class="col-12">
                    <div class="notice-card notice-admin">
                        <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                            <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}${newBadge}</h3>
                            ${typeBadge}
                        </div>
                        <p class="notice-card-content mb-3">${escapeHtml(n.message)}</p>
                        <div class="pt-2 border-top small text-muted">
                            Administration &bull; ${escapeHtml(n.created_at)}${dayTag}
                        </div>
                    </div>
                </div>
            `;
        })
        .join("");
}

function renderStudentStructuredTimetable() {
    const data = state.structuredTimetable;
    const card = document.getElementById("stuOfficialTimetableCard");
    const host = document.getElementById("stuCollegeRoutineHost");
    const legacyCard = document.getElementById("stuLegacyRoutineCard");
    const changesBanner = document.getElementById("stuDailyChangesBanner");
    const dayBadge = document.getElementById("stuSelectedDayBadge");
    const metaEl = document.getElementById("stuTimetableMeta");
    if (!card || !host || !data) return;

    const timetables = data.timetables || [];
    if (!timetables.length) {
        card.hidden = true;
        if (legacyCard) legacyCard.hidden = false;
        if (changesBanner) changesBanner.hidden = true;
        return;
    }

    card.hidden = false;
    if (legacyCard) legacyCard.hidden = true;
    if (dayBadge) {
        dayBadge.textContent = `${data.day_of_week || ""} • ${data.date}`;
    }

    // Collect daily temporary overrides (substitutions/cancellations) for the selected date
    const allChanges = [];
    timetables.forEach((tt) => {
        (tt.daily_changes || []).forEach((ch) => {
            allChanges.push({ ...ch, timetable_title: tt.title });
        });
    });

    if (changesBanner) {
        if (!allChanges.length) {
            changesBanner.hidden = true;
            changesBanner.innerHTML = "";
        } else {
            changesBanner.hidden = false;
            changesBanner.innerHTML = `
                <div class="saas-card border-warning" style="border-left: 4px solid #d97706;">
                    <div class="saas-card-header bg-warning-subtle bg-opacity-50">
                        <h2 class="saas-card-title text-dark">
                            <i class="bi bi-exclamation-triangle-fill text-warning me-2"></i>
                            Daily Schedule Changes for ${escapeHtml(data.day_of_week)} (${escapeHtml(data.date)})
                        </h2>
                        <span class="badge bg-dark">${allChanges.length} change${allChanges.length === 1 ? "" : "s"}</span>
                    </div>
                    <div class="saas-card-body py-2">
                        ${allChanges
                    .map((ch) => {
                        const ov = ch.override;
                        const isCanc = ov.action === "Cancelled";
                        return `
                                <div class="tt-notif-item ${isCanc ? "tt-notif-cancelled" : "tt-notif-substitute"}">
                                    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                        <div>
                                            <span class="badge ${isCanc ? "bg-danger" : "bg-warning text-dark"} me-2">${escapeHtml(ov.action.toUpperCase())}</span>
                                            <strong class="small">${escapeHtml(ch.subject_code ? `${ch.subject_code} — ` : "")}${escapeHtml(ch.subject_name)}</strong>
                                            <span class="small text-muted ms-1">(${escapeHtml(ch.section_code)} &bull; P${ch.period_number} ${escapeHtml(formatTime12(ch.start_time))} - ${escapeHtml(formatTime12(ch.end_time))})</span>
                                        </div>
                                        <span class="small fw-semibold">
                                            ${isCanc
                                ? `Cancelled${ov.reason ? ` — ${escapeHtml(ov.reason)}` : ""}`
                                : `Conducted by <span class="text-primary">${escapeHtml(ov.substitute_faculty_name)}</span> (instead of ${escapeHtml(ov.original_faculty_name)})${ov.new_room_no ? ` • Room ${escapeHtml(ov.new_room_no)}` : ""}`
                            }
                                        </span>
                                    </div>
                                </div>`;
                    })
                    .join("")}
                    </div>
                </div>
            `;
        }
    }

    if (metaEl) {
        metaEl.textContent = `Latest Published Routine: ${timetables.map((t) => `${t.branch} Sem ${t.semester}`).join(" • ")}`;
    }

    const dayShort = (d) => String(d || "").slice(0, 3).toUpperCase();

    // Reuse the EXACT same box-shaped structure, classes, borders, spacing & print layout as Admin!
    host.innerHTML = timetables
        .map((tt) => {
            const days = tt.working_days || [];
            const periods = [...(tt.periods || [])].sort((a, b) => Number(a.number) - Number(b.number));
            const sections = tt.sections || [];
            const entries = tt.entries || [];

            const entryStartMap = {};
            const coveredMap = {};
            entries.forEach((e) => {
                const key = `${e.section_code}|${e.day_of_week}|${e.period_number}`;
                entryStartMap[key] = e;
                const span = Math.max(1, Number(e.span || 1));
                for (let offset = 1; offset < span; offset++) {
                    coveredMap[`${e.section_code}|${e.day_of_week}|${Number(e.period_number) + offset}`] = true;
                }
            });

            const totalBodyRows = sections.length * days.length;
            const breakRendered = {};

            const periodHeadersHtml = periods
                .map(
                    (p) => `
                    <th>
                        <span class="routine-period-num">${p.number}</span>
                        <span class="routine-period-time">${escapeHtml(formatTime12(p.start))} - ${escapeHtml(formatTime12(p.end))}</span>
                    </th>
                `
                )
                .join("");

            let tbodyHtml = "";
            sections.forEach((sec) => {
                days.forEach((day, dIdx) => {
                    const isSelectedDay = day === data.day_of_week;
                    tbodyHtml += `<tr>`;
                    if (dIdx === 0) {
                        const secRoom = sec.room_no || sec.home_room || "";
                        tbodyHtml += `
                            <td class="routine-section-cell" rowspan="${days.length}">
                                <span class="routine-section-vertical">
                                    ${escapeHtml(tt.branch)} ${tt.semester ? `SEM-${tt.semester}` : ""}<br>
                                    ${escapeHtml(sec.code)} ${secRoom ? escapeHtml(secRoom) : ""}
                                </span>
                            </td>
                        `;
                    }
                    tbodyHtml += `<td class="routine-day-cell${isSelectedDay ? " text-primary" : ""}">${escapeHtml(dayShort(day))}</td>`;

                    periods.forEach((p) => {
                        const pNum = Number(p.number);
                        if (p.is_break) {
                            if (!breakRendered[pNum]) {
                                breakRendered[pNum] = true;
                                tbodyHtml += `<td class="routine-break-cell" rowspan="${totalBodyRows}">${escapeHtml((p.label || p.break_label || "LUNCH").toUpperCase())}</td>`;
                            }
                            return;
                        }

                        const cellKey = `${sec.code}|${day}|${pNum}`;
                        if (coveredMap[cellKey]) return;

                        const e = entryStartMap[cellKey];
                        if (!e) {
                            tbodyHtml += `<td class="routine-slot-cell readonly-cell cell-empty">&mdash;</td>`;
                            return;
                        }

                        const span = Math.max(1, Number(e.span || 1));
                        const ov = e.override;
                        let cellClass = "routine-slot-cell readonly-cell";
                        if (e.session_type === "Practical") cellClass += " cell-practical";
                        else if (e.session_type === "Activity") cellClass += " cell-activity";

                        let overrideBadgeHtml = "";
                        let facDisplay = e.faculty_id
                            ? escapeHtml(e.faculty_short || e.faculty_name)
                            : `<span class="text-muted fst-italic">Unassigned</span>`;
                        let roomDisplay = e.room_no ? `<div class="slot-room">${escapeHtml(e.room_no)}</div>` : "";
                        let strikeClass = "";

                        if (ov && ov.action === "Cancelled") {
                            cellClass += " cell-cancelled";
                            strikeClass = "slot-strike";
                            overrideBadgeHtml = `<div class="slot-override-badge badge-cancel">Cancelled</div>`;
                        } else if (ov && ov.action === "Substitute") {
                            cellClass += " cell-substituted";
                            facDisplay = `<span class="slot-strike text-muted">${escapeHtml(e.faculty_short || e.faculty_name)}</span><br><strong class="text-warning-emphasis">${escapeHtml(ov.substitute_faculty_name)}</strong>`;
                            if (ov.new_room_no) {
                                roomDisplay = `<div class="slot-room">${escapeHtml(ov.new_room_no)}</div>`;
                            }
                            overrideBadgeHtml = `<div class="slot-override-badge badge-sub">Substituted</div>`;
                        }

                        tbodyHtml += `
                            <td class="${cellClass}" colspan="${span}">
                                <div class="${strikeClass}">
                                    <div class="slot-code">${escapeHtml(e.subject_code || e.subject_name)}</div>
                                    ${e.subject_code && e.subject_name && e.subject_name !== e.subject_code ? `<div class="slot-name">${escapeHtml(e.subject_name)}</div>` : ""}
                                    <div class="slot-faculty">${facDisplay}</div>
                                    ${roomDisplay}
                                </div>
                                ${overrideBadgeHtml}
                            </td>
                        `;
                    });

                    tbodyHtml += `</tr>`;
                });
            });

            return `
                <div class="routine-sheet mb-4">
                    <div class="routine-sheet-header">
                        <h3>Campus OS &mdash; Official Class Timetable</h3>
                        <div class="routine-sheet-meta">
                            Department: ${escapeHtml(tt.branch)} &bull; Year ${tt.year} &bull; Semester ${tt.semester} (${escapeHtml(tt.term || "Odd")} Sem)
                            &bull; Academic Year: ${escapeHtml(tt.academic_year)}
                        </div>
                    </div>
                    <div class="table-responsive">
                        <table class="college-routine-table">
                            <thead>
                                <tr>
                                    <th style="width: 78px;">${escapeHtml((tt.term || "ODD").toUpperCase())}<br>SEM</th>
                                    <th style="width: 58px;">Time &rarr;<br>Day &darr;</th>
                                    ${periodHeadersHtml}
                                </tr>
                            </thead>
                            <tbody>${tbodyHtml}</tbody>
                        </table>
                    </div>
                    <div class="routine-print-footer">
                        <div>Chairman, TTC</div>
                        <div>HOD (${escapeHtml(tt.branch)})</div>
                        <div>Principal</div>
                    </div>
                </div>
            `;
        })
        .join("");
}

window.markStudentTimetableNotifsRead = async function () {
    try {
        await apiFetch("/api/timetable/notifications/mark-read", {
            method: "POST",
            body: JSON.stringify({}),
        });
        const banner = document.getElementById("studentTimetableAlerts");
        if (banner) {
            banner.hidden = true;
            banner.innerHTML = "";
        }
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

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
    document.getElementById("adminNoticeSearch")?.addEventListener("input", () => {
        renderNotices();
        renderStudentTimetableNoticesSection();
    });
    document.getElementById("examRoutineSearch")?.addEventListener("input", renderRoutines);
    document.getElementById("stuTimetableDate")?.addEventListener("change", loadStudentStructuredTimetable);
    document.getElementById("btnStuPrintRoutine")?.addEventListener("click", () => window.print());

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
            // Dynamically refresh latest 3 notices when new notices arrive
            setInterval(() => {
                if (document.visibilityState === "visible") {
                    refreshOverviewNotices();
                }
            }, 15000);
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "visible") {
                    refreshOverviewNotices();
                }
            });
        } else if (state.page === "student-class") {
            await Promise.all([
                loadAttendance(),
                loadAssignments(),
                loadNotes(),
                loadExamMarks(),
                loadNotices(),
            ]);
        } else if (state.page === "student-notices") {
            await loadNotices();
            // Mark unread student notices & timetable notifications as read once opened
            apiFetch("/api/notifications/mark-all-read", { method: "POST", body: JSON.stringify({}) })
                .then(() => {
                    if (typeof window.refreshCampusNotifications === "function") {
                        window.refreshCampusNotifications();
                    }
                })
                .catch(() => { });
        } else if (state.page === "student-routines") {
            await Promise.all([loadStudentStructuredTimetable(), loadRoutines()]);
            // Silently mark unread timetable notifications as read once student views the updated timetable
            apiFetch("/api/timetable/notifications/mark-read", {
                method: "POST",
                body: JSON.stringify({}),
            }).catch(() => { });
        }
    } catch (err) {
        showAlert(err.message, "danger");
    }
});
