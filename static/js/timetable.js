/**
 * Campus OS — Simplified Class Timetable Management, Automatic Scheduling (OR-Tools)
 * & Live Conflict-Checked Cell Editor.
 */

const TT_DEFAULT_PERIODS = [
    { number: 1, start: "09:30", end: "10:20", is_break: false, label: "Period 1" },
    { number: 2, start: "10:20", end: "11:10", is_break: false, label: "Period 2" },
    { number: 3, start: "11:10", end: "12:00", is_break: false, label: "Period 3" },
    { number: 4, start: "12:00", end: "12:50", is_break: false, label: "Period 4" },
    { number: 5, start: "12:50", end: "13:40", is_break: true, label: "LUNCH" },
    { number: 6, start: "13:40", end: "14:30", is_break: false, label: "Period 6" },
    { number: 7, start: "14:30", end: "15:20", is_break: false, label: "Period 7" },
    { number: 8, start: "15:20", end: "16:10", is_break: false, label: "Period 8" },
    { number: 9, start: "16:10", end: "17:20", is_break: false, label: "Period 9" },
];

const TT_DAYS_ALL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const ttState = {
    configs: [],
    currentConfig: null,
    faculty: [],
    classes: [],
    classrooms: [],
    activeView: "list", // "list" | "setup" | "editor"
};

function ttEsc(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function ttAlert(message, type = "success") {
    if (typeof showAlert === "function") {
        showAlert(message, type);
        return;
    }
    const container = document.getElementById("alertContainer");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `alert alert-${type} alert-dismissible fade show`;
    el.innerHTML = `<span>${ttEsc(message)}</span><button type="button" class="btn-close" data-bs-dismiss="alert"></button>`;
    container.innerHTML = "";
    container.appendChild(el);
    setTimeout(() => el.remove(), 6000);
}

async function ttFetch(url, options = {}) {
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

function ttModal(id) {
    return bootstrap.Modal.getOrCreateInstance(document.getElementById(id));
}

function ttFormat12h(hhmm) {
    if (!hhmm || !String(hhmm).includes(":")) return hhmm || "";
    const [hStr, mStr] = String(hhmm).split(":");
    const h = parseInt(hStr, 10);
    if (Number.isNaN(h)) return hhmm;
    const suffix = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h12).padStart(2, "0")}:${mStr} ${suffix}`;
}

function ttSwitchView(view) {
    ttState.activeView = view;
    const listEl = document.getElementById("ttListView");
    const setupEl = document.getElementById("ttSetupView");
    const editorEl = document.getElementById("ttEditorView");
    if (listEl) listEl.hidden = view !== "list";
    if (setupEl) setupEl.hidden = view !== "setup";
    if (editorEl) editorEl.hidden = view !== "editor";
}

// ================= DATA LOADERS =================

async function ttLoadMeta() {
    const [fac, cls, rooms] = await Promise.all([
        ttFetch("/api/admin/faculty"),
        ttFetch("/api/admin/classes"),
        ttFetch("/api/admin/classrooms"),
    ]);
    ttState.faculty = fac;
    ttState.classes = cls;
    ttState.classrooms = rooms;

    const dl = document.getElementById("classroomDatalist");
    if (dl) {
        dl.innerHTML = rooms.map((r) => `<option value="${ttEsc(r.room_number)}">${ttEsc(r.room_type)}</option>`).join("");
    }
}

async function ttLoadConfigs() {
    ttState.configs = await ttFetch("/api/admin/timetable/configs");
    renderTimetableList();
}

async function ttLoadConfigDetail(configId) {
    if (!configId) return;
    ttState.currentConfig = await ttFetch(`/api/admin/timetable/configs/${configId}`);
    updateEditorHeader();
    populateSectionFilter();
    renderRoutineGrid();
}

// ================= VIEW 1: TIMETABLE LIST =================

function renderTimetableList() {
    const tbody = document.getElementById("ttListTableBody");
    if (!tbody) return;

    if (!ttState.configs.length) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="text-center py-5 text-muted">
                    <i class="bi bi-calendar-week fs-2 d-block mb-2 opacity-50"></i>
                    <div class="fw-semibold text-dark mb-1">No class timetables created yet</div>
                    <p class="small mb-3">Click <strong>Create New Timetable</strong> to configure an academic batch and generate a conflict-free schedule.</p>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = ttState.configs
        .map((c) => {
            const isPub = c.status === "Published";
            const statusHtml = isPub
                ? `<span class="badge bg-success-subtle text-success"><i class="bi bi-check-circle-fill me-1"></i>Published</span>`
                : `<span class="badge bg-primary-subtle text-primary">Generated (Not Published)</span>`;
            const secBadges = (c.sections || [])
                .map((s) => `<span class="badge bg-light text-dark border me-1">${ttEsc(s.code)}</span>`)
                .join("");

            return `
                <tr>
                    <td>
                        <div class="fw-semibold text-dark">${ttEsc(c.title)}</div>
                        <small class="text-muted">${c.entry_count || 0} scheduled slot(s)</small>
                    </td>
                    <td>${ttEsc(c.academic_year)} <small class="text-muted">(${ttEsc(c.term)} Sem)</small></td>
                    <td>
                        <span class="fw-semibold">${ttEsc(c.branch)}</span>
                        <span class="text-muted small"> &bull; Year ${c.year}, Sem ${c.semester}</span>
                    </td>
                    <td>${secBadges || `<span class="text-muted small">-</span>`}</td>
                    <td>${statusHtml}</td>
                    <td class="small text-muted">${ttEsc(c.updated_at || "-")}</td>
                    <td class="text-end text-nowrap">
                        <button type="button" class="btn btn-sm btn-primary me-1" onclick="ttOpenEditor(${c.id})">
                            <i class="bi bi-grid-3x3 me-1"></i>Open / Edit
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-secondary me-1" onclick="ttOpenSetup(${c.id})" title="Edit Setup & Subjects">
                            <i class="bi bi-sliders"></i>
                        </button>
                        <button type="button" class="btn btn-sm btn-outline-danger" onclick="ttDeleteConfig(${c.id})" title="Delete Timetable">
                            <i class="bi bi-trash"></i>
                        </button>
                    </td>
                </tr>
            `;
        })
        .join("");
}

window.ttOpenEditor = async function (configId) {
    try {
        await ttLoadConfigDetail(configId);
        ttSwitchView("editor");
    } catch (err) {
        ttAlert(err.message, "danger");
    }
};

window.ttOpenSetup = async function (configId) {
    try {
        const cfg = await ttFetch(`/api/admin/timetable/configs/${configId}`);
        ttState.currentConfig = cfg;
        document.getElementById("ttSetupHeading").textContent = `Configure Timetable — ${cfg.title}`;
        populateSetupFormFromConfig(cfg);
        ttSwitchView("setup");
    } catch (err) {
        ttAlert(err.message, "danger");
    }
};

window.ttDeleteConfig = async function (configId) {
    const cfg = ttState.configs.find((c) => c.id === configId) || ttState.currentConfig;
    const label = cfg ? cfg.title : `#${configId}`;
    if (!confirm(`Delete timetable "${label}" and all its scheduled slots permanently?`)) return;
    try {
        const res = await ttFetch(`/api/admin/timetable/configs/${configId}`, { method: "DELETE" });
        ttAlert(res.message);
        if (ttState.currentConfig && ttState.currentConfig.id === configId) {
            ttState.currentConfig = null;
        }
        await ttLoadConfigs();
        ttSwitchView("list");
    } catch (err) {
        ttAlert(err.message, "danger");
    }
};

