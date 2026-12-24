"""
Campus OS — Simplified Examination Schedule Management, Multi-Faculty Assignment,
Exact Time-Overlap Conflict Validation & Diff-Based Change Notification Routes.
"""

import json
from datetime import datetime
from flask import request, jsonify


def _loads_json(raw, default):
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return default


def _norm_sec_key(raw):
    s = (raw or "").strip().upper()
    if s in {"", "ALL", "ALL SECTIONS"}:
        return ""
    for prefix in ("SECTION-", "SECTION ", "SEC-", "SEC "):
        if s.startswith(prefix):
            s = s[len(prefix):].strip()
            break
    return s


def _to_minutes(hhmm):
    """Parse 'HH:MM' into integer minutes since midnight for exact interval overlap checks."""
    val = (hhmm or "").strip()
    if ":" not in val:
        return None
    parts = val.split(":")
    try:
        h = int(parts[0])
        m = int(parts[1])
    except (ValueError, IndexError):
        return None
    if not (0 <= h <= 23 and 0 <= m <= 59):
        return None
    return h * 60 + m


def _norm_hhmm(hhmm):
    mins = _to_minutes(hhmm)
    if mins is None:
        return (hhmm or "").strip()
    return f"{mins // 60:02d}:{mins % 60:02d}"


def _fmt_time_12h(hhmm):
    mins = _to_minutes(hhmm)
    if mins is None:
        return (hhmm or "").strip()
    h = mins // 60
    m = mins % 60
    suffix = "PM" if h >= 12 else "AM"
    h12 = 12 if h % 12 == 0 else h % 12
    return f"{h12:02d}:{m:02d} {suffix}"


def _fmt_time_range_12h(start_t, end_t):
    return f"{_fmt_time_12h(start_t)} – {_fmt_time_12h(end_t)}"


def _date_to_day(date_str):
    try:
        return datetime.strptime(date_str, "%Y-%m-%d").strftime("%A")
    except ValueError:
        return ""


def _times_overlap(s1, e1, s2, e2):
    """
    True ONLY when intervals [s1, e1) and [s2, e2) strictly overlap in minutes.
    Back-to-back slots like 10:00-11:00 and 11:00-12:00 do NOT overlap (660 < 660 is False).
    """
    m_s1 = _to_minutes(s1)
    m_e1 = _to_minutes(e1)
    m_s2 = _to_minutes(s2)
    m_e2 = _to_minutes(e2)
    if None in (m_s1, m_e1, m_s2, m_e2):
        return False
    return m_s1 < m_e2 and m_e1 > m_s2


def _year_label(year_int):
    labels = {1: "First Year", 2: "Second Year", 3: "Third Year", 4: "Fourth Year", 5: "Fifth Year"}
    return labels.get(year_int, f"Year {year_int}" if year_int else "")


