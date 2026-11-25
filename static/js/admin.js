// Campus OS — Admin Dashboard Controller

const state = {
    faculty: [],
    students: [],
    classes: [],
    classRoutines: [],
    examRoutines: [],
    notices: [],
    attendance: { stats: {}, student_summary: [], records: [] },
};

const SECTION_TITLES = {
    overview: "Overview",
    faculty: "Faculty Profiles",
    students: "Student Profiles",
    classes: "Classes & Assignments",
    "class-routine": "Class Routine",
    "exam-routine": "Exam Routine",
    attendance: "Attendance Data",
    notices: "Notices",
};

// Utility: Safe HTML escaping
function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// Utility: API fetch wrapper
async function apiFetch(url, options = {}) {
    const config = {
        headers: { "Content-Type": "application/json" },
        ...options,
    };
    const response = await fetch(url, config);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status})`);
    }
    return data;
}

// Utility: Show inline alert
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

// Navigation between sidebar sections
function switchSection(sectionName) {
    document.querySelectorAll(".admin-section").forEach((sec) => {
        const active = sec.id === `section-${sectionName}`;
        sec.hidden = !active;
        sec.classList.toggle("active", active);
    });

    document.querySelectorAll(".sidebar-link").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.section === sectionName);
    });

    const titleEl = document.getElementById("pageTitle");
    if (titleEl) {
        titleEl.textContent = SECTION_TITLES[sectionName] || "Admin Dashboard";
    }

    // Close mobile sidebar if open
    document.getElementById("adminSidebar")?.classList.remove("open");
    document.getElementById("sidebarBackdrop")?.classList.remove("show");
}

// ================= LOADERS =================

async function loadOverview() {
    const data = await apiFetch("/api/admin/overview");
    document.getElementById("statFaculty").textContent = data.counts.faculty;
    document.getElementById("statStudents").textContent = data.counts.students;
    document.getElementById("statClasses").textContent = data.counts.classes;
    document.getElementById("statAttendanceRate").textContent = `${data.counts.attendance_rate}%`;

    const list = document.getElementById("overviewNoticesList");
    if (!data.recent_notices.length) {
        list.innerHTML = `<p class="text-muted mb-0">No notices published yet.</p>`;
        return;
    }
    list.innerHTML = data.recent_notices
        .map(
            (n) => `
            <div class="d-flex justify-content-between align-items-start border-bottom py-2">
                <div>
                    <div class="fw-semibold text-dark">${escapeHtml(n.title)}</div>
                    <small class="text-muted">${escapeHtml(n.created_at)}</small>
                </div>
                <span class="badge bg-secondary-subtle text-secondary">${escapeHtml(n.target_audience)}</span>
            </div>
        `
        )
        .join("");
}

async function loadFaculty() {
    state.faculty = await apiFetch("/api/admin/faculty");
    renderFacultyTable();
    populateDropdowns();
}

async function loadStudents() {
    state.students = await apiFetch("/api/admin/students");
    renderStudentsTable();
}

async function loadClasses() {
    state.classes = await apiFetch("/api/admin/classes");
    renderClassesTable();
    populateDropdowns();
}

async function loadClassRoutines() {
    state.classRoutines = await apiFetch("/api/admin/class-routines");
    renderClassRoutineTable();
}

async function loadExamRoutines() {
    state.examRoutines = await apiFetch("/api/admin/exam-routines");
    renderExamRoutineTable();
}

async function loadAttendance() {
    const classId = document.getElementById("attFilterClass")?.value || "";
    const dateVal = document.getElementById("attFilterDate")?.value || "";
    const params = new URLSearchParams();
    if (classId) params.set("class_id", classId);
    if (dateVal) params.set("date", dateVal);
    const qs = params.toString() ? `?${params.toString()}` : "";

    state.attendance = await apiFetch(`/api/admin/attendance${qs}`);
    renderAttendance();
}

async function loadNotices() {
    state.notices = await apiFetch("/api/admin/notices");
    renderNotices();
}

async function loadAllData() {
    try {
        await Promise.all([
            loadOverview(),
            loadFaculty(),
            loadStudents(),
            loadClasses(),
            loadClassRoutines(),
            loadExamRoutines(),
            loadAttendance(),
            loadNotices(),
        ]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
}

// Populate shared Class & Faculty select dropdowns
function populateDropdowns() {
    const facultyOptions =
        `<option value="">-- Unassigned --</option>` +
        state.faculty
            .map((f) => `<option value="${f.id}">${escapeHtml(f.name)} (ID: ${f.id})</option>`)
            .join("");

    ["classFaculty", "assignFacultySelect", "crFaculty"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = el.value;
            el.innerHTML = facultyOptions;
            if (current) el.value = current;
        }
    });

    const classFilterOptions =
        `<option value="">All Classes</option>` +
        state.classes
            .map((c) => `<option value="${c.id}">${escapeHtml(c.class_code)} - ${escapeHtml(c.class_name)}</option>`)
            .join("");

    ["crFilterClass", "erFilterClass", "attFilterClass"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = el.value;
            el.innerHTML = classFilterOptions;
            if (current) el.value = current;
        }
    });

    const classRequiredOptions = state.classes.length
        ? state.classes
              .map((c) => `<option value="${c.id}">${escapeHtml(c.class_code)} - ${escapeHtml(c.class_name)}</option>`)
              .join("")
        : `<option value="">No classes created yet</option>`;

    ["crClass", "erClass", "attMarkClass"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = el.value;
            el.innerHTML = classRequiredOptions;
            if (current) el.value = current;
        }
    });
}

// ================= RENDERERS =================

function renderFacultyTable() {
    const q = (document.getElementById("facultySearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("facultyTableBody");
    const rows = state.faculty.filter((f) =>
        `${f.id} ${f.name} ${f.email} ${f.department} ${f.designation} ${f.phoneno}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No faculty profiles found.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (f) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${f.id}</span></td>
                <td class="fw-semibold">${escapeHtml(f.name)}</td>
                <td>${escapeHtml(f.email)}</td>
                <td>${escapeHtml(f.phoneno || "-")}</td>
                <td>${escapeHtml(f.department || "-")}</td>
                <td>${escapeHtml(f.designation || "-")}</td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditFaculty(${f.id})">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteFaculty(${f.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderStudentsTable() {
    const q = (document.getElementById("studentSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("studentTableBody");
    const rows = state.students.filter((s) =>
        `${s.id} ${s.name} ${s.email} ${s.department} ${s.phoneno}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No student profiles found.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (s) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${s.id}</span></td>
                <td class="fw-semibold">${escapeHtml(s.name)}</td>
                <td>${escapeHtml(s.email)}</td>
                <td>${escapeHtml(s.department || "-")}</td>
                <td>${s.year ? `Year ${s.year}` : "-"} / ${s.semester ? `Sem ${s.semester}` : "-"}</td>
                <td>${escapeHtml(s.phoneno || "-")}</td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditStudent(${s.id})">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteStudent(${s.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderClassesTable() {
    const q = (document.getElementById("classSearch")?.value || "").toLowerCase();
    const tbody = document.getElementById("classTableBody");
    const rows = state.classes.filter((c) =>
        `${c.class_code} ${c.class_name} ${c.department} ${c.faculty_name} ${c.room_no}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No classes created yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (c) => `
            <tr>
                <td><span class="badge bg-primary-subtle text-primary">${escapeHtml(c.class_code)}</span></td>
                <td class="fw-semibold">${escapeHtml(c.class_name)}</td>
                <td>${escapeHtml(c.department || "-")} ${c.semester ? `(Sem ${c.semester})` : ""}</td>
                <td>${escapeHtml(c.room_no || "-")}</td>
                <td>${escapeHtml(c.faculty_name)}</td>
                <td><span class="badge bg-success-subtle text-success">${c.student_count} enrolled</span></td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-success me-1" onclick="openAssignClass(${c.id})" title="Assign Faculty & Students">
                        <i class="bi bi-people"></i> Assign
                    </button>
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditClass(${c.id})">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteClass(${c.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderClassRoutineTable() {
    const classFilter = document.getElementById("crFilterClass")?.value || "";
    const dayFilter = document.getElementById("crFilterDay")?.value || "";
    const tbody = document.getElementById("classRoutineTableBody");

    const rows = state.classRoutines.filter((r) => {
        if (classFilter && String(r.class_id) !== classFilter) return false;
        if (dayFilter && r.day_of_week !== dayFilter) return false;
        return true;
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No class routine entries found.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (r) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(r.class_label)}</td>
                <td><span class="badge bg-light text-dark border">${escapeHtml(r.day_of_week)}</span></td>
                <td>${escapeHtml(r.start_time)} &ndash; ${escapeHtml(r.end_time)}</td>
                <td>${escapeHtml(r.subject)}</td>
                <td>${escapeHtml(r.faculty_name)}</td>
                <td>${escapeHtml(r.room_no || "-")}</td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditClassRoutine(${r.id})">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteClassRoutine(${r.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderExamRoutineTable() {
    const classFilter = document.getElementById("erFilterClass")?.value || "";
    const tbody = document.getElementById("examRoutineTableBody");
    const rows = state.examRoutines.filter((r) => !classFilter || String(r.class_id) === classFilter);

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No exam routine entries found.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (r) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(r.exam_name)}</td>
                <td>${escapeHtml(r.class_label)}</td>
                <td>${escapeHtml(r.subject)}</td>
                <td>${escapeHtml(r.exam_date)}</td>
                <td>${escapeHtml(r.start_time)} &ndash; ${escapeHtml(r.end_time)}</td>
                <td>${escapeHtml(r.room_no || "-")}</td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditExamRoutine(${r.id})">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteExamRoutine(${r.id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderAttendance() {
    const { stats, records, student_summary } = state.attendance;
    document.getElementById("attTotal").textContent = stats.total || 0;
    document.getElementById("attPresent").textContent = stats.present || 0;
    document.getElementById("attAbsent").textContent = stats.absent || 0;
    document.getElementById("attPercent").textContent = `${stats.percentage || 0}%`;

    const tbody = document.getElementById("attendanceTableBody");
    if (!records.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No attendance records found for the selected filter.</td></tr>`;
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
                    <td class="text-end">
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteAttendanceRecord(${r.id})">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>
            `
            )
            .join("");
    }

    const sumBody = document.getElementById("attendanceSummaryBody");
    if (!student_summary.length) {
        sumBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-3">No attendance summary available yet.</td></tr>`;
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

function renderNotices() {
    const filter = document.getElementById("noticeFilterAudience")?.value || "";
    const container = document.getElementById("noticesContainer");
    const rows = state.notices.filter((n) => !filter || n.target_audience === filter);

    if (!rows.length) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">No notices published yet.</div>`;
        return;
    }

    container.innerHTML = rows
        .map(
            (n) => `
            <div class="col-md-6">
                <div class="notice-card">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge bg-primary-subtle text-primary">${escapeHtml(n.target_audience)}</span>
                    </div>
                    <p class="notice-card-content mb-3">${escapeHtml(n.content)}</p>
                    <div class="d-flex justify-content-between align-items-center pt-2 border-top small text-muted">
                        <span>${escapeHtml(n.posted_by)} &bull; ${escapeHtml(n.created_at)}</span>
                        <div>
                            <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditNotice(${n.id})">
                                <i class="bi bi-pencil"></i>
                            </button>
                            <button class="btn btn-sm btn-outline-danger" onclick="deleteNotice(${n.id})">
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

// ================= CRUD ACTIONS =================

// --- FACULTY ---
function openAddFaculty() {
    document.getElementById("facultyForm").reset();
    document.getElementById("facultyEditId").value = "";
    document.getElementById("facultyIdGroup").hidden = false;
    document.getElementById("facultyModalTitle").textContent = "Add Faculty Profile";
    document.getElementById("facultyPasswordLabel").textContent = "Password *";
    document.getElementById("facultyPassword").required = true;
    getModal("facultyModal").show();
}

window.openEditFaculty = function (id) {
    const f = state.faculty.find((x) => x.id === id);
    if (!f) return;
    document.getElementById("facultyEditId").value = f.id;
    document.getElementById("facultyIdGroup").hidden = true;
    document.getElementById("facultyModalTitle").textContent = `Edit Faculty (#${f.id})`;
    document.getElementById("facultyName").value = f.name;
    document.getElementById("facultyEmail").value = f.email;
    document.getElementById("facultyPhone").value = f.phoneno;
    document.getElementById("facultyDept").value = f.department;
    document.getElementById("facultyDesignation").value = f.designation;
    document.getElementById("facultyPassword").value = "";
    document.getElementById("facultyPassword").required = false;
    document.getElementById("facultyPasswordLabel").textContent = "New Password (leave blank to keep current)";
    getModal("facultyModal").show();
};

window.deleteFaculty = async function (id) {
    if (!confirm(`Delete faculty profile #${id}?`)) return;
    try {
        const res = await apiFetch(`/api/admin/faculty/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadFaculty(), loadClasses(), loadClassRoutines(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

// --- STUDENTS ---
function openAddStudent() {
    document.getElementById("studentForm").reset();
    document.getElementById("studentEditId").value = "";
    document.getElementById("studentIdGroup").hidden = false;
    document.getElementById("studentModalTitle").textContent = "Add Student Profile";
    document.getElementById("studentPasswordLabel").textContent = "Password *";
    document.getElementById("studentPassword").required = true;
    getModal("studentModal").show();
}

window.openEditStudent = function (id) {
    const s = state.students.find((x) => x.id === id);
    if (!s) return;
    document.getElementById("studentEditId").value = s.id;
    document.getElementById("studentIdGroup").hidden = true;
    document.getElementById("studentModalTitle").textContent = `Edit Student (#${s.id})`;
    document.getElementById("studentName").value = s.name;
    document.getElementById("studentEmail").value = s.email;
    document.getElementById("studentPhone").value = s.phoneno;
    document.getElementById("studentDept").value = s.department;
    document.getElementById("studentYear").value = s.year ?? "";
    document.getElementById("studentSemester").value = s.semester ?? "";
    document.getElementById("studentPassword").value = "";
    document.getElementById("studentPassword").required = false;
    document.getElementById("studentPasswordLabel").textContent = "New Password (leave blank to keep current)";
    getModal("studentModal").show();
};

window.deleteStudent = async function (id) {
    if (!confirm(`Delete student profile #${id}?`)) return;
    try {
        const res = await apiFetch(`/api/admin/students/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadStudents(), loadClasses(), loadAttendance(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

// --- CLASSES & ASSIGNMENTS ---
function openAddClass() {
    document.getElementById("classForm").reset();
    document.getElementById("classEditId").value = "";
    document.getElementById("classModalTitle").textContent = "Create Class";
    getModal("classModal").show();
}

window.openEditClass = function (id) {
    const c = state.classes.find((x) => x.id === id);
    if (!c) return;
    document.getElementById("classEditId").value = c.id;
    document.getElementById("classModalTitle").textContent = `Edit Class (${c.class_code})`;
    document.getElementById("classCode").value = c.class_code;
    document.getElementById("className").value = c.class_name;
    document.getElementById("classDept").value = c.department;
    document.getElementById("classSemester").value = c.semester ?? "";
    document.getElementById("classRoom").value = c.room_no;
    document.getElementById("classFaculty").value = c.faculty_id ?? "";
    getModal("classModal").show();
};

window.deleteClass = async function (id) {
    if (!confirm("Delete this class along with its routines and enrollments?")) return;
    try {
        const res = await apiFetch(`/api/admin/classes/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadClasses(), loadClassRoutines(), loadExamRoutines(), loadAttendance(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

window.openAssignClass = function (id) {
    const c = state.classes.find((x) => x.id === id);
    if (!c) return;
    document.getElementById("assignClassId").value = c.id;
    document.getElementById("assignModalTitle").textContent = `Assign Faculty & Students — ${c.class_code}`;
    document.getElementById("assignFacultySelect").value = c.faculty_id ?? "";
    document.getElementById("assignStudentSearch").value = "";
    document.getElementById("assignSelectAll").checked = false;

    const assignedSet = new Set(c.student_ids);
    const listEl = document.getElementById("assignStudentList");
    if (!state.students.length) {
        listEl.innerHTML = `<div class="text-muted small p-2">No students available. Create student profiles first.</div>`;
    } else {
        listEl.innerHTML = state.students
            .map(
                (s) => `
                <label class="student-check-row" data-search="${escapeHtml(`${s.id} ${s.name} ${s.department}`.toLowerCase())}">
                    <span>
                        <input type="checkbox" class="form-check-input me-2 assign-student-cb" value="${s.id}" ${assignedSet.has(s.id) ? "checked" : ""}>
                        <strong>${escapeHtml(s.name)}</strong>
                        <span class="text-muted ms-1">(#${s.id})</span>
                    </span>
                    <span class="badge bg-light text-dark border">${escapeHtml(s.department || "-")} ${s.semester ? `Sem ${s.semester}` : ""}</span>
                </label>
            `
            )
            .join("");
    }
    getModal("assignModal").show();
};

// --- CLASS ROUTINE ---
function openAddClassRoutine() {
    if (!state.classes.length) {
        showAlert("Please create at least one class before adding a class routine.", "warning");
        return;
    }
    document.getElementById("classRoutineForm").reset();
    document.getElementById("crEditId").value = "";
    document.getElementById("crModalTitle").textContent = "Add Class Routine";
    getModal("classRoutineModal").show();
}

window.openEditClassRoutine = function (id) {
    const r = state.classRoutines.find((x) => x.id === id);
    if (!r) return;
    document.getElementById("crEditId").value = r.id;
    document.getElementById("crModalTitle").textContent = "Edit Class Routine";
    document.getElementById("crClass").value = r.class_id;
    document.getElementById("crDay").value = r.day_of_week;
    document.getElementById("crStart").value = r.start_time;
    document.getElementById("crEnd").value = r.end_time;
    document.getElementById("crSubject").value = r.subject;
    document.getElementById("crFaculty").value = r.faculty_id ?? "";
    document.getElementById("crRoom").value = r.room_no;
    getModal("classRoutineModal").show();
};

window.deleteClassRoutine = async function (id) {
    if (!confirm("Delete this class routine entry?")) return;
    try {
        const res = await apiFetch(`/api/admin/class-routines/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadClassRoutines(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

// --- EXAM ROUTINE ---
function openAddExamRoutine() {
    if (!state.classes.length) {
        showAlert("Please create at least one class before adding an exam routine.", "warning");
        return;
    }
    document.getElementById("examRoutineForm").reset();
    document.getElementById("erEditId").value = "";
    document.getElementById("erModalTitle").textContent = "Add Exam Routine";
    getModal("examRoutineModal").show();
}

window.openEditExamRoutine = function (id) {
    const r = state.examRoutines.find((x) => x.id === id);
    if (!r) return;
    document.getElementById("erEditId").value = r.id;
    document.getElementById("erModalTitle").textContent = "Edit Exam Routine";
    document.getElementById("erClass").value = r.class_id;
    document.getElementById("erExamName").value = r.exam_name;
    document.getElementById("erSubject").value = r.subject;
    document.getElementById("erDate").value = r.exam_date;
    document.getElementById("erStart").value = r.start_time;
    document.getElementById("erEnd").value = r.end_time;
    document.getElementById("erRoom").value = r.room_no;
    getModal("examRoutineModal").show();
};

window.deleteExamRoutine = async function (id) {
    if (!confirm("Delete this exam routine entry?")) return;
    try {
        const res = await apiFetch(`/api/admin/exam-routines/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadExamRoutines(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

// --- ATTENDANCE ---
function renderAttendanceMarkRows() {
    const classId = Number(document.getElementById("attMarkClass").value);
    const cls = state.classes.find((c) => c.id === classId);
    const container = document.getElementById("attStudentRows");

    if (!cls || !cls.student_ids.length) {
        container.innerHTML = `<div class="text-muted small p-2">No students are assigned to this class yet. Assign students in the Classes section first.</div>`;
        return;
    }

    const assignedStudents = state.students.filter((s) => cls.student_ids.includes(s.id));
    container.innerHTML = assignedStudents
        .map(
            (s) => `
            <div class="student-check-row" data-student-id="${s.id}">
                <div>
                    <strong>${escapeHtml(s.name)}</strong>
                    <span class="text-muted ms-1">(#${s.id})</span>
                </div>
                <select class="form-select form-select-sm w-auto att-status-select">
                    <option value="Present">Present</option>
                    <option value="Absent">Absent</option>
                    <option value="Late">Late</option>
                </select>
            </div>
        `
        )
        .join("");
}

function openMarkAttendance() {
    if (!state.classes.length) {
        showAlert("Please create a class and assign students first.", "warning");
        return;
    }
    const today = new Date().toISOString().split("T")[0];
    document.getElementById("attMarkDate").value = today;
    renderAttendanceMarkRows();
    getModal("markAttendanceModal").show();
}

window.deleteAttendanceRecord = async function (id) {
    if (!confirm("Delete this attendance record?")) return;
    try {
        const res = await apiFetch(`/api/admin/attendance/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadAttendance(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

// --- NOTICES ---
function openAddNotice() {
    document.getElementById("noticeForm").reset();
    document.getElementById("noticeEditId").value = "";
    document.getElementById("noticeModalTitle").textContent = "Publish Notice";
    getModal("noticeModal").show();
}

window.openEditNotice = function (id) {
    const n = state.notices.find((x) => x.id === id);
    if (!n) return;
    document.getElementById("noticeEditId").value = n.id;
    document.getElementById("noticeModalTitle").textContent = "Edit Notice";
    document.getElementById("noticeTitle").value = n.title;
    document.getElementById("noticeAudience").value = n.target_audience;
    document.getElementById("noticeContent").value = n.content;
    getModal("noticeModal").show();
};

window.deleteNotice = async function (id) {
    if (!confirm("Delete this notice?")) return;
    try {
        const res = await apiFetch(`/api/admin/notices/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadNotices(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

// ================= EVENT BINDINGS =================

document.addEventListener("DOMContentLoaded", () => {
    // Sidebar navigation
    document.querySelectorAll(".sidebar-link, .quick-nav").forEach((btn) => {
        btn.addEventListener("click", () => switchSection(btn.dataset.section));
    });

    // Mobile sidebar toggle
    const sidebar = document.getElementById("adminSidebar");
    const backdrop = document.getElementById("sidebarBackdrop");
    document.getElementById("sidebarToggle")?.addEventListener("click", () => {
        sidebar.classList.toggle("open");
        backdrop.classList.toggle("show");
    });
    backdrop?.addEventListener("click", () => {
        sidebar.classList.remove("open");
        backdrop.classList.remove("show");
    });

    // Search & filter listeners
    document.getElementById("facultySearch")?.addEventListener("input", renderFacultyTable);
    document.getElementById("studentSearch")?.addEventListener("input", renderStudentsTable);
    document.getElementById("classSearch")?.addEventListener("input", renderClassesTable);
    document.getElementById("crFilterClass")?.addEventListener("change", renderClassRoutineTable);
    document.getElementById("crFilterDay")?.addEventListener("change", renderClassRoutineTable);
    document.getElementById("erFilterClass")?.addEventListener("change", renderExamRoutineTable);
    document.getElementById("noticeFilterAudience")?.addEventListener("change", renderNotices);

    document.getElementById("attFilterClass")?.addEventListener("change", loadAttendance);
    document.getElementById("attFilterDate")?.addEventListener("change", loadAttendance);
    document.getElementById("attClearFilter")?.addEventListener("click", () => {
        document.getElementById("attFilterClass").value = "";
        document.getElementById("attFilterDate").value = "";
        loadAttendance();
    });

    // Add button listeners
    document.getElementById("addFacultyBtn")?.addEventListener("click", openAddFaculty);
    document.getElementById("addStudentBtn")?.addEventListener("click", openAddStudent);
    document.getElementById("addClassBtn")?.addEventListener("click", openAddClass);
    document.getElementById("addClassRoutineBtn")?.addEventListener("click", openAddClassRoutine);
    document.getElementById("addExamRoutineBtn")?.addEventListener("click", openAddExamRoutine);
    document.getElementById("openMarkAttendanceBtn")?.addEventListener("click", openMarkAttendance);
    document.getElementById("addNoticeBtn")?.addEventListener("click", openAddNotice);

    document.getElementById("attMarkClass")?.addEventListener("change", renderAttendanceMarkRows);

    // Assign modal search & select-all
    document.getElementById("assignStudentSearch")?.addEventListener("input", (e) => {
        const q = e.target.value.toLowerCase();
        document.querySelectorAll("#assignStudentList .student-check-row").forEach((row) => {
            row.style.display = row.dataset.search.includes(q) ? "" : "none";
        });
    });

    document.getElementById("assignSelectAll")?.addEventListener("change", (e) => {
        document.querySelectorAll("#assignStudentList .student-check-row").forEach((row) => {
            if (row.style.display !== "none") {
                const cb = row.querySelector(".assign-student-cb");
                if (cb) cb.checked = e.target.checked;
            }
        });
    });

    // Form Submissions
    document.getElementById("facultyForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("facultyEditId").value;
        const payload = {
            id: document.getElementById("facultyId").value,
            name: document.getElementById("facultyName").value,
            email: document.getElementById("facultyEmail").value,
            phoneno: document.getElementById("facultyPhone").value,
            department: document.getElementById("facultyDept").value,
            designation: document.getElementById("facultyDesignation").value,
            password: document.getElementById("facultyPassword").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/faculty/${editId}` : "/api/admin/faculty",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("facultyModal").hide();
            showAlert(res.message);
            await Promise.all([loadFaculty(), loadClasses(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("studentForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("studentEditId").value;
        const payload = {
            id: document.getElementById("studentId").value,
            name: document.getElementById("studentName").value,
            email: document.getElementById("studentEmail").value,
            phoneno: document.getElementById("studentPhone").value,
            department: document.getElementById("studentDept").value,
            year: document.getElementById("studentYear").value,
            semester: document.getElementById("studentSemester").value,
            password: document.getElementById("studentPassword").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/students/${editId}` : "/api/admin/students",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("studentModal").hide();
            showAlert(res.message);
            await Promise.all([loadStudents(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("classForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("classEditId").value;
        const payload = {
            class_code: document.getElementById("classCode").value,
            class_name: document.getElementById("className").value,
            department: document.getElementById("classDept").value,
            semester: document.getElementById("classSemester").value,
            room_no: document.getElementById("classRoom").value,
            faculty_id: document.getElementById("classFaculty").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/classes/${editId}` : "/api/admin/classes",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("classModal").hide();
            showAlert(res.message);
            await Promise.all([loadClasses(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("assignForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const classId = document.getElementById("assignClassId").value;
        const studentIds = Array.from(document.querySelectorAll(".assign-student-cb:checked")).map((cb) =>
            Number(cb.value)
        );
        const payload = {
            faculty_id: document.getElementById("assignFacultySelect").value,
            student_ids: studentIds,
        };
        try {
            const res = await apiFetch(`/api/admin/classes/${classId}/assign`, {
                method: "PUT",
                body: JSON.stringify(payload),
            });
            getModal("assignModal").hide();
            showAlert(res.message);
            await loadClasses();
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("classRoutineForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("crEditId").value;
        const payload = {
            class_id: document.getElementById("crClass").value,
            day_of_week: document.getElementById("crDay").value,
            start_time: document.getElementById("crStart").value,
            end_time: document.getElementById("crEnd").value,
            subject: document.getElementById("crSubject").value,
            faculty_id: document.getElementById("crFaculty").value,
            room_no: document.getElementById("crRoom").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/class-routines/${editId}` : "/api/admin/class-routines",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("classRoutineModal").hide();
            showAlert(res.message);
            await Promise.all([loadClassRoutines(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("examRoutineForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("erEditId").value;
        const payload = {
            class_id: document.getElementById("erClass").value,
            exam_name: document.getElementById("erExamName").value,
            subject: document.getElementById("erSubject").value,
            exam_date: document.getElementById("erDate").value,
            start_time: document.getElementById("erStart").value,
            end_time: document.getElementById("erEnd").value,
            room_no: document.getElementById("erRoom").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/exam-routines/${editId}` : "/api/admin/exam-routines",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("examRoutineModal").hide();
            showAlert(res.message);
            await Promise.all([loadExamRoutines(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("markAttendanceForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const rows = document.querySelectorAll("#attStudentRows .student-check-row");
        const entries = Array.from(rows).map((row) => ({
            student_id: Number(row.dataset.studentId),
            status: row.querySelector(".att-status-select").value,
        }));
        if (!entries.length) {
            showAlert("No enrolled students found for this class.", "warning");
            return;
        }
        const payload = {
            class_id: document.getElementById("attMarkClass").value,
            date: document.getElementById("attMarkDate").value,
            entries,
        };
        try {
            const res = await apiFetch("/api/admin/attendance", {
                method: "POST",
                body: JSON.stringify(payload),
            });
            getModal("markAttendanceModal").hide();
            showAlert(res.message);
            await Promise.all([loadAttendance(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("noticeForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("noticeEditId").value;
        const payload = {
            title: document.getElementById("noticeTitle").value,
            target_audience: document.getElementById("noticeAudience").value,
            content: document.getElementById("noticeContent").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/notices/${editId}` : "/api/admin/notices",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("noticeModal").hide();
            showAlert(res.message);
            await Promise.all([loadNotices(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    // Initial load
    loadAllData();
});