// ================= VIEW 3: EDITOR HEADER & ROUTINE GRID =================

function updateEditorHeader() {
    const cfg = ttState.currentConfig;
    if (!cfg) return;

    const titleEl = document.getElementById("ttEditorTitle");
    const badge = document.getElementById("ttStatusBadge");
    const pubBtn = document.getElementById("ttPublishBtn");

    if (titleEl) titleEl.textContent = cfg.title;

    const isPub = cfg.status === "Published";
    if (badge) {
        badge.className = isPub
            ? "badge bg-success-subtle text-success"
            : "badge bg-primary-subtle text-primary";
        badge.textContent = isPub ? "Published (Editable)" : "Generated — Ready to Publish";
    }
    if (pubBtn) {
        pubBtn.hidden = isPub;
    }
}

function populateSectionFilter() {
    const sel = document.getElementById("ttViewSectionFilter");
    if (!sel || !ttState.currentConfig) return;
    const prev = sel.value;
    const secs = ttState.currentConfig.sections || [];
    sel.innerHTML =
        `<option value="">All Sections (${secs.length})</option>` +
        secs.map((s) => `<option value="${ttEsc(s.code)}">${ttEsc(s.code)}${s.room_no ? ` (${ttEsc(s.room_no)})` : ""}</option>`).join("");
    if (prev && secs.some((s) => s.code === prev)) sel.value = prev;
}

