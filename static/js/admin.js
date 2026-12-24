// Campus OS — Admin Overview, Module & Class Workspace Controller

const state = {
    page: "",
    activeModule: "",
    classId: null,
    faculty: [],
    students: [],
    departments: [],
    classrooms: [],
    classes: [],
    examRoutines: [],
    examMarks: [],
    notices: [],
    attendance: { stats: {}, student_summary: [], records: [] },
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

function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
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
    if (state.page !== "admin-dashboard") return;
    const data = await apiFetch("/api/admin/overview");
    const c = data.counts;

    setText("statStudents", c.students);
    setText("statFaculty", c.faculty);
    setText("statDepartments", c.departments);
    setText("statClassrooms", c.classrooms);
    setText("statAttendanceRate", `${c.attendance_rate}%`);

    setText("modCountStudents", `${c.students} record${c.students === 1 ? "" : "s"}`);
    setText("modCountFaculty", `${c.faculty} record${c.faculty === 1 ? "" : "s"}`);
    setText("modCountDepartments", `${c.departments} active`);
    setText("modCountClassrooms", `${c.classrooms} room${c.classrooms === 1 ? "" : "s"}`);
    setText("modCountClasses", `${c.classes} class${c.classes === 1 ? "" : "es"}`);
    setText("modCountTimetable", `${c.class_routines} slot${c.class_routines === 1 ? "" : "s"}`);
    setText("modCountAttendance", `${c.attendance_records} log${c.attendance_records === 1 ? "" : "s"}`);
    setText("modCountExams", `${c.exam_routines} exam${c.exam_routines === 1 ? "" : "s"}`);
    setText("modCountNotices", `${c.notices} notice${c.notices === 1 ? "" : "s"}`);

    const list = document.getElementById("overviewNoticesList");
    if (list) {
        if (!data.recent_notices.length) {
            list.innerHTML = `<p class="text-muted mb-0">No notices published yet.</p>`;
        } else {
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
    }
}

async function loadFaculty() {
    state.faculty = await apiFetch("/api/admin/faculty");
    renderFacultyTable();
    populateDropdowns();
}

async function loadStudents() {
    state.students = await apiFetch("/api/admin/students");
    renderStudentsTable();
    renderClassRoster();
}

async function loadDepartments() {
    state.departments = await apiFetch("/api/admin/departments");
    renderDepartmentsTable();
    populateDropdowns();
}

async function loadClassrooms() {
    state.classrooms = await apiFetch("/api/admin/classrooms");
    renderClassroomsTable();
    populateDropdowns();
}

async function loadClasses() {
    state.classes = await apiFetch("/api/admin/classes");
    renderClassesTable();
    renderOverviewClasses();
    renderClassRoster();
    updateClassWorkspaceBanner();
    populateDropdowns();
}

async function loadExamRoutines() {
    const all = await apiFetch("/api/admin/exam-routines");
    state.examRoutines = state.classId ? all.filter((r) => Number(r.class_id) === state.classId) : all;
    renderExamRoutineTable();
}

async function loadExamMarks() {
    const classId = state.classId || document.getElementById("emFilterClass")?.value || "";
    const qs = classId ? `?class_id=${encodeURIComponent(classId)}` : "";
    state.examMarks = await apiFetch(`/api/admin/exam-marks${qs}`);
    renderExamMarksTable();
}

async function loadAttendance() {
    const classId = state.classId || document.getElementById("attFilterClass")?.value || "";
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

// Populate shared dropdowns & datalists
function populateDropdowns() {
    const facultyOptions =
        `<option value="">-- Unassigned --</option>` +
        state.faculty
            .map((f) => `<option value="${f.id}">${escapeHtml(f.name)} (ID: ${f.id})</option>`)
            .join("");

    ["classFaculty", "assignFacultySelect", "deptHod"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = el.value;
            el.innerHTML = facultyOptions;
            if (current) el.value = current;
        }
    });

    const deptSelect = document.getElementById("roomDepartment");
    if (deptSelect) {
        const current = deptSelect.value;
        deptSelect.innerHTML =
            `<option value="">General / Shared</option>` +
            state.departments
                .map((d) => `<option value="${d.id}">${escapeHtml(d.code)} - ${escapeHtml(d.name)}</option>`)
                .join("");
        if (current) deptSelect.value = current;
    }

    const deptDatalist = document.getElementById("departmentDatalist");
    if (deptDatalist) {
        deptDatalist.innerHTML = state.departments
            .map((d) => `<option value="${escapeHtml(d.code)}">${escapeHtml(d.name)}</option>`)
            .join("");
    }

    const roomDatalist = document.getElementById("classroomDatalist");
    if (roomDatalist) {
        roomDatalist.innerHTML = state.classrooms
            .map(
                (r) =>
                    `<option value="${escapeHtml(r.room_number)}">${escapeHtml(r.room_type)} (Cap: ${r.capacity}${r.building ? `, ${escapeHtml(r.building)}` : ""})</option>`
            )
            .join("");
    }

    const classFilterOptions =
        `<option value="">All Classes</option>` +
        state.classes
            .map((c) => `<option value="${c.id}">${escapeHtml(c.class_code)} - ${escapeHtml(c.class_name)}</option>`)
            .join("");

    ["erFilterClass", "emFilterClass", "attFilterClass"].forEach((id) => {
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

    ["erClass"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            const current = state.classId ? String(state.classId) : el.value;
            el.innerHTML = classRequiredOptions;
            if (current) el.value = current;
        }
    });
}

