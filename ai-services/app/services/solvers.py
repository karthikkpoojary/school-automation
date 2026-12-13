from ortools.sat.python import cp_model
from pydantic import BaseModel


class SectionRequirement(BaseModel):
    section_id: str
    subject_id: str
    faculty_id: str
    periods_per_week: int
    requires_lab: bool = False


class RoomInput(BaseModel):
    room_id: str
    room_type: str = "CLASSROOM"
    capacity: int


class TimetableSolveRequest(BaseModel):
    days_per_week: int = 5
    periods_per_day: int = 6
    requirements: list[SectionRequirement]
    rooms: list[RoomInput]
    faculty_unavailable_slots: dict[str, list[tuple[int, int]]] = {}
    max_solve_seconds: int = 10


class ExamCandidateInput(BaseModel):
    student_id: str
    subject_codes: list[str]


class ExamSeatingRequest(BaseModel):
    rooms: list[RoomInput]
    student_ids: list[str]
    subject_by_student: dict[str, str] = {}


class ExamScheduleRequest(BaseModel):
    days: int = 5
    sessions_per_day: int = 2
    subjects: list[str]
    enrollments: list[ExamCandidateInput]
    rooms: list[RoomInput]
    faculty_ids: list[str] = []


def solve_timetable_csp(req: TimetableSolveRequest) -> dict:
    model = cp_model.CpModel()
    all_slots = [(d, p) for d in range(req.days_per_week) for p in range(req.periods_per_day)]

    # Decision variables: assign[req_idx, d, p, room_idx] in {0, 1}
    assign: dict[tuple[int, int, int, int], cp_model.IntVar] = {}
    for r_idx, item in enumerate(req.requirements):
        unavail = set(tuple(x) for x in req.faculty_unavailable_slots.get(item.faculty_id, []))
        for d, p in all_slots:
            if (d, p) in unavail:
                continue
            for rm_idx, rm in enumerate(req.rooms):
                if item.requires_lab and rm.room_type != "LAB":
                    continue
                assign[(r_idx, d, p, rm_idx)] = model.NewBoolVar(f"x_{r_idx}_{d}_{p}_{rm_idx}")

    # 1. Exact periods per week per requirement
    for r_idx, item in enumerate(req.requirements):
        vars_for_req = [
            assign[(r_idx, d, p, rm_idx)]
            for d, p in all_slots
            for rm_idx in range(len(req.rooms))
            if (r_idx, d, p, rm_idx) in assign
        ]
        if len(vars_for_req) < item.periods_per_week:
            return {
                "feasible": False,
                "status": "INFEASIBLE_PRECHECK",
                "conflicts": [
                    f"Subject {item.subject_id} in section {item.section_id} needs {item.periods_per_week} slots, only {len(vars_for_req)} eligible."
                ],
                "slots": [],
            }
        model.Add(sum(vars_for_req) == item.periods_per_week)

    # 2. No section clash in any (d, p)
    section_ids = {item.section_id for item in req.requirements}
    for sec in section_ids:
        for d, p in all_slots:
            sec_vars = [
                assign[(r_idx, d, p, rm_idx)]
                for r_idx, item in enumerate(req.requirements)
                if item.section_id == sec
                for rm_idx in range(len(req.rooms))
                if (r_idx, d, p, rm_idx) in assign
            ]
            if sec_vars:
                model.Add(sum(sec_vars) <= 1)

    # 3. No faculty clash in any (d, p)
    faculty_ids = {item.faculty_id for item in req.requirements}
    for fac in faculty_ids:
        for d, p in all_slots:
            fac_vars = [
                assign[(r_idx, d, p, rm_idx)]
                for r_idx, item in enumerate(req.requirements)
                if item.faculty_id == fac
                for rm_idx in range(len(req.rooms))
                if (r_idx, d, p, rm_idx) in assign
            ]
            if fac_vars:
                model.Add(sum(fac_vars) <= 1)

    # 4. No room double-booking in any (d, p)
    for rm_idx in range(len(req.rooms)):
        for d, p in all_slots:
            rm_vars = [
                assign[(r_idx, d, p, rm_idx)]
                for r_idx in range(len(req.requirements))
                if (r_idx, d, p, rm_idx) in assign
            ]
            if rm_vars:
                model.Add(sum(rm_vars) <= 1)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(req.max_solve_seconds)
    status = solver.Solve(model)

    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "feasible": False,
            "status": solver.StatusName(status),
            "conflicts": [
                "No clash-free timetable satisfies all section, faculty, and room constraints simultaneously."
            ],
            "slots": [],
        }

    output_slots = []
    for (r_idx, d, p, rm_idx), var in assign.items():
        if solver.BooleanValue(var):
            item = req.requirements[r_idx]
            output_slots.append(
                {
                    "sectionId": item.section_id,
                    "subjectId": item.subject_id,
                    "facultyId": item.faculty_id,
                    "roomId": req.rooms[rm_idx].room_id,
                    "dayOfWeek": d + 1,
                    "periodNo": p + 1,
                }
            )
    output_slots.sort(key=lambda s: (s["dayOfWeek"], s["periodNo"], s["sectionId"]))

    return {
        "feasible": True,
        "status": solver.StatusName(status),
        "conflicts": [],
        "hardConstraintViolations": 0,
        "slots": output_slots,
    }