function renderRoutineGrid() {
    const host = document.getElementById("routineGridHost");
    if (!host) return;
    const cfg = ttState.currentConfig;
    if (!cfg) {
        host.innerHTML = `<div class="saas-empty-state">Select a timetable to view or edit.</div>`;
        return;
    }

    const sectionFilter = document.getElementById("ttViewSectionFilter")?.value || "";
    const sections = (cfg.sections || []).filter((s) => !sectionFilter || s.code === sectionFilter);
    const workingDays = cfg.working_days || ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const periods = (cfg.periods || TT_DEFAULT_PERIODS).slice().sort((a, b) => a.number - b.number);
    const entries = cfg.entries || [];

    if (!entries.length) {
        host.innerHTML = `
            <div class="saas-empty-state">
                <i class="bi bi-calendar2-week"></i>
                <div class="fw-semibold text-dark mb-1">No slots generated for "${ttEsc(cfg.title)}" yet</div>
                <p class="small mb-3">Click <strong>Edit Setup</strong> and use <strong>Save &amp; Generate Timetable</strong> to create the weekly schedule.</p>
            </div>
        `;
        return;
    }

    // Index entries by section|day|period
    const entryIndex = {};
    entries.forEach((e) => {
        entryIndex[`${e.section_code}|${e.day_of_week}|${e.period_number}`] = e;
    });

    const totalRows = sections.length * workingDays.length;
    const lunchRendered = new Set();

    const headerCols = periods
        .map(
            (p) => `
            <th class="col-period">
                <div class="period-num">${p.number}</div>
                <div class="period-time">${ttEsc(ttFormat12h(p.start))} - ${ttEsc(ttFormat12h(p.end))}</div>
            </th>`
        )
        .join("");

    let bodyRows = "";
    sections.forEach((sec) => {
        const secLabel = `${cfg.branch} SEM-${cfg.semester}<br>${sec.code}${sec.room_no ? `<br>${sec.room_no}` : ""}`;
        workingDays.forEach((day, dIdx) => {
            bodyRows += "<tr>";
            if (dIdx === 0) {
                bodyRows += `<td rowspan="${workingDays.length}" class="col-section-band"><div class="section-band-text">${secLabel}</div></td>`;
            }
            bodyRows += `<td class="col-day">${ttEsc(day.slice(0, 3).toUpperCase())}</td>`;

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
                    bodyRows += `
                        <td class="slot-cell slot-empty" onclick="openEditCell(null, '${ttEsc(sec.code)}', '${ttEsc(day)}', ${p.number})" title="Click to add a class slot">
                            <span class="slot-add-hint">+</span>
                        </td>
                    `;
                    return;
                }

                const span = Math.max(1, Number(e.span || 1));
                if (span > 1) skipUntil = p.number + span - 1;

                let cellClass = "slot-cell";
                if (e.session_type === "Practical") cellClass += " slot-practical";
                else if (e.session_type === "Activity") cellClass += " slot-activity";

                const facText =
                    e.faculty_display && e.faculty_display !== "TBA"
                        ? `<div class="slot-fac">${ttEsc(e.faculty_display)}</div>`
                        : `<div class="slot-fac text-muted fst-italic">Unassigned</div>`;
                const roomText = e.room_no ? `<div class="slot-room">${ttEsc(e.room_no)}</div>` : "";
                const subjLine =
                    e.subject_name && e.subject_name.toLowerCase() !== (e.subject_code || "").toLowerCase()
                        ? `<div class="slot-subj-name">${ttEsc(e.subject_name)}</div>`
                        : "";

                bodyRows += `
                    <td colspan="${span}" class="${cellClass}" onclick="openEditCell(${e.id}, '${ttEsc(sec.code)}', '${ttEsc(day)}', ${p.number})" title="Click to edit slot">
                        <div class="slot-code">${ttEsc(e.subject_code || e.subject_name)}</div>
                        ${subjLine}
                        ${facText}
                        ${roomText}
                    </td>
                `;
            });

            bodyRows += "</tr>";
        });
    });

    const termLabel = `${cfg.term || "Odd"} Sem`;
    host.innerHTML = `
        <div class="routine-sheet-header">
            <h2 class="routine-sheet-title">CAMPUS OS &mdash; OFFICIAL CLASS TIMETABLE</h2>
            <p class="routine-sheet-meta">
                Department: <strong>${ttEsc(cfg.branch)}</strong> &bull;
                Year ${cfg.year} &bull; Semester ${cfg.semester} (${ttEsc(termLabel)}) &bull;
                Academic Year: <strong>${ttEsc(cfg.academic_year)}</strong>
            </p>
        </div>
        <div class="table-responsive">
            <table class="college-routine-table">
                <thead>
                    <tr>
                        <th style="width: 66px;">${ttEsc((cfg.term || "ODD").toUpperCase())}<br>SEM</th>
                        <th style="width: 68px;">Time &rarr;<br>Day &darr;</th>
                        ${headerCols}
                    </tr>
                </thead>
                <tbody>
                    ${bodyRows}
                </tbody>
            </table>
        </div>
    `;
}

// ================= CELL EDIT MODAL (PERMANENT EDITING + LIVE CLASH CHECK) =================