// ================= RENDERERS =================

function renderOverviewClasses() {
    const grid = document.getElementById("overviewClassesGrid");
    if (!grid) return;

    if (!state.classes.length) {
        grid.innerHTML = `<div class="col-12 text-muted small">No classes created yet. Click <strong>Create Class</strong> above to get started.</div>`;
        return;
    }

    grid.innerHTML = state.classes
        .slice(0, 6)
        .map(
            (c) => `
            <div class="col-md-6">
                <a href="/admin/classes/${c.id}" class="admin-class-mini-card">
                    <div>
                        <span class="workspace-card-code">${escapeHtml(c.class_code)}</span>
                        <div class="fw-semibold small mt-1 text-dark">${escapeHtml(c.class_name)}</div>
                        <div class="text-muted" style="font-size: 0.78rem;">
                            ${escapeHtml(c.faculty_name)} &bull; ${c.student_count} student(s)
                        </div>
                    </div>
                    <i class="bi bi-arrow-right text-primary"></i>
                </a>
            </div>
        `
        )
        .join("");
}

function updateClassWorkspaceBanner() {
    if (!state.classId) return;
    const cls = state.classes.find((c) => Number(c.id) === state.classId);
    if (!cls) return;
    setText("classWorkspaceName", cls.class_name);
    setText("classWorkspaceFaculty", cls.faculty_name);
    setText("classWorkspaceCount", cls.student_count);
}

function renderClassRoster() {
    const tbody = document.getElementById("classRosterTableBody");
    if (!tbody || !state.classId) return;

    const cls = state.classes.find((c) => Number(c.id) === state.classId);
    if (!cls || !cls.student_ids.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-4">No students enrolled in this class yet. Click <strong>Manage Enrollments</strong> to enroll students.</td></tr>`;
        return;
    }

    const enrolled = state.students.filter((s) => cls.student_ids.includes(s.id));
    tbody.innerHTML = enrolled
        .map(
            (s) => `
            <tr>
                <td><span class="badge bg-light text-dark border">${s.id}</span></td>
                <td class="fw-semibold">${escapeHtml(s.name)}</td>
                <td>${escapeHtml(s.email)}</td>
                <td>${escapeHtml(s.department || "-")}</td>
                <td>${s.year ? `Year ${s.year}` : "-"} / ${s.semester ? `Sem ${s.semester}` : "-"}</td>
                <td>${escapeHtml(s.phoneno || "-")}</td>
            </tr>
        `
        )
        .join("");
}