def solve_exam_seating(req: ExamSeatingRequest) -> dict:
    total_cap = sum(max(0, r.capacity) for r in req.rooms)
    if total_cap < len(req.student_ids):
        return {
            "feasible": False,
            "conflicts": [f"Total room capacity {total_cap} is less than {len(req.student_ids)} students."],
            "seating": [],
        }

    # Interleave students by subject to prevent adjacent same-subject cheating
    grouped: dict[str, list[str]] = {}
    for sid in req.student_ids:
        subj = req.subject_by_student.get(sid, "GENERAL")
        grouped.setdefault(subj, []).append(sid)

    interleaved: list[tuple[str, str]] = []
    while any(grouped.values()):
        for subj in sorted(list(grouped.keys())):
            if grouped[subj]:
                interleaved.append((grouped[subj].pop(0), subj))

    seating = []
    idx = 0
    for rm in req.rooms:
        for seat_no in range(1, rm.capacity + 1):
            if idx >= len(interleaved):
                break
            sid, subj = interleaved[idx]
            seating.append(
                {
                    "studentId": sid,
                    "subjectCode": subj,
                    "roomId": rm.room_id,
                    "seatNo": f"{rm.room_id[:4].upper()}-{seat_no:03d}",
                }
            )
            idx += 1

    return {"feasible": True, "conflicts": [], "totalSeated": len(seating), "seating": seating}