window.openEditCell = function (entryId, sectionCode, day, periodNum) {
    const cfg = ttState.currentConfig;
    if (!cfg) return;

    const entry = entryId ? (cfg.entries || []).find((e) => e.id === entryId) : null;
    document.getElementById("ttCellForm").reset();
    document.getElementById("cellEntryId").value = entry ? entry.id : "";
    document.getElementById("cellSectionCode").value = sectionCode;

    // Populate Day dropdown from batch working days (include current day if outside default)
    const days = Array.from(new Set([...(cfg.working_days || TT_DAYS_ALL), day]));
    const daySel = document.getElementById("cellDay");
    daySel.innerHTML = days.map((d) => `<option value="${ttEsc(d)}">${ttEsc(d)}</option>`).join("");
    daySel.value = entry ? entry.day_of_week : day;

    // Populate Period & Timing dropdown from batch non-break periods
    const teachingPeriods = (cfg.periods || TT_DEFAULT_PERIODS)
        .filter((p) => !p.is_break)
        .sort((a, b) => a.number - b.number);
    const periodSel = document.getElementById("cellPeriod");
    periodSel.innerHTML = teachingPeriods
        .map(
            (p) =>
                `<option value="${p.number}">Period ${p.number} (${ttEsc(ttFormat12h(p.start))} – ${ttEsc(ttFormat12h(p.end))})</option>`
        )
        .join("");
    periodSel.value = String(entry ? entry.period_number : periodNum);

    // Populate Faculty dropdowns
    const facOpts =
        `<option value="">-- Unassigned --</option>` +
        ttState.faculty
            .map((f) => `<option value="${f.id}">${ttEsc(f.name)}${f.department ? ` (${ttEsc(f.department)})` : ""}</option>`)
            .join("");
    document.getElementById("cellFaculty").innerHTML = facOpts;
    document.getElementById("cellSecondaryFaculty").innerHTML = ttState.faculty
        .map((f) => `<option value="${f.id}">${ttEsc(f.name)}</option>`)
        .join("");

    const deleteBtn = document.getElementById("cellDeleteBtn");
    const conflictFlag = document.getElementById("cellConflictFlag");
    if (conflictFlag) {
        conflictFlag.hidden = true;
        conflictFlag.innerHTML = "";
    }

    document.getElementById("ttCellModalTitle").textContent = entry
        ? `Edit Class Slot — ${entry.subject_code || entry.subject_name}`
        : "Add Class Slot";
    document.getElementById("ttCellModalSubtitle").textContent = `${cfg.title} • ${sectionCode}`;

    if (entry) {
        deleteBtn.hidden = false;
        document.getElementById("cellSubjCode").value = entry.subject_code || "";
        document.getElementById("cellSubjName").value = entry.subject_name || "";
        document.getElementById("cellSessionType").value = entry.session_type || "Theory";
        document.getElementById("cellSpan").value = String(entry.span || 1);
        document.getElementById("cellRoom").value = entry.room_no || "";
        document.getElementById("cellFaculty").value = entry.faculty_id ? String(entry.faculty_id) : "";
        const secIds = new Set((entry.secondary_faculty_ids || []).map(String));
        Array.from(document.getElementById("cellSecondaryFaculty").options).forEach((o) => {
            o.selected = secIds.has(o.value);
        });
    } else {
        deleteBtn.hidden = true;
        const secObj = (cfg.sections || []).find((s) => s.code === sectionCode);
        document.getElementById("cellRoom").value = secObj?.room_no || "";
        document.getElementById("cellSpan").value = "1";
    }

    ttModal("ttCellModal").show();
};

async function runLiveCellConflictCheck() {
    const cfg = ttState.currentConfig;
    const flagEl = document.getElementById("cellConflictFlag");
    if (!cfg || !flagEl) return;

    const facVal = document.getElementById("cellFaculty")?.value || "";
    const secFacs = Array.from(document.getElementById("cellSecondaryFaculty")?.selectedOptions || []).map((o) => Number(o.value));

    try {
        const res = await ttFetch(`/api/admin/timetable/configs/${cfg.id}/check-faculty-conflicts`, {
            method: "POST",
            body: JSON.stringify({
                cell_check: {
                    entry_id: document.getElementById("cellEntryId").value || null,
                    section_code: document.getElementById("cellSectionCode").value,
                    day_of_week: document.getElementById("cellDay").value,
                    period_number: Number(document.getElementById("cellPeriod").value),
                    span: Number(document.getElementById("cellSpan").value) || 1,
                    faculty_id: facVal ? Number(facVal) : null,
                    secondary_faculty_ids: secFacs,
                    room_no: document.getElementById("cellRoom").value,
                    session_type: document.getElementById("cellSessionType").value,
                },
            }),
        });
        if (!res.ok && res.error) {
            flagEl.hidden = false;
            flagEl.innerHTML = `<i class="bi bi-flag-fill text-danger me-1"></i><strong>CONFLICT DETECTED:</strong> ${ttEsc(res.error)}`;
        } else {
            flagEl.hidden = true;
            flagEl.innerHTML = "";
        }
    } catch {
        flagEl.hidden = true;
    }
}

// ================= VIEW 2: SETUP & SUBJECTS FORM =================

function getUniqueConfigSubjects(cfg) {
    const map = new Map();
    const src = (cfg.subjects && cfg.subjects.length ? cfg.subjects : cfg.entries) || [];
    src.forEach((s) => {
        const skey = (s.subject_code || s.subject_name || "").trim().toLowerCase();
        if (!skey || map.has(skey)) return;
        const consec = Math.max(1, Number(s.consecutive_periods || s.span || 1));
        const lec =
            s.lectures_per_week != null
                ? Math.max(1, Number(s.lectures_per_week))
                : Math.max(1, Math.round(Number(s.weekly_hours || consec) / consec));
        map.set(skey, {
            subject_key: skey,
            subject_code: s.subject_code || "",
            subject_name: s.subject_name || s.subject_code || "",
            session_type: s.session_type || "Theory",
            lectures_per_week: lec,
            consecutive_periods: consec,
            preferred_room_no: s.preferred_room_no || s.room_no || "",
        });
    });
    return Array.from(map.values());
}

