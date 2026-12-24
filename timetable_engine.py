"""
Campus OS — Automatic Class Timetable Generator (Google OR-Tools CP-SAT)
Handles constraint-based multi-section scheduling, conflict validation,
and intelligent substitute faculty recommendations.
"""

from collections import defaultdict
from ortools.sat.python import cp_model


DEFAULT_WORKING_DAYS = ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

DEFAULT_PERIODS = [
    {"number": 1, "start": "09:30", "end": "10:20", "is_break": False, "label": "Period 1"},
    {"number": 2, "start": "10:20", "end": "11:10", "is_break": False, "label": "Period 2"},
    {"number": 3, "start": "11:10", "end": "12:00", "is_break": False, "label": "Period 3"},
    {"number": 4, "start": "12:00", "end": "12:50", "is_break": False, "label": "Period 4"},
    {"number": 5, "start": "12:50", "end": "13:40", "is_break": True, "label": "LUNCH"},
    {"number": 6, "start": "13:40", "end": "14:30", "is_break": False, "label": "Period 6"},
    {"number": 7, "start": "14:30", "end": "15:20", "is_break": False, "label": "Period 7"},
    {"number": 8, "start": "15:20", "end": "16:10", "is_break": False, "label": "Period 8"},
    {"number": 9, "start": "16:10", "end": "17:20", "is_break": False, "label": "Period 9"},
]


def _normalize_room(room_no):
    return (room_no or "").strip().lower()


def _valid_start_periods(periods, span):
    """
    Return all starting period numbers where `span` consecutive periods exist
    in `periods` and NONE of them is a break slot.
    """
    sorted_p = sorted(periods, key=lambda p: int(p["number"]))
    by_num = {int(p["number"]): p for p in sorted_p}
    nums = [int(p["number"]) for p in sorted_p]
    valid = []
    for i in range(len(nums) - span + 1):
        window = nums[i : i + span]
        # Must be strictly consecutive period numbers (e.g. 7, 8, 9) and none is a break
        if window[-1] - window[0] != span - 1:
            continue
        if all(not by_num[n].get("is_break", False) for n in window):
            valid.append(window[0])
    return valid