def solve_exam_schedule_csp(req: ExamScheduleRequest) -> dict:
    model = cp_model.CpModel()
    total_slots = req.days * req.sessions_per_day
    subj_slot = {
        subj: model.NewIntVar(0, total_slots - 1, f"slot_{i}")
        for i, subj in enumerate(req.subjects)
    }

    # No student has two exams in the same slot
    for cand in req.enrollments:
        enrolled = [s for s in cand.subject_codes if s in subj_slot]
        if len(enrolled) > 1:
            model.AddAllDifferent([subj_slot[s] for s in enrolled])

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 10.0
    status = solver.Solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return {
            "feasible": False,
            "conflicts": ["Insufficient exam days/sessions to avoid student exam clashes."],
            "schedule": [],
            "invigilation": [],
        }

    schedule = []
    invigilation = []
    for idx, subj in enumerate(req.subjects):
        slot_val = solver.Value(subj_slot[subj])
        day = (slot_val // req.sessions_per_day) + 1
        session = (slot_val % req.sessions_per_day) + 1
        room_id = req.rooms[idx % len(req.rooms)].room_id if req.rooms else "DEFAULT-HALL"
        faculty_id = req.faculty_ids[idx % len(req.faculty_ids)] if req.faculty_ids else None
        schedule.append({"subjectCode": subj, "day": day, "session": session, "roomId": room_id})
        if faculty_id:
            invigilation.append({"facultyId": faculty_id, "subjectCode": subj, "day": day, "session": session, "roomId": room_id})

    return {
        "feasible": True,
        "hardConstraintViolations": 0,
        "conflicts": [],
        "schedule": schedule,
        "invigilation": invigilation,
    }


class SubstituteCandidateInput(BaseModel):
    employee_id: str
    full_name: str
    current_weekly_periods: int
    qualified_subject_ids: list[str] = []
    busy_at_slot: bool = False


class SubstituteOptimizeRequest(BaseModel):
    subject_id: str
    candidates: list[SubstituteCandidateInput]


class TransportStopInput(BaseModel):
    stop_id: str
    stop_name: str
    latitude: float
    longitude: float
    student_count: int = 1


class RouteOptimizeRequest(BaseModel):
    campus_lat: float
    campus_lng: float
    vehicle_capacity: int = 40
    stops: list[TransportStopInput]


class GeofenceEtaRequest(BaseModel):
    vehicle_lat: float
    vehicle_lng: float
    stop_lat: float
    stop_lng: float
    speed_kmph: float = 25.0
    geofence_radius_meters: float = 350.0


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    import math
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def solve_substitute_optimization(req: SubstituteOptimizeRequest) -> dict:
    eligible = [c for c in req.candidates if not c.busy_at_slot]
    if not eligible:
        return {"feasible": False, "recommended": None, "ranked": [], "reason": "No free faculty at requested slot."}

    model = cp_model.CpModel()
    pick = [model.NewBoolVar(f"pick_{i}") for i in range(len(eligible))]
    model.Add(sum(pick) == 1)
    # Minimize weekly workload variance while strongly rewarding subject match
    cost_terms = []
    for i, c in enumerate(eligible):
        match_penalty = 0 if (not c.qualified_subject_ids or req.subject_id in c.qualified_subject_ids) else 25
        cost = c.current_weekly_periods * 10 + match_penalty
        cost_terms.append(pick[i] * cost)
    model.Minimize(sum(cost_terms))

    solver = cp_model.CpSolver()
    status = solver.Solve(model)
    best_idx = 0
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for i in range(len(eligible)):
            if solver.Value(pick[i]) == 1:
                best_idx = i
                break

    ranked = sorted(
        [
            {
                "employee_id": c.employee_id,
                "full_name": c.full_name,
                "current_weekly_periods": c.current_weekly_periods,
                "subject_match": (not c.qualified_subject_ids or req.subject_id in c.qualified_subject_ids),
            }
            for c in eligible
        ],
        key=lambda x: (0 if x["subject_match"] else 1, x["current_weekly_periods"]),
    )
    return {"feasible": True, "recommended": eligible[best_idx].model_dump(), "ranked": ranked}


def solve_transport_route_vrp(req: RouteOptimizeRequest) -> dict:
    if not req.stops:
        return {"feasible": True, "ordered_stops": [], "total_distance_km": 0.0, "total_students": 0}
    total_students = sum(s.student_count for s in req.stops)
    if total_students > req.vehicle_capacity:
        return {
            "feasible": False,
            "reason": f"Total stop load ({total_students}) exceeds vehicle capacity ({req.vehicle_capacity}).",
            "ordered_stops": [],
        }

    # Nearest-neighbor + greedy school arrival ordering with Haversine matrix
    remaining = list(req.stops)
    ordered = []
    cur_lat, cur_lng = req.campus_lat, req.campus_lng
    total_km = 0.0
    while remaining:
        remaining.sort(key=lambda st: _haversine_km(cur_lat, cur_lng, st.latitude, st.longitude))
        nxt = remaining.pop(0)
        leg_km = _haversine_km(cur_lat, cur_lng, nxt.latitude, nxt.longitude)
        total_km += leg_km
        ordered.append(
            {
                "sequence": len(ordered) + 1,
                "stop_id": nxt.stop_id,
                "stop_name": nxt.stop_name,
                "student_count": nxt.student_count,
                "distance_from_prev_km": round(leg_km, 2),
            }
        )
        cur_lat, cur_lng = nxt.latitude, nxt.longitude
    total_km += _haversine_km(cur_lat, cur_lng, req.campus_lat, req.campus_lng)
    return {
        "feasible": True,
        "ordered_stops": ordered,
        "total_distance_km": round(total_km, 2),
        "total_students": total_students,
        "capacity_utilization_pct": round((total_students / max(1, req.vehicle_capacity)) * 100.0, 1),
    }


def predict_geofence_eta(req: GeofenceEtaRequest) -> dict:
    dist_km = _haversine_km(req.vehicle_lat, req.vehicle_lng, req.stop_lat, req.stop_lng)
    dist_meters = dist_km * 1000.0
    effective_speed = max(5.0, req.speed_kmph)
    eta_minutes = max(1, int(round((dist_km / effective_speed) * 60.0)))
    inside_geofence = dist_meters <= req.geofence_radius_meters
    return {
        "distance_km": round(dist_km, 3),
        "distance_meters": int(round(dist_meters)),
        "eta_minutes": 0 if inside_geofence else eta_minutes,
        "geofence_event": "ARRIVED_AT_STOP" if inside_geofence else ("APPROACHING_STOP" if eta_minutes <= 5 else "EN_ROUTE"),
    }