function buildPeriodRowHtml(p) {
    return `
        <tr class="cfg-period-row">
            <td><input type="number" class="form-control form-control-sm p-num" min="1" value="${p.number}"></td>
            <td><input type="time" class="form-control form-control-sm p-start" value="${ttEsc(p.start)}"></td>
            <td><input type="time" class="form-control form-control-sm p-end" value="${ttEsc(p.end)}"></td>
            <td class="text-center"><input type="checkbox" class="form-check-input p-break" ${p.is_break ? "checked" : ""}></td>
            <td><input type="text" class="form-control form-control-sm p-label" value="${ttEsc(p.label || `Period ${p.number}`)}"></td>
            <td class="text-end"><button type="button" class="btn btn-sm btn-outline-danger" onclick="this.closest('tr').remove()"><i class="bi bi-x"></i></button></td>
        </tr>
    `;
}

function buildSectionRowHtml(sec = {}) {
    const classOpts =
        `<option value="">-- Optional --</option>` +
        ttState.classes
            .map((c) => `<option value="${c.id}" ${Number(sec.class_id) === c.id ? "selected" : ""}>${ttEsc(c.class_code)} - ${ttEsc(c.class_name)}</option>`)
            .join("");
    return `
        <tr class="cfg-section-row">
            <td><input type="text" class="form-control form-control-sm s-code" value="${ttEsc(sec.code || "")}" placeholder="e.g. SEC-A"></td>
            <td><input type="text" class="form-control form-control-sm s-room" list="classroomDatalist" value="${ttEsc(sec.room_no || "")}" placeholder="e.g. LH-124"></td>
            <td><input type="number" class="form-control form-control-sm s-strength" min="1" value="${sec.strength || 60}" style="width: 85px;"></td>
            <td><select class="form-select form-select-sm s-class">${classOpts}</select></td>
            <td class="text-end"><button type="button" class="btn btn-sm btn-outline-danger" onclick="this.closest('tr').remove(); syncSectionCountInput();"><i class="bi bi-x"></i></button></td>
        </tr>
    `;
}

function buildSubjectRowHtml(subj = {}, rowIdx = 1) {
    const consec = Math.max(1, Number(subj.consecutive_periods || 1));
    const lecPerWeek =
        subj.lectures_per_week != null
            ? Math.max(1, Number(subj.lectures_per_week))
            : subj.weekly_hours != null
            ? Math.max(1, Math.round(Number(subj.weekly_hours) / consec))
            : 3;

    return `
        <tr class="cfg-subject-row">
            <td class="text-muted small fw-semibold subj-row-num">${rowIdx}</td>
            <td><input type="text" class="form-control form-control-sm subj-code" value="${ttEsc(subj.subject_code || "")}" placeholder="e.g. PCC-CS 501" style="min-width: 110px;"></td>
            <td><input type="text" class="form-control form-control-sm subj-name" value="${ttEsc(subj.subject_name || "")}" placeholder="Subject name" style="min-width: 150px;"></td>
            <td>
                <select class="form-select form-select-sm subj-type" style="width: 110px;">
                    <option value="Theory" ${subj.session_type === "Theory" || !subj.session_type ? "selected" : ""}>Theory</option>
                    <option value="Practical" ${subj.session_type === "Practical" ? "selected" : ""}>Practical</option>
                    <option value="Activity" ${subj.session_type === "Activity" ? "selected" : ""}>Activity</option>
                </select>
            </td>
            <td><input type="number" class="form-control form-control-sm subj-lec" min="1" max="15" value="${lecPerWeek}" style="width: 72px;"></td>
            <td><input type="number" class="form-control form-control-sm subj-consec" min="1" max="4" value="${consec}" style="width: 72px;"></td>
            <td><input type="text" class="form-control form-control-sm subj-room" list="classroomDatalist" value="${ttEsc(subj.preferred_room_no || "")}" placeholder="Auto" style="min-width: 100px;"></td>
            <td class="text-end"><button type="button" class="btn btn-sm btn-outline-danger" onclick="this.closest('tr').remove(); renumberSubjectRows();"><i class="bi bi-x"></i></button></td>
        </tr>
    `;
}

function syncSectionCountInput() {
    const inp = document.getElementById("cfgSectionCount");
    if (inp) inp.value = String(document.querySelectorAll(".cfg-section-row").length);
}

function renumberSubjectRows() {
    const rows = document.querySelectorAll(".cfg-subject-row");
    rows.forEach((tr, idx) => {
        const numCell = tr.querySelector(".subj-row-num");
        if (numCell) numCell.textContent = String(idx + 1);
    });
    const inp = document.getElementById("cfgSubjectCount");
    if (inp) inp.value = String(rows.length);
}