function renderFacultyTable() {
    const tbody = document.getElementById("facultyTableBody");
    if (!tbody) return;
    const q = (document.getElementById("facultySearch")?.value || "").toLowerCase();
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
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditFaculty(${f.id})"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteFaculty(${f.id})"><i class="bi bi-trash"></i></button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderStudentsTable() {
    const tbody = document.getElementById("studentTableBody");
    if (!tbody) return;
    const q = (document.getElementById("studentSearch")?.value || "").toLowerCase();
    const rows = state.students.filter((s) =>
        `${s.id} ${s.name} ${s.email} ${s.department} ${s.academic_year} ${s.section} ${s.phoneno}`.toLowerCase().includes(q)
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
                <td>
                    ${s.year ? `Year ${s.year}` : "-"} / ${s.semester ? `Sem ${s.semester}` : "-"}
                    ${s.section ? `<span class="badge bg-primary-subtle text-primary ms-1">${escapeHtml(s.section)}</span>` : ""}
                    ${s.academic_year ? `<div class="small text-muted">${escapeHtml(s.academic_year)}</div>` : ""}
                </td>
                <td>${escapeHtml(s.phoneno || "-")}</td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditStudent(${s.id})"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteStudent(${s.id})"><i class="bi bi-trash"></i></button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderDepartmentsTable() {
    const tbody = document.getElementById("departmentTableBody");
    if (!tbody) return;
    const q = (document.getElementById("departmentSearch")?.value || "").toLowerCase();
    const rows = state.departments.filter((d) =>
        `${d.code} ${d.name} ${d.hod_name} ${d.building} ${d.description}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">No departments added yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (d) => `
            <tr>
                <td><span class="badge bg-primary-subtle text-primary">${escapeHtml(d.code)}</span></td>
                <td>
                    <div class="fw-semibold">${escapeHtml(d.name)}</div>
                    ${d.description ? `<small class="text-muted">${escapeHtml(d.description)}</small>` : ""}
                </td>
                <td>${escapeHtml(d.hod_name)}</td>
                <td>${escapeHtml(d.building || "-")}</td>
                <td><span class="badge bg-success-subtle text-success">${d.faculty_count}</span></td>
                <td><span class="badge bg-primary-subtle text-primary">${d.student_count}</span></td>
                <td><span class="badge bg-secondary-subtle text-secondary">${d.classroom_count}</span></td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditDepartment(${d.id})"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteDepartment(${d.id})"><i class="bi bi-trash"></i></button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderClassroomsTable() {
    const tbody = document.getElementById("classroomTableBody");
    if (!tbody) return;
    const q = (document.getElementById("classroomSearch")?.value || "").toLowerCase();
    const typeFilter = document.getElementById("classroomFilterType")?.value || "";
    const statusFilter = document.getElementById("classroomFilterStatus")?.value || "";

    const rows = state.classrooms.filter((r) => {
        if (typeFilter && r.room_type !== typeFilter) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        return `${r.room_number} ${r.building} ${r.floor} ${r.room_type} ${r.department_label} ${r.status}`
            .toLowerCase()
            .includes(q);
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted py-4">No classrooms found.</td></tr>`;
        return;
    }

    const statusBadge = (status) => {
        if (status === "Available") return "bg-success-subtle text-success";
        if (status === "Occupied") return "bg-warning-subtle text-warning";
        return "bg-danger-subtle text-danger";
    };

    tbody.innerHTML = rows
        .map(
            (r) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(r.room_number)}</td>
                <td>${escapeHtml(r.building || "-")}${r.floor ? ` <small class="text-muted">(${escapeHtml(r.floor)})</small>` : ""}</td>
                <td><span class="badge bg-light text-dark border">${escapeHtml(r.room_type)}</span></td>
                <td><strong>${r.capacity}</strong> seats</td>
                <td>${escapeHtml(r.department_label)}</td>
                <td><small class="text-muted">${r.scheduled_slots} slot(s) &bull; ${r.assigned_classes} class(es)</small></td>
                <td><span class="badge ${statusBadge(r.status)}">${escapeHtml(r.status)}</span></td>
                <td class="text-end text-nowrap">
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditClassroom(${r.id})"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteClassroom(${r.id})"><i class="bi bi-trash"></i></button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderClassesTable() {
    const tbody = document.getElementById("classTableBody");
    if (!tbody) return;
    const q = (document.getElementById("classSearch")?.value || "").toLowerCase();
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
                <td><a href="/admin/classes/${c.id}" class="workspace-card-code text-decoration-none">${escapeHtml(c.class_code)}</a></td>
                <td><a href="/admin/classes/${c.id}" class="fw-semibold text-dark text-decoration-none">${escapeHtml(c.class_name)}</a></td>
                <td>${escapeHtml(c.department || "-")} ${c.semester ? `(Sem ${c.semester})` : ""}</td>
                <td>${escapeHtml(c.room_no || "-")}</td>
                <td>${escapeHtml(c.faculty_name)}</td>
                <td><span class="badge bg-success-subtle text-success">${c.student_count} enrolled</span></td>
                <td class="text-end text-nowrap">
                    <a href="/admin/classes/${c.id}" class="btn btn-sm btn-primary me-1" title="Open Class Workspace">
                        <i class="bi bi-box-arrow-up-right me-1"></i>Workspace
                    </a>
                    <button class="btn btn-sm btn-outline-success me-1" onclick="openAssignClass(${c.id})" title="Assign Faculty & Students">
                        <i class="bi bi-people"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditClass(${c.id})"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteClass(${c.id})"><i class="bi bi-trash"></i></button>
                </td>
            </tr>
        `
        )
        .join("");
}

function renderExamRoutineTable() {
    const tbody = document.getElementById("examRoutineTableBody");
    if (!tbody) return;
    const classFilter = document.getElementById("erFilterClass")?.value || "";
    const secFilter = document.getElementById("erFilterSection")?.value || "";
    const q = (document.getElementById("erSearch")?.value || "").toLowerCase();

    // Populate dynamic section filter options
    const secSel = document.getElementById("erFilterSection");
    if (secSel) {
        const secs = Array.from(new Set(state.examRoutines.map((r) => r.section).filter(Boolean))).sort();
        const prev = secSel.value;
        secSel.innerHTML =
            `<option value="">All Sections</option>` +
            secs.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
        if (prev && secs.includes(prev)) secSel.value = prev;
    }

    const rows = state.examRoutines.filter((r) => {
        if (classFilter && String(r.class_id) !== classFilter) return false;
        if (secFilter && (r.section || "") !== secFilter) return false;
        if (q && !`${r.exam_name} ${r.class_label} ${r.subject} ${r.room_no} ${r.section}`.toLowerCase().includes(q)) {
            return false;
        }
        return true;
    });

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-4">No exam schedules found. Click <strong>Create Exam Schedule</strong> to add one.</td></tr>`;
        return;
    }

    const fmt12 = (t) => {
        if (!t || !String(t).includes(":")) return t || "";
        const [hStr, mStr] = String(t).split(":");
        const h = parseInt(hStr, 10);
        if (Number.isNaN(h)) return t;
        const suffix = h >= 12 ? "PM" : "AM";
        const h12 = h % 12 === 0 ? 12 : h % 12;
        return `${String(h12).padStart(2, "0")}:${mStr} ${suffix}`;
    };

    tbody.innerHTML = rows
        .map((r) => {
            const isPub = (r.status || "Published") === "Published";
            const statusBadge = isPub
                ? `<span class="badge bg-success-subtle text-success">Published</span>`
                : `<span class="badge bg-warning-subtle text-warning-emphasis">Unpublished</span>`;
            const secText = r.section ? `<span class="badge bg-primary-subtle text-primary">${escapeHtml(r.section)}</span>` : `<span class="badge bg-light text-secondary border">All Sections</span>`;
            const ayText = r.academic_year ? `<div class="small text-muted">${escapeHtml(r.academic_year)}</div>` : "";
            const pubBtn = !isPub
                ? `<button class="btn btn-sm btn-outline-success me-1" onclick="publishExamRoutine(${r.id})" title="Publish &amp; Notify Students"><i class="bi bi-send-check"></i></button>`
                : "";
            return `
            <tr>
                <td class="fw-semibold">${escapeHtml(r.exam_name)}</td>
                <td>
                    <div class="fw-semibold text-dark">${escapeHtml(r.subject)}</div>
                    <small class="text-muted">${escapeHtml(r.class_label)}</small>
                </td>
                <td>${secText}${ayText}</td>
                <td>
                    <div class="fw-semibold">${escapeHtml(r.exam_date)}</div>
                    <small class="text-muted">${escapeHtml(fmt12(r.start_time))} &ndash; ${escapeHtml(fmt12(r.end_time))}</small>
                </td>
                <td>${escapeHtml(r.room_no || "-")}</td>
                <td>${statusBadge}</td>
                <td class="text-end text-nowrap">
                    ${pubBtn}
                    <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditExamRoutine(${r.id})" title="Edit Exam Schedule"><i class="bi bi-pencil"></i></button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteExamRoutine(${r.id})" title="Delete Exam Schedule"><i class="bi bi-trash"></i></button>
                </td>
            </tr>
        `;
        })
        .join("");
}

function renderExamMarksTable() {
    const tbody = document.getElementById("examMarksTableBody");
    if (!tbody) return;
    const q = (document.getElementById("emSearch")?.value || "").toLowerCase();
    const isScoped = Boolean(state.classId);

    const rows = state.examMarks.filter((m) =>
        `${m.exam_name} ${m.class_label} ${m.student_name} ${m.subject} ${m.faculty_name}`.toLowerCase().includes(q)
    );

    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="${isScoped ? 6 : 7}" class="text-center text-muted py-4">No exam marks recorded yet.</td></tr>`;
        return;
    }

    tbody.innerHTML = rows
        .map(
            (m) => `
            <tr>
                <td class="fw-semibold">${escapeHtml(m.exam_name)}</td>
                ${isScoped ? "" : `<td>${escapeHtml(m.class_label)}</td>`}
                <td>${escapeHtml(m.student_name)} <small class="text-muted">(#${m.student_id})</small></td>
                <td>${escapeHtml(m.subject)}</td>
                <td><strong>${m.marks_obtained}</strong> / ${m.max_marks}</td>
                <td><span class="badge ${m.percentage >= 40 ? "bg-success-subtle text-success" : "bg-danger-subtle text-danger"}">${m.percentage}%</span></td>
                <td>${escapeHtml(m.faculty_name)}</td>
            </tr>
        `
        )
        .join("");
}

function renderAttendance() {
    const { stats, records, student_summary } = state.attendance;
    setText("attTotal", stats.total || 0);
    setText("attPresent", stats.present || 0);
    setText("attAbsent", stats.absent || 0);
    setText("attPercent", `${stats.percentage || 0}%`);

    const isScoped = Boolean(state.classId);
    const tbody = document.getElementById("attendanceTableBody");
    if (tbody) {
        if (!records.length) {
            tbody.innerHTML = `<tr><td colspan="${isScoped ? 5 : 6}" class="text-center text-muted py-4">No attendance records found.</td></tr>`;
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
                        ${isScoped ? "" : `<td>${escapeHtml(r.class_label)}</td>`}
                        <td class="fw-semibold">${escapeHtml(r.student_name)} <small class="text-muted">(#${r.student_id})</small></td>
                        <td><span class="badge ${badgeClass(r.status)}">${escapeHtml(r.status)}</span></td>
                        <td class="small text-muted">${escapeHtml(r.marked_by)}</td>
                        <td class="text-end">
                            <button class="btn btn-sm btn-outline-danger" onclick="deleteAttendanceRecord(${r.id})"><i class="bi bi-trash"></i></button>
                        </td>
                    </tr>
                `
                )
                .join("");
        }
    }

    const sumBody = document.getElementById("attendanceSummaryBody");
    if (sumBody) {
        if (!student_summary.length) {
            sumBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted py-3">No attendance summary available yet.</td></tr>`;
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
}

function renderNotices() {
    const container = document.getElementById("noticesContainer");
    if (!container) return;
    const filter = document.getElementById("noticeFilterAudience")?.value || "";
    const rows = state.notices.filter((n) => !filter || n.target_audience === filter);

    if (!rows.length) {
        container.innerHTML = `<div class="col-12 text-center text-muted py-4">No notices published yet.</div>`;
        return;
    }

    container.innerHTML = rows
        .map(
            (n) => `
            <div class="col-12">
                <div class="notice-card">
                    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 class="h6 fw-bold mb-0">${escapeHtml(n.title)}</h3>
                        <span class="badge bg-primary-subtle text-primary">${escapeHtml(n.target_audience)}</span>
                    </div>
                    <p class="notice-card-content mb-3">${escapeHtml(n.content)}</p>
                    <div class="d-flex justify-content-between align-items-center pt-2 border-top small text-muted">
                        <span>${escapeHtml(n.posted_by)} &bull; ${escapeHtml(n.created_at)}</span>
                        <div>
                            <button class="btn btn-sm btn-outline-primary me-1" onclick="openEditNotice(${n.id})"><i class="bi bi-pencil"></i></button>
                            <button class="btn btn-sm btn-outline-danger" onclick="deleteNotice(${n.id})"><i class="bi bi-trash"></i></button>
                        </div>
                    </div>
                </div>
            </div>
        `
        )
        .join("");
}

// ================= CRUD MODAL OPENERS & DELETES =================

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
        await Promise.all([loadFaculty(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

async function loadAvailableSectionsForStudent(selectedSection = "") {
    const secSelect = document.getElementById("studentSection");
    if (!secSelect) return;

    const params = new URLSearchParams();
    const ay = document.getElementById("studentAcademicYear")?.value?.trim() || "";
    const dept = document.getElementById("studentDept")?.value?.trim() || "";
    const yr = document.getElementById("studentYear")?.value?.trim() || "";
    const sem = document.getElementById("studentSemester")?.value?.trim() || "";
    if (ay) params.set("academic_year", ay);
    if (dept) params.set("department", dept);
    if (yr) params.set("year", yr);
    if (sem) params.set("semester", sem);

    const currentVal = (selectedSection || secSelect.value || "").trim().toUpperCase();
    try {
        const res = await apiFetch(`/api/admin/available-sections?${params.toString()}`);
        const sections = [...(res.sections || [])];
        if (currentVal && !sections.includes(currentVal)) {
            sections.push(currentVal);
        }
        secSelect.innerHTML =
            `<option value="">-- Select Section --</option>` +
            sections.map((code) => `<option value="${escapeHtml(code)}">${escapeHtml(code)}</option>`).join("");
        if (currentVal) secSelect.value = currentVal;

        const ayList = document.getElementById("academicYearDatalist");
        if (ayList && (res.academic_years || []).length) {
            ayList.innerHTML = res.academic_years
                .map((y) => `<option value="${escapeHtml(y)}"></option>`)
                .join("");
        }
    } catch {
        const fallback = ["SEC-A", "SEC-B", "SEC-C"];
        if (currentVal && !fallback.includes(currentVal)) fallback.push(currentVal);
        secSelect.innerHTML =
            `<option value="">-- Select Section --</option>` +
            fallback.map((code) => `<option value="${escapeHtml(code)}">${escapeHtml(code)}</option>`).join("");
        if (currentVal) secSelect.value = currentVal;
    }
}

async function openAddStudent() {
    document.getElementById("studentForm").reset();
    document.getElementById("studentEditId").value = "";
    document.getElementById("studentIdGroup").hidden = false;
    document.getElementById("studentId").required = true;
    document.getElementById("studentModalTitle").textContent = "Add Student Profile";
    document.getElementById("studentPasswordLabel").textContent = "Password *";
    document.getElementById("studentPassword").required = true;
    await loadAvailableSectionsForStudent("");
    getModal("studentModal").show();
}

window.openEditStudent = async function (id) {
    const s = state.students.find((x) => x.id === id);
    if (!s) return;
    document.getElementById("studentEditId").value = s.id;
    document.getElementById("studentIdGroup").hidden = true;
    document.getElementById("studentId").required = false;
    document.getElementById("studentModalTitle").textContent = `Edit Student (#${s.id})`;
    document.getElementById("studentName").value = s.name;
    document.getElementById("studentEmail").value = s.email;
    document.getElementById("studentPhone").value = s.phoneno;
    document.getElementById("studentDept").value = s.department;
    document.getElementById("studentAcademicYear").value = s.academic_year || "";
    document.getElementById("studentYear").value = s.year ?? "";
    document.getElementById("studentSemester").value = s.semester ?? "";
    document.getElementById("studentPassword").value = "";
    document.getElementById("studentPassword").required = false;
    document.getElementById("studentPasswordLabel").textContent = "New Password (leave blank to keep current)";
    await loadAvailableSectionsForStudent(s.section || "");
    getModal("studentModal").show();
};

window.deleteStudent = async function (id) {
    if (!confirm(`Delete student profile #${id}?`)) return;
    try {
        const res = await apiFetch(`/api/admin/students/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadStudents(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddDepartment() {
    document.getElementById("departmentForm").reset();
    document.getElementById("departmentEditId").value = "";
    document.getElementById("departmentModalTitle").textContent = "Add Department";
    getModal("departmentModal").show();
}

window.openEditDepartment = function (id) {
    const d = state.departments.find((x) => x.id === id);
    if (!d) return;
    document.getElementById("departmentEditId").value = d.id;
    document.getElementById("departmentModalTitle").textContent = `Edit Department (${d.code})`;
    document.getElementById("deptCode").value = d.code;
    document.getElementById("deptName").value = d.name;
    document.getElementById("deptHod").value = d.hod_id ?? "";
    document.getElementById("deptBuilding").value = d.building;
    document.getElementById("deptDescription").value = d.description;
    getModal("departmentModal").show();
};

window.deleteDepartment = async function (id) {
    if (!confirm("Delete this department? Linked classrooms will become General / Shared.")) return;
    try {
        const res = await apiFetch(`/api/admin/departments/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadDepartments(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

function openAddClassroom() {
    document.getElementById("classroomForm").reset();
    document.getElementById("classroomEditId").value = "";
    document.getElementById("classroomModalTitle").textContent = "Add Classroom";
    document.getElementById("roomCapacity").value = 60;
    document.getElementById("roomType").value = "Lecture Hall";
    document.getElementById("roomStatus").value = "Available";
    getModal("classroomModal").show();
}

window.openEditClassroom = function (id) {
    const r = state.classrooms.find((x) => x.id === id);
    if (!r) return;
    document.getElementById("classroomEditId").value = r.id;
    document.getElementById("classroomModalTitle").textContent = `Edit Classroom (${r.room_number})`;
    document.getElementById("roomNumber").value = r.room_number;
    document.getElementById("roomType").value = r.room_type;
    document.getElementById("roomBuilding").value = r.building;
    document.getElementById("roomFloor").value = r.floor;
    document.getElementById("roomCapacity").value = r.capacity;
    document.getElementById("roomStatus").value = r.status;
    document.getElementById("roomDepartment").value = r.department_id ?? "";
    getModal("classroomModal").show();
};

window.deleteClassroom = async function (id) {
    if (!confirm("Delete this classroom?")) return;
    try {
        const res = await apiFetch(`/api/admin/classrooms/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadClassrooms(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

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
    if (!confirm("Delete this class along with its timetable, exams, and enrollments?")) return;
    try {
        const res = await apiFetch(`/api/admin/classes/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadClasses(), loadOverview()]);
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

async function loadExamSectionsForClass(classId, selectedSection = "") {
    const sel = document.getElementById("erSection");
    if (!sel) return;
    const cls = state.classes.find((c) => Number(c.id) === Number(classId));
    const params = new URLSearchParams();
    if (cls?.department) params.set("department", cls.department);
    if (cls?.semester) params.set("semester", cls.semester);
    const ay = document.getElementById("erAcademicYear")?.value.trim() || "";
    if (ay) params.set("academic_year", ay);

    let sections = ["SEC-A", "SEC-B", "SEC-C"];
    try {
        const res = await apiFetch(`/api/admin/available-sections?${params.toString()}`);
        if (Array.isArray(res.sections) && res.sections.length) sections = res.sections;
    } catch {
        // Fallback defaults
    }
    if (selectedSection && !sections.includes(selectedSection)) {
        sections = [selectedSection, ...sections];
    }
    sel.innerHTML =
        `<option value="">All Sections</option>` +
        sections.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
    sel.value = selectedSection || "";
}

async function openAddExamRoutine() {
    if (!state.classes.length) {
        showAlert("Please create at least one class before scheduling an examination.", "warning");
        return;
    }
    document.getElementById("examRoutineForm").reset();
    document.getElementById("erEditId").value = "";
    document.getElementById("erModalTitle").textContent = "Create Exam Schedule";
    document.getElementById("erSubmitBtn").textContent = "Create & Save";
    const statusGroup = document.getElementById("erStatusGroup");
    if (statusGroup) statusGroup.hidden = false;
    document.getElementById("erStatus").value = "Published";
    document.getElementById("erAcademicYear").value = "2026-2027";
    const classSel = document.getElementById("erClass");
    if (classSel && classSel.value) {
        const cls = state.classes.find((c) => Number(c.id) === Number(classSel.value));
        if (cls) document.getElementById("erSubject").value = cls.class_name || "";
        await loadExamSectionsForClass(classSel.value, "");
    }
    getModal("examRoutineModal").show();
}

window.openEditExamRoutine = async function (id) {
    const r = state.examRoutines.find((x) => x.id === id);
    if (!r) return;
    document.getElementById("erEditId").value = r.id;
    document.getElementById("erModalTitle").textContent = "Edit Exam Schedule";
    document.getElementById("erSubmitBtn").textContent = "Save Changes";
    const statusGroup = document.getElementById("erStatusGroup");
    if (statusGroup) statusGroup.hidden = true;
    document.getElementById("erClass").value = r.class_id;
    document.getElementById("erExamName").value = r.exam_name;
    document.getElementById("erSubject").value = r.subject;
    document.getElementById("erAcademicYear").value = r.academic_year || "";
    document.getElementById("erDate").value = r.exam_date;
    document.getElementById("erStart").value = r.start_time;
    document.getElementById("erEnd").value = r.end_time;
    document.getElementById("erRoom").value = r.room_no;
    await loadExamSectionsForClass(r.class_id, r.section || "");
    getModal("examRoutineModal").show();
};

window.publishExamRoutine = async function (id) {
    try {
        const res = await apiFetch(`/api/admin/exam-routines/${id}/publish`, { method: "POST", body: JSON.stringify({}) });
        showAlert(res.message);
        await loadExamRoutines();
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

window.deleteExamRoutine = async function (id) {
    if (!confirm("Delete this exam schedule entry?")) return;
    try {
        const res = await apiFetch(`/api/admin/exam-routines/${id}`, { method: "DELETE" });
        showAlert(res.message);
        await Promise.all([loadExamRoutines(), loadOverview()]);
    } catch (err) {
        showAlert(err.message, "danger");
    }
};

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

// ================= BOOTSTRAP & EVENT BINDINGS =================

document.addEventListener("DOMContentLoaded", async () => {
    state.page = document.body.dataset.page || "";
    state.activeModule = document.body.dataset.module || "";
    state.classId = document.body.dataset.classId ? Number(document.body.dataset.classId) : null;

    // Workspace tabs (Examinations module & Admin Class Workspace)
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

    // Dashboard Quick Action buttons
    document.getElementById("quickAddStudentBtn")?.addEventListener("click", openAddStudent);
    document.getElementById("quickAddFacultyBtn")?.addEventListener("click", openAddFaculty);
    document.getElementById("quickAddClassBtn")?.addEventListener("click", openAddClass);

    // Class Workspace top buttons
    document.getElementById("classWorkspaceEditBtn")?.addEventListener("click", () => {
        if (state.classId) openEditClass(state.classId);
    });
    document.getElementById("classWorkspaceAssignBtn")?.addEventListener("click", () => {
        if (state.classId) openAssignClass(state.classId);
    });
    document.getElementById("rosterAssignBtn")?.addEventListener("click", () => {
        if (state.classId) openAssignClass(state.classId);
    });

    // Search & filter listeners
    document.getElementById("facultySearch")?.addEventListener("input", renderFacultyTable);
    document.getElementById("studentSearch")?.addEventListener("input", renderStudentsTable);
    document.getElementById("departmentSearch")?.addEventListener("input", renderDepartmentsTable);
    document.getElementById("classroomSearch")?.addEventListener("input", renderClassroomsTable);
    document.getElementById("classroomFilterType")?.addEventListener("change", renderClassroomsTable);
    document.getElementById("classroomFilterStatus")?.addEventListener("change", renderClassroomsTable);
    document.getElementById("classSearch")?.addEventListener("input", renderClassesTable);
    document.getElementById("erFilterClass")?.addEventListener("change", renderExamRoutineTable);
    document.getElementById("erFilterSection")?.addEventListener("change", renderExamRoutineTable);
    document.getElementById("erSearch")?.addEventListener("input", renderExamRoutineTable);
    document.getElementById("erClass")?.addEventListener("change", (e) => {
        const cls = state.classes.find((c) => Number(c.id) === Number(e.target.value));
        if (cls && !document.getElementById("erEditId").value) {
            document.getElementById("erSubject").value = cls.class_name || "";
        }
        loadExamSectionsForClass(e.target.value, document.getElementById("erSection")?.value || "");
    });
    document.getElementById("erAcademicYear")?.addEventListener("change", () => {
        const clsId = document.getElementById("erClass")?.value;
        if (clsId) loadExamSectionsForClass(clsId, document.getElementById("erSection")?.value || "");
    });
    document.getElementById("emFilterClass")?.addEventListener("change", loadExamMarks);
    document.getElementById("emSearch")?.addEventListener("input", renderExamMarksTable);
    document.getElementById("noticeFilterAudience")?.addEventListener("change", renderNotices);

    document.getElementById("attFilterClass")?.addEventListener("change", loadAttendance);
    document.getElementById("attFilterDate")?.addEventListener("change", loadAttendance);
    document.getElementById("attClearFilter")?.addEventListener("click", () => {
        const clsEl = document.getElementById("attFilterClass");
        const dateEl = document.getElementById("attFilterDate");
        if (clsEl) clsEl.value = "";
        if (dateEl) dateEl.value = "";
        loadAttendance();
    });

    // Module Add buttons
    document.getElementById("addFacultyBtn")?.addEventListener("click", openAddFaculty);
    document.getElementById("addStudentBtn")?.addEventListener("click", openAddStudent);
    document.getElementById("addDepartmentBtn")?.addEventListener("click", openAddDepartment);
    document.getElementById("addClassroomBtn")?.addEventListener("click", openAddClassroom);
    document.getElementById("addClassBtn")?.addEventListener("click", openAddClass);
    document.getElementById("addExamRoutineBtn")?.addEventListener("click", openAddExamRoutine);
    document.getElementById("addNoticeBtn")?.addEventListener("click", openAddNotice);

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
            await Promise.all([loadFaculty(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    ["studentDept", "studentAcademicYear", "studentYear", "studentSemester"].forEach((id) => {
        document.getElementById(id)?.addEventListener("change", () => loadAvailableSectionsForStudent());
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
            academic_year: document.getElementById("studentAcademicYear").value,
            year: document.getElementById("studentYear").value,
            semester: document.getElementById("studentSemester").value,
            section: document.getElementById("studentSection").value,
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

    document.getElementById("departmentForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("departmentEditId").value;
        const payload = {
            code: document.getElementById("deptCode").value,
            name: document.getElementById("deptName").value,
            hod_id: document.getElementById("deptHod").value,
            building: document.getElementById("deptBuilding").value,
            description: document.getElementById("deptDescription").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/departments/${editId}` : "/api/admin/departments",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("departmentModal").hide();
            showAlert(res.message);
            await Promise.all([loadDepartments(), loadOverview()]);
        } catch (err) {
            showAlert(err.message, "danger");
        }
    });

    document.getElementById("classroomForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("classroomEditId").value;
        const payload = {
            room_number: document.getElementById("roomNumber").value,
            room_type: document.getElementById("roomType").value,
            building: document.getElementById("roomBuilding").value,
            floor: document.getElementById("roomFloor").value,
            capacity: document.getElementById("roomCapacity").value,
            status: document.getElementById("roomStatus").value,
            department_id: document.getElementById("roomDepartment").value,
        };
        try {
            const res = await apiFetch(
                editId ? `/api/admin/classrooms/${editId}` : "/api/admin/classrooms",
                { method: editId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            getModal("classroomModal").hide();
            showAlert(res.message);
            await Promise.all([loadClassrooms(), loadOverview()]);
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

    document.getElementById("examRoutineForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const editId = document.getElementById("erEditId").value;
        const payload = {
            class_id: document.getElementById("erClass").value,
            exam_name: document.getElementById("erExamName").value,
            subject: document.getElementById("erSubject").value,
            academic_year: document.getElementById("erAcademicYear").value,
            section: document.getElementById("erSection").value,
            exam_date: document.getElementById("erDate").value,
            start_time: document.getElementById("erStart").value,
            end_time: document.getElementById("erEnd").value,
            room_no: document.getElementById("erRoom").value,
            status: document.getElementById("erStatus")?.value || "Published",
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

    // Smart page-specific data loading
    try {
        if (state.page === "admin-dashboard") {
            await Promise.all([loadOverview(), loadFaculty(), loadDepartments(), loadClassrooms(), loadClasses()]);
        } else if (state.page === "admin-class") {
            await Promise.all([
                loadFaculty(),
                loadStudents(),
                loadDepartments(),
                loadClassrooms(),
                loadClasses(),
                loadAttendance(),
            ]);
        } else if (state.page === "admin-module") {
            const mod = state.activeModule;
            if (mod === "students") {
                await Promise.all([loadStudents(), loadDepartments()]);
            } else if (mod === "faculty") {
                await Promise.all([loadFaculty(), loadDepartments()]);
            } else if (mod === "departments") {
                await Promise.all([loadDepartments(), loadFaculty()]);
            } else if (mod === "classrooms") {
                await Promise.all([loadClassrooms(), loadDepartments()]);
            } else if (mod === "classes") {
                await Promise.all([loadClasses(), loadFaculty(), loadStudents(), loadDepartments(), loadClassrooms()]);
            } else if (mod === "timetable") {
                await Promise.all([loadDepartments(), loadClassrooms()]);
            } else if (mod === "attendance") {
                await Promise.all([loadAttendance(), loadClasses(), loadStudents()]);
            } else if (mod === "examinations") {
                await Promise.all([loadExamRoutines(), loadExamMarks(), loadClasses(), loadClassrooms()]);
            } else if (mod === "notices") {
                await loadNotices();
            }
        }
    } catch (err) {
        showAlert(err.message, "danger");
    }
});
