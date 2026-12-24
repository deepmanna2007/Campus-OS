"""
Campus OS — Automatic Class Timetable Generator, Permanent Slot Editing
& Change Notification Flask Routes.
"""

import json
from datetime import datetime
from collections import defaultdict
from flask import request, jsonify, session

from timetable_engine import (
    DEFAULT_WORKING_DAYS,
    DEFAULT_PERIODS,
    solve_timetable_cpsat,
)


def _format_time_12h(hhmm):
    """Convert '13:40' -> '01:40 PM' for clear student/faculty notices."""
    val = (hhmm or "").strip()
    if ":" not in val:
        return val
    parts = val.split(":")
    try:
        h = int(parts[0])
        m = int(parts[1])
    except (ValueError, IndexError):
        return val
    suffix = "PM" if h >= 12 else "AM"
    h12 = 12 if h % 12 == 0 else h % 12
    return f"{h12:02d}:{m:02d} {suffix}"


def _format_time_range_12h(start_t, end_t):
    return f"{_format_time_12h(start_t)} – {_format_time_12h(end_t)}"


def _loads_json(raw, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _date_to_day_name(date_str):
    try:
        return datetime.strptime(date_str, "%Y-%m-%d").strftime("%A")
    except ValueError:
        return None


def _entry_faculty_ids(entry):
    ids = []
    if entry.faculty_id:
        ids.append(int(entry.faculty_id))
    for fid in _loads_json(entry.secondary_faculty_ids_json, []):
        if fid and int(fid) not in ids:
            ids.append(int(fid))
    return ids


def _entry_periods(entry):
    start = int(entry.period_number)
    span = max(1, int(entry.span or 1))
    return list(range(start, start + span))


def _section_key(raw):
    """Normalize section labels ('SEC-A', 'Sec A', 'Section A', 'A') -> 'A' for reliable comparison."""
    s = (raw or "").strip().upper()
    for prefix in ("SECTION-", "SECTION ", "SEC-", "SEC "):
        if s.startswith(prefix):
            s = s[len(prefix):].strip()
            break
    return s


def _student_matches_config_section(student, config, section_code):
    """
    Strictly check whether a Student belongs to the exact (branch, academic_year, year, semester, section)
    of a TimetableConfig section. Never matches students assigned to a different section.
    """
    if not student or not config or not section_code:
        return False
    stu_sec = _section_key(student.section)
    cfg_sec = _section_key(section_code)
    if not stu_sec or not cfg_sec or stu_sec != cfg_sec:
        return False

    if config.branch and student.department:
        if student.department.strip().lower() != config.branch.strip().lower():
            return False
    elif config.branch and not student.department:
        return False

    if config.semester is not None and student.semester != config.semester:
        return False

    if config.year is not None and student.year is not None and student.year != config.year:
        return False

    if config.academic_year and student.academic_year:
        if student.academic_year.strip().lower() != config.academic_year.strip().lower():
            return False

    return True


def _format_faculty_short(faculty):
    if not faculty:
        return "TBA"
    parts = faculty.name.strip().split()
    initials = "".join(p[0].upper() for p in parts if p) if len(parts) > 1 else faculty.name[:3].upper()
    dept = (faculty.department or "").strip().upper()
    return f"{initials}({dept})" if dept else initials


def register_timetable_routes(app, db, role_required, login_required, parse_int, models, emit_notifications=None):
    Faculty = models["Faculty"]
    Student = models["Student"]
    Classroom = models["Classroom"]
    CollegeClass = models["CollegeClass"]
    ClassStudent = models["ClassStudent"]
    ClassRoutine = models["ClassRoutine"]
    TimetableConfig = models["TimetableConfig"]
    TimetableSubjectAssignment = models["TimetableSubjectAssignment"]
    FacultyAvailability = models["FacultyAvailability"]
    TimetableEntry = models["TimetableEntry"]
    FacultyAbsence = models["FacultyAbsence"]
    TimetableOverride = models["TimetableOverride"]
    TimetableNotification = models["TimetableNotification"]
    UserNotification = models.get("UserNotification")

    # ----------------- INTERNAL HELPERS -----------------

    def _get_faculty_availability_map():
        rows = FacultyAvailability.query.all()
        avail_map = {}
        for r in rows:
            avail_map[r.faculty_id] = {
                "max_hours_per_day": r.max_hours_per_day,
                "max_hours_per_week": r.max_hours_per_week,
                "unavailable_slots": set(_loads_json(r.unavailable_slots_json, [])),
            }
        return avail_map

    def _get_external_published_busy(exclude_config_id=None):
        """
        Collect (faculty_id, day, period) and (room_lower, day, period) occupied by
        OTHER published TimetableConfigs so cross-year / cross-branch collisions are impossible.
        """
        q = TimetableEntry.query.filter_by(is_published=True)
        if exclude_config_id is not None:
            q = q.filter(TimetableEntry.config_id != exclude_config_id)
        entries = q.all()

        fac_busy = set()
        room_busy = set()
        fac_load = defaultdict(int)
        for e in entries:
            periods = _entry_periods(e)
            for fid in _entry_faculty_ids(e):
                fac_load[fid] += len(periods)
                for p in periods:
                    fac_busy.add((fid, e.day_of_week, p))
            rm = (e.room_no or "").strip().lower()
            if rm and e.session_type != "Activity":
                for p in periods:
                    room_busy.add((rm, e.day_of_week, p))
        return fac_busy, room_busy, fac_load

    def _resolve_section_student_ids(config, section_code, entry_class_id=None):
        """
        Strictly resolve students belonging to THIS exact section (section_code):
        1. Students whose profile (department, academic_year, year, semester, section) matches this section.
        2. Students enrolled in the section's linked CollegeClass (ONLY if they have no section assigned
           or their assigned section matches section_code).
        NEVER falls back to broadcasting to all students of the year/semester.
        """
        student_ids = set()
        target_sec_key = _section_key(section_code)

        # 1. Match students by their assigned Section + Branch + Semester (+ Academic Year / Year)
        if config and target_sec_key:
            candidates = Student.query.filter(
                Student.section.isnot(None),
                Student.semester == config.semester,
            ).all()
            for stu in candidates:
                if _student_matches_config_section(stu, config, section_code):
                    student_ids.add(stu.id)

        # 2. Match students explicitly enrolled in this section's linked CollegeClass
        class_ids = set()
        if entry_class_id:
            class_ids.add(int(entry_class_id))
        sections = _loads_json(config.sections_json, []) if config else []
        for s in sections:
            if _section_key(s.get("code")) == target_sec_key and s.get("class_id"):
                class_ids.add(int(s["class_id"]))

        if class_ids:
            enrolled_ids = [
                en.student_id for en in ClassStudent.query.filter(ClassStudent.class_id.in_(list(class_ids))).all()
            ]
            if enrolled_ids:
                for stu in Student.query.filter(Student.id.in_(enrolled_ids)).all():
                    stu_sec_key = _section_key(stu.section)
                    # Only include enrolled student if they aren't assigned to a DIFFERENT section
                    if not stu_sec_key or stu_sec_key == target_sec_key:
                        student_ids.add(stu.id)

        return sorted(student_ids)

    def _notify_students_and_faculty(
        student_ids,
        faculty_ids,
        title,
        student_message,
        faculty_message=None,
        class_id=None,
        section_code=None,
        affected_date=None,
        change_type="update",
    ):
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        for sid in sorted(set(student_ids or [])):
            # Prevent duplicate identical notifications within the same minute
            dup = TimetableNotification.query.filter_by(
                recipient_role="student",
                recipient_id=sid,
                title=title,
                message=student_message,
                created_at=now_str,
            ).first()
            if dup:
                continue
            db.session.add(TimetableNotification(
                recipient_role="student",
                recipient_id=sid,
                class_id=class_id,
                section_code=section_code,
                affected_date=affected_date,
                change_type=change_type,
                title=title,
                message=student_message,
                created_at=now_str,
            ))
            if emit_notifications:
                emit_notifications(
                    recipients=[("student", sid)],
                    category="timetable",
                    title=title,
                    message=student_message,
                    link_url="/student/routines",
                    class_id=class_id,
                )
        fac_msg = faculty_message or student_message
        for fid in sorted(set(faculty_ids or [])):
            dup = TimetableNotification.query.filter_by(
                recipient_role="faculty",
                recipient_id=fid,
                title=title,
                message=fac_msg,
                created_at=now_str,
            ).first()
            if dup:
                continue
            db.session.add(TimetableNotification(
                recipient_role="faculty",
                recipient_id=fid,
                class_id=class_id,
                section_code=section_code,
                affected_date=affected_date,
                change_type=change_type,
                title=title,
                message=fac_msg,
                created_at=now_str,
            ))
            if emit_notifications:
                emit_notifications(
                    recipients=[("faculty", fid)],
                    category="timetable",
                    title=title,
                    message=fac_msg,
                    link_url="/faculty/timetable",
                    class_id=class_id,
                )

    def _collect_config_student_recipients(cfg):
        """
        Resolve affected students per section for a TimetableConfig strictly according to each
        student's assigned section (and/or explicit section-linked class enrollment).
        Section A students receive ONLY Section A updates; Section B receive ONLY Section B, etc.
        Returns dict: student_id -> (class_id_or_None, section_code).
        """
        recipients = {}
        sections = _loads_json(cfg.sections_json, []) if cfg else []
        for sec in sections:
            sec_code = sec.get("code")
            if not sec_code:
                continue
            cls_id = parse_int(sec.get("class_id"))
            stu_ids = _resolve_section_student_ids(cfg, sec_code, cls_id)
            for sid in stu_ids:
                if sid not in recipients:
                    recipients[sid] = (cls_id, sec_code)
        return recipients

    def _sync_published_entries_to_class_routine(config):
        """
        Keep legacy ClassRoutine table synchronized for any section/entry linked
        to a CollegeClass so Classroom usage and Student Class Workspace stay accurate.
        """
        entries = TimetableEntry.query.filter_by(config_id=config.id, is_published=True).all()
        linked_class_ids = set()
        for s in _loads_json(config.sections_json, []):
            if s.get("class_id"):
                linked_class_ids.add(int(s["class_id"]))
        for e in entries:
            if e.class_id:
                linked_class_ids.add(int(e.class_id))

        if not linked_class_ids:
            return

        ClassRoutine.query.filter(ClassRoutine.class_id.in_(list(linked_class_ids))).delete(synchronize_session=False)
        for e in entries:
            if not e.class_id:
                continue
            subj_label = f"{e.subject_code} - {e.subject_name}".strip(" -")
            db.session.add(ClassRoutine(
                class_id=e.class_id,
                day_of_week=e.day_of_week,
                start_time=e.start_time,
                end_time=e.end_time,
                subject=subj_label,
                faculty_id=e.faculty_id,
                room_no=e.room_no,
            ))

    def _serialize_entry(entry, faculty_map, override=None):
        primary_fac = faculty_map.get(entry.faculty_id) if entry.faculty_id else None
        sec_ids = _loads_json(entry.secondary_faculty_ids_json, [])
        sec_facs = [faculty_map[fid] for fid in sec_ids if fid in faculty_map]

        fac_names = []
        fac_short_list = []
        if primary_fac:
            fac_names.append(primary_fac.name)
            fac_short_list.append(_format_faculty_short(primary_fac))
        for sf in sec_facs:
            fac_names.append(sf.name)
            fac_short_list.append(_format_faculty_short(sf))

        payload = {
            "id": entry.id,
            "config_id": entry.config_id,
            "section_code": entry.section_code,
            "class_id": entry.class_id,
            "day_of_week": entry.day_of_week,
            "period_number": entry.period_number,
            "span": entry.span,
            "start_time": entry.start_time,
            "end_time": entry.end_time,
            "subject_code": entry.subject_code,
            "subject_name": entry.subject_name,
            "session_type": entry.session_type,
            "faculty_id": entry.faculty_id,
            "faculty_name": primary_fac.name if primary_fac else "Unassigned",
            "faculty_short": " + ".join(fac_short_list) if fac_short_list else "TBA",
            "all_faculty_names": " + ".join(fac_names) if fac_names else "Unassigned",
            "secondary_faculty_ids": sec_ids,
            "room_no": entry.room_no or "",
            "is_published": entry.is_published,
            "override": None,
        }

        if override:
            sub_fac = faculty_map.get(override.substitute_faculty_id) if override.substitute_faculty_id else None
            orig_fac = faculty_map.get(override.original_faculty_id) if override.original_faculty_id else primary_fac
            payload["override"] = {
                "id": override.id,
                "override_date": override.override_date,
                "action": override.action,
                "original_faculty_id": override.original_faculty_id,
                "original_faculty_name": orig_fac.name if orig_fac else "Unassigned",
                "substitute_faculty_id": override.substitute_faculty_id,
                "substitute_faculty_name": sub_fac.name if sub_fac else "",
                "substitute_faculty_short": _format_faculty_short(sub_fac) if sub_fac else "",
                "new_room_no": override.new_room_no or "",
                "reason": override.reason or "",
            }
        return payload

    def _validate_permanent_entry(
        config,
        section_code,
        day_of_week,
        period_number,
        span,
        faculty_id,
        secondary_faculty_ids,
        room_no,
        session_type,
        exclude_entry_id=None,
    ):
        periods = _loads_json(config.periods_json, DEFAULT_PERIODS)
        period_by_num = {int(p["number"]): p for p in periods}
        covered = list(range(period_number, period_number + span))

        for p_num in covered:
            p_def = period_by_num.get(p_num)
            if not p_def:
                return f"Period {p_num} is not defined in this timetable configuration."
            if p_def.get("is_break"):
                return f"Period {p_num} ({p_def.get('label', 'Break')}) is a configured break slot."

        fac_ids = []
        if faculty_id:
            fac_ids.append(int(faculty_id))
        for sf in secondary_faculty_ids or []:
            if sf and int(sf) not in fac_ids:
                fac_ids.append(int(sf))

        # Check faculty regular availability
        avail_map = _get_faculty_availability_map()
        faculty_name_map = {f.id: f.name for f in Faculty.query.all()}
        for fid in fac_ids:
            avail = avail_map.get(fid, {})
            unavail = avail.get("unavailable_slots") or set()
            for p_num in covered:
                if f"{day_of_week}:{p_num}" in unavail:
                    return f"{faculty_name_map.get(fid, f'Faculty #{fid}')} is marked unavailable on {day_of_week} Period {p_num}."

        # Check collisions in same config AND other published configs
        existing_entries = TimetableEntry.query.filter(
            TimetableEntry.day_of_week == day_of_week,
            db.or_(TimetableEntry.config_id == config.id, TimetableEntry.is_published.is_(True)),
        ).all()

        room_norm = (room_no or "").strip().lower()
        for other in existing_entries:
            if exclude_entry_id and other.id == exclude_entry_id:
                continue
            other_periods = set(_entry_periods(other))
            if not other_periods.intersection(covered):
                continue

            # 1. Section collision (same config)
            if other.config_id == config.id and other.section_code == section_code:
                return f"Section {section_code} already has '{other.subject_code or other.subject_name}' on {day_of_week} Period {other.period_number}."

            # 2. Faculty collision (cross-section & cross-config)
            other_facs = set(_entry_faculty_ids(other))
            overlap_facs = other_facs.intersection(fac_ids)
            if overlap_facs:
                fid = next(iter(overlap_facs))
                return (
                    f"{faculty_name_map.get(fid, f'Faculty #{fid}')} is already scheduled for "
                    f"'{other.subject_code or other.subject_name}' ({other.section_code}) on {day_of_week} Period {other.period_number}."
                )

            # 3. Classroom / Lab collision
            other_room = (other.room_no or "").strip().lower()
            if room_norm and other_room and room_norm == other_room and session_type != "Activity" and other.session_type != "Activity":
                return (
                    f"Room '{room_no}' is already occupied by {other.section_code} "
                    f"('{other.subject_code or other.subject_name}') on {day_of_week} Period {other.period_number}."
                )

        return None

    # ----------------- 1. ADMIN TIMETABLE CONFIG & SOLVER -----------------

    @app.route("/api/admin/timetable/configs", methods=["GET", "POST"])
    @role_required("admin")
    def admin_timetable_configs():
        if request.method == "GET":
            configs = TimetableConfig.query.order_by(TimetableConfig.id.desc()).all()
            result = []
            for cfg in configs:
                result.append({
                    "id": cfg.id,
                    "title": cfg.title,
                    "academic_year": cfg.academic_year,
                    "term": cfg.term,
                    "branch": cfg.branch,
                    "year": cfg.year,
                    "semester": cfg.semester,
                    "working_days": _loads_json(cfg.working_days_json, DEFAULT_WORKING_DAYS),
                    "periods": _loads_json(cfg.periods_json, DEFAULT_PERIODS),
                    "sections": _loads_json(cfg.sections_json, []),
                    "status": cfg.status,
                    "published_at": cfg.published_at or "",
                    "subject_count": TimetableSubjectAssignment.query.filter_by(config_id=cfg.id).count(),
                    "entry_count": TimetableEntry.query.filter_by(config_id=cfg.id).count(),
                    "updated_at": cfg.updated_at,
                })
            return jsonify(result)

        data = request.get_json(silent=True) or {}
        branch = (data.get("branch") or "CSE").strip().upper()
        academic_year = (data.get("academic_year") or "2026-2027").strip()
        term = (data.get("term") or "Odd").strip()
        year = parse_int(data.get("year")) or 3
        semester = parse_int(data.get("semester")) or 5
        title = (data.get("title") or f"{branch} Sem {semester} ({academic_year})").strip()
        working_days = data.get("working_days") or DEFAULT_WORKING_DAYS
        periods = data.get("periods") or DEFAULT_PERIODS
        sections = data.get("sections") or []

        if not sections:
            return jsonify({"error": "Configure at least one section (e.g. SEC-A)."}), 400

        cfg = TimetableConfig(
            title=title,
            academic_year=academic_year,
            term=term,
            branch=branch,
            year=year,
            semester=semester,
            working_days_json=json.dumps(working_days),
            periods_json=json.dumps(periods),
            sections_json=json.dumps(sections),
            status="Draft",
        )
        db.session.add(cfg)
        db.session.flush()

        for item in data.get("subjects") or []:
            sec_code = (item.get("section_code") or "").strip()
            subj_code = (item.get("subject_code") or "").strip().upper()
            subj_name = (item.get("subject_name") or "").strip()
            if not sec_code or not (subj_code or subj_name):
                continue
            consec = max(1, parse_int(item.get("consecutive_periods")) or 1)
            lec_pw = parse_int(item.get("lectures_per_week"))
            if lec_pw and lec_pw > 0:
                wk_periods = lec_pw * consec
            else:
                wk_periods = max(1, parse_int(item.get("weekly_hours")) or 3)
            db.session.add(TimetableSubjectAssignment(
                config_id=cfg.id,
                section_code=sec_code,
                class_id=parse_int(item.get("class_id")),
                subject_code=subj_code,
                subject_name=subj_name or subj_code,
                session_type=(item.get("session_type") or "Theory").strip(),
                weekly_hours=wk_periods,
                consecutive_periods=consec,
                faculty_id=parse_int(item.get("faculty_id")),
                secondary_faculty_ids_json=json.dumps([int(x) for x in (item.get("secondary_faculty_ids") or []) if parse_int(x)]),
                preferred_room_no=(item.get("preferred_room_no") or "").strip() or None,
                requires_lab=bool(item.get("requires_lab")) or (item.get("session_type") == "Practical"),
                min_capacity=max(1, parse_int(item.get("min_capacity")) or 30),
            ))

        db.session.commit()
        return jsonify({"message": "Timetable configuration created.", "id": cfg.id}), 201

    @app.route("/api/admin/timetable/configs/<int:config_id>", methods=["GET", "PUT", "DELETE"])
    @role_required("admin")
    def admin_timetable_config_detail(config_id):
        cfg = TimetableConfig.query.get(config_id)
        if not cfg:
            return jsonify({"error": "Timetable configuration not found."}), 404

        if request.method == "DELETE":
            entry_ids = [row.id for row in TimetableEntry.query.filter_by(config_id=config_id).all()]
            if entry_ids:
                TimetableOverride.query.filter(TimetableOverride.entry_id.in_(entry_ids)).delete(synchronize_session=False)
            if cfg.status == "Published":
                linked_class_ids = {
                    int(s["class_id"])
                    for s in _loads_json(cfg.sections_json, [])
                    if parse_int(s.get("class_id"))
                }
                if linked_class_ids:
                    ClassRoutine.query.filter(ClassRoutine.class_id.in_(list(linked_class_ids))).delete(synchronize_session=False)
            TimetableEntry.query.filter_by(config_id=config_id).delete(synchronize_session=False)
            TimetableSubjectAssignment.query.filter_by(config_id=config_id).delete(synchronize_session=False)
            db.session.delete(cfg)
            db.session.commit()
            return jsonify({"message": "Timetable batch deleted permanently."})

        if request.method == "PUT":
            data = request.get_json(silent=True) or {}
            cfg.title = (data.get("title") or cfg.title).strip()
            cfg.academic_year = (data.get("academic_year") or cfg.academic_year).strip()
            cfg.term = (data.get("term") or cfg.term).strip()
            cfg.branch = (data.get("branch") or cfg.branch).strip().upper()
            cfg.year = parse_int(data.get("year")) or cfg.year
            cfg.semester = parse_int(data.get("semester")) or cfg.semester
            if "working_days" in data:
                cfg.working_days_json = json.dumps(data["working_days"])
            if "periods" in data:
                cfg.periods_json = json.dumps(data["periods"])
            if "sections" in data:
                cfg.sections_json = json.dumps(data["sections"])
            cfg.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")

            if "subjects" in data:
                TimetableSubjectAssignment.query.filter_by(config_id=cfg.id).delete()
                for item in data.get("subjects") or []:
                    sec_code = (item.get("section_code") or "").strip()
                    subj_code = (item.get("subject_code") or "").strip().upper()
                    subj_name = (item.get("subject_name") or "").strip()
                    if not sec_code or not (subj_code or subj_name):
                        continue
                    consec = max(1, parse_int(item.get("consecutive_periods")) or 1)
                    lec_pw = parse_int(item.get("lectures_per_week"))
                    if lec_pw and lec_pw > 0:
                        wk_periods = lec_pw * consec
                    else:
                        wk_periods = max(1, parse_int(item.get("weekly_hours")) or 3)
                    db.session.add(TimetableSubjectAssignment(
                        config_id=cfg.id,
                        section_code=sec_code,
                        class_id=parse_int(item.get("class_id")),
                        subject_code=subj_code,
                        subject_name=subj_name or subj_code,
                        session_type=(item.get("session_type") or "Theory").strip(),
                        weekly_hours=wk_periods,
                        consecutive_periods=consec,
                        faculty_id=parse_int(item.get("faculty_id")),
                        secondary_faculty_ids_json=json.dumps([int(x) for x in (item.get("secondary_faculty_ids") or []) if parse_int(x)]),
                        preferred_room_no=(item.get("preferred_room_no") or "").strip() or None,
                        requires_lab=bool(item.get("requires_lab")) or (item.get("session_type") == "Practical"),
                        min_capacity=max(1, parse_int(item.get("min_capacity")) or 30),
                    ))

            db.session.commit()
            return jsonify({"message": "Timetable configuration saved as draft."})

        # GET full config detail
        faculty_map = {f.id: f for f in Faculty.query.all()}
        subjects = TimetableSubjectAssignment.query.filter_by(config_id=cfg.id).order_by(
            TimetableSubjectAssignment.section_code.asc(), TimetableSubjectAssignment.id.asc()
        ).all()
        entries = TimetableEntry.query.filter_by(config_id=cfg.id).order_by(
            TimetableEntry.section_code.asc(), TimetableEntry.period_number.asc()
        ).all()

        # Optional date parameter to overlay temporary daily overrides in grid preview
        view_date = (request.args.get("date") or "").strip()
        override_map = {}
        if view_date and entries:
            entry_ids = [e.id for e in entries]
            for ov in TimetableOverride.query.filter(
                TimetableOverride.entry_id.in_(entry_ids),
                TimetableOverride.override_date == view_date,
            ).all():
                override_map[ov.entry_id] = ov

        return jsonify({
            "id": cfg.id,
            "title": cfg.title,
            "academic_year": cfg.academic_year,
            "term": cfg.term,
            "branch": cfg.branch,
            "year": cfg.year,
            "semester": cfg.semester,
            "working_days": _loads_json(cfg.working_days_json, DEFAULT_WORKING_DAYS),
            "periods": _loads_json(cfg.periods_json, DEFAULT_PERIODS),
            "sections": _loads_json(cfg.sections_json, []),
            "status": cfg.status,
            "published_at": cfg.published_at or "",
            "updated_at": cfg.updated_at,
            "subjects": [
                {
                    "id": s.id,
                    "section_code": s.section_code,
                    "class_id": s.class_id,
                    "subject_code": s.subject_code,
                    "subject_name": s.subject_name,
                    "session_type": s.session_type,
                    "lectures_per_week": max(1, s.weekly_hours // max(1, s.consecutive_periods)),
                    "weekly_hours": s.weekly_hours,
                    "consecutive_periods": s.consecutive_periods,
                    "faculty_id": s.faculty_id,
                    "faculty_name": faculty_map[s.faculty_id].name if s.faculty_id in faculty_map else "Unassigned",
                    "secondary_faculty_ids": _loads_json(s.secondary_faculty_ids_json, []),
                    "preferred_room_no": s.preferred_room_no or "",
                    "requires_lab": s.requires_lab,
                    "min_capacity": s.min_capacity,
                }
                for s in subjects
            ],
            "entries": [_serialize_entry(e, faculty_map, override_map.get(e.id)) for e in entries],
        })

    @app.route("/api/admin/timetable/configs/<int:config_id>/generate", methods=["POST"])
    @role_required("admin")
    def admin_timetable_generate(config_id):
        cfg = TimetableConfig.query.get(config_id)
        if not cfg:
            return jsonify({"error": "Timetable configuration not found."}), 404

        working_days = _loads_json(cfg.working_days_json, DEFAULT_WORKING_DAYS)
        periods = _loads_json(cfg.periods_json, DEFAULT_PERIODS)
        sections = _loads_json(cfg.sections_json, [])
        section_class_map = {s["code"]: parse_int(s.get("class_id")) for s in sections}

        subject_rows = TimetableSubjectAssignment.query.filter_by(config_id=cfg.id).all()
        if not subject_rows:
            return jsonify({"error": "Add subject & faculty assignments before running the automatic generator."}), 400

        assignments_input = [
            {
                "id": s.id,
                "section_code": s.section_code,
                "class_id": s.class_id or section_class_map.get(s.section_code),
                "subject_code": s.subject_code,
                "subject_name": s.subject_name,
                "session_type": s.session_type,
                "lectures_per_week": max(1, s.weekly_hours // max(1, s.consecutive_periods)),
                "weekly_hours": s.weekly_hours,
                "consecutive_periods": s.consecutive_periods,
                "faculty_id": s.faculty_id,
                "secondary_faculty_ids": _loads_json(s.secondary_faculty_ids_json, []),
                "preferred_room_no": s.preferred_room_no or "",
                "requires_lab": s.requires_lab,
                "min_capacity": s.min_capacity,
            }
            for s in subject_rows
        ]

        classrooms = [
            {
                "room_number": r.room_number,
                "room_type": r.room_type,
                "capacity": r.capacity,
                "status": r.status,
            }
            for r in Classroom.query.all()
        ]

        avail_map = _get_faculty_availability_map()
        ext_fac_busy, ext_room_busy, ext_fac_load = _get_external_published_busy(exclude_config_id=cfg.id)

        result = solve_timetable_cpsat(
            working_days=working_days,
            periods=periods,
            sections=sections,
            assignments=assignments_input,
            classrooms=classrooms,
            faculty_availability_map=avail_map,
            external_faculty_busy=ext_fac_busy,
            external_room_busy=ext_room_busy,
            external_faculty_weekly_load=ext_fac_load,
            time_limit_seconds=15.0,
        )

        if not result["ok"]:
            return jsonify({"error": result["error"], "solver_status": result["status"]}), 422

        # Replace draft entries cleanly without touching other configs
        TimetableEntry.query.filter_by(config_id=cfg.id).delete()
        for item in result["entries"]:
            db.session.add(TimetableEntry(
                config_id=cfg.id,
                section_code=item["section_code"],
                class_id=item["class_id"],
                day_of_week=item["day_of_week"],
                period_number=item["period_number"],
                span=item["span"],
                start_time=item["start_time"],
                end_time=item["end_time"],
                subject_code=item["subject_code"],
                subject_name=item["subject_name"],
                session_type=item["session_type"],
                faculty_id=item["faculty_id"],
                secondary_faculty_ids_json=json.dumps(item["secondary_faculty_ids"]),
                room_no=item["room_no"],
                is_published=False,
            ))

        cfg.status = "Draft"
        cfg.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        db.session.commit()

        return jsonify({
            "message": (
                f"Conflict-free timetable generated ({result['status']}) in {result['stats']['solve_time_ms']} ms "
                f"— {result['stats']['total_sessions']} session(s) scheduled. Assign faculty manually below or click Publish when ready."
            ),
            "solver_status": result["status"],
            "stats": result["stats"],
        })

    def _detect_faculty_assignment_conflicts(cfg, proposed_map):
        """
        Validate manual (section_code, subject_key) -> faculty_id assignments against:
        1. Intra-batch clashes (same faculty in two sections/subjects at same day & period)
        2. Cross-batch / cross-academic-year clashes (other TimetableConfigs)
        3. Faculty regular weekly unavailable slots (FacultyAvailability)
        Returns a list of detailed conflict dicts for immediate red-flag display.
        """
        entries = TimetableEntry.query.filter_by(config_id=cfg.id).order_by(
            TimetableEntry.day_of_week.asc(),
            TimetableEntry.period_number.asc(),
            TimetableEntry.section_code.asc(),
        ).all()
        if not entries:
            return []

        faculty_map = {f.id: f for f in Faculty.query.all()}
        avail_map = _get_faculty_availability_map()
        config_map = {c.id: c for c in TimetableConfig.query.all()}

        # Build external faculty occupancy across all OTHER TimetableConfigs (all years/semesters)
        other_entries = TimetableEntry.query.filter(
            TimetableEntry.config_id != cfg.id,
            TimetableEntry.faculty_id.isnot(None),
        ).all()
        ext_occ = defaultdict(list)  # (fac_id, day, period) -> [entry]
        for oe in other_entries:
            for fid in _entry_faculty_ids(oe):
                for p in _entry_periods(oe):
                    ext_occ[(fid, oe.day_of_week, p)].append(oe)

        # Effective faculty for every entry in current config
        intra_occ = defaultdict(list)  # (fac_id, day, period) -> [(entry, fac_id)]
        entry_effective_fac = {}
        for e in entries:
            skey = (e.subject_code or e.subject_name or "").strip().lower()
            key = (e.section_code, skey)
            if key in proposed_map:
                fid = parse_int(proposed_map[key])
            else:
                fid = e.faculty_id
            entry_effective_fac[e.id] = fid
            if fid:
                for p in _entry_periods(e):
                    intra_occ[(fid, e.day_of_week, p)].append(e)

        conflicts = []
        seen_keys = set()

        def _add_conflict(key_tuple, payload):
            if key_tuple not in seen_keys:
                seen_keys.add(key_tuple)
                conflicts.append(payload)

        for e in entries:
            fid = entry_effective_fac.get(e.id)
            if not fid:
                continue
            fac_obj = faculty_map.get(fid)
            fac_name = fac_obj.name if fac_obj else f"Faculty #{fid}"
            skey = (e.subject_code or e.subject_name or "").strip().lower()
            unavail_slots = (avail_map.get(fid, {}) or {}).get("unavailable_slots") or set()

            for p in _entry_periods(e):
                # 1. Intra-batch conflict (same faculty assigned to another section/subject at this exact slot)
                clashing_intra = [other for other in intra_occ.get((fid, e.day_of_week, p), []) if other.id != e.id]
                for other in clashing_intra:
                    other_subj = f"{other.subject_code} ({other.subject_name})" if other.subject_code else other.subject_name
                    _add_conflict(
                        ("intra", e.section_code, skey, fid, e.day_of_week, p, other.id),
                        {
                            "section_code": e.section_code,
                            "subject_code": e.subject_code,
                            "subject_name": e.subject_name,
                            "subject_key": skey,
                            "entry_id": e.id,
                            "faculty_id": fid,
                            "faculty_name": fac_name,
                            "day_of_week": e.day_of_week,
                            "period_number": p,
                            "time_range": f"{e.start_time}-{e.end_time}",
                            "conflict_type": "same_batch",
                            "clashing_with": f"{other_subj} in {other.section_code}",
                            "message": (
                                f"{fac_name} is already assigned on {e.day_of_week} Period {p} ({e.start_time}-{e.end_time}) "
                                f"to {other_subj} in {other.section_code}."
                            ),
                        },
                    )

                # 2. Cross-batch / cross-academic-year conflict
                for oe in ext_occ.get((fid, e.day_of_week, p), []):
                    ocfg = config_map.get(oe.config_id)
                    batch_lbl = f"{ocfg.title} [{ocfg.status}]" if ocfg else f"Batch #{oe.config_id}"
                    other_subj = f"{oe.subject_code} ({oe.subject_name})" if oe.subject_code else oe.subject_name
                    _add_conflict(
                        ("ext", e.section_code, skey, fid, e.day_of_week, p, oe.id),
                        {
                            "section_code": e.section_code,
                            "subject_code": e.subject_code,
                            "subject_name": e.subject_name,
                            "subject_key": skey,
                            "entry_id": e.id,
                            "faculty_id": fid,
                            "faculty_name": fac_name,
                            "day_of_week": e.day_of_week,
                            "period_number": p,
                            "time_range": f"{e.start_time}-{e.end_time}",
                            "conflict_type": "other_batch",
                            "clashing_with": f"{other_subj} in {oe.section_code} ({batch_lbl})",
                            "message": (
                                f"{fac_name} is already assigned on {e.day_of_week} Period {p} ({e.start_time}-{e.end_time}) "
                                f"to {other_subj} in {oe.section_code} ({batch_lbl})."
                            ),
                        },
                    )

                # 3. Regular faculty unavailability
                if f"{e.day_of_week}:{p}" in unavail_slots:
                    _add_conflict(
                        ("unavail", e.section_code, skey, fid, e.day_of_week, p),
                        {
                            "section_code": e.section_code,
                            "subject_code": e.subject_code,
                            "subject_name": e.subject_name,
                            "subject_key": skey,
                            "entry_id": e.id,
                            "faculty_id": fid,
                            "faculty_name": fac_name,
                            "day_of_week": e.day_of_week,
                            "period_number": p,
                            "time_range": f"{e.start_time}-{e.end_time}",
                            "conflict_type": "unavailable",
                            "clashing_with": "Faculty regular unavailable slot",
                            "message": (
                                f"{fac_name} is marked unavailable on {e.day_of_week} Period {p} ({e.start_time}-{e.end_time})."
                            ),
                        },
                    )

        return conflicts

    @app.route("/api/admin/timetable/configs/<int:config_id>/check-faculty-conflicts", methods=["POST"])
    @role_required("admin")
    def admin_timetable_check_faculty_conflicts(config_id):
        cfg = TimetableConfig.query.get(config_id)
        if not cfg:
            return jsonify({"error": "Timetable configuration not found."}), 404

        data = request.get_json(silent=True) or {}

        # Optional single-cell live conflict check (for Permanent Cell Editor modal)
        if data.get("cell_check"):
            cc = data["cell_check"]
            err = _validate_permanent_entry(
                config=cfg,
                section_code=(cc.get("section_code") or "").strip(),
                day_of_week=(cc.get("day_of_week") or "").strip(),
                period_number=parse_int(cc.get("period_number")) or 1,
                span=max(1, parse_int(cc.get("span")) or 1),
                faculty_id=parse_int(cc.get("faculty_id")),
                secondary_faculty_ids=[int(x) for x in (cc.get("secondary_faculty_ids") or []) if parse_int(x)],
                room_no=(cc.get("room_no") or "").strip() or None,
                session_type=(cc.get("session_type") or "Theory").strip(),
                exclude_entry_id=parse_int(cc.get("entry_id")),
            )
            return jsonify({"ok": err is None, "error": err or ""})

        proposed_map = {}
        for item in data.get("assignments") or []:
            sec_code = (item.get("section_code") or "").strip()
            skey = (item.get("subject_code") or item.get("subject_name") or "").strip().lower()
            if sec_code and skey:
                proposed_map[(sec_code, skey)] = parse_int(item.get("faculty_id"))

        conflicts = _detect_faculty_assignment_conflicts(cfg, proposed_map)
        return jsonify({"ok": len(conflicts) == 0, "conflicts": conflicts})

    @app.route("/api/admin/timetable/configs/<int:config_id>/assign-faculty", methods=["POST"])
    @role_required("admin")
    def admin_timetable_assign_faculty(config_id):
        """
        Save manual faculty assignments per (section, subject).
        - If auto_resolve=False (default): blocks with 409 + detailed red-flag conflicts if any clash exists.
        - If auto_resolve=True: saves manual faculty choices and re-runs OR-Tools CP-SAT to
          automatically rearrange slots across sections so zero faculty conflicts remain.
        """
        cfg = TimetableConfig.query.get(config_id)
        if not cfg:
            return jsonify({"error": "Timetable configuration not found."}), 404

        data = request.get_json(silent=True) or {}
        auto_resolve = bool(data.get("auto_resolve", False))

        proposed_map = {}
        for item in data.get("assignments") or []:
            sec_code = (item.get("section_code") or "").strip()
            skey = (item.get("subject_code") or item.get("subject_name") or "").strip().lower()
            if sec_code and skey:
                proposed_map[(sec_code, skey)] = parse_int(item.get("faculty_id"))

        if not auto_resolve:
            conflicts = _detect_faculty_assignment_conflicts(cfg, proposed_map)
            if conflicts:
                return jsonify({
                    "error": f"{len(conflicts)} faculty scheduling conflict(s) detected. Resolve them or click 'Auto-Resolve Clashes'.",
                    "conflicts": conflicts,
                }), 409

        # Apply manual faculty choices to TimetableSubjectAssignment records
        subject_rows = TimetableSubjectAssignment.query.filter_by(config_id=cfg.id).all()
        for s in subject_rows:
            skey = (s.subject_code or s.subject_name or "").strip().lower()
            if (s.section_code, skey) in proposed_map:
                s.faculty_id = proposed_map[(s.section_code, skey)]

        if auto_resolve:
            db.session.flush()
            working_days = _loads_json(cfg.working_days_json, DEFAULT_WORKING_DAYS)
            periods = _loads_json(cfg.periods_json, DEFAULT_PERIODS)
            sections = _loads_json(cfg.sections_json, [])
            section_class_map = {s["code"]: parse_int(s.get("class_id")) for s in sections}

            assignments_input = [
                {
                    "id": s.id,
                    "section_code": s.section_code,
                    "class_id": s.class_id or section_class_map.get(s.section_code),
                    "subject_code": s.subject_code,
                    "subject_name": s.subject_name,
                    "session_type": s.session_type,
                    "lectures_per_week": max(1, s.weekly_hours // max(1, s.consecutive_periods)),
                    "weekly_hours": s.weekly_hours,
                    "consecutive_periods": s.consecutive_periods,
                    "faculty_id": s.faculty_id,
                    "secondary_faculty_ids": _loads_json(s.secondary_faculty_ids_json, []),
                    "preferred_room_no": s.preferred_room_no or "",
                    "requires_lab": s.requires_lab,
                    "min_capacity": s.min_capacity,
                }
                for s in subject_rows
            ]
            classrooms = [
                {"room_number": r.room_number, "room_type": r.room_type, "capacity": r.capacity, "status": r.status}
                for r in Classroom.query.all()
            ]
            avail_map = _get_faculty_availability_map()
            ext_fac_busy, ext_room_busy, ext_fac_load = _get_external_published_busy(exclude_config_id=cfg.id)

            result = solve_timetable_cpsat(
                working_days=working_days,
                periods=periods,
                sections=sections,
                assignments=assignments_input,
                classrooms=classrooms,
                faculty_availability_map=avail_map,
                external_faculty_busy=ext_fac_busy,
                external_room_busy=ext_room_busy,
                external_faculty_weekly_load=ext_fac_load,
                time_limit_seconds=15.0,
            )
            if not result["ok"]:
                db.session.rollback()
                return jsonify({"error": result["error"], "solver_status": result["status"]}), 422

            TimetableEntry.query.filter_by(config_id=cfg.id).delete(synchronize_session=False)
            for item in result["entries"]:
                db.session.add(TimetableEntry(
                    config_id=cfg.id,
                    section_code=item["section_code"],
                    class_id=item["class_id"],
                    day_of_week=item["day_of_week"],
                    period_number=item["period_number"],
                    span=item["span"],
                    start_time=item["start_time"],
                    end_time=item["end_time"],
                    subject_code=item["subject_code"],
                    subject_name=item["subject_name"],
                    session_type=item["session_type"],
                    faculty_id=item["faculty_id"],
                    secondary_faculty_ids_json=json.dumps(item["secondary_faculty_ids"]),
                    room_no=item["room_no"],
                    is_published=(cfg.status == "Published"),
                ))
            cfg.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
            db.session.flush()
            if cfg.status == "Published":
                _sync_published_entries_to_class_routine(cfg)
                recipients = _collect_config_student_recipients(cfg)
                for sid, (cls_id, sec_code) in recipients.items():
                    sec_part = f" ({sec_code})" if sec_code else ""
                    _notify_students_and_faculty(
                        student_ids=[sid],
                        faculty_ids=[],
                        title=f"Timetable Updated — {cfg.title}",
                        student_message=f"Your class timetable for {cfg.title}{sec_part} has been updated with new faculty and period schedules.",
                        class_id=cls_id,
                        section_code=sec_code,
                        change_type="update",
                    )
            db.session.commit()
            return jsonify({
                "message": (
                    f"Manual faculty assignments saved and all clashes automatically resolved ({result['status']}) "
                    f"in {result['stats']['solve_time_ms']} ms!"
                ),
                "conflicts": [],
            })

        # No auto-resolve needed (0 conflicts) -> update TimetableEntry.faculty_id directly in place!
        entries = TimetableEntry.query.filter_by(config_id=cfg.id).all()
        changed_by_section = defaultdict(lambda: {"days": set(), "subjects": set(), "faculty_ids": set(), "class_id": None})
        for e in entries:
            skey = (e.subject_code or e.subject_name or "").strip().lower()
            if (e.section_code, skey) in proposed_map:
                new_fid = proposed_map[(e.section_code, skey)]
                if e.faculty_id != new_fid:
                    old_fid = e.faculty_id
                    e.faculty_id = new_fid
                    sec_info = changed_by_section[e.section_code]
                    sec_info["days"].add(e.day_of_week)
                    sec_info["subjects"].add(e.subject_name or e.subject_code)
                    if e.class_id:
                        sec_info["class_id"] = e.class_id
                    if old_fid:
                        sec_info["faculty_ids"].add(old_fid)
                    if new_fid:
                        sec_info["faculty_ids"].add(new_fid)

        cfg.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        db.session.flush()
        if cfg.status == "Published":
            _sync_published_entries_to_class_routine(cfg)
            sec_cls_map = {
                (s.get("code") or "").strip(): parse_int(s.get("class_id"))
                for s in _loads_json(cfg.sections_json, [])
            }
            for sec_code, sec_info in changed_by_section.items():
                if not sec_info["subjects"]:
                    continue
                day_note = f" (Affected: {', '.join(sorted(sec_info['days']))})" if sec_info["days"] else ""
                subj_note = ", ".join(sorted(sec_info["subjects"])[:4])
                cls_id = sec_info["class_id"] or sec_cls_map.get(sec_code)
                stu_ids = _resolve_section_student_ids(cfg, sec_code, cls_id)
                sec_part = f" ({sec_code})" if sec_code else ""
                _notify_students_and_faculty(
                    student_ids=stu_ids,
                    faculty_ids=list(sec_info["faculty_ids"]),
                    title=f"Timetable Updated — {cfg.title}",
                    student_message=f"Faculty assignments were updated for {subj_note} in {cfg.title}{sec_part}{day_note}.",
                    faculty_message=f"Your teaching schedule for {subj_note} in {cfg.title}{sec_part}{day_note} has been updated.",
                    class_id=cls_id,
                    section_code=sec_code,
                    affected_date=", ".join(sorted(sec_info["days"])) if sec_info["days"] else None,
                    change_type="update",
                )
        db.session.commit()
        return jsonify({"message": "Manual faculty assignments saved — zero conflicts detected!", "conflicts": []})

    @app.route("/api/admin/timetable/configs/<int:config_id>/publish", methods=["POST"])
    @role_required("admin")
    def admin_timetable_publish(config_id):
        cfg = TimetableConfig.query.get(config_id)
        if not cfg:
            return jsonify({"error": "Timetable configuration not found."}), 404

        entries = TimetableEntry.query.filter_by(config_id=cfg.id).all()
        if not entries:
            return jsonify({"error": "Generate or add timetable entries before publishing."}), 400

        # Final conflict check across all entries before publishing
        for e in entries:
            err = _validate_permanent_entry(
                config=cfg,
                section_code=e.section_code,
                day_of_week=e.day_of_week,
                period_number=e.period_number,
                span=e.span,
                faculty_id=e.faculty_id,
                secondary_faculty_ids=_loads_json(e.secondary_faculty_ids_json, []),
                room_no=e.room_no,
                session_type=e.session_type,
                exclude_entry_id=e.id,
            )
            if err:
                return jsonify({"error": f"Cannot publish — conflict detected: {err}"}), 409

        was_already_published = bool(cfg.published_at)
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        for e in entries:
            e.is_published = True
        cfg.status = "Published"
        cfg.published_at = now_str
        cfg.updated_at = now_str
        db.session.flush()

        _sync_published_entries_to_class_routine(cfg)

        # Notify each affected student ONCE & each assigned faculty ONCE (with exact sections they teach)
        fac_sections = defaultdict(set)
        for e in entries:
            for fid in _entry_faculty_ids(e):
                if e.section_code:
                    fac_sections[fid].add(e.section_code)
                else:
                    fac_sections[fid]
        notified_faculty = set(fac_sections.keys())

        recipients = _collect_config_student_recipients(cfg)
        notif_title = f"Timetable Updated — {cfg.title}" if was_already_published else f"Timetable Published — {cfg.title}"
        notif_type = "update" if was_already_published else "published"

        # Mark any stale older publish notifications for this exact batch as read so they don't pile up
        if recipients:
            TimetableNotification.query.filter(
                TimetableNotification.recipient_role == "student",
                TimetableNotification.recipient_id.in_(list(recipients.keys())),
                TimetableNotification.change_type == "published",
                TimetableNotification.title.like(f"%{cfg.title}%"),
                TimetableNotification.is_read.is_(False),
            ).update({"is_read": True}, synchronize_session=False)

        if notified_faculty:
            TimetableNotification.query.filter(
                TimetableNotification.recipient_role == "faculty",
                TimetableNotification.recipient_id.in_(list(notified_faculty)),
                TimetableNotification.change_type == "published",
                TimetableNotification.title.like(f"%{cfg.title}%"),
                TimetableNotification.is_read.is_(False),
            ).update({"is_read": True}, synchronize_session=False)

        eff_today = datetime.now().strftime("%Y-%m-%d")
        for sid, (cls_id, sec_code) in recipients.items():
            sec_part = f" ({sec_code})" if sec_code else ""
            msg = (
                f"Your class timetable for {cfg.title}{sec_part} has been updated. Please check the latest published routine."
                if was_already_published
                else f"A new class timetable for {cfg.title}{sec_part} has been published."
            )
            _notify_students_and_faculty(
                student_ids=[sid],
                faculty_ids=[],
                title=notif_title,
                student_message=msg,
                class_id=cls_id,
                section_code=sec_code,
                affected_date=eff_today,
                change_type=notif_type,
            )

        for fid in sorted(notified_faculty):
            secs_sorted = sorted(fac_sections[fid])
            sec_str = ", ".join(secs_sorted)
            sec_part = f" ({sec_str})" if sec_str else ""
            f_msg = (
                f"Your teaching timetable for {cfg.title}{sec_part} has been updated."
                if was_already_published
                else f"A new class timetable for {cfg.title}{sec_part} has been published for your assigned classes."
            )
            _notify_students_and_faculty(
                student_ids=[],
                faculty_ids=[fid],
                title=notif_title,
                student_message="",
                faculty_message=f_msg,
                section_code=sec_str or None,
                affected_date=eff_today,
                change_type=notif_type,
            )

        db.session.commit()
        return jsonify({
            "message": f"Timetable '{cfg.title}' published! Notified {len(recipients)} student(s) and {len(notified_faculty)} faculty member(s).",
        })

    # ----------------- 2. PERMANENT ROUTINE CELL EDITING -----------------

    @app.route("/api/admin/timetable/configs/<int:config_id>/entries", methods=["POST"])
    @role_required("admin")
    def admin_timetable_entry_create(config_id):
        cfg = TimetableConfig.query.get(config_id)
        if not cfg:
            return jsonify({"error": "Timetable configuration not found."}), 404

        data = request.get_json(silent=True) or {}
        section_code = (data.get("section_code") or "").strip()
        day_of_week = (data.get("day_of_week") or "").strip()
        period_number = parse_int(data.get("period_number"))
        span = max(1, parse_int(data.get("span")) or 1)
        subject_code = (data.get("subject_code") or "").strip().upper()
        subject_name = (data.get("subject_name") or "").strip()
        session_type = (data.get("session_type") or "Theory").strip()
        faculty_id = parse_int(data.get("faculty_id"))
        sec_facs = [int(x) for x in (data.get("secondary_faculty_ids") or []) if parse_int(x)]
        room_no = (data.get("room_no") or "").strip() or None

        if not section_code or not day_of_week or not period_number or not (subject_code or subject_name):
            return jsonify({"error": "Section, day, period, and subject are required."}), 400

        err = _validate_permanent_entry(
            config=cfg,
            section_code=section_code,
            day_of_week=day_of_week,
            period_number=period_number,
            span=span,
            faculty_id=faculty_id,
            secondary_faculty_ids=sec_facs,
            room_no=room_no,
            session_type=session_type,
        )
        if err:
            return jsonify({"error": err}), 409

        periods = _loads_json(cfg.periods_json, DEFAULT_PERIODS)
        p_by_num = {int(p["number"]): p for p in periods}
        sections = _loads_json(cfg.sections_json, [])
        sec_class_id = next((parse_int(s.get("class_id")) for s in sections if s.get("code") == section_code), None)

        entry = TimetableEntry(
            config_id=cfg.id,
            section_code=section_code,
            class_id=parse_int(data.get("class_id")) or sec_class_id,
            day_of_week=day_of_week,
            period_number=period_number,
            span=span,
            start_time=p_by_num[period_number]["start"],
            end_time=p_by_num[period_number + span - 1]["end"],
            subject_code=subject_code,
            subject_name=subject_name or subject_code,
            session_type=session_type,
            faculty_id=faculty_id,
            secondary_faculty_ids_json=json.dumps(sec_facs),
            room_no=room_no,
            is_published=(cfg.status == "Published"),
        )
        db.session.add(entry)
        cfg.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        db.session.flush()

        if cfg.status == "Published":
            _sync_published_entries_to_class_routine(cfg)
            stu_ids = _resolve_section_student_ids(cfg, section_code, entry.class_id)
            time_rng = _format_time_range_12h(entry.start_time, entry.end_time)
            fac_obj = Faculty.query.get(entry.faculty_id) if entry.faculty_id else None
            fac_part = f" with {fac_obj.name}" if fac_obj else ""
            room_part = f" in Room {entry.room_no}" if entry.room_no else ""
            _notify_students_and_faculty(
                student_ids=stu_ids,
                faculty_ids=_entry_faculty_ids(entry),
                title=f"Timetable Updated ({entry.day_of_week})",
                student_message=f"A new {entry.subject_name} class has been added on {entry.day_of_week} ({time_rng}){fac_part}{room_part}.",
                faculty_message=f"New class added to your schedule: {entry.subject_name} ({section_code}) on {entry.day_of_week} ({time_rng}){room_part}.",
                class_id=entry.class_id,
                section_code=section_code,
                affected_date=entry.day_of_week,
                change_type="permanent_update",
            )

        db.session.commit()
        return jsonify({"message": "Timetable slot added.", "id": entry.id}), 201

    @app.route("/api/admin/timetable/entries/<int:entry_id>", methods=["PUT", "DELETE"])
    @role_required("admin")
    def admin_timetable_entry_item(entry_id):
        entry = TimetableEntry.query.get(entry_id)
        if not entry:
            return jsonify({"error": "Timetable entry not found."}), 404
        cfg = TimetableConfig.query.get(entry.config_id)

        if request.method == "DELETE":
            was_published = cfg and cfg.status == "Published"
            sec_code = entry.section_code
            cls_id = entry.class_id
            old_subj = entry.subject_name
            old_day = entry.day_of_week
            old_time_rng = _format_time_range_12h(entry.start_time, entry.end_time)
            old_facs = _entry_faculty_ids(entry)

            db.session.delete(entry)
            db.session.flush()
            if was_published:
                _sync_published_entries_to_class_routine(cfg)
                stu_ids = _resolve_section_student_ids(cfg, sec_code, cls_id)
                _notify_students_and_faculty(
                    student_ids=stu_ids,
                    faculty_ids=old_facs,
                    title=f"Timetable Updated ({old_day})",
                    student_message=f"Your {old_day} {old_time_rng} {old_subj} class has been removed from the timetable.",
                    faculty_message=f"Class removed from your schedule: {old_subj} ({sec_code}) on {old_day} ({old_time_rng}).",
                    class_id=cls_id,
                    section_code=sec_code,
                    affected_date=old_day,
                    change_type="permanent_update",
                )
            db.session.commit()
            return jsonify({"message": "Timetable slot removed."})

        data = request.get_json(silent=True) or {}
        day_of_week = (data.get("day_of_week") or entry.day_of_week).strip()
        period_number = parse_int(data.get("period_number")) or entry.period_number
        span = max(1, parse_int(data.get("span")) or entry.span)
        subject_code = (data.get("subject_code") if "subject_code" in data else entry.subject_code or "").strip().upper()
        subject_name = (data.get("subject_name") or entry.subject_name).strip()
        session_type = (data.get("session_type") or entry.session_type).strip()
        faculty_id = parse_int(data.get("faculty_id")) if "faculty_id" in data else entry.faculty_id
        sec_facs = (
            [int(x) for x in (data.get("secondary_faculty_ids") or []) if parse_int(x)]
            if "secondary_faculty_ids" in data
            else _loads_json(entry.secondary_faculty_ids_json, [])
        )
        room_no = (data.get("room_no") or "").strip() or None if "room_no" in data else entry.room_no

        err = _validate_permanent_entry(
            config=cfg,
            section_code=entry.section_code,
            day_of_week=day_of_week,
            period_number=period_number,
            span=span,
            faculty_id=faculty_id,
            secondary_faculty_ids=sec_facs,
            room_no=room_no,
            session_type=session_type,
            exclude_entry_id=entry.id,
        )
        if err:
            return jsonify({"error": err}), 409

        # Capture previous values to compute exact change diff
        old_day = entry.day_of_week
        old_start = entry.start_time
        old_end = entry.end_time
        old_subj_name = entry.subject_name or ""
        old_subj_code = entry.subject_code or ""
        old_fac_id = entry.faculty_id
        old_sec_facs = _loads_json(entry.secondary_faculty_ids_json, [])
        old_room = entry.room_no or ""
        old_type = entry.session_type or "Theory"
        old_facs = set(_entry_faculty_ids(entry))

        periods = _loads_json(cfg.periods_json, DEFAULT_PERIODS)
        p_by_num = {int(p["number"]): p for p in periods}
        new_start = p_by_num[period_number]["start"]
        new_end = p_by_num[period_number + span - 1]["end"]

        day_changed = day_of_week != old_day
        time_changed = (new_start != old_start) or (new_end != old_end)
        subj_changed = (subject_name != old_subj_name) or (subject_code != old_subj_code)
        fac_changed = (faculty_id != old_fac_id) or (sorted(sec_facs) != sorted(old_sec_facs))
        room_changed = (room_no or "") != old_room
        type_changed = session_type != old_type

        has_changes = any([day_changed, time_changed, subj_changed, fac_changed, room_changed, type_changed])
        if not has_changes:
            return jsonify({"message": "No changes to save."})

        entry.day_of_week = day_of_week
        entry.period_number = period_number
        entry.span = span
        entry.start_time = new_start
        entry.end_time = new_end
        entry.subject_code = subject_code
        entry.subject_name = subject_name
        entry.session_type = session_type
        entry.faculty_id = faculty_id
        entry.secondary_faculty_ids_json = json.dumps(sec_facs)
        entry.room_no = room_no
        cfg.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        db.session.flush()

        if cfg.status == "Published":
            _sync_published_entries_to_class_routine(cfg)
            stu_ids = _resolve_section_student_ids(cfg, entry.section_code, entry.class_id)
            affected_facs = old_facs.union(_entry_faculty_ids(entry))

            old_time_rng = _format_time_range_12h(old_start, old_end)
            new_time_rng = _format_time_range_12h(new_start, new_end)
            new_fac_obj = Faculty.query.get(entry.faculty_id) if entry.faculty_id else None
            new_fac_label = new_fac_obj.name if new_fac_obj else "Unassigned"

            # Build concise description mentioning ONLY what actually changed
            changed_flags = [day_changed or time_changed, subj_changed, fac_changed, room_changed]
            num_main_changes = sum(1 for f in changed_flags if f)

            if num_main_changes == 1:
                if subj_changed:
                    stu_msg = (
                        f"Your {day_of_week} ({new_time_rng}) subject has been changed "
                        f"from {old_subj_name or old_subj_code} to {subject_name or subject_code}."
                    )
                elif fac_changed:
                    stu_msg = (
                        f"The faculty for your {day_of_week} ({new_time_rng}) {subject_name} class "
                        f"has been changed to {new_fac_label}."
                    )
                elif room_changed:
                    old_r_label = old_room or "TBA"
                    new_r_label = room_no or "TBA"
                    stu_msg = (
                        f"The room for your {day_of_week} ({new_time_rng}) {subject_name} class "
                        f"has been changed from {old_r_label} to {new_r_label}."
                    )
                else:
                    # Day or time moved
                    stu_msg = (
                        f"Your {old_day} {old_time_rng} {subject_name} class has been rescheduled "
                        f"to {day_of_week} {new_time_rng}."
                    )
            else:
                parts = []
                if day_changed or time_changed:
                    parts.append(f"moved from {old_day} {old_time_rng} to {day_of_week} {new_time_rng}")
                if subj_changed:
                    parts.append(f"subject changed from {old_subj_name or old_subj_code} to {subject_name or subject_code}")
                if fac_changed:
                    parts.append(f"faculty changed to {new_fac_label}")
                if room_changed:
                    parts.append(f"room changed to {room_no or 'TBA'}")
                if type_changed and not parts:
                    parts.append(f"session type changed to {session_type}")
                detail_str = "; ".join(parts)
                stu_msg = f"Your {day_of_week} {new_time_rng} class has been updated: {detail_str}."

            new_facs = set(_entry_faculty_ids(entry))
            added_facs = sorted(new_facs - old_facs)
            removed_facs = sorted(old_facs - new_facs)
            kept_facs = sorted(old_facs & new_facs)

            # Notify affected section students
            _notify_students_and_faculty(
                student_ids=stu_ids,
                faculty_ids=[],
                title=f"Timetable Updated ({day_of_week})",
                student_message=stu_msg,
                class_id=entry.class_id,
                section_code=entry.section_code,
                affected_date=entry.day_of_week,
                change_type="permanent_update",
            )

            # Notify ONLY affected faculty with precise, role-relevant messages
            if added_facs:
                _notify_students_and_faculty(
                    student_ids=[],
                    faculty_ids=added_facs,
                    title=f"Class Assigned ({day_of_week})",
                    student_message="",
                    faculty_message=(
                        f"You have been assigned to teach {subject_name} ({entry.section_code}) on "
                        f"{day_of_week} ({new_time_rng}, Room {entry.room_no or 'TBA'})."
                    ),
                    class_id=entry.class_id,
                    section_code=entry.section_code,
                    affected_date=entry.day_of_week,
                    change_type="permanent_update",
                )
            if removed_facs:
                _notify_students_and_faculty(
                    student_ids=[],
                    faculty_ids=removed_facs,
                    title=f"Class Unassigned ({old_day})",
                    student_message="",
                    faculty_message=(
                        f"You have been unassigned from {old_subj_name or old_subj_code} ({entry.section_code}) "
                        f"on {old_day} ({old_time_rng})."
                    ),
                    class_id=entry.class_id,
                    section_code=entry.section_code,
                    affected_date=old_day,
                    change_type="permanent_update",
                )
            if kept_facs and any([day_changed, time_changed, subj_changed, room_changed, type_changed]):
                f_parts = []
                if day_changed or time_changed:
                    f_parts.append(f"moved from {old_day} {old_time_rng} to {day_of_week} {new_time_rng}")
                if subj_changed:
                    f_parts.append(f"subject changed from {old_subj_name or old_subj_code} to {subject_name or subject_code}")
                if room_changed:
                    f_parts.append(f"room changed from {old_room or 'TBA'} to {room_no or 'TBA'}")
                f_detail = "; ".join(f_parts) if f_parts else "slot details updated"
                _notify_students_and_faculty(
                    student_ids=[],
                    faculty_ids=kept_facs,
                    title=f"Timetable Updated ({day_of_week})",
                    student_message="",
                    faculty_message=f"Your {subject_name} ({entry.section_code}) class on {day_of_week} ({new_time_rng}) has been updated: {f_detail}.",
                    class_id=entry.class_id,
                    section_code=entry.section_code,
                    affected_date=entry.day_of_week,
                    change_type="permanent_update",
                )

        db.session.commit()
        return jsonify({"message": "Timetable changes saved."})

    # ----------------- 3. FACULTY SIDE: PERSONAL TIMETABLE -----------------

    @app.route("/api/faculty/timetable", methods=["GET"])
    @role_required("faculty")
    def faculty_personal_timetable():
        faculty_id = session["user_id"]
        target_date = (request.args.get("date") or datetime.now().strftime("%Y-%m-%d")).strip()
        day_name = _date_to_day_name(target_date)

        faculty_map = {f.id: f for f in Faculty.query.all()}
        config_map = {c.id: c for c in TimetableConfig.query.all()}

        pub_entries = TimetableEntry.query.filter_by(is_published=True).order_by(
            TimetableEntry.period_number.asc()
        ).all()

        regular_list = []
        for e in pub_entries:
            if faculty_id in _entry_faculty_ids(e):
                cfg = config_map.get(e.config_id)
                item = _serialize_entry(e, faculty_map, None)
                item["config_title"] = cfg.title if cfg else ""
                item["branch"] = cfg.branch if cfg else ""
                regular_list.append(item)

        today_schedule = [item for item in regular_list if item["day_of_week"] == day_name]
        today_schedule.sort(key=lambda r: r["period_number"])

        return jsonify({
            "date": target_date,
            "day_of_week": day_name or "",
            "regular_entries": regular_list,
            "today_schedule": today_schedule,
            "substitute_assignments": [],
        })

    @app.route("/api/faculty/structured-timetable", methods=["GET"])
    @role_required("faculty")
    def faculty_structured_timetable():
        """
        Return the latest published TimetableConfig grids ONLY for sections where this
        faculty member is assigned to teach (matching the Admin/Student box layout).
        """
        faculty_id = session["user_id"]
        target_date = (request.args.get("date") or datetime.now().strftime("%Y-%m-%d")).strip()
        day_name = _date_to_day_name(target_date)
        faculty_map = {f.id: f for f in Faculty.query.all()}

        pub_configs = TimetableConfig.query.filter_by(status="Published").order_by(
            TimetableConfig.published_at.desc(), TimetableConfig.id.desc()
        ).all()

        matched_configs = []
        seen_branch_sem = set()
        for cfg in pub_configs:
            bs_key = ((cfg.branch or "").strip().lower(), cfg.semester)
            if bs_key in seen_branch_sem:
                continue

            all_entries = TimetableEntry.query.filter_by(
                config_id=cfg.id, is_published=True
            ).order_by(TimetableEntry.period_number.asc()).all()

            my_sections = set()
            my_entry_ids = set()
            for e in all_entries:
                if faculty_id in _entry_faculty_ids(e):
                    my_sections.add(e.section_code)
                    my_entry_ids.add(e.id)

            if not my_sections:
                continue

            seen_branch_sem.add(bs_key)
            sections = [s for s in _loads_json(cfg.sections_json, []) if s.get("code") in my_sections]
            if not sections:
                sections = [{"code": sc, "room_no": ""} for sc in sorted(my_sections)]

            serialized_entries = []
            for e in all_entries:
                if e.section_code not in my_sections:
                    continue
                item = _serialize_entry(e, faculty_map, None)
                item["is_my_class"] = e.id in my_entry_ids
                serialized_entries.append(item)

            matched_configs.append({
                "id": cfg.id,
                "title": cfg.title,
                "academic_year": cfg.academic_year,
                "term": cfg.term,
                "branch": cfg.branch,
                "year": cfg.year,
                "semester": cfg.semester,
                "working_days": _loads_json(cfg.working_days_json, DEFAULT_WORKING_DAYS),
                "periods": _loads_json(cfg.periods_json, DEFAULT_PERIODS),
                "sections": sections,
                "entries": serialized_entries,
            })

        return jsonify({
            "date": target_date,
            "day_of_week": day_name or "",
            "timetables": matched_configs,
        })

    # ----------------- 6. STUDENT SIDE: STRUCTURED TIMETABLE + DAILY OVERRIDES -----------------

    @app.route("/api/student/timetable", methods=["GET"])
    @role_required("student")
    def student_structured_timetable():
        student_id = session["user_id"]
        target_date = (request.args.get("date") or datetime.now().strftime("%Y-%m-%d")).strip()
        day_name = _date_to_day_name(target_date)

        student = Student.query.get(student_id)
        enrolled_class_ids = {e.class_id for e in ClassStudent.query.filter_by(student_id=student_id).all()}
        faculty_map = {f.id: f for f in Faculty.query.all()}

        # Find latest published TimetableConfigs relevant to this student (always show latest published version!)
        pub_configs = TimetableConfig.query.filter_by(status="Published").order_by(
            TimetableConfig.published_at.desc(), TimetableConfig.id.desc()
        ).all()
        matched_configs = []
        seen_branch_sem = set()
        for cfg in pub_configs:
            bs_key = ((cfg.branch or "").strip().lower(), cfg.semester)
            if bs_key in seen_branch_sem:
                continue

            sections = _loads_json(cfg.sections_json, [])
            matched_sections = []
            stu_sec_key = _section_key(student.section) if student else ""

            if stu_sec_key:
                # Strictly match ONLY the student's assigned section for matching branch/semester/year/academic_year
                for sec in sections:
                    if _student_matches_config_section(student, cfg, sec.get("code")):
                        matched_sections.append(sec)
            else:
                # Student has no section assigned yet -> match ONLY sections explicitly linked to their enrolled class
                for sec in sections:
                    sec_cls_id = parse_int(sec.get("class_id"))
                    if sec_cls_id and sec_cls_id in enrolled_class_ids:
                        matched_sections.append(sec)

            if matched_sections:
                seen_branch_sem.add(bs_key)
                sec_codes = {s["code"] for s in matched_sections}
                entries = TimetableEntry.query.filter(
                    TimetableEntry.config_id == cfg.id,
                    TimetableEntry.is_published.is_(True),
                    TimetableEntry.section_code.in_(list(sec_codes)),
                ).order_by(TimetableEntry.period_number.asc()).all()

                entry_ids = [e.id for e in entries]
                overrides = (
                    TimetableOverride.query.filter(
                        TimetableOverride.entry_id.in_(entry_ids),
                        TimetableOverride.override_date == target_date,
                    ).all()
                    if entry_ids else []
                )
                ov_map = {ov.entry_id: ov for ov in overrides}

                serialized_entries = []
                daily_changes = []
                for e in entries:
                    ov = ov_map.get(e.id) if e.day_of_week == day_name else None
                    item = _serialize_entry(e, faculty_map, ov)
                    serialized_entries.append(item)
                    if ov:
                        daily_changes.append(item)

                matched_configs.append({
                    "id": cfg.id,
                    "title": cfg.title,
                    "academic_year": cfg.academic_year,
                    "term": cfg.term,
                    "branch": cfg.branch,
                    "year": cfg.year,
                    "semester": cfg.semester,
                    "working_days": _loads_json(cfg.working_days_json, DEFAULT_WORKING_DAYS),
                    "periods": _loads_json(cfg.periods_json, DEFAULT_PERIODS),
                    "sections": matched_sections,
                    "entries": serialized_entries,
                    "daily_changes": daily_changes,
                })

        return jsonify({
            "date": target_date,
            "day_of_week": day_name or "",
            "timetables": matched_configs,
        })

    # ----------------- 7. TIMETABLE NOTIFICATIONS (ALL ROLES) -----------------

    @app.route("/api/timetable/notifications", methods=["GET"])
    @login_required
    def timetable_notifications_list():
        role = session.get("role")
        user_id = session.get("user_id")

        if role == "admin":
            rows = TimetableNotification.query.filter_by(recipient_role="admin").order_by(
                TimetableNotification.id.desc()
            ).limit(30).all()
        else:
            rows = TimetableNotification.query.filter_by(
                recipient_role=role, recipient_id=user_id
            ).order_by(TimetableNotification.id.desc()).limit(30).all()

        return jsonify({
            "unread_count": sum(1 for r in rows if not r.is_read),
            "notifications": [
                {
                    "id": r.id,
                    "title": r.title,
                    "message": r.message,
                    "change_type": r.change_type,
                    "affected_date": r.affected_date or "",
                    "section_code": r.section_code or "",
                    "class_id": r.class_id,
                    "is_read": r.is_read,
                    "created_at": r.created_at,
                }
                for r in rows
            ],
        })

    @app.route("/api/timetable/notifications/mark-read", methods=["POST"])
    @login_required
    def timetable_notifications_mark_read():
        role = session.get("role")
        user_id = session.get("user_id")
        data = request.get_json(silent=True) or {}
        notif_id = parse_int(data.get("id"))

        q = TimetableNotification.query.filter_by(recipient_role=role)
        if role != "admin":
            q = q.filter_by(recipient_id=user_id)
        if notif_id:
            q = q.filter_by(id=notif_id)

        q.update({"is_read": True})
        if UserNotification and not notif_id:
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
            uq = UserNotification.query.filter_by(recipient_role=role, is_read=False).filter(
                UserNotification.category.in_(["timetable", "absence"])
            )
            if role != "admin":
                uq = uq.filter_by(recipient_id=user_id)
            uq.update({"is_read": True, "read_at": now_str}, synchronize_session=False)
        db.session.commit()
        return jsonify({"message": "Notifications marked as read."})

    # ----------------- 8. ADMIN CLASS WORKSPACE: SUBJECT DAY-WISE TIMINGS FROM MAIN ROUTINE -----------------

    @app.route("/api/admin/classes/<int:class_id>/timetable", methods=["GET"])
    @role_required("admin")
    def admin_class_subject_timetable(class_id):
        cls = CollegeClass.query.get(class_id)
        if not cls:
            return jsonify({"error": "Class not found."}), 404

        def _norm_code(val):
            return "".join(ch for ch in (val or "").upper() if ch.isalnum())

        def _norm_name(val):
            return " ".join((val or "").strip().lower().split())

        cls_code_norm = _norm_code(cls.class_code)
        cls_name_norm = _norm_name(cls.class_name)
        cls_dept_norm = (cls.department or "").strip().lower()

        day_order = {
            "Monday": 1,
            "Tuesday": 2,
            "Wednesday": 3,
            "Thursday": 4,
            "Friday": 5,
            "Saturday": 6,
            "Sunday": 7,
        }

        pub_configs = TimetableConfig.query.filter_by(status="Published").order_by(
            TimetableConfig.published_at.desc(), TimetableConfig.id.desc()
        ).all()

        # Take the latest published routine per (branch, semester), scoped to this class's dept/sem when available
        selected_configs = []
        seen_bs = set()
        for cfg in pub_configs:
            cfg_branch = (cfg.branch or "").strip().lower()
            bs_key = (cfg_branch, cfg.semester)
            if bs_key in seen_bs:
                continue
            if cls_dept_norm and cfg_branch and cfg_branch != cls_dept_norm:
                continue
            if cls.semester is not None and cfg.semester is not None and cfg.semester != cls.semester:
                continue
            seen_bs.add(bs_key)
            selected_configs.append(cfg)

        faculty_map = {f.id: f for f in Faculty.query.all()}
        slots = []
        sections_found = set()
        batch_titles = []

        for cfg in selected_configs:
            entries = TimetableEntry.query.filter_by(config_id=cfg.id, is_published=True).all()
            cfg_matched = False
            for e in entries:
                e_code_norm = _norm_code(e.subject_code)
                e_name_norm = _norm_name(e.subject_name)
                code_match = bool(cls_code_norm and e_code_norm and e_code_norm == cls_code_norm)
                name_match = bool(cls_name_norm and e_name_norm and e_name_norm == cls_name_norm)
                if not (code_match or name_match):
                    continue

                cfg_matched = True
                if e.section_code:
                    sections_found.add(e.section_code)

                fac = faculty_map.get(e.faculty_id) if e.faculty_id else None
                sec_ids = _loads_json(e.secondary_faculty_ids_json, [])
                sec_names = [faculty_map[fid].name for fid in sec_ids if fid in faculty_map]
                fac_names = []
                if fac:
                    fac_names.append(fac.name)
                for sn in sec_names:
                    if sn not in fac_names:
                        fac_names.append(sn)

                slots.append({
                    "id": e.id,
                    "day_of_week": e.day_of_week,
                    "period_number": e.period_number,
                    "span": max(1, int(e.span or 1)),
                    "start_time": e.start_time,
                    "end_time": e.end_time,
                    "section_code": e.section_code or "",
                    "subject_code": e.subject_code or cls.class_code or "",
                    "subject_name": e.subject_name or cls.class_name or "",
                    "session_type": e.session_type or "Theory",
                    "faculty_name": ", ".join(fac_names) if fac_names else "Unassigned",
                    "room_no": e.room_no or "-",
                    "batch_title": cfg.title,
                })
            if cfg_matched:
                batch_titles.append(cfg.title)

        slots.sort(key=lambda s: (
            day_order.get(s["day_of_week"], 99),
            s["period_number"],
            s["start_time"],
            s["section_code"],
        ))

        return jsonify({
            "class_id": cls.id,
            "class_code": cls.class_code,
            "class_name": cls.class_name,
            "batch_titles": batch_titles,
            "sections": sorted(sections_found),
            "slots": slots,
        })