function resizeSectionRows(targetCount) {
    const count = Math.max(1, Math.min(12, parseInt(targetCount, 10) || 1));
    const body = document.getElementById("cfgSectionsBody");
    if (!body) return;
    const rows = Array.from(body.querySelectorAll(".cfg-section-row"));
    if (rows.length < count) {
        const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        for (let i = rows.length; i < count; i++) {
            const letter = letters[i] || String(i + 1);
            body.insertAdjacentHTML("beforeend", buildSectionRowHtml({ code: `SEC-${letter}`, room_no: "", strength: 60 }));
        }
    } else if (rows.length > count) {
        for (let i = rows.length - 1; i >= count; i--) rows[i].remove();
    }
    syncSectionCountInput();
}

function resizeSubjectRows(targetCount) {
    const count = Math.max(1, Math.min(20, parseInt(targetCount, 10) || 1));
    const body = document.getElementById("cfgSubjectsBody");
    if (!body) return;
    const rows = Array.from(body.querySelectorAll(".cfg-subject-row"));
    if (rows.length < count) {
        for (let i = rows.length; i < count; i++) {
            body.insertAdjacentHTML("beforeend", buildSubjectRowHtml({ lectures_per_week: 3, consecutive_periods: 1 }, i + 1));
        }
    } else if (rows.length > count) {
        for (let i = rows.length - 1; i >= count; i--) rows[i].remove();
    }
    renumberSubjectRows();
}

function initBlankSetupForm() {
    document.getElementById("ttSetupHeading").textContent = "Create New Class Timetable";
    document.getElementById("cfgTitle").value = "";
    document.getElementById("cfgAcademicYear").value = "2026-2027";
    document.getElementById("cfgTerm").value = "Odd";
    document.getElementById("cfgBranch").value = "CSE";
    document.getElementById("cfgYear").value = "3";
    document.getElementById("cfgSemester").value = "5";

    document.querySelectorAll(".cfg-day-cb").forEach((cb) => {
        cb.checked = ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].includes(cb.value);
    });
    document.getElementById("cfgPeriodsBody").innerHTML = TT_DEFAULT_PERIODS.map(buildPeriodRowHtml).join("");
    document.getElementById("cfgSectionsBody").innerHTML = [
        buildSectionRowHtml({ code: "SEC-A", room_no: "", strength: 60 }),
        buildSectionRowHtml({ code: "SEC-B", room_no: "", strength: 60 }),
    ].join("");
    syncSectionCountInput();

    document.getElementById("cfgSubjectsBody").innerHTML = Array.from({ length: 4 }, (_, i) =>
        buildSubjectRowHtml({ lectures_per_week: 3, consecutive_periods: 1 }, i + 1)
    ).join("");
    renumberSubjectRows();
}

function populateSetupFormFromConfig(cfg) {
    if (!cfg) {
        initBlankSetupForm();
        return;
    }
    document.getElementById("cfgTitle").value = cfg.title || "";
    document.getElementById("cfgAcademicYear").value = cfg.academic_year || "2026-2027";
    document.getElementById("cfgTerm").value = cfg.term || "Odd";
    document.getElementById("cfgBranch").value = cfg.branch || "CSE";
    document.getElementById("cfgYear").value = cfg.year || 3;
    document.getElementById("cfgSemester").value = cfg.semester || 5;

    const days = new Set(cfg.working_days || []);
    document.querySelectorAll(".cfg-day-cb").forEach((cb) => {
        cb.checked = days.has(cb.value);
    });

    const periods = cfg.periods && cfg.periods.length ? cfg.periods : TT_DEFAULT_PERIODS;
    document.getElementById("cfgPeriodsBody").innerHTML = periods.map(buildPeriodRowHtml).join("");

    const secs = cfg.sections && cfg.sections.length ? cfg.sections : [{ code: "SEC-A", room_no: "", strength: 60 }];
    document.getElementById("cfgSectionsBody").innerHTML = secs.map(buildSectionRowHtml).join("");
    syncSectionCountInput();

    const uniqueSubjs = getUniqueConfigSubjects(cfg);
    document.getElementById("cfgSubjectsBody").innerHTML = uniqueSubjs.length
        ? uniqueSubjs.map((s, idx) => buildSubjectRowHtml(s, idx + 1)).join("")
        : buildSubjectRowHtml({ lectures_per_week: 3, consecutive_periods: 1 }, 1);
    renumberSubjectRows();
}