def register_exam_routes(app, db, role_required, parse_int, models, emit_notifications=None):
    Faculty = models["Faculty"]
    Student = models["Student"]
    CollegeClass = models["CollegeClass"]
    ClassStudent = models["ClassStudent"]
    ExamScheduleBatch = models["ExamScheduleBatch"]
    ExamRoutine = models["ExamRoutine"]
    TimetableNotification = models["TimetableNotification"]

    def _clean_faculty_ids(raw_list):
        out = []
        for item in (raw_list or []):
            fid = parse_int(item)
            if fid and fid not in out:
                out.append(fid)
        return out

    def _paper_faculty_ids(paper):
        return _clean_faculty_ids(_loads_json(paper.faculty_ids_json, []))

    def _resolve_exam_paper_student_ids(paper, batch=None):
        """
        Resolve students affected by an exam paper:
        - Students matching (department/branch, year, semester, academic_year) and/or enrolled in paper.class_id.
        - If section is specified (not All), strictly restrict to students assigned to that section.
        """
        dept = (paper.department or (batch.branch if batch else "") or "").strip().lower()
        year = paper.year if paper.year is not None else (batch.year if batch else None)
        sem = paper.semester if paper.semester is not None else (batch.semester if batch else None)
        ay = (paper.academic_year or (batch.academic_year if batch else "") or "").strip().lower()

        if paper.class_id and (not dept or sem is None):
            cls_obj = CollegeClass.query.get(paper.class_id)
            if cls_obj:
                if not dept and cls_obj.department:
                    dept = cls_obj.department.strip().lower()
                if sem is None and cls_obj.semester is not None:
                    sem = cls_obj.semester

        paper_sec_key = _norm_sec_key(paper.section)
        allowed_secs = set()
        if paper_sec_key:
            allowed_secs.add(paper_sec_key)
        elif batch:
            for sc in _loads_json(batch.sections_json, []):
                k = _norm_sec_key(sc)
                if k:
                    allowed_secs.add(k)

        candidates = {}
        if paper.class_id:
            enr_ids = [e.student_id for e in ClassStudent.query.filter_by(class_id=paper.class_id).all()]
            if enr_ids:
                for stu in Student.query.filter(Student.id.in_(enr_ids)).all():
                    candidates[stu.id] = stu

        if year is not None or (dept and sem is not None):
            q = Student.query
            if year is not None:
                q = q.filter_by(year=year)
            if sem is not None:
                q = q.filter_by(semester=sem)
            for stu in q.all():
                if dept and (stu.department or "").strip().lower() != dept:
                    continue
                if ay and stu.academic_year and stu.academic_year.strip().lower() != ay:
                    continue
                candidates[stu.id] = stu

        result = []
        for sid, stu in candidates.items():
            if allowed_secs:
                if _norm_sec_key(stu.section) in allowed_secs:
                    result.append(sid)
            else:
                result.append(sid)
        return sorted(set(result))

    def _resolve_batch_student_ids(batch):
        papers = ExamRoutine.query.filter_by(batch_id=batch.id).all()
        sids = set()
        if papers:
            for p in papers:
                sids.update(_resolve_exam_paper_student_ids(p, batch))
            return sorted(sids)

        dept = (batch.branch or "").strip().lower()
        ay = (batch.academic_year or "").strip().lower()
        allowed_secs = {_norm_sec_key(s) for s in _loads_json(batch.sections_json, []) if _norm_sec_key(s)}
        q = Student.query
        if batch.year is not None:
            q = q.filter_by(year=batch.year)
        if batch.semester is not None:
            q = q.filter_by(semester=batch.semester)
        for stu in q.all():
            if dept and (stu.department or "").strip().lower() != dept:
                continue
            if ay and stu.academic_year and stu.academic_year.strip().lower() != ay:
                continue
            if allowed_secs and _norm_sec_key(stu.section) not in allowed_secs:
                continue
            sids.add(stu.id)
        return sorted(sids)

    def _notify_exam_recipients(student_ids, faculty_ids, title, stu_msg, fac_msg=None, class_id=None, section_code=None, affected_date=None, change_type="exam_update"):
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        sec_clean = (section_code or "").strip()
        if sec_clean.upper() in {"ALL", "ALL SECTIONS"}:
            sec_clean = ""

        for sid in sorted(set(student_ids or [])):
            dup = TimetableNotification.query.filter_by(
                recipient_role="student",
                recipient_id=sid,
                title=title,
                message=stu_msg,
                created_at=now_str,
            ).first()
            if dup:
                continue
            db.session.add(TimetableNotification(
                recipient_role="student",
                recipient_id=sid,
                class_id=class_id,
                section_code=sec_clean or None,
                affected_date=affected_date,
                change_type=change_type,
                title=title,
                message=stu_msg,
                created_at=now_str,
            ))
            if emit_notifications:
                emit_notifications(
                    recipients=[("student", sid)],
                    category="exam_routine",
                    title=title,
                    message=stu_msg,
                    link_url="/student/routines#exam-routine",
                    class_id=class_id,
                )

        f_text = fac_msg or stu_msg
        for fid in sorted(set(faculty_ids or [])):
            dup = TimetableNotification.query.filter_by(
                recipient_role="faculty",
                recipient_id=fid,
                title=title,
                message=f_text,
                created_at=now_str,
            ).first()
            if dup:
                continue
            db.session.add(TimetableNotification(
                recipient_role="faculty",
                recipient_id=fid,
                class_id=class_id,
                section_code=sec_clean or None,
                affected_date=affected_date,
                change_type=change_type,
                title=title,
                message=f_text,
                created_at=now_str,
            ))
            if emit_notifications:
                emit_notifications(
                    recipients=[("faculty", fid)],
                    category="exam_routine",
                    title=title,
                    message=f_text,
                    link_url="/faculty/timetable#exam-schedule",
                    class_id=class_id,
                )

    def _check_pair_conflict(cand, other, faculty_map):
        """
        Compare two exam dicts/objects strictly by date + exact [start, end) minute overlap.
        Non-overlapping times on the same date NEVER conflict!
        Different academic years at the same time NEVER conflict unless they share a Room or Faculty!
        """
        if cand["exam_date"] != other["exam_date"]:
            return None
        if not _times_overlap(cand["start_time"], cand["end_time"], other["start_time"], other["end_time"]):
            return None

        other_rng = _fmt_time_range_12h(other["start_time"], other["end_time"])

        # 1. Room conflict (ONLY when times overlap on the same date)
        rm1 = (cand.get("room_no") or "").strip().lower()
        rm2 = (other.get("room_no") or "").strip().lower()
        if rm1 and rm2 and rm1 == rm2:
            return (
                f"Room conflict: '{cand['room_no']}' is already occupied on {cand['exam_date']} "
                f"({other_rng}) by {other['subject']} ({other['exam_name']})."
            )

        # 2. Faculty conflict (ONLY when times overlap on the same date for ANY assigned faculty)
        f1 = set(cand.get("faculty_ids") or [])
        f2 = set(other.get("faculty_ids") or [])
        clashing_fids = f1.intersection(f2)
        if clashing_fids:
            names = ", ".join(faculty_map.get(fid, f"Faculty #{fid}") for fid in sorted(clashing_fids))
            return (
                f"Faculty conflict: {names} already assigned on {cand['exam_date']} "
                f"({other_rng}) for {other['subject']} in Room {other.get('room_no') or 'TBA'}."
            )

        # 3. Same academic year / department / section conflict (ONLY when times overlap)
        # Different academic years (e.g. Third Year vs Fourth Year) CAN take exams at the exact same time!
        same_year = (cand.get("year") is not None and other.get("year") is not None and cand["year"] == other["year"])
        same_batch = (cand.get("batch_id") is not None and other.get("batch_id") is not None and cand["batch_id"] == other["batch_id"])
        d1 = (cand.get("department") or "").strip().lower()
        d2 = (other.get("department") or "").strip().lower()
        same_dept = (not d1 or not d2 or d1 == d2)

        if same_batch or (same_year and same_dept):
            s1 = _norm_sec_key(cand.get("section"))
            s2 = _norm_sec_key(other.get("section"))
            if not s1 or not s2 or s1 == s2:
                yr_txt = _year_label(cand.get("year")) or "This year"
                return (
                    f"Time overlap for {yr_txt}: {other['subject']} is already scheduled on "
                    f"{cand['exam_date']} ({other_rng})."
                )

        return None

    def _validate_exam_paper_conflicts(
        exam_date,
        start_time,
        end_time,
        room_no=None,
        faculty_ids=None,
        batch=None,
        year=None,
        department=None,
        section=None,
        exclude_paper_id=None,
        exclude_batch_id=None,
        extra_peers=None,
    ):
        if not exam_date or not start_time or not end_time:
            return "Exam date, start time, and end time are required."
        m_s = _to_minutes(start_time)
        m_e = _to_minutes(end_time)
        if m_s is None or m_e is None:
            return "Please enter valid start and end times (HH:MM)."
        if m_s >= m_e:
            return "Exam end time must be after start time."

        same_day_q = ExamRoutine.query.filter_by(exam_date=exam_date)
        if exclude_paper_id is not None:
            same_day_q = same_day_q.filter(ExamRoutine.id != exclude_paper_id)
        if exclude_batch_id is not None:
            same_day_q = same_day_q.filter(
                db.or_(ExamRoutine.batch_id.is_(None), ExamRoutine.batch_id != exclude_batch_id)
            )
        same_day = same_day_q.all()

        faculty_map = {f.id: f.name for f in Faculty.query.all()}
        cand = {
            "exam_date": exam_date,
            "start_time": _norm_hhmm(start_time),
            "end_time": _norm_hhmm(end_time),
            "room_no": (room_no or "").strip(),
            "faculty_ids": _clean_faculty_ids(faculty_ids),
            "batch_id": batch.id if batch else None,
            "year": year if year is not None else (batch.year if batch else None),
            "department": department if department is not None else (batch.branch if batch else ""),
            "section": section or "",
        }

        for other_row in same_day:
            other = {
                "exam_date": other_row.exam_date,
                "start_time": other_row.start_time,
                "end_time": other_row.end_time,
                "room_no": other_row.room_no or "",
                "faculty_ids": _paper_faculty_ids(other_row),
                "batch_id": other_row.batch_id,
                "year": other_row.year,
                "department": other_row.department or "",
                "section": other_row.section or "",
                "subject": other_row.subject,
                "exam_name": other_row.exam_name,
            }
            err = _check_pair_conflict(cand, other, faculty_map)
            if err:
                return err

        for peer in (extra_peers or []):
            err = _check_pair_conflict(cand, peer, faculty_map)
            if err:
                return err

        return None

    def _serialize_paper(paper, faculty_map, class_map):
        fids = _paper_faculty_ids(paper)
        fnames = [faculty_map[fid] for fid in fids if fid in faculty_map]
        return {
            "id": paper.id,
            "batch_id": paper.batch_id,
            "class_id": paper.class_id,
            "class_label": class_map.get(paper.class_id, "") if paper.class_id else "",
            "exam_name": paper.exam_name,
            "subject_code": paper.subject_code or "",
            "subject": paper.subject,
            "exam_date": paper.exam_date,
            "day_of_week": _date_to_day(paper.exam_date),
            "start_time": paper.start_time,
            "end_time": paper.end_time,
            "time_display": _fmt_time_range_12h(paper.start_time, paper.end_time),
            "room_no": paper.room_no or "",
            "academic_year": paper.academic_year or "",
            "department": paper.department or "",
            "year": paper.year,
            "year_label": _year_label(paper.year),
            "semester": paper.semester,
            "section": paper.section or "",
            "faculty_ids": fids,
            "faculty_names": fnames,
            "notes": paper.notes or "",
            "status": paper.status or "Published",
            "updated_at": paper.updated_at or "",
        }

    # ----------------- 1. EXAM SCHEDULE BATCHES CRUD -----------------

    @app.route("/api/admin/exam-schedules", methods=["GET", "POST"])
    @role_required("admin")
    def admin_exam_schedules_list():
        if request.method == "GET":
            batches = ExamScheduleBatch.query.order_by(ExamScheduleBatch.id.desc()).all()
            result = []
            for b in batches:
                papers = ExamRoutine.query.filter_by(batch_id=b.id).order_by(
                    ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc()
                ).all()
                date_range = ""
                if papers:
                    d_min = papers[0].exam_date
                    d_max = papers[-1].exam_date
                    date_range = d_min if d_min == d_max else f"{d_min} → {d_max}"
                else:
                    date_range = b.start_date
                result.append({
                    "id": b.id,
                    "title": b.title,
                    "exam_type": b.exam_type,
                    "academic_year": b.academic_year,
                    "term": b.term,
                    "branch": b.branch,
                    "year": b.year,
                    "year_label": _year_label(b.year),
                    "semester": b.semester,
                    "sections": _loads_json(b.sections_json, []),
                    "start_date": b.start_date,
                    "date_range": date_range,
                    "paper_count": len(papers),
                    "status": b.status,
                    "published_at": b.published_at or "",
                    "updated_at": b.updated_at or "",
                })
            return jsonify(result)

        # POST: Create Examination Schedule AND directly save its exam entries (with exact conflict checks)
        data = request.get_json(silent=True) or {}
        year = parse_int(data.get("year")) or 3
        branch = (data.get("branch") or "CSE").strip().upper()
        semester = parse_int(data.get("semester"))
        if semester is None:
            semester = year * 2 - 1
        academic_year = (data.get("academic_year") or "2026-2027").strip()
        title = (data.get("title") or "").strip()
        if not title:
            return jsonify({"error": "Examination schedule title is required."}), 400

        raw_papers = data.get("papers") or data.get("subjects") or []
        if not raw_papers:
            return jsonify({"error": "Please add at least one examination entry."}), 400

        # Validate every exam entry against DB AND against each other (using exact time-overlap rules!)
        validated = []
        peers_so_far = []
        for idx, item in enumerate(raw_papers, start=1):
            subject = (item.get("subject") or item.get("subject_name") or "").strip()
            subj_code = (item.get("subject_code") or "").strip().upper()
            exam_date = (item.get("exam_date") or data.get("start_date") or "").strip()
            start_time = _norm_hhmm(item.get("start_time") or data.get("default_start_time") or "10:00")
            end_time = _norm_hhmm(item.get("end_time") or data.get("default_end_time") or "11:00")
            room_no = (item.get("room_no") or "").strip() or None
            fac_ids = _clean_faculty_ids(item.get("faculty_ids") or [])
            raw_sec = (item.get("section") or "").strip().upper()
            section = None if raw_sec in {"", "ALL", "ALL SECTIONS"} else raw_sec
            class_id = parse_int(item.get("class_id"))
            notes = (item.get("notes") or "").strip() or None

            if not (subject or subj_code):
                return jsonify({"error": f"Row {idx}: Subject name is required."}), 400
            if not exam_date:
                return jsonify({"error": f"Row {idx} ({subject or subj_code}): Exam date is required."}), 400

            err = _validate_exam_paper_conflicts(
                exam_date=exam_date,
                start_time=start_time,
                end_time=end_time,
                room_no=room_no,
                faculty_ids=fac_ids,
                year=year,
                department=branch,
                section=section,
                extra_peers=peers_so_far,
            )
            if err:
                return jsonify({"error": f"Row {idx} ({subject or subj_code}): {err}"}), 409

            entry_dict = {
                "subject_code": subj_code or None,
                "subject": subject or subj_code,
                "exam_date": exam_date,
                "start_time": start_time,
                "end_time": end_time,
                "room_no": room_no,
                "faculty_ids": fac_ids,
                "section": section,
                "class_id": class_id,
                "notes": notes,
                "year": year,
                "department": branch,
                "exam_name": title,
            }
            validated.append(entry_dict)
            peers_so_far.append(entry_dict)

        first_date = min(v["exam_date"] for v in validated)
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        sections = [str(s).strip().upper() for s in (data.get("sections") or []) if str(s).strip()]

        batch = ExamScheduleBatch(
            title=title,
            exam_type=(data.get("exam_type") or "Examination").strip(),
            academic_year=academic_year,
            term=(data.get("term") or ("Odd" if semester % 2 == 1 else "Even")).strip(),
            branch=branch,
            year=year,
            semester=semester,
            sections_json=json.dumps(sections),
            start_date=first_date,
            gap_days=0,
            skip_sundays=False,
            default_start_time=validated[0]["start_time"],
            default_end_time=validated[0]["end_time"],
            subjects_json=json.dumps([]),
            status="Generated",
            created_at=now_str,
            updated_at=now_str,
        )
        db.session.add(batch)
        db.session.flush()

        for v in validated:
            db.session.add(ExamRoutine(
                batch_id=batch.id,
                class_id=v["class_id"],
                exam_name=title,
                subject_code=v["subject_code"],
                subject=v["subject"],
                exam_date=v["exam_date"],
                start_time=v["start_time"],
                end_time=v["end_time"],
                room_no=v["room_no"],
                academic_year=academic_year,
                department=branch,
                year=year,
                semester=semester,
                section=v["section"],
                faculty_ids_json=json.dumps(v["faculty_ids"]),
                notes=v["notes"],
                status="Draft",
                updated_at=now_str,
            ))

        db.session.commit()
        return jsonify({
            "message": f"Examination schedule '{title}' created with {len(validated)} exam(s).",
            "id": batch.id,
            "paper_count": len(validated),
        }), 201

    @app.route("/api/admin/exam-schedules/<int:batch_id>", methods=["GET", "PUT", "DELETE"])
    @role_required("admin")
    def admin_exam_schedule_detail(batch_id):
        batch = ExamScheduleBatch.query.get(batch_id)
        if not batch:
            return jsonify({"error": "Examination schedule not found."}), 404

        if request.method == "DELETE":
            was_pub = batch.status == "Published"
            stu_ids = _resolve_batch_student_ids(batch) if was_pub else []
            title = batch.title
            ExamRoutine.query.filter_by(batch_id=batch.id).delete(synchronize_session=False)
            db.session.delete(batch)
            if was_pub and stu_ids:
                _notify_exam_recipients(
                    student_ids=stu_ids,
                    faculty_ids=[],
                    title=f"Exam Schedule Removed — {title}",
                    stu_msg=f"The examination schedule '{title}' has been removed by Administration.",
                    change_type="exam_update",
                )
            db.session.commit()
            return jsonify({"message": f"Examination schedule '{title}' deleted."})

        if request.method == "GET":
            faculty_map = {f.id: f.name for f in Faculty.query.all()}
            class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in CollegeClass.query.all()}
            papers = ExamRoutine.query.filter_by(batch_id=batch.id).order_by(
                ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc(), ExamRoutine.id.asc()
            ).all()
            return jsonify({
                "id": batch.id,
                "title": batch.title,
                "exam_type": batch.exam_type,
                "academic_year": batch.academic_year,
                "term": batch.term,
                "branch": batch.branch,
                "year": batch.year,
                "year_label": _year_label(batch.year),
                "semester": batch.semester,
                "sections": _loads_json(batch.sections_json, []),
                "start_date": batch.start_date,
                "default_start_time": batch.default_start_time,
                "default_end_time": batch.default_end_time,
                "status": batch.status,
                "published_at": batch.published_at or "",
                "updated_at": batch.updated_at or "",
                "papers": [_serialize_paper(p, faculty_map, class_map) for p in papers],
            })

        # PUT — update schedule title / year / department / semester
        data = request.get_json(silent=True) or {}
        if data.get("title"):
            new_title = data["title"].strip()
            batch.title = new_title
            ExamRoutine.query.filter_by(batch_id=batch.id).update({"exam_name": new_title})
        if data.get("academic_year"):
            batch.academic_year = data["academic_year"].strip()
            ExamRoutine.query.filter_by(batch_id=batch.id).update({"academic_year": batch.academic_year})
        if data.get("branch"):
            batch.branch = data["branch"].strip().upper()
            ExamRoutine.query.filter_by(batch_id=batch.id).update({"department": batch.branch})
        if data.get("year") is not None:
            batch.year = parse_int(data.get("year")) or batch.year
            ExamRoutine.query.filter_by(batch_id=batch.id).update({"year": batch.year})
        if data.get("semester") is not None:
            batch.semester = parse_int(data.get("semester")) or batch.semester
            ExamRoutine.query.filter_by(batch_id=batch.id).update({"semester": batch.semester})
        batch.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        db.session.commit()
        return jsonify({"message": "Examination schedule details updated.", "id": batch.id})

    # ----------------- 2. PUBLISH EXAM SCHEDULE -----------------

    @app.route("/api/admin/exam-schedules/<int:batch_id>/publish", methods=["POST"])
    @role_required("admin")
    def admin_exam_schedule_publish(batch_id):
        batch = ExamScheduleBatch.query.get(batch_id)
        if not batch:
            return jsonify({"error": "Examination schedule not found."}), 404

        papers = ExamRoutine.query.filter_by(batch_id=batch.id).order_by(
            ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc()
        ).all()
        if not papers:
            return jsonify({"error": "Add at least one exam before publishing."}), 400

        for p in papers:
            err = _validate_exam_paper_conflicts(
                exam_date=p.exam_date,
                start_time=p.start_time,
                end_time=p.end_time,
                room_no=p.room_no,
                faculty_ids=_paper_faculty_ids(p),
                batch=batch,
                section=p.section,
                exclude_paper_id=p.id,
            )
            if err:
                return jsonify({"error": f"Cannot publish — {err}"}), 409

        was_pub = bool(batch.published_at)
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        batch.status = "Published"
        batch.published_at = now_str
        batch.updated_at = now_str
        for p in papers:
            p.status = "Published"
            p.updated_at = now_str

        stu_ids = _resolve_batch_student_ids(batch)
        fac_ids = set()
        for p in papers:
            fac_ids.update(_paper_faculty_ids(p))

        batch_sections = _loads_json(batch.sections_json, [])
        sec_str = ", ".join(batch_sections) if len(batch_sections) == 1 else ""
        date_span = papers[0].exam_date if len(papers) == 1 else f"{papers[0].exam_date} to {papers[-1].exam_date}"
        title = f"Exam Schedule Updated — {batch.title}" if was_pub else f"Exam Schedule Published — {batch.title}"
        stu_msg = (
            f"The examination schedule for {batch.title} ({date_span}) has been updated."
            if was_pub
            else f"The examination schedule for {batch.title} ({date_span}, {len(papers)} exam(s)) has been published."
        )
        fac_msg = f"You have been assigned examination duties for {batch.title} ({date_span})."
        _notify_exam_recipients(
            student_ids=stu_ids,
            faculty_ids=list(fac_ids),
            title=title,
            stu_msg=stu_msg,
            fac_msg=fac_msg,
            section_code=sec_str,
            affected_date=papers[0].exam_date,
            change_type="exam_update" if was_pub else "exam_published",
        )
        db.session.commit()
        return jsonify({
            "message": f"Examination schedule '{batch.title}' published! Notified {len(stu_ids)} student(s) and {len(fac_ids)} faculty member(s).",
        })

    # ----------------- 3. LIVE CONFLICT CHECK (BOTH CREATION & EDITING) -----------------

    @app.route("/api/admin/exam-schedules/check-conflicts", methods=["POST"])
    @app.route("/api/admin/exam-schedules/<int:batch_id>/check-conflicts", methods=["POST"])
    @role_required("admin")
    def admin_exam_paper_check_conflicts(batch_id=None):
        batch = ExamScheduleBatch.query.get(batch_id) if batch_id else None
        data = request.get_json(silent=True) or {}
        err = _validate_exam_paper_conflicts(
            exam_date=(data.get("exam_date") or "").strip(),
            start_time=(data.get("start_time") or "").strip(),
            end_time=(data.get("end_time") or "").strip(),
            room_no=(data.get("room_no") or "").strip() or None,
            faculty_ids=_clean_faculty_ids(data.get("faculty_ids") or []),
            batch=batch,
            year=parse_int(data.get("year")) if data.get("year") is not None else (batch.year if batch else None),
            department=(data.get("branch") or data.get("department") or (batch.branch if batch else "")).strip().upper(),
            section=(data.get("section") or "").strip() or None,
            exclude_paper_id=parse_int(data.get("paper_id")),
            extra_peers=data.get("peers") or [],
        )
        return jsonify({"ok": err is None, "error": err or ""})

    # ----------------- 4. INDIVIDUAL EXAM ADD / EDIT / DELETE (MULTI-FACULTY + DIFF ALERTS) -----------------

    @app.route("/api/admin/exam-schedules/<int:batch_id>/papers", methods=["POST"])
    @role_required("admin")
    def admin_exam_paper_create(batch_id):
        batch = ExamScheduleBatch.query.get(batch_id)
        if not batch:
            return jsonify({"error": "Examination schedule not found."}), 404

        data = request.get_json(silent=True) or {}
        subj_code = (data.get("subject_code") or "").strip().upper()
        subject = (data.get("subject") or "").strip()
        exam_date = (data.get("exam_date") or "").strip()
        start_time = _norm_hhmm(data.get("start_time") or "")
        end_time = _norm_hhmm(data.get("end_time") or "")
        room_no = (data.get("room_no") or "").strip() or None
        class_id = parse_int(data.get("class_id"))
        raw_sec = (data.get("section") or "").strip().upper()
        section = None if raw_sec in {"", "ALL", "ALL SECTIONS"} else raw_sec
        fac_ids = _clean_faculty_ids(data.get("faculty_ids") or [])
        notes = (data.get("notes") or "").strip() or None

        if not subject or not exam_date or not start_time or not end_time:
            return jsonify({"error": "Subject, exam date, start time, and end time are required."}), 400

        err = _validate_exam_paper_conflicts(
            exam_date=exam_date,
            start_time=start_time,
            end_time=end_time,
            room_no=room_no,
            faculty_ids=fac_ids,
            batch=batch,
            section=section,
        )
        if err:
            return jsonify({"error": err}), 409

        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        is_pub = batch.status == "Published"
        paper = ExamRoutine(
            batch_id=batch.id,
            class_id=class_id,
            exam_name=batch.title,
            subject_code=subj_code or None,
            subject=subject,
            exam_date=exam_date,
            start_time=start_time,
            end_time=end_time,
            room_no=room_no,
            academic_year=batch.academic_year,
            department=batch.branch,
            year=batch.year,
            semester=batch.semester,
            section=section,
            faculty_ids_json=json.dumps(fac_ids),
            notes=notes,
            status="Published" if is_pub else "Draft",
            updated_at=now_str,
        )
        db.session.add(paper)
        batch.updated_at = now_str
        db.session.flush()

        if is_pub:
            stu_ids = _resolve_exam_paper_student_ids(paper, batch)
            time_rng = _fmt_time_range_12h(start_time, end_time)
            room_part = f" in {room_no}" if room_no else ""
            _notify_exam_recipients(
                student_ids=stu_ids,
                faculty_ids=fac_ids,
                title=f"Exam Added — {batch.title}",
                stu_msg=f"A new {subject} examination has been scheduled on {exam_date} ({time_rng}{room_part}).",
                fac_msg=f"You have been assigned to the {subject} exam ({batch.title}) on {exam_date} ({time_rng}{room_part}).",
                class_id=class_id,
                section_code=section or "",
                affected_date=exam_date,
                change_type="exam_update",
            )

        db.session.commit()
        return jsonify({"message": "Examination added.", "id": paper.id}), 201

    @app.route("/api/admin/exam-schedules/papers/<int:paper_id>", methods=["PUT", "DELETE"])
    @role_required("admin")
    def admin_exam_paper_item(paper_id):
        paper = ExamRoutine.query.get(paper_id)
        if not paper:
            return jsonify({"error": "Examination not found."}), 404
        batch = ExamScheduleBatch.query.get(paper.batch_id) if paper.batch_id else None

        if request.method == "DELETE":
            was_pub = (batch and batch.status == "Published") or (not batch and (paper.status or "Published") == "Published")
            if was_pub:
                stu_ids = _resolve_exam_paper_student_ids(paper, batch)
                old_fids = _paper_faculty_ids(paper)
                time_rng = _fmt_time_range_12h(paper.start_time, paper.end_time)
                _notify_exam_recipients(
                    student_ids=stu_ids,
                    faculty_ids=old_fids,
                    title=f"Exam Schedule Updated — {paper.exam_name}",
                    stu_msg=f"The {paper.subject} exam scheduled on {paper.exam_date} ({time_rng}) has been removed.",
                    fac_msg=f"The {paper.subject} exam on {paper.exam_date} ({time_rng}) has been removed from your duties.",
                    class_id=paper.class_id,
                    section_code=paper.section or "",
                    affected_date=paper.exam_date,
                    change_type="exam_update",
                )
            if batch:
                batch.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
            db.session.delete(paper)
            db.session.commit()
            return jsonify({"message": "Examination removed."})

        data = request.get_json(silent=True) or {}
        subj_code = (data.get("subject_code") if "subject_code" in data else paper.subject_code or "").strip().upper()
        subject = (data.get("subject") or paper.subject).strip()
        exam_date = (data.get("exam_date") or paper.exam_date).strip()
        start_time = _norm_hhmm(data.get("start_time") or paper.start_time)
        end_time = _norm_hhmm(data.get("end_time") or paper.end_time)
        room_no = (data.get("room_no") or "").strip() or None if "room_no" in data else paper.room_no
        class_id = parse_int(data.get("class_id")) if "class_id" in data else paper.class_id
        if "section" in data:
            raw_sec = (data.get("section") or "").strip().upper()
            section = None if raw_sec in {"", "ALL", "ALL SECTIONS"} else raw_sec
        else:
            section = paper.section
        fac_ids = _clean_faculty_ids(data.get("faculty_ids")) if "faculty_ids" in data else _paper_faculty_ids(paper)
        notes = (data.get("notes") or "").strip() or None if "notes" in data else paper.notes

        err = _validate_exam_paper_conflicts(
            exam_date=exam_date,
            start_time=start_time,
            end_time=end_time,
            room_no=room_no,
            faculty_ids=fac_ids,
            batch=batch,
            year=paper.year,
            department=paper.department,
            section=section,
            exclude_paper_id=paper.id,
        )
        if err:
            return jsonify({"error": err}), 409

        # Compute exact diff before saving
        old_code = paper.subject_code or ""
        old_subj = paper.subject or ""
        old_date = paper.exam_date or ""
        old_start = paper.start_time or ""
        old_end = paper.end_time or ""
        old_room = paper.room_no or ""
        old_sec = paper.section or ""
        old_fids = _paper_faculty_ids(paper)
        old_notes = paper.notes or ""

        date_changed = exam_date != old_date
        time_changed = (start_time != old_start) or (end_time != old_end)
        room_changed = (room_no or "") != old_room
        subj_changed = (subject != old_subj) or (subj_code != old_code)
        fac_changed = sorted(fac_ids) != sorted(old_fids)
        sec_changed = (section or "") != old_sec
        notes_changed = (notes or "") != old_notes

        if not any([date_changed, time_changed, room_changed, subj_changed, fac_changed, sec_changed, notes_changed, class_id != paper.class_id]):
            return jsonify({"message": "No changes to save."})

        paper.subject_code = subj_code or None
        paper.subject = subject
        paper.exam_date = exam_date
        paper.start_time = start_time
        paper.end_time = end_time
        paper.room_no = room_no
        paper.class_id = class_id
        paper.section = section
        paper.faculty_ids_json = json.dumps(fac_ids)
        paper.notes = notes
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
        paper.updated_at = now_str
        if batch:
            batch.updated_at = now_str
        db.session.flush()

        is_pub = (batch and batch.status == "Published") or (not batch and (paper.status or "Published") == "Published")
        if is_pub:
            faculty_map = {f.id: f.name for f in Faculty.query.all()}
            new_fac_names = [faculty_map[fid] for fid in fac_ids if fid in faculty_map]
            new_fac_str = ", ".join(new_fac_names) if new_fac_names else "Unassigned"

            old_time_rng = _fmt_time_range_12h(old_start, old_end)
            new_time_rng = _fmt_time_range_12h(start_time, end_time)

            stu_flags = [date_changed, time_changed, room_changed, subj_changed, fac_changed]
            num_changes = sum(1 for f in stu_flags if f)

            if num_changes == 1:
                if date_changed:
                    stu_msg = f"The {subject} exam ({paper.exam_name}) has been rescheduled from {old_date} to {exam_date}."
                elif time_changed:
                    stu_msg = f"The timing for your {subject} exam on {exam_date} has been changed from {old_time_rng} to {new_time_rng}."
                elif room_changed:
                    stu_msg = f"The exam hall for your {subject} exam on {exam_date} has been changed from {old_room or 'TBA'} to {room_no or 'TBA'}."
                elif subj_changed:
                    stu_msg = f"The exam scheduled on {exam_date} ({new_time_rng}) has been changed from {old_subj} to {subject}."
                else:
                    stu_msg = f"The assigned faculty for your {subject} exam on {exam_date} ({new_time_rng}) has been updated to {new_fac_str}."
            else:
                parts = []
                if date_changed:
                    parts.append(f"date changed from {old_date} to {exam_date}")
                if time_changed:
                    parts.append(f"time changed from {old_time_rng} to {new_time_rng}")
                if room_changed:
                    parts.append(f"hall changed to {room_no or 'TBA'}")
                if subj_changed:
                    parts.append(f"subject changed from {old_subj} to {subject}")
                if fac_changed:
                    parts.append(f"assigned faculty updated to {new_fac_str}")
                detail = "; ".join(parts) if parts else f"schedule details updated for {exam_date}"
                stu_msg = f"Your {subject} exam ({paper.exam_name}) has been updated: {detail}."

            stu_ids = _resolve_exam_paper_student_ids(paper, batch)
            # Notify affected students
            _notify_exam_recipients(
                student_ids=stu_ids,
                faculty_ids=[],
                title=f"Exam Schedule Updated — {subject}",
                stu_msg=stu_msg,
                class_id=paper.class_id,
                section_code=paper.section or "",
                affected_date=exam_date,
                change_type="exam_update",
            )

            # Notify ONLY affected faculty with role-specific diff messages
            old_fset = set(old_fids)
            new_fset = set(fac_ids)
            added_f = sorted(new_fset - old_fset)
            removed_f = sorted(old_fset - new_fset)
            kept_f = sorted(old_fset & new_fset)

            if added_f:
                _notify_exam_recipients(
                    student_ids=[],
                    faculty_ids=added_f,
                    title=f"Exam Duty Assigned — {subject}",
                    stu_msg="",
                    fac_msg=f"You have been assigned to the {subject} exam ({paper.exam_name}) on {exam_date} ({new_time_rng}, Room {room_no or 'TBA'}).",
                    class_id=paper.class_id,
                    section_code=paper.section or "",
                    affected_date=exam_date,
                    change_type="exam_update",
                )
            if removed_f:
                _notify_exam_recipients(
                    student_ids=[],
                    faculty_ids=removed_f,
                    title=f"Exam Duty Removed — {old_subj}",
                    stu_msg="",
                    fac_msg=f"You have been removed from the {old_subj} exam ({paper.exam_name}) on {old_date} ({old_time_rng}).",
                    class_id=paper.class_id,
                    section_code=paper.section or "",
                    affected_date=old_date,
                    change_type="exam_update",
                )
            if kept_f and any([date_changed, time_changed, room_changed, subj_changed, notes_changed]):
                _notify_exam_recipients(
                    student_ids=[],
                    faculty_ids=kept_f,
                    title=f"Exam Schedule Updated — {subject}",
                    stu_msg="",
                    fac_msg=stu_msg,
                    class_id=paper.class_id,
                    section_code=paper.section or "",
                    affected_date=exam_date,
                    change_type="exam_update",
                )

        db.session.commit()
        return jsonify({"message": "Examination changes saved."})

    # ----------------- 5. FACULTY SIDE: ASSIGNED EXAMINATION SCHEDULES -----------------

    @app.route("/api/faculty/exam-schedules", methods=["GET"])
    @role_required("faculty")
    def faculty_assigned_exam_schedules():
        """Return ONLY published examination schedules where the logged-in faculty is assigned."""
        from flask import session as _session
        faculty_id = _session["user_id"]
        faculty_map = {f.id: f.name for f in Faculty.query.all()}
        class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in CollegeClass.query.all()}

        pub_exams = ExamRoutine.query.filter(
            db.or_(ExamRoutine.status == "Published", ExamRoutine.status.is_(None))
        ).order_by(ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc()).all()

        assigned = []
        for paper in pub_exams:
            if faculty_id in _paper_faculty_ids(paper):
                assigned.append(_serialize_paper(paper, faculty_map, class_map))

        return jsonify(assigned)