def solve_timetable_cpsat(
    working_days,
    periods,
    sections,
    assignments,
    classrooms,
    faculty_availability_map,
    external_faculty_busy=None,
    external_room_busy=None,
    external_faculty_weekly_load=None,
    time_limit_seconds=15.0,
):
    """
    Solve multi-section weekly timetable using Google OR-Tools CP-SAT.

    Parameters
    ----------
    working_days : list[str]
        e.g. ["Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    periods : list[dict]
        [{"number": 1, "start": "09:30", "end": "10:20", "is_break": False, "label": "..."}]
    sections : list[dict]
        [{"code": "SEC-A", "room_no": "LH-124", "class_id": 3, "strength": 60}]
    assignments : list[dict]
        [{
            "id": 1,
            "section_code": "SEC-A",
            "class_id": 3,
            "subject_code": "PCC-CS 501",
            "subject_name": "Compiler Design",
            "session_type": "Theory" | "Practical" | "Activity",
            "weekly_hours": 3,
            "consecutive_periods": 1,
            "faculty_id": 10,
            "secondary_faculty_ids": [11, 12],
            "preferred_room_no": "",
            "requires_lab": False,
            "min_capacity": 60,
        }]
    classrooms : list[dict]
        [{"room_number": "LH-124", "room_type": "Lecture Hall", "capacity": 70, "status": "Available"}]
    faculty_availability_map : dict[int, dict]
        {faculty_id: {"max_hours_per_day": 5, "max_hours_per_week": 20, "unavailable_slots": set(["Tuesday:1"])}}
    external_faculty_busy : set[tuple[int, str, int]]
        (faculty_id, day_of_week, period_number) already occupied by OTHER published configs
    external_room_busy : set[tuple[str, str, int]]
        (room_lower, day_of_week, period_number) already occupied by OTHER published configs
    external_faculty_weekly_load : dict[int, int]
        {faculty_id: already_assigned_weekly_hours_in_other_configs}

    Returns
    -------
    dict with keys:
        ok: bool
        status: str
        entries: list[dict] (if ok)
        error: str (if not ok)
        stats: dict
    """
    external_faculty_busy = external_faculty_busy or set()
    external_room_busy = external_room_busy or set()
    external_faculty_weekly_load = external_faculty_weekly_load or {}

    if not working_days:
        return {"ok": False, "status": "INVALID", "error": "At least one working day is required."}
    if not periods:
        return {"ok": False, "status": "INVALID", "error": "Period timings must be configured."}
    if not assignments:
        return {"ok": False, "status": "INVALID", "error": "Add at least one subject assignment before generating."}

    sorted_periods = sorted(periods, key=lambda p: int(p["number"]))
    period_by_num = {int(p["number"]): p for p in sorted_periods}
    teaching_periods = [int(p["number"]) for p in sorted_periods if not p.get("is_break", False)]
    break_periods = [int(p["number"]) for p in sorted_periods if p.get("is_break", False)]
    lunch_period = break_periods[0] if break_periods else (teaching_periods[len(teaching_periods) // 2] if teaching_periods else 5)

    if not teaching_periods:
        return {"ok": False, "status": "INVALID", "error": "At least one non-break teaching period is required."}

    section_map = {s["code"]: s for s in sections}
    active_rooms = [r for r in classrooms if (r.get("status") or "Available") != "Maintenance"]
    lab_rooms = [r for r in active_rooms if (r.get("room_type") or "").lower() == "lab"]
    theory_rooms = [r for r in active_rooms if (r.get("room_type") or "").lower() != "lab"]

    # --- Pre-validation & candidate domain construction ---
    total_slots_per_week = len(working_days) * len(teaching_periods)
    hours_by_section = defaultdict(int)
    hours_by_faculty = defaultdict(int)
    assignment_domains = []

    for idx, asg in enumerate(assignments):
        sec_code = asg["section_code"]
        span = max(1, int(asg.get("consecutive_periods") or 1))
        if asg.get("lectures_per_week") is not None:
            num_sessions = int(asg.get("lectures_per_week") or 0)
            if num_sessions <= 0:
                return {
                    "ok": False,
                    "status": "INVALID",
                    "error": f"Subject '{asg.get('subject_code') or asg.get('subject_name')}' in {sec_code} must have at least 1 lecture per week.",
                }
            weekly_hours = num_sessions * span
        else:
            weekly_hours = int(asg.get("weekly_hours") or 0)
            if weekly_hours <= 0:
                return {
                    "ok": False,
                    "status": "INVALID",
                    "error": f"Subject '{asg.get('subject_code') or asg.get('subject_name')}' in {sec_code} must have at least 1 lecture per week.",
                }
            if weekly_hours % span != 0:
                return {
                    "ok": False,
                    "status": "INVALID",
                    "error": (
                        f"Subject '{asg.get('subject_code')} - {asg.get('subject_name')}' ({sec_code}) has "
                        f"{weekly_hours} weekly periods, which is not divisible by its consecutive period duration ({span})."
                    ),
                }
            num_sessions = weekly_hours // span

        valid_starts = _valid_start_periods(sorted_periods, span)
        if not valid_starts:
            return {
                "ok": False,
                "status": "INVALID",
                "error": (
                    f"No {span} consecutive non-break periods exist in the period schedule for "
                    f"'{asg.get('subject_code')} - {asg.get('subject_name')}'."
                ),
            }

        hours_by_section[sec_code] += weekly_hours
        fac_ids = []
        if asg.get("faculty_id"):
            fac_ids.append(int(asg["faculty_id"]))
        for sf in asg.get("secondary_faculty_ids") or []:
            if sf and int(sf) not in fac_ids:
                fac_ids.append(int(sf))
        for fid in fac_ids:
            hours_by_faculty[fid] += weekly_hours

        # Determine candidate rooms
        sec_info = section_map.get(sec_code, {})
        sec_strength = int(asg.get("min_capacity") or sec_info.get("strength") or 30)
        pref_room = (asg.get("preferred_room_no") or "").strip()
        is_lab = bool(asg.get("requires_lab")) or (asg.get("session_type") == "Practical")
        is_activity = asg.get("session_type") == "Activity"

        candidate_rooms = []
        if pref_room:
            candidate_rooms = [pref_room]
        elif is_lab:
            fitting_labs = [r["room_number"] for r in lab_rooms if int(r.get("capacity") or 0) >= sec_strength]
            if not fitting_labs:
                fitting_labs = [r["room_number"] for r in lab_rooms]
            candidate_rooms = fitting_labs or [f"LAB-{sec_code}"]
        elif is_activity:
            home_room = (sec_info.get("room_no") or "").strip()
            candidate_rooms = [home_room] if home_room else [""]
        else:
            home_room = (sec_info.get("room_no") or "").strip()
            fitting_theory = [r["room_number"] for r in theory_rooms if int(r.get("capacity") or 0) >= sec_strength]
            if not fitting_theory:
                fitting_theory = [r["room_number"] for r in theory_rooms]
            if home_room:
                # Prioritize section's home classroom first, then other lecture halls
                candidate_rooms = [home_room] + [r for r in fitting_theory if _normalize_room(r) != _normalize_room(home_room)]
            elif fitting_theory:
                candidate_rooms = fitting_theory
            else:
                candidate_rooms = [f"ROOM-{sec_code}"]

        assignment_domains.append({
            "index": idx,
            "asg": asg,
            "span": span,
            "num_sessions": num_sessions,
            "valid_starts": valid_starts,
            "fac_ids": fac_ids,
            "rooms": candidate_rooms,
            "home_room": (sec_info.get("room_no") or "").strip(),
            "is_lab": is_lab,
            "is_activity": is_activity,
        })

    for sec_code, req_h in hours_by_section.items():
        if req_h > total_slots_per_week:
            return {
                "ok": False,
                "status": "INFEASIBLE",
                "error": (
                    f"Section {sec_code} requires {req_h} weekly periods, but only {total_slots_per_week} "
                    f"non-break teaching periods exist across {len(working_days)} working days."
                ),
            }

    for fid, req_h in hours_by_faculty.items():
        avail = faculty_availability_map.get(fid, {})
        max_week = int(avail.get("max_hours_per_week") or 30)
        ext_load = int(external_faculty_weekly_load.get(fid, 0))
        if req_h + ext_load > max_week:
            return {
                "ok": False,
                "status": "INFEASIBLE",
                "error": (
                    f"Faculty ID #{fid} is assigned {req_h + ext_load} weekly hours "
                    f"(including other published routines), exceeding their weekly limit of {max_week} hours."
                ),
            }

    # --- Build OR-Tools CP-SAT Model ---
    model = cp_model.CpModel()
    x = {}  # (a_idx, d_idx, start_p, r_idx) -> BoolVar

    # Track coverage lists for fast constraint construction
    section_slot_vars = defaultdict(list)   # (sec_code, d_idx, p_num) -> [BoolVar]
    faculty_slot_vars = defaultdict(list)   # (fac_id, d_idx, p_num) -> [BoolVar]
    room_slot_vars = defaultdict(list)      # (room_norm, d_idx, p_num) -> [BoolVar]
    unassigned_subj_slot_vars = defaultdict(list)  # (subj_key, d_idx, p_num) -> [BoolVar]
    asg_day_vars = defaultdict(list)        # (a_idx, d_idx) -> [BoolVar]
    faculty_day_period_terms = defaultdict(list)  # (fac_id, d_idx) -> [(var, span)]
    objective_terms = []

    for dom in assignment_domains:
        a_idx = dom["index"]
        asg = dom["asg"]
        sec_code = asg["section_code"]
        span = dom["span"]
        fac_ids = dom["fac_ids"]
        rooms = dom["rooms"]
        home_room_norm = _normalize_room(dom["home_room"])
        asg_vars = []

        for d_idx, day_name in enumerate(working_days):
            for start_p in dom["valid_starts"]:
                covered_periods = list(range(start_p, start_p + span))

                # Check faculty regular availability & external published busy slots
                faculty_blocked = False
                for fid in fac_ids:
                    avail = faculty_availability_map.get(fid, {})
                    unavail_set = avail.get("unavailable_slots") or set()
                    for p_num in covered_periods:
                        if f"{day_name}:{p_num}" in unavail_set or (fid, day_name, p_num) in external_faculty_busy:
                            faculty_blocked = True
                            break
                    if faculty_blocked:
                        break
                if faculty_blocked:
                    continue

                for r_idx, room_no in enumerate(rooms):
                    room_norm = _normalize_room(room_no)
                    # Check external published room collisions (Activities like LIB/MOOCS with empty room don't collide)
                    if room_norm and not dom["is_activity"]:
                        if any((room_norm, day_name, p_num) in external_room_busy for p_num in covered_periods):
                            continue

                    var = model.NewBoolVar(f"x_{a_idx}_{d_idx}_{start_p}_{r_idx}")
                    x[(a_idx, d_idx, start_p, r_idx)] = var
                    asg_vars.append(var)
                    asg_day_vars[(a_idx, d_idx)].append(var)

                    subj_key = (asg.get("subject_code") or asg.get("subject_name") or "").strip().lower()
                    for p_num in covered_periods:
                        section_slot_vars[(sec_code, d_idx, p_num)].append(var)
                        for fid in fac_ids:
                            faculty_slot_vars[(fid, d_idx, p_num)].append(var)
                        if not fac_ids and subj_key and not dom["is_activity"]:
                            unassigned_subj_slot_vars[(subj_key, d_idx, p_num)].append(var)
                        if room_norm and not dom["is_activity"]:
                            room_slot_vars[(room_norm, d_idx, p_num)].append(var)

                    for fid in fac_ids:
                        faculty_day_period_terms[(fid, d_idx)].append((var, span))

                    # Soft preferences (lower penalty = better)
                    # 1. Prefer section's home classroom for Theory classes
                    if not dom["is_lab"] and not dom["is_activity"] and home_room_norm and room_norm != home_room_norm:
                        objective_terms.append(var * 6)

                    # 2. Prefer afternoon slots for Practical labs and morning slots for Theory (matches real college routine)
                    if dom["is_lab"] and start_p < lunch_period:
                        objective_terms.append(var * 8)
                    elif not dom["is_lab"] and not dom["is_activity"] and start_p > lunch_period:
                        objective_terms.append(var * 2)

                    # 3. Prefer activities (LIB / MOOCS / MENTOR) in after-lunch slots
                    if dom["is_activity"] and start_p < lunch_period:
                        objective_terms.append(var * 10)

        if len(asg_vars) < dom["num_sessions"]:
            return {
                "ok": False,
                "status": "INFEASIBLE",
                "error": (
                    f"Not enough available slots for '{asg.get('subject_code')} - {asg.get('subject_name')}' "
                    f"({sec_code}). Check faculty availability or room conflicts."
                ),
            }

        # Constraint 1: Fulfil exact required weekly hours / sessions
        model.Add(sum(asg_vars) == dom["num_sessions"])

        # Constraint 2: Sensible weekly distribution (avoid repeating same subject on same day)
        max_per_day_ideal = 1 if dom["num_sessions"] <= len(working_days) else 2
        for d_idx in range(len(working_days)):
            day_list = asg_day_vars[(a_idx, d_idx)]
            if not day_list:
                continue
            if dom["is_lab"]:
                # Never schedule the same practical lab twice on the same day
                model.Add(sum(day_list) <= 1)
            else:
                # Hard cap at max_per_day_ideal + 1 and strongly penalize any repetition above 1
                model.Add(sum(day_list) <= max_per_day_ideal + 1)
                if len(day_list) > 1:
                    rep_excess = model.NewIntVar(0, len(day_list), f"rep_{a_idx}_{d_idx}")
                    model.Add(rep_excess >= sum(day_list) - 1)
                    objective_terms.append(rep_excess * 40)

    # Constraint 3: No section can have multiple subjects in the same period
    for key, vlist in section_slot_vars.items():
        if len(vlist) > 1:
            model.Add(sum(vlist) <= 1)

    # Constraint 4: No faculty can teach two classes simultaneously (even across sections)
    for key, vlist in faculty_slot_vars.items():
        if len(vlist) > 1:
            model.Add(sum(vlist) <= 1)

    # Constraint 5: No classroom/lab can be occupied by multiple classes simultaneously
    for key, vlist in room_slot_vars.items():
        if len(vlist) > 1:
            model.Add(sum(vlist) <= 1)

    # Soft Constraint 5b: When faculty is not yet assigned, stagger the same subject across
    # different sections so Admin can manually assign one faculty to all sections without clashes
    for (subj_key, d_idx, p_num), vlist in unassigned_subj_slot_vars.items():
        if len(vlist) > 1:
            overlap = model.NewIntVar(0, len(vlist) - 1, f"so_{abs(hash(subj_key)) % 10000}_{d_idx}_{p_num}")
            model.Add(overlap >= sum(vlist) - 1)
            objective_terms.append(overlap * 25)

    # Constraint 6: Faculty daily max hours & balanced workload objective
    all_fac_ids = set(hours_by_faculty.keys())
    for fid in all_fac_ids:
        avail = faculty_availability_map.get(fid, {})
        max_day = int(avail.get("max_hours_per_day") or 5)
        peak_day = model.NewIntVar(0, len(teaching_periods), f"fpeak_{fid}")
        for d_idx in range(len(working_days)):
            terms = faculty_day_period_terms.get((fid, d_idx), [])
            if terms:
                day_load = sum(var * sp for var, sp in terms)
                model.Add(day_load <= max_day)
                model.Add(peak_day >= day_load)
        # Encourage balanced faculty workload across working days
        objective_terms.append(peak_day * 10)

    # Soft Constraint 7: Avoid timetable gaps for sections (encourage compact days)
    all_sections = list(hours_by_section.keys())
    for sec_code in all_sections:
        for d_idx in range(len(working_days)):
            # Build occupancy bool per teaching period
            occ = {}
            for p_num in teaching_periods:
                vlist = section_slot_vars.get((sec_code, d_idx, p_num), [])
                if vlist:
                    b = model.NewBoolVar(f"occ_{sec_code}_{d_idx}_{p_num}")
                    model.Add(sum(vlist) == b)
                    occ[p_num] = b
                else:
                    occ[p_num] = None

            # Penalize an empty period sandwiched between two occupied teaching periods (same half of day)
            for idx_p in range(1, len(teaching_periods) - 1):
                p_prev = teaching_periods[idx_p - 1]
                p_curr = teaching_periods[idx_p]
                p_next = teaching_periods[idx_p + 1]
                # Only count gap if periods are consecutive (not separated by lunch break)
                if p_curr - p_prev == 1 and p_next - p_curr == 1:
                    b_prev, b_curr, b_next = occ[p_prev], occ[p_curr], occ[p_next]
                    if b_prev is not None and b_next is not None:
                        gap = model.NewBoolVar(f"gap_{sec_code}_{d_idx}_{p_curr}")
                        if b_curr is not None:
                            model.Add(gap >= b_prev + b_next - b_curr - 1)
                        else:
                            model.Add(gap >= b_prev + b_next - 1)
                        objective_terms.append(gap * 18)

    if objective_terms:
        model.Minimize(sum(objective_terms))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(time_limit_seconds)
    solver.parameters.num_search_workers = 4

    status = solver.Solve(model)
    status_name = solver.StatusName(status)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "ok": False,
            "status": status_name,
            "error": (
                "Could not find a conflict-free timetable satisfying all mandatory constraints. "
                "Check if a faculty member is overloaded, unavailable on too many slots, or if too many "
                "sections share the same lab/classroom."
            ),
        }

    # Extract solved schedule entries
    entries = []
    for (a_idx, d_idx, start_p, r_idx), var in x.items():
        if solver.Value(var) == 1:
            dom = assignment_domains[a_idx]
            asg = dom["asg"]
            span = dom["span"]
            end_p = start_p + span - 1
            room_no = dom["rooms"][r_idx]
            entries.append({
                "section_code": asg["section_code"],
                "class_id": asg.get("class_id"),
                "day_of_week": working_days[d_idx],
                "period_number": start_p,
                "span": span,
                "start_time": period_by_num[start_p]["start"],
                "end_time": period_by_num[end_p]["end"],
                "subject_code": asg.get("subject_code") or "",
                "subject_name": asg.get("subject_name") or "",
                "session_type": asg.get("session_type") or "Theory",
                "faculty_id": asg.get("faculty_id"),
                "secondary_faculty_ids": asg.get("secondary_faculty_ids") or [],
                "room_no": room_no,
            })

    day_order = {d: i for i, d in enumerate(working_days)}
    entries.sort(key=lambda e: (e["section_code"], day_order.get(e["day_of_week"], 99), e["period_number"]))

    return {
        "ok": True,
        "status": status_name,
        "entries": entries,
        "stats": {
            "total_sessions": len(entries),
            "total_periods": sum(e["span"] for e in entries),
            "solve_time_ms": round(solver.WallTime() * 1000, 1),
            "objective_value": solver.ObjectiveValue() if objective_terms else 0,
        },
    }


def rank_substitute_faculty(
    target_entry,
    all_faculty,
    absent_faculty_periods,
    faculty_availability_map,
    busy_faculty_on_date,
    faculty_daily_load_on_date,
    faculty_subjects_map,
    target_department="",
):
    """
    Find and rank conflict-free replacement faculty candidates for a given entry on a specific date.

    Returns (available_candidates, unavailable_reasons).
    """
    day_of_week = target_entry["day_of_week"]
    covered_periods = list(range(int(target_entry["period_number"]), int(target_entry["period_number"]) + int(target_entry.get("span") or 1)))
    orig_fac_id = target_entry.get("faculty_id")
    subj_key = (target_entry.get("subject_code") or target_entry.get("subject_name") or "").strip().lower()
    dept_key = (target_department or "").strip().lower()

    candidates = []
    for fac in all_faculty:
        fid = fac["id"]
        if orig_fac_id and fid == orig_fac_id:
            continue

        # 1. Absent on that date?
        abs_periods = absent_faculty_periods.get(fid)
        if abs_periods is not None:
            # Empty set means full-day absence; otherwise check period overlap
            if len(abs_periods) == 0 or any(p in abs_periods for p in covered_periods):
                continue

        # 2. Regular weekly unavailability?
        avail = faculty_availability_map.get(fid, {})
        unavail_slots = avail.get("unavailable_slots") or set()
        if any(f"{day_of_week}:{p}" in unavail_slots for p in covered_periods):
            continue

        # 3. Already teaching another class on that date/period?
        busy_set = busy_faculty_on_date.get(fid, set())
        if any(p in busy_set for p in covered_periods):
            continue

        # 4. Daily workload limit check
        max_day = int(avail.get("max_hours_per_day") or 6)
        current_load = int(faculty_daily_load_on_date.get(fid, 0))
        if current_load + len(covered_periods) > max_day:
            continue

        # Compute suitability score (higher is better)
        teaches_same_subject = subj_key and subj_key in faculty_subjects_map.get(fid, set())
        same_dept = dept_key and (fac.get("department") or "").strip().lower() == dept_key
        score = 0
        tags = []
        if teaches_same_subject:
            score += 100
            tags.append("Same Subject")
        if same_dept:
            score += 40
            tags.append("Same Dept")
        score -= current_load * 5

        candidates.append({
            "id": fid,
            "name": fac["name"],
            "department": fac.get("department") or "",
            "designation": fac.get("designation") or "",
            "today_periods": current_load,
            "max_hours_per_day": max_day,
            "suitability_tags": tags or ["Available"],
            "score": score,
        })

    candidates.sort(key=lambda c: (-c["score"], c["today_periods"], c["name"]))
    return candidates