function collectSetupPayload() {
    const working_days = Array.from(document.querySelectorAll(".cfg-day-cb:checked")).map((cb) => cb.value);
    const periods = Array.from(document.querySelectorAll(".cfg-period-row")).map((tr) => ({
        number: Number(tr.querySelector(".p-num").value),
        start: tr.querySelector(".p-start").value,
        end: tr.querySelector(".p-end").value,
        is_break: tr.querySelector(".p-break").checked,
        label: tr.querySelector(".p-label").value.trim(),
    }));
    const sections = Array.from(document.querySelectorAll(".cfg-section-row"))
        .map((tr) => ({
            code: tr.querySelector(".s-code").value.trim(),
            room_no: tr.querySelector(".s-room").value.trim(),
            strength: Number(tr.querySelector(".s-strength").value) || 60,
            class_id: tr.querySelector(".s-class").value ? Number(tr.querySelector(".s-class").value) : null,
        }))
        .filter((s) => s.code);

    const existingFacMap = {};
    if (ttState.currentConfig) {
        (ttState.currentConfig.subjects || []).forEach((s) => {
            const skey = (s.subject_code || s.subject_name || "").trim().toLowerCase();
            if (s.section_code && skey && s.faculty_id) {
                existingFacMap[`${s.section_code}|${skey}`] = Number(s.faculty_id);
            }
        });
    }

    const baseSubjects = Array.from(document.querySelectorAll(".cfg-subject-row"))
        .map((tr) => {
            const lec = Math.max(1, Number(tr.querySelector(".subj-lec").value) || 1);
            const consec = Math.max(1, Number(tr.querySelector(".subj-consec").value) || 1);
            const sessionType = tr.querySelector(".subj-type").value;
            return {
                subject_code: tr.querySelector(".subj-code").value.trim().toUpperCase(),
                subject_name: tr.querySelector(".subj-name").value.trim(),
                session_type: sessionType,
                lectures_per_week: lec,
                weekly_hours: lec * consec,
                consecutive_periods: consec,
                preferred_room_no: tr.querySelector(".subj-room").value.trim(),
                requires_lab: sessionType === "Practical",
            };
        })
        .filter((s) => s.subject_code || s.subject_name);

    const subjects = [];
    sections.forEach((sec) => {
        baseSubjects.forEach((subj) => {
            const skey = (subj.subject_code || subj.subject_name || "").trim().toLowerCase();
            subjects.push({
                section_code: sec.code,
                class_id: sec.class_id || null,
                subject_code: subj.subject_code,
                subject_name: subj.subject_name || subj.subject_code,
                session_type: subj.session_type,
                lectures_per_week: subj.lectures_per_week,
                weekly_hours: subj.weekly_hours,
                consecutive_periods: subj.consecutive_periods,
                faculty_id: existingFacMap[`${sec.code}|${skey}`] || null,
                preferred_room_no: subj.preferred_room_no,
                requires_lab: subj.requires_lab,
                min_capacity: sec.strength || 60,
            });
        });
    });

    return {
        title: document.getElementById("cfgTitle").value.trim(),
        academic_year: document.getElementById("cfgAcademicYear").value.trim(),
        term: document.getElementById("cfgTerm").value,
        branch: document.getElementById("cfgBranch").value.trim().toUpperCase(),
        year: Number(document.getElementById("cfgYear").value) || 3,
        semester: Number(document.getElementById("cfgSemester").value) || 5,
        working_days,
        periods,
        sections,
        subjects,
    };
}

async function saveAndGenerateTimetable() {
    const payload = collectSetupPayload();
    if (!payload.sections.length) {
        ttAlert("Please add at least one section (e.g. SEC-A).", "warning");
        return;
    }
    if (!payload.subjects.length) {
        ttAlert("Please add at least one subject with lectures per week.", "warning");
        return;
    }

    const btn = document.getElementById("saveAndGenerateBtn");
    const origHtml = btn ? btn.innerHTML : "";
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>Generating...`;
    }

    try {
        let configId = ttState.currentConfig?.id;
        if (configId) {
            await ttFetch(`/api/admin/timetable/configs/${configId}`, {
                method: "PUT",
                body: JSON.stringify(payload),
            });
        } else {
            const created = await ttFetch("/api/admin/timetable/configs", {
                method: "POST",
                body: JSON.stringify(payload),
            });
            configId = created.id;
        }

        const genRes = await ttFetch(`/api/admin/timetable/configs/${configId}/generate`, {
            method: "POST",
            body: JSON.stringify({}),
        });
        ttAlert(genRes.message || "Timetable generated successfully!", "success");

        await ttLoadConfigs();
        await ttLoadConfigDetail(configId);
        ttSwitchView("editor");
    } catch (err) {
        ttAlert(err.message, "danger");
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

// ================= BOOTSTRAP & EVENT BINDINGS =================

document.addEventListener("DOMContentLoaded", async () => {
    if (!document.getElementById("timetableApp")) return;

    // Navigation between List, Setup, and Editor views
    document.getElementById("ttCreateNewBtn")?.addEventListener("click", () => {
        ttState.currentConfig = null;
        initBlankSetupForm();
        ttSwitchView("setup");
    });

    document.getElementById("ttSetupBackBtn")?.addEventListener("click", async () => {
        await ttLoadConfigs();
        ttSwitchView("list");
    });

    document.getElementById("ttEditorBackBtn")?.addEventListener("click", async () => {
        await ttLoadConfigs();
        ttSwitchView("list");
    });

    document.getElementById("ttEditSetupBtn")?.addEventListener("click", () => {
        if (!ttState.currentConfig) return;
        document.getElementById("ttSetupHeading").textContent = `Configure Timetable — ${ttState.currentConfig.title}`;
        populateSetupFormFromConfig(ttState.currentConfig);
        ttSwitchView("setup");
    });

    document.getElementById("ttPublishBtn")?.addEventListener("click", async () => {
        if (!ttState.currentConfig) return;
        try {
            const res = await ttFetch(`/api/admin/timetable/configs/${ttState.currentConfig.id}/publish`, {
                method: "POST",
                body: JSON.stringify({}),
            });
            ttAlert(res.message, "success");
            await Promise.all([ttLoadConfigs(), ttLoadConfigDetail(ttState.currentConfig.id)]);
        } catch (err) {
            ttAlert(err.message, "danger");
        }
    });

    document.getElementById("ttPrintBtn")?.addEventListener("click", () => {
        window.print();
    });

    document.getElementById("ttDeleteBatchBtn")?.addEventListener("click", () => {
        if (ttState.currentConfig) ttDeleteConfig(ttState.currentConfig.id);
    });

    document.getElementById("ttViewSectionFilter")?.addEventListener("change", renderRoutineGrid);

    // Setup Builder controls
    document.getElementById("addPeriodRowBtn")?.addEventListener("click", () => {
        const rows = document.querySelectorAll(".cfg-period-row");
        const nextNum = rows.length + 1;
        document.getElementById("cfgPeriodsBody").insertAdjacentHTML(
            "beforeend",
            buildPeriodRowHtml({ number: nextNum, start: "10:00", end: "10:50", is_break: false, label: `Period ${nextNum}` })
        );
    });

    document.getElementById("cfgSectionCount")?.addEventListener("change", (e) => {
        resizeSectionRows(e.target.value);
    });
    document.getElementById("cfgSubjectCount")?.addEventListener("change", (e) => {
        resizeSubjectRows(e.target.value);
    });

    document.getElementById("addSectionRowBtn")?.addEventListener("click", () => {
        const count = document.querySelectorAll(".cfg-section-row").length;
        resizeSectionRows(count + 1);
    });

    document.getElementById("addSubjectRowBtn")?.addEventListener("click", () => {
        const nextIdx = document.querySelectorAll(".cfg-subject-row").length + 1;
        document.getElementById("cfgSubjectsBody").insertAdjacentHTML(
            "beforeend",
            buildSubjectRowHtml({ lectures_per_week: 3, consecutive_periods: 1 }, nextIdx)
        );
        renumberSubjectRows();
    });

    document.getElementById("saveAndGenerateBtn")?.addEventListener("click", saveAndGenerateTimetable);

    // Cell Editor live conflict check
    ["cellDay", "cellPeriod", "cellFaculty", "cellSecondaryFaculty", "cellRoom", "cellSpan", "cellSessionType"].forEach((id) => {
        document.getElementById(id)?.addEventListener("change", runLiveCellConflictCheck);
    });

    document.getElementById("cellDeleteBtn")?.addEventListener("click", async () => {
        const entryId = document.getElementById("cellEntryId").value;
        if (!entryId || !confirm("Remove this slot from the timetable?")) return;
        try {
            const res = await ttFetch(`/api/admin/timetable/entries/${entryId}`, { method: "DELETE" });
            ttModal("ttCellModal").hide();
            ttAlert(res.message);
            await Promise.all([ttLoadConfigs(), ttLoadConfigDetail(ttState.currentConfig.id)]);
        } catch (err) {
            ttAlert(err.message, "danger");
        }
    });

    document.getElementById("ttCellForm")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const entryId = document.getElementById("cellEntryId").value;
        const secFacs = Array.from(document.getElementById("cellSecondaryFaculty").selectedOptions).map((o) => Number(o.value));
        const payload = {
            section_code: document.getElementById("cellSectionCode").value,
            day_of_week: document.getElementById("cellDay").value,
            period_number: Number(document.getElementById("cellPeriod").value),
            span: Number(document.getElementById("cellSpan").value) || 1,
            subject_code: document.getElementById("cellSubjCode").value.trim(),
            subject_name: document.getElementById("cellSubjName").value.trim(),
            session_type: document.getElementById("cellSessionType").value,
            faculty_id: document.getElementById("cellFaculty").value ? Number(document.getElementById("cellFaculty").value) : null,
            secondary_faculty_ids: secFacs,
            room_no: document.getElementById("cellRoom").value.trim(),
        };

        try {
            const res = await ttFetch(
                entryId
                    ? `/api/admin/timetable/entries/${entryId}`
                    : `/api/admin/timetable/configs/${ttState.currentConfig.id}/entries`,
                { method: entryId ? "PUT" : "POST", body: JSON.stringify(payload) }
            );
            ttModal("ttCellModal").hide();
            ttAlert(res.message, "success");
            await Promise.all([ttLoadConfigs(), ttLoadConfigDetail(ttState.currentConfig.id)]);
        } catch (err) {
            ttAlert(err.message, "danger");
        }
    });

    // Initial load: show clean list of created timetables
    try {
        await ttLoadMeta();
        await ttLoadConfigs();
        ttSwitchView("list");
    } catch (err) {
        ttAlert(err.message, "danger");
    }
});
