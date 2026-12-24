
from datetime import datetime
import uuid
from flask import (
    Flask, request, render_template, redirect,
    url_for, flash, session, jsonify, send_from_directory
)
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import text
import os
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
from dotenv import load_dotenv
from functools import wraps
from urllib.parse import quote_plus


# Load environment variables
load_dotenv()


app = Flask(__name__)

app.config["SECRET_KEY"] = os.getenv("SECRET_KEY") or os.urandom(32)
app.config["SQLALCHEMY_DATABASE_URI"] = os.getenv("DATABASE_URL", "sqlite:///app.db")
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024  # 16 MB max upload
UPLOAD_ROOT = os.path.join(app.root_path, "static", "uploads")
ALLOWED_UPLOAD_EXTENSIONS = {
    "pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx",
    "txt", "png", "jpg", "jpeg", "webp", "zip"
}

db = SQLAlchemy(app)


@app.after_request
def add_security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


class Admin(db.Model):
    __tablename__ = "admin"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)


class Faculty(db.Model):
    __tablename__ = "faculty"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    phoneno = db.Column("PhoneNo", db.String(20), nullable=True)
    department = db.Column(db.String(100), nullable=True)
    designation = db.Column(db.String(100), nullable=True)
    password_hash = db.Column(db.String(255), nullable=False)


class Student(db.Model):
    __tablename__ = "student"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    password_hash = db.Column(db.String(255), nullable=False)
    department = db.Column(db.String(100), nullable=True)
    academic_year = db.Column(db.String(30), nullable=True)
    year = db.Column(db.Integer, nullable=True)
    semester = db.Column(db.Integer, nullable=True)
    section = db.Column(db.String(30), nullable=True)
    phoneno = db.Column(db.String(20), nullable=True)


class Department(db.Model):
    __tablename__ = "department"

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(30), unique=True, nullable=False)
    name = db.Column(db.String(120), unique=True, nullable=False)
    hod_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True)
    building = db.Column(db.String(100), nullable=True)
    description = db.Column(db.Text, nullable=True)


class Classroom(db.Model):
    __tablename__ = "classroom"

    id = db.Column(db.Integer, primary_key=True)
    room_number = db.Column(db.String(50), unique=True, nullable=False)
    building = db.Column(db.String(100), nullable=True)
    floor = db.Column(db.String(30), nullable=True)
    room_type = db.Column(db.String(50), nullable=False, default="Lecture Hall")
    capacity = db.Column(db.Integer, nullable=False, default=60)
    department_id = db.Column(db.Integer, db.ForeignKey("department.id", ondelete="SET NULL"), nullable=True)
    status = db.Column(db.String(30), nullable=False, default="Available")


class CollegeClass(db.Model):
    __tablename__ = "college_class"

    id = db.Column(db.Integer, primary_key=True)
    class_code = db.Column(db.String(30), unique=True, nullable=False)
    class_name = db.Column(db.String(120), nullable=False)
    department = db.Column(db.String(100), nullable=True)
    semester = db.Column(db.Integer, nullable=True)
    room_no = db.Column(db.String(50), nullable=True)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True)


class ClassStudent(db.Model):
    __tablename__ = "class_student"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    __table_args__ = (db.UniqueConstraint("class_id", "student_id", name="uq_class_student"),)


class ClassRoutine(db.Model):
    __tablename__ = "class_routine"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    day_of_week = db.Column(db.String(20), nullable=False)
    start_time = db.Column(db.String(10), nullable=False)
    end_time = db.Column(db.String(10), nullable=False)
    subject = db.Column(db.String(120), nullable=False)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True)
    room_no = db.Column(db.String(50), nullable=True)


class ExamScheduleBatch(db.Model):
    __tablename__ = "exam_schedule_batch"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(180), nullable=False)
    exam_type = db.Column(db.String(60), nullable=False, default="End-Semester")
    academic_year = db.Column(db.String(30), nullable=False)
    term = db.Column(db.String(20), nullable=False, default="Odd")
    branch = db.Column(db.String(100), nullable=False)
    year = db.Column(db.Integer, nullable=False, default=3)
    semester = db.Column(db.Integer, nullable=False, default=5)
    sections_json = db.Column(db.Text, nullable=False, default="[]")
    start_date = db.Column(db.String(20), nullable=False)
    gap_days = db.Column(db.Integer, nullable=False, default=1)
    skip_sundays = db.Column(db.Boolean, nullable=False, default=True)
    default_start_time = db.Column(db.String(10), nullable=False, default="10:00")
    default_end_time = db.Column(db.String(10), nullable=False, default="13:00")
    subjects_json = db.Column(db.Text, nullable=False, default="[]")
    status = db.Column(db.String(20), nullable=False, default="Generated")  # Generated, Published
    published_at = db.Column(db.String(30), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))
    updated_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class ExamRoutine(db.Model):
    __tablename__ = "exam_routine"

    id = db.Column(db.Integer, primary_key=True)
    batch_id = db.Column(db.Integer, db.ForeignKey("exam_schedule_batch.id", ondelete="CASCADE"), nullable=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=True)
    exam_name = db.Column(db.String(120), nullable=False)
    subject_code = db.Column(db.String(50), nullable=True)
    subject = db.Column(db.String(120), nullable=False)
    exam_date = db.Column(db.String(20), nullable=False)
    start_time = db.Column(db.String(10), nullable=False)
    end_time = db.Column(db.String(10), nullable=False)
    room_no = db.Column(db.String(50), nullable=True)
    academic_year = db.Column(db.String(30), nullable=True)
    department = db.Column(db.String(100), nullable=True)
    year = db.Column(db.Integer, nullable=True)
    semester = db.Column(db.Integer, nullable=True)
    section = db.Column(db.String(30), nullable=True)
    faculty_ids_json = db.Column(db.Text, nullable=False, default="[]")
    notes = db.Column(db.Text, nullable=True)
    status = db.Column(db.String(20), nullable=False, default="Published")
    updated_at = db.Column(db.String(30), nullable=True, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class Attendance(db.Model):
    __tablename__ = "attendance"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    date = db.Column(db.String(20), nullable=False)
    status = db.Column(db.String(20), nullable=False)  # Present, Absent
    marked_by = db.Column(db.String(100), nullable=True)
    __table_args__ = (db.UniqueConstraint("class_id", "student_id", "date", name="uq_attendance_entry"),)


class Notice(db.Model):
    __tablename__ = "notice"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(200), nullable=False)
    content = db.Column(db.Text, nullable=False)
    target_audience = db.Column(db.String(50), nullable=False, default="All")
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=True)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="CASCADE"), nullable=True)
    posted_by = db.Column(db.String(100), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class Assignment(db.Model):
    __tablename__ = "assignment"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=True)
    due_date = db.Column(db.String(20), nullable=True)
    file_path = db.Column(db.String(255), nullable=True)
    file_name = db.Column(db.String(255), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class StudyNote(db.Model):
    __tablename__ = "study_note"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False)
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=True)
    file_path = db.Column(db.String(255), nullable=False)
    file_name = db.Column(db.String(255), nullable=False)
    uploaded_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class ClassExam(db.Model):
    __tablename__ = "class_exam"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False)
    exam_name = db.Column(db.String(120), nullable=False)
    max_marks = db.Column(db.Float, nullable=False, default=100.0)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))
    __table_args__ = (db.UniqueConstraint("class_id", "exam_name", name="uq_class_exam_name"),)


class ExamMark(db.Model):
    __tablename__ = "exam_mark"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False)
    exam_name = db.Column(db.String(120), nullable=False)
    subject = db.Column(db.String(120), nullable=False)
    marks_obtained = db.Column(db.Float, nullable=False)
    max_marks = db.Column(db.Float, nullable=False, default=100.0)
    remarks = db.Column(db.String(255), nullable=True)
    copy_file_path = db.Column(db.String(255), nullable=True)
    copy_file_name = db.Column(db.String(255), nullable=True)
    updated_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class AssignmentSubmission(db.Model):
    __tablename__ = "assignment_submission"

    id = db.Column(db.Integer, primary_key=True)
    assignment_id = db.Column(db.Integer, db.ForeignKey("assignment.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    note = db.Column(db.Text, nullable=True)
    file_path = db.Column(db.String(255), nullable=True)
    file_name = db.Column(db.String(255), nullable=True)
    submitted_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))
    __table_args__ = (db.UniqueConstraint("assignment_id", "student_id", name="uq_assignment_student"),)


class TimetableConfig(db.Model):
    __tablename__ = "timetable_config"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(160), nullable=False)
    academic_year = db.Column(db.String(30), nullable=False, default="2026-2027")
    term = db.Column(db.String(20), nullable=False, default="Odd")
    branch = db.Column(db.String(80), nullable=False, default="CSE")
    year = db.Column(db.Integer, nullable=False, default=3)
    semester = db.Column(db.Integer, nullable=False, default=5)
    working_days_json = db.Column(db.Text, nullable=False)
    periods_json = db.Column(db.Text, nullable=False)
    sections_json = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(20), nullable=False, default="Draft")  # Draft, Published
    published_at = db.Column(db.String(30), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))
    updated_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class TimetableSubjectAssignment(db.Model):
    __tablename__ = "timetable_subject_assignment"

    id = db.Column(db.Integer, primary_key=True)
    config_id = db.Column(db.Integer, db.ForeignKey("timetable_config.id", ondelete="CASCADE"), nullable=False)
    section_code = db.Column(db.String(40), nullable=False)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="SET NULL"), nullable=True)
    subject_code = db.Column(db.String(40), nullable=False)
    subject_name = db.Column(db.String(140), nullable=False)
    session_type = db.Column(db.String(30), nullable=False, default="Theory")  # Theory, Practical, Activity
    weekly_hours = db.Column(db.Integer, nullable=False, default=3)
    consecutive_periods = db.Column(db.Integer, nullable=False, default=1)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True)
    secondary_faculty_ids_json = db.Column(db.Text, nullable=False, default="[]")
    preferred_room_no = db.Column(db.String(50), nullable=True)
    requires_lab = db.Column(db.Boolean, nullable=False, default=False)
    min_capacity = db.Column(db.Integer, nullable=False, default=30)


class FacultyAvailability(db.Model):
    __tablename__ = "faculty_availability"

    id = db.Column(db.Integer, primary_key=True)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="CASCADE"), unique=True, nullable=False)
    max_hours_per_day = db.Column(db.Integer, nullable=False, default=5)
    max_hours_per_week = db.Column(db.Integer, nullable=False, default=20)
    unavailable_slots_json = db.Column(db.Text, nullable=False, default="[]")
    updated_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class TimetableEntry(db.Model):
    __tablename__ = "timetable_entry"

    id = db.Column(db.Integer, primary_key=True)
    config_id = db.Column(db.Integer, db.ForeignKey("timetable_config.id", ondelete="CASCADE"), nullable=False)
    section_code = db.Column(db.String(40), nullable=False)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="SET NULL"), nullable=True)
    day_of_week = db.Column(db.String(20), nullable=False)
    period_number = db.Column(db.Integer, nullable=False)
    span = db.Column(db.Integer, nullable=False, default=1)
    start_time = db.Column(db.String(10), nullable=False)
    end_time = db.Column(db.String(10), nullable=False)
    subject_code = db.Column(db.String(40), nullable=False, default="")
    subject_name = db.Column(db.String(140), nullable=False)
    session_type = db.Column(db.String(30), nullable=False, default="Theory")
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True)
    secondary_faculty_ids_json = db.Column(db.Text, nullable=False, default="[]")
    room_no = db.Column(db.String(50), nullable=True)
    is_published = db.Column(db.Boolean, nullable=False, default=False)


class FacultyAbsence(db.Model):
    __tablename__ = "faculty_absence"

    id = db.Column(db.Integer, primary_key=True)
    faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="CASCADE"), nullable=False)
    absence_date = db.Column(db.String(20), nullable=False)  # YYYY-MM-DD
    periods_json = db.Column(db.Text, nullable=False, default="[]")  # [] = full day
    reason = db.Column(db.Text, nullable=True)
    reported_by = db.Column(db.String(30), nullable=False, default="Faculty")  # Faculty, Admin
    status = db.Column(db.String(30), nullable=False, default="Pending")  # Pending, Acknowledged, Resolved
    admin_note = db.Column(db.String(255), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class TimetableOverride(db.Model):
    __tablename__ = "timetable_override"

    id = db.Column(db.Integer, primary_key=True)
    entry_id = db.Column(db.Integer, db.ForeignKey("timetable_entry.id", ondelete="CASCADE"), nullable=False)
    override_date = db.Column(db.String(20), nullable=False)  # YYYY-MM-DD
    action = db.Column(db.String(30), nullable=False)  # Substitute, Cancelled, Rescheduled
    original_faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True)
    substitute_faculty_id = db.Column(db.Integer, db.ForeignKey("faculty.id", ondelete="SET NULL"), nullable=True)
    new_room_no = db.Column(db.String(50), nullable=True)
    reason = db.Column(db.String(255), nullable=True)
    is_published = db.Column(db.Boolean, nullable=False, default=True)
    created_by = db.Column(db.String(100), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))
    __table_args__ = (db.UniqueConstraint("entry_id", "override_date", name="uq_timetable_override_date"),)


class TimetableNotification(db.Model):
    __tablename__ = "timetable_notification"

    id = db.Column(db.Integer, primary_key=True)
    recipient_role = db.Column(db.String(20), nullable=False)  # student, faculty, admin
    recipient_id = db.Column(db.Integer, nullable=True)
    class_id = db.Column(db.Integer, nullable=True)
    section_code = db.Column(db.String(40), nullable=True)
    affected_date = db.Column(db.String(20), nullable=True)
    change_type = db.Column(db.String(40), nullable=False, default="update")
    title = db.Column(db.String(200), nullable=False)
    message = db.Column(db.Text, nullable=False)
    is_read = db.Column(db.Boolean, nullable=False, default=False)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


class UserNotification(db.Model):
    """
    Unified dynamic notification table for all Campus OS publications & uploads:
    Admin/Faculty notices, assignments, study notes, exam routines, exam marks,
    assignment submissions, timetables, and faculty absences.
    """
    __tablename__ = "user_notification"

    id = db.Column(db.Integer, primary_key=True)
    recipient_role = db.Column(db.String(20), nullable=False, index=True)  # student, faculty, admin
    recipient_id = db.Column(db.Integer, nullable=True, index=True)  # None = all admins
    category = db.Column(db.String(30), nullable=False, default="notice")
    title = db.Column(db.String(200), nullable=False)
    message = db.Column(db.Text, nullable=False)
    link_url = db.Column(db.String(255), nullable=True)
    class_id = db.Column(db.Integer, nullable=True)
    is_read = db.Column(db.Boolean, nullable=False, default=False, index=True)
    read_at = db.Column(db.String(30), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now().strftime("%Y-%m-%d %H:%M"))


def _enrolled_student_ids(class_id):
    return [r.student_id for r in ClassStudent.query.filter_by(class_id=class_id).all()]


def _emit_notifications(recipients, category, title, message, link_url=None, class_id=None):
    """
    Create dynamic UserNotification records for each (role, user_id) recipient.
    Deduplicates identical notifications created within the same minute.
    """
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    seen_targets = set()
    for role, uid in recipients or []:
        target = (role, uid)
        if target in seen_targets:
            continue
        seen_targets.add(target)
        dup = UserNotification.query.filter_by(
            recipient_role=role,
            recipient_id=uid,
            category=category,
            title=title,
            message=message,
            created_at=now_str,
        ).first()
        if dup:
            continue
        db.session.add(UserNotification(
            recipient_role=role,
            recipient_id=uid,
            category=category,
            title=title,
            message=message,
            link_url=link_url,
            class_id=class_id,
            is_read=False,
            created_at=now_str,
        ))




# ==============================
# ERROR HANDLERS
# ==============================

@app.errorhandler(404)
def page_not_found(error):
    return render_template("404.html"), 404


@app.errorhandler(500)
def internal_server_error(error):
    return render_template("500.html"), 500


# ==============================
# LOGIN REQUIRED DECORATOR
# ==============================

def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):

        if "user_id" not in session or "role" not in session:
            flash("Please login first!", "danger")
            return redirect(url_for("login"))

        return f(*args, **kwargs)

    return decorated_function


# ==============================
# ROLE REQUIRED DECORATOR
# ==============================

def role_required(required_role):
    def decorator(f):

        @wraps(f)
        @login_required
        def decorated_function(*args, **kwargs):

            if session.get("role") != required_role:
                flash("You are not authorized to access this page!", "danger")

                user_role = session.get("role")
                return redirect(url_for(user_role + "_dashboard"))

            return f(*args, **kwargs)

        return decorated_function

    return decorator


# ==============================
# LOGIN ROUTE
# ==============================



@app.route("/login", methods=["GET", "POST"])
def login():

    dashboards = {
        "admin": "admin_dashboard",
        "faculty": "faculty_dashboard",
        "student": "student_dashboard"
    }

    role_models = {
        "admin": Admin,
        "faculty": Faculty,
        "student": Student,
    }

    selected_role = (request.form.get("role") or request.args.get("role") or "student").strip().lower()
    if selected_role not in role_models:
        selected_role = "student"

    if request.method == "POST":

        user_id = (request.form.get("id") or request.form.get("userId") or "").strip()
        password = request.form.get("password", "")
        raw_role = (request.form.get("role") or "").strip().lower()

        # Validate input
        if not user_id or not password:
            flash("Please enter both your ID and password!", "danger")
            return render_template("login.html", selected_role=selected_role)

        parsed_id = _parse_int(user_id)

        def _find_user(model):
            if parsed_id is not None:
                found = model.query.filter_by(id=parsed_id).first()
                if found is not None:
                    return found
            return model.query.filter(db.func.lower(model.email) == user_id.lower()).first()

        user = None
        role = None

        if raw_role in role_models:
            user = _find_user(role_models[raw_role])
            role = raw_role
        else:
            # Backwards-compatible fallback when role is not supplied
            for candidate_role, model in role_models.items():
                found = _find_user(model)
                if found is not None:
                    user = found
                    role = candidate_role
                    break

        # Verify password (plain-text for now; switch back to check_password_hash later)
        if user is not None and user.password_hash == password:

            session.clear()

            session["user_id"] = user.id
            session["username"] = user.name
            session["role"] = role

            print(f"{role.capitalize()} login successful")

            flash("Login successful!", "success")

            return redirect(url_for(dashboards[role]))

        flash(f"Invalid {selected_role.capitalize()} ID or password!", "danger")

    return render_template("login.html", selected_role=selected_role)




# ==============================
# ADMIN DASHBOARD & API ROUTES
# ==============================

ADMIN_MODULES = {
    "students": {
        "title": "Students",
        "subtitle": "Add, search, update, and manage student profiles across departments.",
        "icon": "bi-people",
    },
    "faculty": {
        "title": "Faculty",
        "subtitle": "Manage faculty accounts, academic departments, and designations.",
        "icon": "bi-person-video3",
    },
    "departments": {
        "title": "Departments",
        "subtitle": "Organize academic departments, buildings, and Heads of Department.",
        "icon": "bi-diagram-3",
    },
    "classrooms": {
        "title": "Classrooms",
        "subtitle": "Manage lecture halls, laboratories, capacities, and availability.",
        "icon": "bi-door-open",
    },
    "classes": {
        "title": "Classes & Enrollments",
        "subtitle": "Create courses, assign faculty instructors, and open dedicated class workspaces.",
        "icon": "bi-journal-bookmark",
    },
    "timetable": {
        "title": "Timetable",
        "subtitle": "Schedule weekly class sessions with automatic room-conflict validation.",
        "icon": "bi-calendar-week",
    },
    "attendance": {
        "title": "Attendance",
        "subtitle": "Track institution-wide attendance analytics and student records.",
        "icon": "bi-clipboard-data",
    },
    "examinations": {
        "title": "Examinations",
        "subtitle": "Schedule examination timetables and review student exam marks.",
        "icon": "bi-calendar2-check",
    },
    "notices": {
        "title": "Notices",
        "subtitle": "Publish and manage official notices for faculty and students.",
        "icon": "bi-megaphone",
    },
}


@app.route("/admin-dashboard")
@role_required("admin")
def admin_dashboard():
    return render_template(
        "admin.html",
        username=session.get("username", "Admin"),
        all_modules=ADMIN_MODULES,
    )


@app.route("/admin/<module>")
@role_required("admin")
def admin_module_workspace(module):
    if module not in ADMIN_MODULES:
        return render_template("404.html"), 404
    return render_template(
        "admin_module.html",
        username=session.get("username", "Admin"),
        active_module=module,
        module_meta=ADMIN_MODULES[module],
        all_modules=ADMIN_MODULES,
    )


@app.route("/admin/classes/<int:class_id>")
@role_required("admin")
def admin_class_workspace(class_id):
    cls = CollegeClass.query.get(class_id)
    if not cls:
        flash("Class not found.", "danger")
        return redirect(url_for("admin_module_workspace", module="classes"))

    all_classes = CollegeClass.query.order_by(CollegeClass.class_code.asc()).all()
    faculty = Faculty.query.get(cls.faculty_id) if cls.faculty_id else None
    enrolled_count = ClassStudent.query.filter_by(class_id=cls.id).count()
    return render_template(
        "admin_class.html",
        username=session.get("username", "Admin"),
        current_class=cls,
        faculty_name=faculty.name if faculty else "Unassigned",
        enrolled_count=enrolled_count,
        all_classes=all_classes,
        all_modules=ADMIN_MODULES,
    )


def _parse_int(value):
    if value is None or str(value).strip() == "":
        return None
    try:
        return int(str(value).strip())
    except ValueError:
        return None


@app.route("/api/admin/overview", methods=["GET"])
@role_required("admin")
def admin_overview():
    total_attendance = Attendance.query.count()
    present_count = Attendance.query.filter_by(status="Present").count()
    attendance_rate = round((present_count / total_attendance) * 100, 1) if total_attendance else 0.0

    admin_notices_q = Notice.query.filter(
        Notice.faculty_id.is_(None),
        Notice.class_id.is_(None),
    )
    recent_notices = admin_notices_q.order_by(Notice.id.desc()).limit(5).all()
    return jsonify({
        "counts": {
            "faculty": Faculty.query.count(),
            "students": Student.query.count(),
            "departments": Department.query.count(),
            "classrooms": Classroom.query.count(),
            "classes": CollegeClass.query.count(),
            "class_routines": ClassRoutine.query.count(),
            "exam_routines": ExamRoutine.query.count(),
            "exam_marks": ExamMark.query.count(),
            "notices": admin_notices_q.count(),
            "attendance_records": total_attendance,
            "attendance_rate": attendance_rate,
        },
        "recent_notices": [
            {
                "id": n.id,
                "title": n.title,
                "target_audience": n.target_audience,
                "created_at": n.created_at,
            }
            for n in recent_notices
        ],
    })


# --- FACULTY CRUD ---

@app.route("/api/admin/faculty", methods=["GET", "POST"])
@role_required("admin")
def admin_faculty_list():
    if request.method == "GET":
        rows = Faculty.query.order_by(Faculty.id.asc()).all()
        return jsonify([
            {
                "id": f.id,
                "name": f.name,
                "email": f.email,
                "phoneno": "" if f.phoneno is None else str(f.phoneno),
                "department": f.department or "",
                "designation": f.designation or "",
            }
            for f in rows
        ])

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip()
    password = (data.get("password") or "").strip()
    phoneno = (data.get("phoneno") or "").strip() or None
    department = (data.get("department") or "").strip() or None
    designation = (data.get("designation") or "").strip() or None
    custom_id = _parse_int(data.get("id"))

    if not name or not email or not password:
        return jsonify({"error": "Name, email, and password are required."}), 400
    if data.get("id") and custom_id is None:
        return jsonify({"error": "Faculty ID must be a valid number."}), 400
    if custom_id is not None and Faculty.query.get(custom_id):
        return jsonify({"error": f"Faculty ID {custom_id} already exists."}), 409
    if Faculty.query.filter_by(email=email).first():
        return jsonify({"error": "A faculty member with this email already exists."}), 409

    faculty = Faculty(
        id=custom_id,
        name=name,
        email=email,
        phoneno=phoneno,
        department=department,
        designation=designation,
        password_hash=password,
    )
    db.session.add(faculty)
    db.session.commit()
    return jsonify({"message": "Faculty profile created successfully.", "id": faculty.id}), 201


@app.route("/api/admin/faculty/<int:faculty_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_faculty_item(faculty_id):
    faculty = Faculty.query.get(faculty_id)
    if not faculty:
        return jsonify({"error": "Faculty profile not found."}), 404

    if request.method == "DELETE":
        Department.query.filter_by(hod_id=faculty_id).update({"hod_id": None})
        CollegeClass.query.filter_by(faculty_id=faculty_id).update({"faculty_id": None})
        ClassRoutine.query.filter_by(faculty_id=faculty_id).update({"faculty_id": None})
        db.session.delete(faculty)
        db.session.commit()
        return jsonify({"message": "Faculty profile deleted successfully."})

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip()
    if not name or not email:
        return jsonify({"error": "Name and email are required."}), 400

    existing = Faculty.query.filter(Faculty.email == email, Faculty.id != faculty_id).first()
    if existing:
        return jsonify({"error": "Another faculty member already uses this email."}), 409

    faculty.name = name
    faculty.email = email
    faculty.phoneno = (data.get("phoneno") or "").strip() or None
    faculty.department = (data.get("department") or "").strip() or None
    faculty.designation = (data.get("designation") or "").strip() or None
    new_password = (data.get("password") or "").strip()
    if new_password:
        faculty.password_hash = new_password

    db.session.commit()
    return jsonify({"message": "Faculty profile updated successfully."})


# --- AVAILABLE SECTIONS LOOKUP (FOR STUDENT PROFILE ASSIGNMENT) ---

@app.route("/api/admin/available-sections", methods=["GET"])
@role_required("admin")
def admin_available_sections():
    import json as _json

    academic_year = (request.args.get("academic_year") or "").strip()
    department = (request.args.get("department") or "").strip()
    year = _parse_int(request.args.get("year"))
    semester = _parse_int(request.args.get("semester"))

    configs = TimetableConfig.query.order_by(TimetableConfig.id.desc()).all()
    all_academic_years = []
    seen_ay = set()
    for default_ay in ["2026-2027", "2025-2026", "2027-2028"]:
        if default_ay not in seen_ay:
            seen_ay.add(default_ay)
            all_academic_years.append(default_ay)
    for c in configs:
        ay = (c.academic_year or "").strip()
        if ay and ay not in seen_ay:
            seen_ay.add(ay)
            all_academic_years.insert(0, ay)

    matched_sections = []
    seen_sec = set()

    def _add_sec(code):
        cleaned = (code or "").strip().upper()
        if cleaned and cleaned not in seen_sec:
            seen_sec.add(cleaned)
            matched_sections.append(cleaned)

    for c in configs:
        if academic_year and (c.academic_year or "").strip().lower() != academic_year.lower():
            continue
        if department and (c.branch or "").strip().lower() != department.lower():
            continue
        if year is not None and c.year != year:
            continue
        if semester is not None and c.semester != semester:
            continue
        try:
            secs = _json.loads(c.sections_json or "[]")
        except (TypeError, ValueError):
            secs = []
        for s in secs:
            _add_sec(s.get("code"))

    # Also include sections already assigned to students matching the same cohort
    stu_q = Student.query.filter(Student.section.isnot(None))
    if academic_year:
        stu_q = stu_q.filter(db.func.lower(Student.academic_year) == academic_year.lower())
    if department:
        stu_q = stu_q.filter(db.func.lower(Student.department) == department.lower())
    if year is not None:
        stu_q = stu_q.filter(Student.year == year)
    if semester is not None:
        stu_q = stu_q.filter(Student.semester == semester)
    for st in stu_q.all():
        _add_sec(st.section)

    # Sensible defaults if no timetable config has been created for this cohort yet
    if not matched_sections:
        matched_sections = ["SEC-A", "SEC-B", "SEC-C"]

    return jsonify({
        "sections": matched_sections,
        "academic_years": all_academic_years,
    })


# --- STUDENT CRUD ---

@app.route("/api/admin/students", methods=["GET", "POST"])
@role_required("admin")
def admin_students_list():
    if request.method == "GET":
        rows = Student.query.order_by(Student.id.asc()).all()
        return jsonify([
            {
                "id": s.id,
                "name": s.name,
                "email": s.email,
                "department": s.department or "",
                "academic_year": s.academic_year or "",
                "year": s.year,
                "semester": s.semester,
                "section": s.section or "",
                "phoneno": "" if s.phoneno is None else str(s.phoneno),
            }
            for s in rows
        ])

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip()
    password = (data.get("password") or "").strip()
    department = (data.get("department") or "").strip()
    academic_year = (data.get("academic_year") or "").strip()
    year = _parse_int(data.get("year"))
    semester = _parse_int(data.get("semester"))
    section = (data.get("section") or "").strip().upper()
    phoneno = (data.get("phoneno") or "").strip()
    raw_id = data.get("id")
    custom_id = _parse_int(raw_id)

    if raw_id is None or str(raw_id).strip() == "":
        return jsonify({"error": "Student ID is required."}), 400
    if custom_id is None or custom_id <= 0:
        return jsonify({"error": "Student ID must be a valid positive number."}), 400
    if not name or not email or not password:
        return jsonify({"error": "Name, email, and password are required."}), 400
    if not phoneno:
        return jsonify({"error": "Phone number is required."}), 400
    if not department:
        return jsonify({"error": "Department is required."}), 400
    if not academic_year:
        return jsonify({"error": "Academic year is required."}), 400
    if year is None:
        return jsonify({"error": "Year is required."}), 400
    if semester is None:
        return jsonify({"error": "Semester is required."}), 400
    if not section:
        return jsonify({"error": "Section is required."}), 400
    if Student.query.get(custom_id):
        return jsonify({"error": f"Student ID {custom_id} already exists."}), 409
    if Student.query.filter_by(email=email).first():
        return jsonify({"error": "A student with this email already exists."}), 409

    student = Student(
        id=custom_id,
        name=name,
        email=email,
        password_hash=password,
        department=department,
        academic_year=academic_year,
        year=year,
        semester=semester,
        section=section,
        phoneno=phoneno,
    )
    db.session.add(student)
    db.session.commit()
    return jsonify({"message": "Student profile created successfully.", "id": student.id}), 201


@app.route("/api/admin/students/<int:student_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_student_item(student_id):
    student = Student.query.get(student_id)
    if not student:
        return jsonify({"error": "Student profile not found."}), 404

    if request.method == "DELETE":
        ClassStudent.query.filter_by(student_id=student_id).delete()
        Attendance.query.filter_by(student_id=student_id).delete()
        db.session.delete(student)
        db.session.commit()
        return jsonify({"message": "Student profile deleted successfully."})

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip()
    department = (data.get("department") or "").strip()
    academic_year = (data.get("academic_year") or "").strip()
    year = _parse_int(data.get("year"))
    semester = _parse_int(data.get("semester"))
    section = (data.get("section") or "").strip().upper()
    phoneno = (data.get("phoneno") or "").strip()

    if not name or not email:
        return jsonify({"error": "Name and email are required."}), 400
    if not phoneno:
        return jsonify({"error": "Phone number is required."}), 400
    if not department:
        return jsonify({"error": "Department is required."}), 400
    if not academic_year:
        return jsonify({"error": "Academic year is required."}), 400
    if year is None:
        return jsonify({"error": "Year is required."}), 400
    if semester is None:
        return jsonify({"error": "Semester is required."}), 400
    if not section:
        return jsonify({"error": "Section is required."}), 400

    existing = Student.query.filter(Student.email == email, Student.id != student_id).first()
    if existing:
        return jsonify({"error": "Another student already uses this email."}), 409

    student.name = name
    student.email = email
    student.department = department
    student.academic_year = academic_year
    student.year = year
    student.semester = semester
    student.section = section
    student.phoneno = phoneno
    new_password = (data.get("password") or "").strip()
    if new_password:
        student.password_hash = new_password

    db.session.commit()
    return jsonify({"message": "Student profile updated successfully."})


# --- DEPARTMENTS CRUD ---

@app.route("/api/admin/departments", methods=["GET", "POST"])
@role_required("admin")
def admin_departments_list():
    if request.method == "GET":
        depts = Department.query.order_by(Department.code.asc()).all()
        faculty_rows = Faculty.query.all()
        student_rows = Student.query.all()
        class_rows = CollegeClass.query.all()
        classroom_rows = Classroom.query.all()
        faculty_map = {f.id: f.name for f in faculty_rows}

        result = []
        for d in depts:
            keys = {d.code.strip().lower(), d.name.strip().lower()}
            fac_count = sum(1 for f in faculty_rows if (f.department or "").strip().lower() in keys)
            stu_count = sum(1 for s in student_rows if (s.department or "").strip().lower() in keys)
            cls_count = sum(1 for c in class_rows if (c.department or "").strip().lower() in keys)
            room_count = sum(1 for r in classroom_rows if r.department_id == d.id)
            result.append({
                "id": d.id,
                "code": d.code,
                "name": d.name,
                "hod_id": d.hod_id,
                "hod_name": faculty_map.get(d.hod_id, "Unassigned") if d.hod_id else "Unassigned",
                "building": d.building or "",
                "description": d.description or "",
                "faculty_count": fac_count,
                "student_count": stu_count,
                "class_count": cls_count,
                "classroom_count": room_count,
            })
        return jsonify(result)

    data = request.get_json(silent=True) or {}
    code = (data.get("code") or "").strip().upper()
    name = (data.get("name") or "").strip()
    hod_id = _parse_int(data.get("hod_id"))
    building = (data.get("building") or "").strip() or None
    description = (data.get("description") or "").strip() or None

    if not code or not name:
        return jsonify({"error": "Department code and name are required."}), 400
    if Department.query.filter(db.func.upper(Department.code) == code).first():
        return jsonify({"error": f"Department code '{code}' already exists."}), 409
    if Department.query.filter(db.func.lower(Department.name) == name.lower()).first():
        return jsonify({"error": f"Department '{name}' already exists."}), 409
    if hod_id is not None and not Faculty.query.get(hod_id):
        return jsonify({"error": "Selected Head of Department does not exist."}), 400

    dept = Department(
        code=code,
        name=name,
        hod_id=hod_id,
        building=building,
        description=description,
    )
    db.session.add(dept)
    db.session.commit()
    return jsonify({"message": "Department created successfully.", "id": dept.id}), 201


@app.route("/api/admin/departments/<int:dept_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_department_item(dept_id):
    dept = Department.query.get(dept_id)
    if not dept:
        return jsonify({"error": "Department not found."}), 404

    if request.method == "DELETE":
        Classroom.query.filter_by(department_id=dept_id).update({"department_id": None})
        db.session.delete(dept)
        db.session.commit()
        return jsonify({"message": "Department deleted successfully."})

    data = request.get_json(silent=True) or {}
    code = (data.get("code") or "").strip().upper()
    name = (data.get("name") or "").strip()
    hod_id = _parse_int(data.get("hod_id"))

    if not code or not name:
        return jsonify({"error": "Department code and name are required."}), 400
    if Department.query.filter(db.func.upper(Department.code) == code, Department.id != dept_id).first():
        return jsonify({"error": f"Department code '{code}' is already in use."}), 409
    if Department.query.filter(db.func.lower(Department.name) == name.lower(), Department.id != dept_id).first():
        return jsonify({"error": f"Department '{name}' already exists."}), 409
    if hod_id is not None and not Faculty.query.get(hod_id):
        return jsonify({"error": "Selected Head of Department does not exist."}), 400

    dept.code = code
    dept.name = name
    dept.hod_id = hod_id
    dept.building = (data.get("building") or "").strip() or None
    dept.description = (data.get("description") or "").strip() or None
    db.session.commit()
    return jsonify({"message": "Department updated successfully."})


# --- CLASSROOMS CRUD ---

@app.route("/api/admin/classrooms", methods=["GET", "POST"])
@role_required("admin")
def admin_classrooms_list():
    if request.method == "GET":
        rooms = Classroom.query.order_by(Classroom.room_number.asc()).all()
        dept_map = {d.id: f"{d.code} - {d.name}" for d in Department.query.all()}
        routines = ClassRoutine.query.all()
        classes = CollegeClass.query.all()

        result = []
        for r in rooms:
            rkey = r.room_number.strip().lower()
            slot_count = sum(1 for rt in routines if (rt.room_no or "").strip().lower() == rkey)
            class_count = sum(1 for c in classes if (c.room_no or "").strip().lower() == rkey)
            result.append({
                "id": r.id,
                "room_number": r.room_number,
                "building": r.building or "",
                "floor": r.floor or "",
                "room_type": r.room_type,
                "capacity": r.capacity,
                "department_id": r.department_id,
                "department_label": dept_map.get(r.department_id, "General / Shared") if r.department_id else "General / Shared",
                "status": r.status,
                "scheduled_slots": slot_count,
                "assigned_classes": class_count,
            })
        return jsonify(result)

    data = request.get_json(silent=True) or {}
    room_number = (data.get("room_number") or "").strip()
    building = (data.get("building") or "").strip() or None
    floor = (data.get("floor") or "").strip() or None
    room_type = (data.get("room_type") or "Lecture Hall").strip() or "Lecture Hall"
    capacity = _parse_int(data.get("capacity"))
    department_id = _parse_int(data.get("department_id"))
    status = (data.get("status") or "Available").strip() or "Available"

    valid_statuses = {"Available", "Occupied", "Maintenance"}
    if not room_number:
        return jsonify({"error": "Room number / name is required."}), 400
    if capacity is None or capacity <= 0:
        return jsonify({"error": "Capacity must be a positive number."}), 400
    if status not in valid_statuses:
        return jsonify({"error": "Status must be Available, Occupied, or Maintenance."}), 400
    if Classroom.query.filter(db.func.lower(Classroom.room_number) == room_number.lower()).first():
        return jsonify({"error": f"Classroom '{room_number}' already exists."}), 409
    if department_id is not None and not Department.query.get(department_id):
        return jsonify({"error": "Selected department does not exist."}), 400

    room = Classroom(
        room_number=room_number,
        building=building,
        floor=floor,
        room_type=room_type,
        capacity=capacity,
        department_id=department_id,
        status=status,
    )
    db.session.add(room)
    db.session.commit()
    return jsonify({"message": "Classroom created successfully.", "id": room.id}), 201


@app.route("/api/admin/classrooms/<int:room_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_classroom_item(room_id):
    room = Classroom.query.get(room_id)
    if not room:
        return jsonify({"error": "Classroom not found."}), 404

    if request.method == "DELETE":
        db.session.delete(room)
        db.session.commit()
        return jsonify({"message": "Classroom deleted successfully."})

    data = request.get_json(silent=True) or {}
    room_number = (data.get("room_number") or "").strip()
    capacity = _parse_int(data.get("capacity"))
    department_id = _parse_int(data.get("department_id"))
    status = (data.get("status") or "Available").strip() or "Available"

    valid_statuses = {"Available", "Occupied", "Maintenance"}
    if not room_number:
        return jsonify({"error": "Room number / name is required."}), 400
    if capacity is None or capacity <= 0:
        return jsonify({"error": "Capacity must be a positive number."}), 400
    if status not in valid_statuses:
        return jsonify({"error": "Status must be Available, Occupied, or Maintenance."}), 400
    if Classroom.query.filter(
        db.func.lower(Classroom.room_number) == room_number.lower(),
        Classroom.id != room_id
    ).first():
        return jsonify({"error": f"Classroom '{room_number}' already exists."}), 409
    if department_id is not None and not Department.query.get(department_id):
        return jsonify({"error": "Selected department does not exist."}), 400

    room.room_number = room_number
    room.building = (data.get("building") or "").strip() or None
    room.floor = (data.get("floor") or "").strip() or None
    room.room_type = (data.get("room_type") or "Lecture Hall").strip() or "Lecture Hall"
    room.capacity = capacity
    room.department_id = department_id
    room.status = status
    db.session.commit()
    return jsonify({"message": "Classroom updated successfully."})


# --- CLASSES CRUD & ASSIGNMENTS ---

@app.route("/api/admin/classes", methods=["GET", "POST"])
@role_required("admin")
def admin_classes_list():
    if request.method == "GET":
        classes = CollegeClass.query.order_by(CollegeClass.id.asc()).all()
        faculty_map = {f.id: f.name for f in Faculty.query.all()}
        enrollments = ClassStudent.query.all()
        class_students_map = {}
        for en in enrollments:
            class_students_map.setdefault(en.class_id, []).append(en.student_id)

        return jsonify([
            {
                "id": c.id,
                "class_code": c.class_code,
                "class_name": c.class_name,
                "department": c.department or "",
                "semester": c.semester,
                "room_no": c.room_no or "",
                "faculty_id": c.faculty_id,
                "faculty_name": faculty_map.get(c.faculty_id, "Unassigned") if c.faculty_id else "Unassigned",
                "student_ids": class_students_map.get(c.id, []),
                "student_count": len(class_students_map.get(c.id, [])),
            }
            for c in classes
        ])

    data = request.get_json(silent=True) or {}
    class_code = (data.get("class_code") or "").strip().upper()
    class_name = (data.get("class_name") or "").strip()
    department = (data.get("department") or "").strip() or None
    semester = _parse_int(data.get("semester"))
    room_no = (data.get("room_no") or "").strip() or None
    faculty_id = _parse_int(data.get("faculty_id"))

    if not class_code or not class_name:
        return jsonify({"error": "Class code and class name are required."}), 400
    if CollegeClass.query.filter_by(class_code=class_code).first():
        return jsonify({"error": f"Class code '{class_code}' already exists."}), 409
    if faculty_id is not None and not Faculty.query.get(faculty_id):
        return jsonify({"error": "Selected faculty does not exist."}), 400

    new_class = CollegeClass(
        class_code=class_code,
        class_name=class_name,
        department=department,
        semester=semester,
        room_no=room_no,
        faculty_id=faculty_id,
    )
    db.session.add(new_class)
    db.session.commit()
    return jsonify({"message": "Class created successfully.", "id": new_class.id}), 201


@app.route("/api/admin/classes/<int:class_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_class_item(class_id):
    cls = CollegeClass.query.get(class_id)
    if not cls:
        return jsonify({"error": "Class not found."}), 404

    if request.method == "DELETE":
        ClassStudent.query.filter_by(class_id=class_id).delete()
        ClassRoutine.query.filter_by(class_id=class_id).delete()
        ExamRoutine.query.filter_by(class_id=class_id).delete()
        Attendance.query.filter_by(class_id=class_id).delete()
        db.session.delete(cls)
        db.session.commit()
        return jsonify({"message": "Class deleted successfully."})

    data = request.get_json(silent=True) or {}
    class_code = (data.get("class_code") or "").strip().upper()
    class_name = (data.get("class_name") or "").strip()
    if not class_code or not class_name:
        return jsonify({"error": "Class code and class name are required."}), 400

    existing = CollegeClass.query.filter(
        CollegeClass.class_code == class_code, CollegeClass.id != class_id
    ).first()
    if existing:
        return jsonify({"error": f"Class code '{class_code}' is already in use."}), 409

    faculty_id = _parse_int(data.get("faculty_id"))
    if faculty_id is not None and not Faculty.query.get(faculty_id):
        return jsonify({"error": "Selected faculty does not exist."}), 400

    cls.class_code = class_code
    cls.class_name = class_name
    cls.department = (data.get("department") or "").strip() or None
    cls.semester = _parse_int(data.get("semester"))
    cls.room_no = (data.get("room_no") or "").strip() or None
    cls.faculty_id = faculty_id
    db.session.commit()
    return jsonify({"message": "Class updated successfully."})


@app.route("/api/admin/classes/<int:class_id>/assign", methods=["PUT"])
@role_required("admin")
def admin_class_assign(class_id):
    cls = CollegeClass.query.get(class_id)
    if not cls:
        return jsonify({"error": "Class not found."}), 404

    data = request.get_json(silent=True) or {}
    faculty_id = _parse_int(data.get("faculty_id"))
    if faculty_id is not None and not Faculty.query.get(faculty_id):
        return jsonify({"error": "Selected faculty does not exist."}), 400

    raw_student_ids = data.get("student_ids", [])
    valid_student_ids = {s.id for s in Student.query.all()}
    selected_ids = []
    for sid in raw_student_ids:
        parsed = _parse_int(sid)
        if parsed in valid_student_ids and parsed not in selected_ids:
            selected_ids.append(parsed)

    cls.faculty_id = faculty_id
    ClassStudent.query.filter_by(class_id=class_id).delete()
    for sid in selected_ids:
        db.session.add(ClassStudent(class_id=class_id, student_id=sid))

    db.session.commit()
    return jsonify({
        "message": "Faculty and students assigned successfully.",
        "student_count": len(selected_ids),
    })


# --- CLASS ROUTINE CRUD ---

@app.route("/api/admin/class-routines", methods=["GET", "POST"])
@role_required("admin")
def admin_class_routines():
    if request.method == "GET":
        class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in CollegeClass.query.all()}
        faculty_map = {f.id: f.name for f in Faculty.query.all()}
        rows = ClassRoutine.query.order_by(ClassRoutine.day_of_week.asc(), ClassRoutine.start_time.asc()).all()
        return jsonify([
            {
                "id": r.id,
                "class_id": r.class_id,
                "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
                "day_of_week": r.day_of_week,
                "start_time": r.start_time,
                "end_time": r.end_time,
                "subject": r.subject,
                "faculty_id": r.faculty_id,
                "faculty_name": faculty_map.get(r.faculty_id, "Unassigned") if r.faculty_id else "Unassigned",
                "room_no": r.room_no or "",
            }
            for r in rows
        ])

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    day_of_week = (data.get("day_of_week") or "").strip()
    start_time = (data.get("start_time") or "").strip()
    end_time = (data.get("end_time") or "").strip()
    subject = (data.get("subject") or "").strip()
    faculty_id = _parse_int(data.get("faculty_id"))
    room_no = (data.get("room_no") or "").strip() or None

    if not class_id or not day_of_week or not start_time or not end_time or not subject:
        return jsonify({"error": "Class, day, start time, end time, and subject are required."}), 400
    if start_time >= end_time:
        return jsonify({"error": "End time must be after start time."}), 400
    if not CollegeClass.query.get(class_id):
        return jsonify({"error": "Selected class does not exist."}), 400

    if room_no:
        conflict = ClassRoutine.query.filter(
            ClassRoutine.day_of_week == day_of_week,
            db.func.lower(ClassRoutine.room_no) == room_no.lower(),
            ClassRoutine.start_time < end_time,
            ClassRoutine.end_time > start_time,
        ).first()
        if conflict:
            return jsonify({
                "error": f"Room '{room_no}' is already booked on {day_of_week} ({conflict.start_time} - {conflict.end_time})."
            }), 409

    routine = ClassRoutine(
        class_id=class_id,
        day_of_week=day_of_week,
        start_time=start_time,
        end_time=end_time,
        subject=subject,
        faculty_id=faculty_id,
        room_no=room_no,
    )
    db.session.add(routine)
    db.session.commit()
    return jsonify({"message": "Class routine entry created.", "id": routine.id}), 201


@app.route("/api/admin/class-routines/<int:routine_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_class_routine_item(routine_id):
    routine = ClassRoutine.query.get(routine_id)
    if not routine:
        return jsonify({"error": "Class routine entry not found."}), 404

    if request.method == "DELETE":
        db.session.delete(routine)
        db.session.commit()
        return jsonify({"message": "Class routine entry deleted."})

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    day_of_week = (data.get("day_of_week") or "").strip()
    start_time = (data.get("start_time") or "").strip()
    end_time = (data.get("end_time") or "").strip()
    subject = (data.get("subject") or "").strip()

    if not class_id or not day_of_week or not start_time or not end_time or not subject:
        return jsonify({"error": "All required fields must be filled."}), 400
    if start_time >= end_time:
        return jsonify({"error": "End time must be after start time."}), 400

    room_no = (data.get("room_no") or "").strip() or None
    if room_no:
        conflict = ClassRoutine.query.filter(
            ClassRoutine.id != routine_id,
            ClassRoutine.day_of_week == day_of_week,
            db.func.lower(ClassRoutine.room_no) == room_no.lower(),
            ClassRoutine.start_time < end_time,
            ClassRoutine.end_time > start_time,
        ).first()
        if conflict:
            return jsonify({
                "error": f"Room '{room_no}' is already booked on {day_of_week} ({conflict.start_time} - {conflict.end_time})."
            }), 409

    routine.class_id = class_id
    routine.day_of_week = day_of_week
    routine.start_time = start_time
    routine.end_time = end_time
    routine.subject = subject
    routine.faculty_id = _parse_int(data.get("faculty_id"))
    routine.room_no = room_no
    db.session.commit()
    return jsonify({"message": "Class routine entry updated."})


# --- EXAM ROUTINE CRUD ---

def _norm_sec_key(raw):
    s = (raw or "").strip().upper()
    if s in {"", "ALL", "ALL SECTIONS"}:
        return ""
    for prefix in ("SECTION-", "SECTION ", "SEC-", "SEC "):
        if s.startswith(prefix):
            s = s[len(prefix):].strip()
            break
    return s


def _fmt_time_12h(hhmm):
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


def _resolve_exam_student_ids(exam):
    """
    Resolve students affected by an ExamRoutine strictly:
    - Enrolled in exam.class_id, OR matching the class's (department, semester) (+ exam.academic_year if set).
    - If exam.section is specified (not All), strictly filter to students assigned to that section.
    """
    target_sec = _norm_sec_key(exam.section)
    cls_obj = CollegeClass.query.get(exam.class_id)
    enrolled_ids = set(_enrolled_student_ids(exam.class_id))

    candidates = set()
    if enrolled_ids:
        for stu in Student.query.filter(Student.id.in_(list(enrolled_ids))).all():
            candidates.add(stu)

    if cls_obj and cls_obj.department and cls_obj.semester is not None:
        dept_l = cls_obj.department.strip().lower()
        for stu in Student.query.filter_by(semester=cls_obj.semester).all():
            if (stu.department or "").strip().lower() != dept_l:
                continue
            if exam.academic_year and stu.academic_year and stu.academic_year.strip().lower() != exam.academic_year.strip().lower():
                continue
            candidates.add(stu)

    result = set()
    for stu in candidates:
        if target_sec:
            if _norm_sec_key(stu.section) == target_sec:
                result.add(stu.id)
        else:
            result.add(stu.id)
    return sorted(result)


def _notify_exam_change(exam, title, stu_msg, fac_msg=None, change_type="exam_update"):
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    stu_ids = _resolve_exam_student_ids(exam)
    sec_label = (exam.section or "").strip()
    if sec_label.upper() in {"ALL", "ALL SECTIONS"}:
        sec_label = ""

    for sid in stu_ids:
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
            class_id=exam.class_id,
            section_code=sec_label or None,
            affected_date=exam.exam_date,
            change_type=change_type,
            title=title,
            message=stu_msg,
            created_at=now_str,
        ))
        _emit_notifications(
            recipients=[("student", sid)],
            category="exam_routine",
            title=title,
            message=stu_msg,
            link_url="/student/routines#exam-routine",
            class_id=exam.class_id,
        )

    cls_obj = CollegeClass.query.get(exam.class_id)
    if cls_obj and cls_obj.faculty_id and fac_msg:
        _emit_notifications(
            recipients=[("faculty", cls_obj.faculty_id)],
            category="exam_routine",
            title=title,
            message=fac_msg,
            link_url=f"/faculty/classes/{exam.class_id}",
            class_id=exam.class_id,
        )


@app.route("/api/admin/exam-routines", methods=["GET", "POST"])
@role_required("admin")
def admin_exam_routines():
    if request.method == "GET":
        classes = {c.id: c for c in CollegeClass.query.all()}
        rows = ExamRoutine.query.order_by(ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc()).all()
        return jsonify([
            {
                "id": r.id,
                "class_id": r.class_id,
                "class_label": f"{classes[r.class_id].class_code} - {classes[r.class_id].class_name}" if r.class_id in classes else f"Class #{r.class_id}",
                "department": classes[r.class_id].department or "" if r.class_id in classes else "",
                "semester": classes[r.class_id].semester if r.class_id in classes else None,
                "exam_name": r.exam_name,
                "subject": r.subject,
                "exam_date": r.exam_date,
                "start_time": r.start_time,
                "end_time": r.end_time,
                "room_no": r.room_no or "",
                "academic_year": r.academic_year or "",
                "section": r.section or "",
                "status": r.status or "Published",
                "updated_at": r.updated_at or "",
            }
            for r in rows
        ])

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    exam_name = (data.get("exam_name") or "").strip()
    subject = (data.get("subject") or "").strip()
    exam_date = (data.get("exam_date") or "").strip()
    start_time = (data.get("start_time") or "").strip()
    end_time = (data.get("end_time") or "").strip()
    room_no = (data.get("room_no") or "").strip() or None
    academic_year = (data.get("academic_year") or "").strip() or None
    raw_sec = (data.get("section") or "").strip().upper()
    section = None if raw_sec in {"", "ALL", "ALL SECTIONS"} else raw_sec
    status = "Draft" if (data.get("status") or "").strip().lower() == "draft" else "Published"

    if not class_id or not exam_name or not subject or not exam_date or not start_time or not end_time:
        return jsonify({"error": "Class, exam name, subject, date, and times are required."}), 400
    if start_time >= end_time:
        return jsonify({"error": "End time must be after start time."}), 400
    cls_obj = CollegeClass.query.get(class_id)
    if not cls_obj:
        return jsonify({"error": "Selected class does not exist."}), 400

    if room_no:
        conflict = ExamRoutine.query.filter(
            ExamRoutine.exam_date == exam_date,
            db.func.lower(ExamRoutine.room_no) == room_no.lower(),
            ExamRoutine.start_time < end_time,
            ExamRoutine.end_time > start_time,
        ).first()
        if conflict:
            return jsonify({
                "error": f"Room '{room_no}' already has an exam on {exam_date} ({conflict.start_time} - {conflict.end_time})."
            }), 409

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    exam = ExamRoutine(
        class_id=class_id,
        exam_name=exam_name,
        subject=subject,
        exam_date=exam_date,
        start_time=start_time,
        end_time=end_time,
        room_no=room_no,
        academic_year=academic_year,
        section=section,
        status=status,
        updated_at=now_str,
    )
    db.session.add(exam)
    db.session.flush()

    if status == "Published":
        time_rng = f"{_fmt_time_12h(start_time)} – {_fmt_time_12h(end_time)}"
        sec_part = f" ({section})" if section else ""
        room_part = f", Room {room_no}" if room_no else ""
        _notify_exam_change(
            exam=exam,
            title=f"Exam Scheduled — {exam_name}",
            stu_msg=f"{subject}{sec_part} ({exam_name}) has been scheduled on {exam_date} ({time_rng}{room_part}).",
            fac_msg=f"{subject}{sec_part} ({exam_name}) has been scheduled on {exam_date} ({time_rng}{room_part}).",
            change_type="exam_published",
        )
    db.session.commit()
    return jsonify({"message": "Exam schedule created successfully.", "id": exam.id}), 201


@app.route("/api/admin/exam-routines/<int:exam_id>/publish", methods=["POST"])
@role_required("admin")
def admin_exam_routine_publish(exam_id):
    exam = ExamRoutine.query.get(exam_id)
    if not exam:
        return jsonify({"error": "Exam schedule entry not found."}), 404
    if exam.status == "Published":
        return jsonify({"message": "Exam schedule is already published."})

    exam.status = "Published"
    exam.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
    time_rng = f"{_fmt_time_12h(exam.start_time)} – {_fmt_time_12h(exam.end_time)}"
    sec_part = f" ({exam.section})" if exam.section else ""
    room_part = f", Room {exam.room_no}" if exam.room_no else ""
    _notify_exam_change(
        exam=exam,
        title=f"Exam Scheduled — {exam.exam_name}",
        stu_msg=f"{exam.subject}{sec_part} ({exam.exam_name}) has been published for {exam.exam_date} ({time_rng}{room_part}).",
        fac_msg=f"{exam.subject}{sec_part} ({exam.exam_name}) has been published for {exam.exam_date} ({time_rng}{room_part}).",
        change_type="exam_published",
    )
    db.session.commit()
    return jsonify({"message": "Exam schedule published and students notified."})


@app.route("/api/admin/exam-routines/<int:exam_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_exam_routine_item(exam_id):
    exam = ExamRoutine.query.get(exam_id)
    if not exam:
        return jsonify({"error": "Exam routine entry not found."}), 404

    if request.method == "DELETE":
        was_pub = (exam.status or "Published") == "Published"
        if was_pub:
            time_rng = f"{_fmt_time_12h(exam.start_time)} – {_fmt_time_12h(exam.end_time)}"
            _notify_exam_change(
                exam=exam,
                title=f"Exam Schedule Updated — {exam.exam_name}",
                stu_msg=f"The {exam.exam_name} for {exam.subject} scheduled on {exam.exam_date} ({time_rng}) has been removed.",
                fac_msg=f"The {exam.exam_name} for {exam.subject} on {exam.exam_date} has been removed.",
                change_type="exam_update",
            )
        db.session.delete(exam)
        db.session.commit()
        return jsonify({"message": "Exam schedule entry deleted."})

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    exam_name = (data.get("exam_name") or "").strip()
    subject = (data.get("subject") or "").strip()
    exam_date = (data.get("exam_date") or "").strip()
    start_time = (data.get("start_time") or "").strip()
    end_time = (data.get("end_time") or "").strip()
    room_no = (data.get("room_no") or "").strip() or None
    academic_year = (data.get("academic_year") or "").strip() or None
    raw_sec = (data.get("section") or "").strip().upper()
    section = None if raw_sec in {"", "ALL", "ALL SECTIONS"} else raw_sec

    if not class_id or not exam_name or not subject or not exam_date or not start_time or not end_time:
        return jsonify({"error": "All required fields must be filled."}), 400
    if start_time >= end_time:
        return jsonify({"error": "End time must be after start time."}), 400

    if room_no:
        conflict = ExamRoutine.query.filter(
            ExamRoutine.id != exam_id,
            ExamRoutine.exam_date == exam_date,
            db.func.lower(ExamRoutine.room_no) == room_no.lower(),
            ExamRoutine.start_time < end_time,
            ExamRoutine.end_time > start_time,
        ).first()
        if conflict:
            return jsonify({
                "error": f"Room '{room_no}' already has an exam on {exam_date} ({conflict.start_time} - {conflict.end_time})."
            }), 409

    # Capture previous values to compute exact change diff
    old_class_id = exam.class_id
    old_name = exam.exam_name or ""
    old_subj = exam.subject or ""
    old_date = exam.exam_date or ""
    old_start = exam.start_time or ""
    old_end = exam.end_time or ""
    old_room = exam.room_no or ""
    old_ay = exam.academic_year or ""
    old_sec = exam.section or ""

    date_changed = exam_date != old_date
    time_changed = (start_time != old_start) or (end_time != old_end)
    room_changed = (room_no or "") != old_room
    subj_changed = subject != old_subj
    name_changed = exam_name != old_name
    other_changed = (class_id != old_class_id) or ((academic_year or "") != old_ay) or ((section or "") != old_sec)

    if not any([date_changed, time_changed, room_changed, subj_changed, name_changed, other_changed]):
        return jsonify({"message": "No changes to save."})

    exam.class_id = class_id
    exam.exam_name = exam_name
    exam.subject = subject
    exam.exam_date = exam_date
    exam.start_time = start_time
    exam.end_time = end_time
    exam.room_no = room_no
    exam.academic_year = academic_year
    exam.section = section
    exam.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")

    if (exam.status or "Published") == "Published":
        old_time_rng = f"{_fmt_time_12h(old_start)} – {_fmt_time_12h(old_end)}"
        new_time_rng = f"{_fmt_time_12h(start_time)} – {_fmt_time_12h(end_time)}"
        main_changes = sum(1 for f in [date_changed, time_changed, room_changed, subj_changed] if f)

        if main_changes == 1:
            if date_changed:
                msg = f"The {exam_name} for {subject} has been rescheduled from {old_date} to {exam_date}."
            elif time_changed:
                msg = f"The timing for {exam_name} ({subject}) on {exam_date} has been changed from {old_time_rng} to {new_time_rng}."
            elif room_changed:
                msg = f"The room for {exam_name} ({subject}) on {exam_date} has been changed from {old_room or 'TBA'} to {room_no or 'TBA'}."
            else:
                msg = f"The subject for {exam_name} on {exam_date} ({new_time_rng}) has been changed from {old_subj} to {subject}."
        else:
            parts = []
            if date_changed:
                parts.append(f"date changed from {old_date} to {exam_date}")
            if time_changed:
                parts.append(f"time changed from {old_time_rng} to {new_time_rng}")
            if room_changed:
                parts.append(f"room changed to {room_no or 'TBA'}")
            if subj_changed:
                parts.append(f"subject changed from {old_subj} to {subject}")
            if name_changed:
                parts.append(f"exam renamed to {exam_name}")
            detail = "; ".join(parts) if parts else f"updated for {exam_date} ({new_time_rng})"
            msg = f"Your {exam_name} ({subject}) schedule has been updated: {detail}."

        _notify_exam_change(
            exam=exam,
            title=f"Exam Schedule Updated — {exam_name}",
            stu_msg=msg,
            fac_msg=msg,
            change_type="exam_update",
        )

    db.session.commit()
    return jsonify({"message": "Exam schedule changes saved."})


@app.route("/api/admin/exam-marks", methods=["GET"])
@role_required("admin")
def admin_exam_marks():
    class_id = _parse_int(request.args.get("class_id"))
    query = ExamMark.query
    if class_id is not None:
        query = query.filter_by(class_id=class_id)
    marks = query.order_by(ExamMark.id.desc()).all()

    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in CollegeClass.query.all()}
    student_map = {s.id: s.name for s in Student.query.all()}
    faculty_map = {f.id: f.name for f in Faculty.query.all()}

    return jsonify([
        {
            "id": m.id,
            "class_id": m.class_id,
            "class_label": class_map.get(m.class_id, f"Class #{m.class_id}"),
            "student_id": m.student_id,
            "student_name": student_map.get(m.student_id, f"Student #{m.student_id}"),
            "faculty_name": faculty_map.get(m.faculty_id, "Faculty"),
            "exam_name": m.exam_name,
            "subject": m.subject,
            "marks_obtained": m.marks_obtained,
            "max_marks": m.max_marks,
            "percentage": round((m.marks_obtained / m.max_marks) * 100, 1) if m.max_marks else 0.0,
            "remarks": m.remarks or "",
            "updated_at": m.updated_at,
        }
        for m in marks
    ])


# --- ATTENDANCE DATA & MANAGEMENT ---

@app.route("/api/admin/attendance", methods=["GET"])
@role_required("admin")
def admin_attendance():
    class_id = _parse_int(request.args.get("class_id"))
    date_filter = (request.args.get("date") or "").strip()

    query = Attendance.query
    if class_id is not None:
        query = query.filter_by(class_id=class_id)
    if date_filter:
        query = query.filter_by(date=date_filter)

    records = query.order_by(Attendance.date.desc(), Attendance.id.desc()).all()
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in CollegeClass.query.all()}
    student_map = {s.id: s.name for s in Student.query.all()}

    total = len(records)
    present = sum(1 for r in records if r.status == "Present")
    absent = sum(1 for r in records if r.status == "Absent")
    percentage = round((present / total) * 100, 1) if total else 0.0

    # Per-student attendance summary
    student_stats = {}
    for r in records:
        st = student_stats.setdefault(r.student_id, {
            "student_id": r.student_id,
            "student_name": student_map.get(r.student_id, f"Student #{r.student_id}"),
            "total": 0,
            "present": 0,
            "absent": 0,
        })
        st["total"] += 1
        if r.status == "Present":
            st["present"] += 1
        elif r.status == "Absent":
            st["absent"] += 1

    summary_list = []
    for st in student_stats.values():
        st["percentage"] = round((st["present"] / st["total"]) * 100, 1) if st["total"] else 0.0
        summary_list.append(st)

    return jsonify({
        "stats": {
            "total": total,
            "present": present,
            "absent": absent,
            "percentage": percentage,
        },
        "student_summary": summary_list,
        "records": [
            {
                "id": r.id,
                "class_id": r.class_id,
                "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
                "student_id": r.student_id,
                "student_name": student_map.get(r.student_id, f"Student #{r.student_id}"),
                "date": r.date,
                "status": r.status,
                "marked_by": r.marked_by or "Admin",
            }
            for r in records
        ],
    })


@app.route("/api/admin/attendance/<int:record_id>", methods=["DELETE"])
@role_required("admin")
def admin_attendance_delete(record_id):
    rec = Attendance.query.get(record_id)
    if not rec:
        return jsonify({"error": "Attendance record not found."}), 404
    db.session.delete(rec)
    db.session.commit()
    return jsonify({"message": "Attendance record deleted."})


# --- NOTICES CRUD ---

@app.route("/api/admin/notices", methods=["GET", "POST"])
@role_required("admin")
def admin_notices():
    if request.method == "GET":
        rows = Notice.query.filter(
            Notice.faculty_id.is_(None),
            Notice.class_id.is_(None),
        ).order_by(Notice.id.desc()).all()
        return jsonify([
            {
                "id": n.id,
                "title": n.title,
                "content": n.content,
                "target_audience": n.target_audience,
                "posted_by": n.posted_by or "Admin",
                "created_at": n.created_at,
            }
            for n in rows
        ])

    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()
    content = (data.get("content") or "").strip()
    target_audience = (data.get("target_audience") or "All").strip()

    if not title or not content:
        return jsonify({"error": "Notice title and content are required."}), 400

    notice = Notice(
        title=title,
        content=content,
        target_audience=target_audience,
        posted_by=f"Admin ({session.get('username', 'Admin')})",
    )
    db.session.add(notice)
    preview = content if len(content) <= 140 else f"{content[:137]}..."
    aud = target_audience.lower()
    if aud in {"all", "students"}:
        all_stu_ids = [s.id for s in Student.query.with_entities(Student.id).all()]
        _emit_notifications(
            recipients=[("student", sid) for sid in all_stu_ids],
            category="notice",
            title=f"New Admin Notice: {title}",
            message=preview,
            link_url="/student/notices",
        )
    if aud in {"all", "faculty"}:
        all_fac_ids = [f.id for f in Faculty.query.with_entities(Faculty.id).all()]
        _emit_notifications(
            recipients=[("faculty", fid) for fid in all_fac_ids],
            category="notice",
            title=f"New Admin Notice: {title}",
            message=preview,
            link_url="/faculty/admin-notices",
        )
    db.session.commit()
    return jsonify({"message": "Notice published successfully.", "id": notice.id}), 201


@app.route("/api/admin/notices/<int:notice_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_notice_item(notice_id):
    notice = Notice.query.filter(
        Notice.id == notice_id,
        Notice.faculty_id.is_(None),
        Notice.class_id.is_(None),
    ).first()
    if not notice:
        return jsonify({"error": "Notice not found."}), 404

    if request.method == "DELETE":
        db.session.delete(notice)
        db.session.commit()
        return jsonify({"message": "Notice deleted successfully."})

    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()
    content = (data.get("content") or "").strip()
    target_audience = (data.get("target_audience") or "All").strip()

    if not title or not content:
        return jsonify({"error": "Notice title and content are required."}), 400

    notice.title = title
    notice.content = content
    notice.target_audience = target_audience
    db.session.commit()
    return jsonify({"message": "Notice updated successfully."})


# ==============================
# FILE UPLOAD HELPERS & DOWNLOAD
# ==============================

def _save_uploaded_file(file_storage, category):
    if not file_storage or not file_storage.filename:
        return None, None
    original_name = secure_filename(file_storage.filename)
    if not original_name or "." not in original_name:
        raise ValueError("Please upload a file with a valid extension.")
    ext = original_name.rsplit(".", 1)[1].lower()
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise ValueError(f"Unsupported file type '.{ext}'. Allowed: {', '.join(sorted(ALLOWED_UPLOAD_EXTENSIONS))}")

    folder = os.path.join(UPLOAD_ROOT, category)
    os.makedirs(folder, exist_ok=True)
    stored_name = f"{datetime.now().strftime('%Y%m%d%H%M%S')}_{uuid.uuid4().hex[:8]}_{original_name}"
    file_storage.save(os.path.join(folder, stored_name))
    return f"{category}/{stored_name}", original_name


def _remove_uploaded_file(rel_path):
    if not rel_path:
        return
    full_path = os.path.join(UPLOAD_ROOT, rel_path)
    if os.path.isfile(full_path):
        try:
            os.remove(full_path)
        except OSError:
            pass


@app.route("/uploads/<category>/<path:filename>")
@login_required
def serve_upload(category, filename):
    if category not in {"notes", "assignments", "exam_copies", "submissions"}:
        return render_template("404.html"), 404

    rel_path = f"{category}/{filename}"
    role = session.get("role")
    user_id = session.get("user_id")

    # Enforce per-student access control on private/class files
    if role == "student":
        enrolled_ids = {e.class_id for e in ClassStudent.query.filter_by(student_id=user_id).all()}
        if category == "exam_copies":
            allowed = ExamMark.query.filter_by(student_id=user_id, copy_file_path=rel_path).first()
            if not allowed:
                return jsonify({"error": "Not authorized to access this exam copy."}), 403
        elif category == "submissions":
            allowed = AssignmentSubmission.query.filter_by(student_id=user_id, file_path=rel_path).first()
            if not allowed:
                return jsonify({"error": "Not authorized to access this submission."}), 403
        elif category == "notes":
            note = StudyNote.query.filter_by(file_path=rel_path).first()
            if not note or note.class_id not in enrolled_ids:
                return jsonify({"error": "Not authorized to access this note."}), 403
        elif category == "assignments":
            asg = Assignment.query.filter_by(file_path=rel_path).first()
            if not asg or asg.class_id not in enrolled_ids:
                return jsonify({"error": "Not authorized to access this assignment."}), 403
    elif role == "faculty" and category == "submissions":
        assigned_ids = {c.id for c in _get_faculty_classes(user_id)}
        sub = AssignmentSubmission.query.filter_by(file_path=rel_path).first()
        asg = Assignment.query.get(sub.assignment_id) if sub else None
        if not asg or (asg.faculty_id != user_id and asg.class_id not in assigned_ids):
            return jsonify({"error": "Not authorized to access this submission."}), 403

    folder = os.path.join(UPLOAD_ROOT, category)
    return send_from_directory(folder, filename)


# ==============================
# FACULTY DASHBOARD & API ROUTES
# ==============================

def _get_faculty_classes(faculty_id):
    return CollegeClass.query.filter_by(faculty_id=faculty_id).order_by(CollegeClass.id.asc()).all()


def _parse_float(value):
    if value is None or str(value).strip() == "":
        return None
    try:
        return float(str(value).strip())
    except ValueError:
        return None


@app.route("/faculty-dashboard")
@role_required("faculty")
def faculty_dashboard():
    assigned_classes = _get_faculty_classes(session["user_id"])
    return render_template(
        "faculty.html",
        username=session.get("username", "Faculty"),
        assigned_classes=assigned_classes,
    )


@app.route("/faculty/classes/<int:class_id>")
@role_required("faculty")
def faculty_class_workspace(class_id):
    faculty_id = session["user_id"]
    cls = CollegeClass.query.filter_by(id=class_id, faculty_id=faculty_id).first()
    if not cls:
        flash("You are not assigned to this class.", "danger")
        return redirect(url_for("faculty_dashboard"))

    assigned_classes = _get_faculty_classes(faculty_id)
    enrolled_count = ClassStudent.query.filter_by(class_id=cls.id).count()
    return render_template(
        "faculty_class.html",
        username=session.get("username", "Faculty"),
        current_class=cls,
        assigned_classes=assigned_classes,
        enrolled_count=enrolled_count,
    )


@app.route("/faculty/admin-notices")
@role_required("faculty")
def faculty_admin_notices_page():
    assigned_classes = _get_faculty_classes(session["user_id"])
    return render_template(
        "faculty_notices.html",
        username=session.get("username", "Faculty"),
        assigned_classes=assigned_classes,
    )


@app.route("/faculty/timetable")
@role_required("faculty")
def faculty_timetable_page():
    assigned_classes = _get_faculty_classes(session["user_id"])
    return render_template(
        "faculty_timetable.html",
        username=session.get("username", "Faculty"),
        assigned_classes=assigned_classes,
    )


@app.route("/api/faculty/overview", methods=["GET"])
@role_required("faculty")
def faculty_overview():
    faculty_id = session["user_id"]
    assigned_classes = _get_faculty_classes(faculty_id)
    class_ids = [c.id for c in assigned_classes]

    enrolled_student_ids = set()
    if class_ids:
        for en in ClassStudent.query.filter(ClassStudent.class_id.in_(class_ids)).all():
            enrolled_student_ids.add(en.student_id)

    merged_fac_notices = _serialize_admin_notices_for_faculty(faculty_id)

    faculty_assignments_ids = [
        a.id for a in Assignment.query.filter(
            db.or_(Assignment.faculty_id == faculty_id, Assignment.class_id.in_(class_ids))
        ).all()
    ] if class_ids else [
        a.id for a in Assignment.query.filter_by(faculty_id=faculty_id).all()
    ]
    submissions_count = (
        AssignmentSubmission.query.filter(
            AssignmentSubmission.assignment_id.in_(faculty_assignments_ids)
        ).count()
        if faculty_assignments_ids else 0
    )

    return jsonify({
        "counts": {
            "classes": len(assigned_classes),
            "students": len(enrolled_student_ids),
            "assignments": len(faculty_assignments_ids),
            "submissions": submissions_count,
            "notes": StudyNote.query.filter_by(faculty_id=faculty_id).count(),
            "exam_marks": ExamMark.query.filter_by(faculty_id=faculty_id).count(),
            "admin_notices": len(merged_fac_notices),
        },
        "recent_admin_notices": merged_fac_notices[:3],
    })


@app.route("/api/faculty/classes", methods=["GET"])
@role_required("faculty")
def faculty_classes():
    faculty_id = session["user_id"]
    classes = _get_faculty_classes(faculty_id)
    student_map = {s.id: s for s in Student.query.all()}

    result = []
    for c in classes:
        enrolls = ClassStudent.query.filter_by(class_id=c.id).all()
        students = []
        for en in enrolls:
            s = student_map.get(en.student_id)
            if s:
                students.append({
                    "id": s.id,
                    "name": s.name,
                    "email": s.email,
                    "department": s.department or "",
                    "semester": s.semester,
                })
        result.append({
            "id": c.id,
            "class_code": c.class_code,
            "class_name": c.class_name,
            "department": c.department or "",
            "semester": c.semester,
            "room_no": c.room_no or "",
            "student_count": len(students),
            "students": students,
        })
    return jsonify(result)


# --- FACULTY ATTENDANCE ---

@app.route("/api/faculty/attendance", methods=["GET", "POST"])
@role_required("faculty")
def faculty_attendance():
    faculty_id = session["user_id"]
    assigned_classes = _get_faculty_classes(faculty_id)
    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in assigned_classes}
    assigned_ids = list(assigned_map.keys())

    if request.method == "GET":
        if not assigned_ids:
            return jsonify({
                "stats": {"total": 0, "present": 0, "absent": 0, "percentage": 0.0},
                "student_summary": [],
                "records": [],
            })

        class_id = _parse_int(request.args.get("class_id"))
        date_filter = (request.args.get("date") or "").strip()

        if class_id is not None and class_id not in assigned_map:
            return jsonify({"error": "You are not assigned to this class."}), 403

        query = Attendance.query.filter(Attendance.class_id.in_(assigned_ids))
        if class_id is not None:
            query = query.filter_by(class_id=class_id)
        if date_filter:
            query = query.filter_by(date=date_filter)

        records = query.order_by(Attendance.date.desc(), Attendance.id.desc()).all()
        student_map = {s.id: s.name for s in Student.query.all()}

        total = len(records)
        present = sum(1 for r in records if r.status == "Present")
        absent = sum(1 for r in records if r.status == "Absent")
        percentage = round((present / total) * 100, 1) if total else 0.0

        summary = {}
        for r in records:
            st = summary.setdefault(r.student_id, {
                "student_id": r.student_id,
                "student_name": student_map.get(r.student_id, f"Student #{r.student_id}"),
                "total": 0,
                "present": 0,
                "absent": 0,
            })
            st["total"] += 1
            if r.status == "Present":
                st["present"] += 1
            elif r.status == "Absent":
                st["absent"] += 1

        summary_list = []
        for st in summary.values():
            st["percentage"] = round((st["present"] / st["total"]) * 100, 1) if st["total"] else 0.0
            summary_list.append(st)

        return jsonify({
            "stats": {
                "total": total,
                "present": present,
                "absent": absent,
                "percentage": percentage,
            },
            "student_summary": summary_list,
            "records": [
                {
                    "id": r.id,
                    "class_id": r.class_id,
                    "class_label": assigned_map.get(r.class_id, f"Class #{r.class_id}"),
                    "student_id": r.student_id,
                    "student_name": student_map.get(r.student_id, f"Student #{r.student_id}"),
                    "date": r.date,
                    "status": r.status,
                    "marked_by": r.marked_by or "Faculty",
                }
                for r in records
            ],
        })

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    att_date = (data.get("date") or "").strip()
    entries = data.get("entries", [])

    if not class_id or not att_date or not entries:
        return jsonify({"error": "Class, date, and attendance entries are required."}), 400
    if class_id not in assigned_map:
        return jsonify({"error": "You can only take attendance for classes assigned to you."}), 403

    enrolled_ids = {en.student_id for en in ClassStudent.query.filter_by(class_id=class_id).all()}
    valid_statuses = {"Present", "Absent"}
    marker = f"Faculty ({session.get('username', 'Faculty')})"

    saved = 0
    for item in entries:
        sid = _parse_int(item.get("student_id"))
        status = (item.get("status") or "").strip()
        if sid not in enrolled_ids or status not in valid_statuses:
            continue

        existing = Attendance.query.filter_by(class_id=class_id, student_id=sid, date=att_date).first()
        if existing:
            existing.status = status
            existing.marked_by = marker
        else:
            db.session.add(Attendance(
                class_id=class_id,
                student_id=sid,
                date=att_date,
                status=status,
                marked_by=marker,
            ))
        saved += 1

    db.session.commit()
    return jsonify({"message": f"Attendance saved for {saved} student(s)."})


# --- FACULTY ASSIGNMENTS ---

@app.route("/api/faculty/assignments", methods=["GET", "POST"])
@role_required("faculty")
def faculty_assignments():
    faculty_id = session["user_id"]
    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in _get_faculty_classes(faculty_id)}

    if request.method == "GET":
        class_ids = list(assigned_map.keys())
        rows = (
            Assignment.query.filter(
                db.or_(Assignment.faculty_id == faculty_id, Assignment.class_id.in_(class_ids))
            ).order_by(Assignment.id.desc()).all()
            if class_ids else
            Assignment.query.filter_by(faculty_id=faculty_id).order_by(Assignment.id.desc()).all()
        )
        asg_ids = [a.id for a in rows]
        sub_counts = {}
        if asg_ids:
            for sub in AssignmentSubmission.query.filter(AssignmentSubmission.assignment_id.in_(asg_ids)).all():
                sub_counts[sub.assignment_id] = sub_counts.get(sub.assignment_id, 0) + 1

        enroll_counts = {}
        if class_ids:
            for en in ClassStudent.query.filter(ClassStudent.class_id.in_(class_ids)).all():
                enroll_counts[en.class_id] = enroll_counts.get(en.class_id, 0) + 1

        return jsonify([
            {
                "id": a.id,
                "class_id": a.class_id,
                "class_label": assigned_map.get(a.class_id, f"Class #{a.class_id}"),
                "title": a.title,
                "description": a.description or "",
                "due_date": a.due_date or "",
                "file_name": a.file_name or "",
                "file_url": f"/uploads/{a.file_path}" if a.file_path else "",
                "created_at": a.created_at,
                "submission_count": sub_counts.get(a.id, 0),
                "enrolled_count": enroll_counts.get(a.class_id, 0),
            }
            for a in rows
        ])

    class_id = _parse_int(request.form.get("class_id"))
    title = (request.form.get("title") or "").strip()
    description = (request.form.get("description") or "").strip() or None
    due_date = (request.form.get("due_date") or "").strip() or None

    if not class_id or not title:
        return jsonify({"error": "Class and assignment title are required."}), 400
    if class_id not in assigned_map:
        return jsonify({"error": "You can only create assignments for classes assigned to you."}), 403

    try:
        file_path, file_name = _save_uploaded_file(request.files.get("file"), "assignments")
    except ValueError as err:
        return jsonify({"error": str(err)}), 400

    assignment = Assignment(
        class_id=class_id,
        faculty_id=faculty_id,
        title=title,
        description=description,
        due_date=due_date,
        file_path=file_path,
        file_name=file_name,
    )
    db.session.add(assignment)
    due_note = f" Due: {due_date}." if due_date else ""
    _emit_notifications(
        recipients=[("student", sid) for sid in _enrolled_student_ids(class_id)],
        category="assignment",
        title=f"New Assignment — {assigned_map[class_id]}",
        message=f"'{title}' has been posted.{due_note}",
        link_url=f"/student/classes/{class_id}#assignments",
        class_id=class_id,
    )
    db.session.commit()
    return jsonify({"message": "Assignment published successfully.", "id": assignment.id}), 201


@app.route("/api/faculty/assignments/<int:assignment_id>", methods=["PUT", "DELETE"])
@role_required("faculty")
def faculty_assignment_item(assignment_id):
    faculty_id = session["user_id"]
    assignment = Assignment.query.filter_by(id=assignment_id, faculty_id=faculty_id).first()
    if not assignment:
        return jsonify({"error": "Assignment not found."}), 404

    if request.method == "DELETE":
        subs = AssignmentSubmission.query.filter_by(assignment_id=assignment_id).all()
        for sub in subs:
            _remove_uploaded_file(sub.file_path)
            db.session.delete(sub)
        _remove_uploaded_file(assignment.file_path)
        db.session.delete(assignment)
        db.session.commit()
        return jsonify({"message": "Assignment deleted successfully."})

    assigned_ids = {c.id for c in _get_faculty_classes(faculty_id)}
    class_id = _parse_int(request.form.get("class_id"))
    title = (request.form.get("title") or "").strip()
    if not class_id or not title:
        return jsonify({"error": "Class and assignment title are required."}), 400
    if class_id not in assigned_ids:
        return jsonify({"error": "Selected class is not assigned to you."}), 403

    uploaded_file = request.files.get("file")
    if uploaded_file and uploaded_file.filename:
        try:
            new_path, new_name = _save_uploaded_file(uploaded_file, "assignments")
        except ValueError as err:
            return jsonify({"error": str(err)}), 400
        _remove_uploaded_file(assignment.file_path)
        assignment.file_path = new_path
        assignment.file_name = new_name

    assignment.class_id = class_id
    assignment.title = title
    assignment.description = (request.form.get("description") or "").strip() or None
    assignment.due_date = (request.form.get("due_date") or "").strip() or None
    db.session.commit()
    return jsonify({"message": "Assignment updated successfully."})


@app.route("/api/faculty/assignments/<int:assignment_id>/submissions", methods=["GET"])
@role_required("faculty")
def faculty_assignment_submissions(assignment_id):
    faculty_id = session["user_id"]
    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in _get_faculty_classes(faculty_id)}
    assignment = Assignment.query.get(assignment_id)
    if not assignment or (assignment.faculty_id != faculty_id and assignment.class_id not in assigned_map):
        return jsonify({"error": "Assignment not found."}), 404

    enrolls = ClassStudent.query.filter_by(class_id=assignment.class_id).all()
    enrolled_ids = [e.student_id for e in enrolls]
    student_map = {s.id: s for s in Student.query.all()}

    subs = AssignmentSubmission.query.filter_by(assignment_id=assignment_id).order_by(
        AssignmentSubmission.id.desc()
    ).all()
    submitted_student_ids = set()
    submissions_list = []
    for sub in subs:
        submitted_student_ids.add(sub.student_id)
        stu = student_map.get(sub.student_id)
        submissions_list.append({
            "id": sub.id,
            "student_id": sub.student_id,
            "student_name": stu.name if stu else f"Student #{sub.student_id}",
            "student_email": stu.email if stu else "",
            "note": sub.note or "",
            "file_name": sub.file_name or "",
            "file_url": f"/uploads/{sub.file_path}" if sub.file_path else "",
            "submitted_at": sub.submitted_at,
        })

    pending_students = []
    for sid in enrolled_ids:
        if sid not in submitted_student_ids:
            stu = student_map.get(sid)
            if stu:
                pending_students.append({
                    "student_id": stu.id,
                    "student_name": stu.name,
                    "student_email": stu.email,
                })

    return jsonify({
        "assignment": {
            "id": assignment.id,
            "class_id": assignment.class_id,
            "class_label": assigned_map.get(assignment.class_id, f"Class #{assignment.class_id}"),
            "title": assignment.title,
            "due_date": assignment.due_date or "",
        },
        "summary": {
            "submitted": len(submissions_list),
            "pending": len(pending_students),
            "total_students": len(enrolled_ids),
        },
        "submissions": submissions_list,
        "pending_students": pending_students,
    })


@app.route("/api/faculty/submissions", methods=["GET"])
@role_required("faculty")
def faculty_all_submissions():
    faculty_id = session["user_id"]
    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in _get_faculty_classes(faculty_id)}
    assigned_ids = list(assigned_map.keys())
    class_id = _parse_int(request.args.get("class_id"))
    assignment_id = _parse_int(request.args.get("assignment_id"))

    if class_id is not None and class_id not in assigned_map:
        return jsonify({"error": "You are not assigned to this class."}), 403

    if assigned_ids:
        asg_query = Assignment.query.filter(
            db.or_(Assignment.faculty_id == faculty_id, Assignment.class_id.in_(assigned_ids))
        )
    else:
        asg_query = Assignment.query.filter_by(faculty_id=faculty_id)
    if class_id is not None:
        asg_query = asg_query.filter_by(class_id=class_id)
    if assignment_id is not None:
        asg_query = asg_query.filter_by(id=assignment_id)

    assignments = asg_query.all()
    if not assignments:
        return jsonify([])

    asg_map = {a.id: a for a in assignments}
    student_map = {s.id: s for s in Student.query.all()}
    subs = AssignmentSubmission.query.filter(
        AssignmentSubmission.assignment_id.in_(list(asg_map.keys()))
    ).order_by(AssignmentSubmission.id.desc()).all()

    return jsonify([
        {
            "id": sub.id,
            "assignment_id": sub.assignment_id,
            "assignment_title": asg_map[sub.assignment_id].title,
            "due_date": asg_map[sub.assignment_id].due_date or "",
            "class_id": asg_map[sub.assignment_id].class_id,
            "class_label": assigned_map.get(asg_map[sub.assignment_id].class_id, f"Class #{asg_map[sub.assignment_id].class_id}"),
            "student_id": sub.student_id,
            "student_name": student_map[sub.student_id].name if sub.student_id in student_map else f"Student #{sub.student_id}",
            "student_email": student_map[sub.student_id].email if sub.student_id in student_map else "",
            "note": sub.note or "",
            "file_name": sub.file_name or "",
            "file_url": f"/uploads/{sub.file_path}" if sub.file_path else "",
            "submitted_at": sub.submitted_at,
        }
        for sub in subs
    ])


# --- FACULTY STUDY NOTES ---

@app.route("/api/faculty/notes", methods=["GET", "POST"])
@role_required("faculty")
def faculty_notes():
    faculty_id = session["user_id"]
    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in _get_faculty_classes(faculty_id)}

    if request.method == "GET":
        rows = StudyNote.query.filter_by(faculty_id=faculty_id).order_by(StudyNote.id.desc()).all()
        return jsonify([
            {
                "id": n.id,
                "class_id": n.class_id,
                "class_label": assigned_map.get(n.class_id, f"Class #{n.class_id}"),
                "title": n.title,
                "description": n.description or "",
                "file_name": n.file_name,
                "file_url": f"/uploads/{n.file_path}",
                "uploaded_at": n.uploaded_at,
            }
            for n in rows
        ])

    class_id = _parse_int(request.form.get("class_id"))
    title = (request.form.get("title") or "").strip()
    description = (request.form.get("description") or "").strip() or None
    file_obj = request.files.get("file")

    if not class_id or not title or not file_obj or not file_obj.filename:
        return jsonify({"error": "Class, note title, and a file to upload are required."}), 400
    if class_id not in assigned_map:
        return jsonify({"error": "You can only upload notes for classes assigned to you."}), 403

    try:
        file_path, file_name = _save_uploaded_file(file_obj, "notes")
    except ValueError as err:
        return jsonify({"error": str(err)}), 400

    note = StudyNote(
        class_id=class_id,
        faculty_id=faculty_id,
        title=title,
        description=description,
        file_path=file_path,
        file_name=file_name,
    )
    db.session.add(note)
    _emit_notifications(
        recipients=[("student", sid) for sid in _enrolled_student_ids(class_id)],
        category="note",
        title=f"New Study Material — {assigned_map[class_id]}",
        message=f"'{title}' ({file_name}) has been uploaded for your class.",
        link_url=f"/student/classes/{class_id}#notes",
        class_id=class_id,
    )
    db.session.commit()
    return jsonify({"message": "Study note uploaded successfully.", "id": note.id}), 201


@app.route("/api/faculty/notes/<int:note_id>", methods=["DELETE"])
@role_required("faculty")
def faculty_note_delete(note_id):
    faculty_id = session["user_id"]
    note = StudyNote.query.filter_by(id=note_id, faculty_id=faculty_id).first()
    if not note:
        return jsonify({"error": "Study note not found."}), 404
    _remove_uploaded_file(note.file_path)
    db.session.delete(note)
    db.session.commit()
    return jsonify({"message": "Study note deleted successfully."})


# --- FACULTY CLASS EXAMS (CREATE ONCE, ENTER MARKS PER STUDENT) ---

def _ensure_class_exams_backfilled(class_id, faculty_id):
    """Ensure any legacy ExamMark rows for this class have a corresponding ClassExam entry."""
    existing = {
        e.exam_name.strip().lower(): e
        for e in ClassExam.query.filter_by(class_id=class_id).all()
    }
    marks = ExamMark.query.filter_by(class_id=class_id, faculty_id=faculty_id).order_by(ExamMark.id.asc()).all()
    created_any = False
    for m in marks:
        key = (m.exam_name or "").strip().lower()
        if key and key not in existing:
            ex = ClassExam(
                class_id=class_id,
                faculty_id=faculty_id,
                exam_name=m.exam_name.strip(),
                max_marks=m.max_marks or 100.0,
            )
            db.session.add(ex)
            existing[key] = ex
            created_any = True
    if created_any:
        db.session.commit()


@app.route("/api/faculty/exams", methods=["GET", "POST"])
@role_required("faculty")
def faculty_class_exams():
    faculty_id = session["user_id"]
    assigned_classes = {c.id: c for c in _get_faculty_classes(faculty_id)}

    if request.method == "GET":
        class_id = _parse_int(request.args.get("class_id"))
        if class_id is not None:
            if class_id not in assigned_classes:
                return jsonify({"error": "You can only view exams for classes assigned to you."}), 403
            _ensure_class_exams_backfilled(class_id, faculty_id)
            exams = ClassExam.query.filter_by(class_id=class_id).order_by(ClassExam.id.desc()).all()
        else:
            for cid in assigned_classes:
                _ensure_class_exams_backfilled(cid, faculty_id)
            exams = ClassExam.query.filter(
                ClassExam.class_id.in_(list(assigned_classes.keys())) if assigned_classes else False
            ).order_by(ClassExam.id.desc()).all()

        result = []
        for ex in exams:
            total_students = ClassStudent.query.filter_by(class_id=ex.class_id).count()
            evaluated_count = ExamMark.query.filter(
                ExamMark.class_id == ex.class_id,
                db.func.lower(ExamMark.exam_name) == ex.exam_name.strip().lower(),
            ).count()
            cls_obj = assigned_classes.get(ex.class_id)
            result.append({
                "id": ex.id,
                "class_id": ex.class_id,
                "class_code": cls_obj.class_code if cls_obj else "",
                "subject_name": cls_obj.class_name if cls_obj else "",
                "exam_name": ex.exam_name,
                "max_marks": ex.max_marks,
                "evaluated_count": evaluated_count,
                "total_students": total_students,
                "created_at": ex.created_at,
            })
        return jsonify(result)

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    exam_name = (data.get("exam_name") or "").strip()
    max_marks = _parse_float(data.get("max_marks"))

    if not class_id or not exam_name or max_marks is None:
        return jsonify({"error": "Class, exam name, and full marks are required."}), 400
    if class_id not in assigned_classes:
        return jsonify({"error": "You can only create exams for classes assigned to you."}), 403
    if max_marks <= 0:
        return jsonify({"error": "Full marks must be greater than 0."}), 400

    dup = ClassExam.query.filter(
        ClassExam.class_id == class_id,
        db.func.lower(ClassExam.exam_name) == exam_name.lower(),
    ).first()
    if dup:
        return jsonify({"error": f"An exam named '{dup.exam_name}' already exists for this class."}), 409

    ex = ClassExam(
        class_id=class_id,
        faculty_id=faculty_id,
        exam_name=exam_name,
        max_marks=max_marks,
    )
    db.session.add(ex)
    db.session.commit()
    return jsonify({
        "message": f"Exam '{ex.exam_name}' (Full Marks: {ex.max_marks:g}) created successfully.",
        "id": ex.id,
        "exam": {
            "id": ex.id,
            "class_id": ex.class_id,
            "exam_name": ex.exam_name,
            "max_marks": ex.max_marks,
            "evaluated_count": 0,
            "total_students": ClassStudent.query.filter_by(class_id=ex.class_id).count(),
            "created_at": ex.created_at,
        },
    }), 201


@app.route("/api/faculty/exams/<int:exam_id>", methods=["PUT", "DELETE"])
@role_required("faculty")
def faculty_class_exam_item(exam_id):
    faculty_id = session["user_id"]
    assigned_ids = {c.id for c in _get_faculty_classes(faculty_id)}
    ex = ClassExam.query.get(exam_id)
    if not ex or ex.class_id not in assigned_ids:
        return jsonify({"error": "Exam not found."}), 404

    if request.method == "DELETE":
        old_marks = ExamMark.query.filter(
            ExamMark.class_id == ex.class_id,
            db.func.lower(ExamMark.exam_name) == ex.exam_name.strip().lower(),
        ).all()
        for m in old_marks:
            _remove_uploaded_file(m.copy_file_path)
            db.session.delete(m)
        db.session.delete(ex)
        db.session.commit()
        return jsonify({"message": f"Exam '{ex.exam_name}' and its recorded marks were deleted."})

    data = request.get_json(silent=True) or {}
    new_name = (data.get("exam_name") or "").strip()
    new_max = _parse_float(data.get("max_marks"))
    if not new_name or new_max is None or new_max <= 0:
        return jsonify({"error": "Valid exam name and full marks (> 0) are required."}), 400

    dup = ClassExam.query.filter(
        ClassExam.class_id == ex.class_id,
        db.func.lower(ClassExam.exam_name) == new_name.lower(),
        ClassExam.id != ex.id,
    ).first()
    if dup:
        return jsonify({"error": f"Another exam named '{dup.exam_name}' already exists for this class."}), 409

    linked_marks = ExamMark.query.filter(
        ExamMark.class_id == ex.class_id,
        db.func.lower(ExamMark.exam_name) == ex.exam_name.strip().lower(),
    ).all()
    if any(m.marks_obtained > new_max for m in linked_marks):
        return jsonify({"error": f"Cannot lower full marks to {new_max:g} because one or more students already have higher marks recorded."}), 400

    for m in linked_marks:
        m.exam_name = new_name
        m.max_marks = new_max
    ex.exam_name = new_name
    ex.max_marks = new_max
    db.session.commit()
    return jsonify({"message": f"Exam '{ex.exam_name}' updated successfully."})


# --- FACULTY EXAM MARKS & EXAM COPIES ---

@app.route("/api/faculty/exam-marks", methods=["GET", "POST"])
@role_required("faculty")
def faculty_exam_marks():
    faculty_id = session["user_id"]
    assigned_objs = {c.id: c for c in _get_faculty_classes(faculty_id)}
    assigned_map = {cid: f"{c.class_code} - {c.class_name}" for cid, c in assigned_objs.items()}

    if request.method == "GET":
        rows = ExamMark.query.filter_by(faculty_id=faculty_id).order_by(ExamMark.id.desc()).all()
        student_map = {s.id: s.name for s in Student.query.all()}
        exam_lookup = {
            (ex.class_id, ex.exam_name.strip().lower()): ex.id
            for ex in ClassExam.query.filter(
                ClassExam.class_id.in_(list(assigned_objs.keys())) if assigned_objs else False
            ).all()
        }
        return jsonify([
            {
                "id": m.id,
                "exam_id": exam_lookup.get((m.class_id, (m.exam_name or "").strip().lower())),
                "class_id": m.class_id,
                "class_label": assigned_map.get(m.class_id, f"Class #{m.class_id}"),
                "student_id": m.student_id,
                "student_name": student_map.get(m.student_id, f"Student #{m.student_id}"),
                "exam_name": m.exam_name,
                "subject": m.subject,
                "marks_obtained": m.marks_obtained,
                "max_marks": m.max_marks,
                "percentage": round((m.marks_obtained / m.max_marks) * 100, 1) if m.max_marks else 0.0,
                "remarks": m.remarks or "",
                "copy_file_name": m.copy_file_name or "",
                "copy_file_url": f"/uploads/{m.copy_file_path}" if m.copy_file_path else "",
                "updated_at": m.updated_at,
            }
            for m in rows
        ])

    class_id = _parse_int(request.form.get("class_id"))
    exam_id = _parse_int(request.form.get("exam_id"))
    student_id = _parse_int(request.form.get("student_id"))
    marks_obtained = _parse_float(request.form.get("marks_obtained"))
    remarks = (request.form.get("remarks") or "").strip() or None

    if not class_id or class_id not in assigned_objs:
        return jsonify({"error": "You can only enter marks for classes assigned to you."}), 403

    cls_obj = assigned_objs[class_id]
    # Resolve exam_name and max_marks from created ClassExam (preferred) or form fallback
    if exam_id:
        ex = ClassExam.query.filter_by(id=exam_id, class_id=class_id).first()
        if not ex:
            return jsonify({"error": "Selected exam not found for this class. Please create an exam first."}), 404
        exam_name = ex.exam_name
        max_marks = ex.max_marks
    else:
        exam_name = (request.form.get("exam_name") or "").strip()
        max_marks = _parse_float(request.form.get("max_marks"))

    # Automatically identify subject from the assigned class/subject context
    subject = (request.form.get("subject") or "").strip() or cls_obj.class_name or cls_obj.class_code

    if not student_id or not exam_name or marks_obtained is None or max_marks is None:
        return jsonify({"error": "Exam, student, and marks obtained are required."}), 400
    if max_marks <= 0 or marks_obtained < 0 or marks_obtained > max_marks:
        return jsonify({"error": f"Marks obtained must be between 0 and full marks ({max_marks:g})."}), 400
    if not ClassStudent.query.filter_by(class_id=class_id, student_id=student_id).first():
        return jsonify({"error": "Selected student is not enrolled in this class."}), 400

    # Ensure exam record exists in ClassExam (if created via legacy form fields)
    if not exam_id:
        ex_rec = ClassExam.query.filter(
            ClassExam.class_id == class_id,
            db.func.lower(ClassExam.exam_name) == exam_name.lower(),
        ).first()
        if not ex_rec:
            db.session.add(ClassExam(class_id=class_id, faculty_id=faculty_id, exam_name=exam_name, max_marks=max_marks))

    existing_mark = ExamMark.query.filter(
        ExamMark.class_id == class_id,
        ExamMark.student_id == student_id,
        db.func.lower(ExamMark.exam_name) == exam_name.lower(),
    ).first()
    if existing_mark:
        return jsonify({"error": f"Marks for this student in '{exam_name}' are already recorded. Use Edit to update them."}), 409

    try:
        copy_path, copy_name = _save_uploaded_file(request.files.get("exam_copy"), "exam_copies")
    except ValueError as err:
        return jsonify({"error": str(err)}), 400

    mark = ExamMark(
        class_id=class_id,
        student_id=student_id,
        faculty_id=faculty_id,
        exam_name=exam_name,
        subject=subject,
        marks_obtained=marks_obtained,
        max_marks=max_marks,
        remarks=remarks,
        copy_file_path=copy_path,
        copy_file_name=copy_name,
    )
    db.session.add(mark)
    copy_note = " Checked copy uploaded." if copy_name else ""
    _emit_notifications(
        recipients=[("student", student_id)],
        category="exam_mark",
        title=f"Exam Marks Published — {exam_name}",
        message=f"Your marks for {subject} ({exam_name}): {marks_obtained:g} / {max_marks:g}.{copy_note}",
        link_url=f"/student/classes/{class_id}#marks",
        class_id=class_id,
    )
    db.session.commit()
    return jsonify({"message": "Exam mark saved successfully.", "id": mark.id}), 201


@app.route("/api/faculty/exam-marks/<int:mark_id>", methods=["PUT", "DELETE"])
@role_required("faculty")
def faculty_exam_mark_item(mark_id):
    faculty_id = session["user_id"]
    mark = ExamMark.query.filter_by(id=mark_id, faculty_id=faculty_id).first()
    if not mark:
        return jsonify({"error": "Exam mark entry not found."}), 404

    if request.method == "DELETE":
        _remove_uploaded_file(mark.copy_file_path)
        db.session.delete(mark)
        db.session.commit()
        return jsonify({"message": "Exam mark entry deleted."})

    exam_id = _parse_int(request.form.get("exam_id"))
    if exam_id:
        ex = ClassExam.query.filter_by(id=exam_id, class_id=mark.class_id).first()
        if not ex:
            return jsonify({"error": "Selected exam not found for this class."}), 404
        exam_name = ex.exam_name
        max_marks = ex.max_marks
    else:
        exam_name = (request.form.get("exam_name") or mark.exam_name).strip()
        max_marks = _parse_float(request.form.get("max_marks"))
        if max_marks is None:
            max_marks = mark.max_marks

    cls_obj = CollegeClass.query.get(mark.class_id)
    subject = (request.form.get("subject") or "").strip() or mark.subject or (cls_obj.class_name if cls_obj else "")
    marks_obtained = _parse_float(request.form.get("marks_obtained"))

    if not exam_name or marks_obtained is None or max_marks is None:
        return jsonify({"error": "Exam and marks obtained are required."}), 400
    if max_marks <= 0 or marks_obtained < 0 or marks_obtained > max_marks:
        return jsonify({"error": f"Marks obtained must be between 0 and full marks ({max_marks:g})."}), 400

    uploaded_copy = request.files.get("exam_copy")
    if uploaded_copy and uploaded_copy.filename:
        try:
            new_path, new_name = _save_uploaded_file(uploaded_copy, "exam_copies")
        except ValueError as err:
            return jsonify({"error": str(err)}), 400
        _remove_uploaded_file(mark.copy_file_path)
        mark.copy_file_path = new_path
        mark.copy_file_name = new_name

    mark.exam_name = exam_name
    mark.subject = subject
    mark.marks_obtained = marks_obtained
    mark.max_marks = max_marks
    mark.remarks = (request.form.get("remarks") or "").strip() or None
    mark.updated_at = datetime.now().strftime("%Y-%m-%d %H:%M")
    db.session.commit()
    return jsonify({"message": "Exam mark updated successfully."})


# --- FACULTY CLASS NOTICES (TO STUDENTS) & ADMIN NOTICES ---

@app.route("/api/faculty/notices", methods=["GET", "POST"])
@role_required("faculty")
def faculty_class_notices():
    faculty_id = session["user_id"]
    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in _get_faculty_classes(faculty_id)}

    if request.method == "GET":
        rows = Notice.query.filter_by(faculty_id=faculty_id).order_by(Notice.id.desc()).all()
        return jsonify([
            {
                "id": n.id,
                "class_id": n.class_id,
                "class_label": assigned_map.get(n.class_id, f"Class #{n.class_id}") if n.class_id else "General",
                "title": n.title,
                "content": n.content,
                "created_at": n.created_at,
            }
            for n in rows
        ])

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    title = (data.get("title") or "").strip()
    content = (data.get("content") or "").strip()

    if not class_id or not title or not content:
        return jsonify({"error": "Class, notice title, and content are required."}), 400
    if class_id not in assigned_map:
        return jsonify({"error": "You can only publish notices for classes assigned to you."}), 403

    notice = Notice(
        title=title,
        content=content,
        target_audience=f"Class: {assigned_map[class_id]}",
        class_id=class_id,
        faculty_id=faculty_id,
        posted_by=f"Faculty ({session.get('username', 'Faculty')})",
    )
    db.session.add(notice)
    preview = content if len(content) <= 140 else f"{content[:137]}..."
    _emit_notifications(
        recipients=[("student", sid) for sid in _enrolled_student_ids(class_id)],
        category="notice",
        title=f"Class Notice ({assigned_map[class_id]}): {title}",
        message=preview,
        link_url=f"/student/classes/{class_id}#notices",
        class_id=class_id,
    )
    db.session.commit()
    return jsonify({"message": "Class notice published successfully.", "id": notice.id}), 201


@app.route("/api/faculty/notices/<int:notice_id>", methods=["PUT", "DELETE"])
@role_required("faculty")
def faculty_class_notice_item(notice_id):
    faculty_id = session["user_id"]
    notice = Notice.query.filter_by(id=notice_id, faculty_id=faculty_id).first()
    if not notice:
        return jsonify({"error": "Notice not found."}), 404

    if request.method == "DELETE":
        db.session.delete(notice)
        db.session.commit()
        return jsonify({"message": "Class notice deleted."})

    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in _get_faculty_classes(faculty_id)}
    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    title = (data.get("title") or "").strip()
    content = (data.get("content") or "").strip()

    if not class_id or not title or not content:
        return jsonify({"error": "Class, notice title, and content are required."}), 400
    if class_id not in assigned_map:
        return jsonify({"error": "Selected class is not assigned to you."}), 403

    notice.class_id = class_id
    notice.target_audience = f"Class: {assigned_map[class_id]}"
    notice.title = title
    notice.content = content
    db.session.commit()
    return jsonify({"message": "Class notice updated."})


def _serialize_admin_notices_for_faculty(faculty_id=None):
    rows = Notice.query.filter(
        Notice.faculty_id.is_(None),
        Notice.target_audience.in_(["All", "Faculty"])
    ).order_by(Notice.id.desc()).all()

    items = [
        {
            "id": n.id,
            "title": n.title,
            "content": n.content,
            "target_audience": n.target_audience,
            "posted_by": n.posted_by or "Admin",
            "created_at": n.created_at,
            "is_timetable": False,
            "is_exam_schedule": False,
            "timetable_url": "",
            "affected_date": "",
            "is_read": True,
        }
        for n in rows
    ]

    if faculty_id is not None:
        tt_notifs = TimetableNotification.query.filter_by(
            recipient_role="faculty",
            recipient_id=faculty_id,
        ).order_by(TimetableNotification.id.desc()).limit(30).all()

        for t in tt_notifs:
            eff_date = (t.affected_date or "").strip()
            is_exam_notif = t.change_type in {"exam_published", "exam_update"}
            if is_exam_notif:
                tt_url = "/faculty/timetable#exam-schedule"
                aud_label = f"Exam Schedule ({t.section_code})" if t.section_code else "Exam Schedule"
            else:
                tt_url = f"/faculty/timetable?date={eff_date}" if _is_iso_date(eff_date) else "/faculty/timetable"
                aud_label = f"Timetable ({t.section_code})" if t.section_code else "Timetable"
            items.append({
                "id": f"tt-{t.id}",
                "notif_id": t.id,
                "title": t.title,
                "content": t.message,
                "target_audience": aud_label,
                "posted_by": "Administration",
                "created_at": t.created_at,
                "is_timetable": True,
                "is_exam_schedule": is_exam_notif,
                "timetable_url": tt_url,
                "affected_date": eff_date,
                "is_read": t.is_read,
            })

    items.sort(
        key=lambda x: (
            x.get("created_at") or "",
            x.get("notif_id") if x.get("notif_id") is not None else (x.get("id") if isinstance(x.get("id"), int) else 0),
        ),
        reverse=True,
    )
    return items


@app.route("/api/faculty/admin-notices", methods=["GET"])
@role_required("faculty")
def faculty_admin_notices():
    return jsonify(_serialize_admin_notices_for_faculty(session["user_id"]))


# ==============================
# STUDENT DASHBOARD & API ROUTES
# ==============================

def _get_student_classes(student_id):
    enrolls = ClassStudent.query.filter_by(student_id=student_id).all()
    class_ids = [e.class_id for e in enrolls]
    if not class_ids:
        return []
    return CollegeClass.query.filter(CollegeClass.id.in_(class_ids)).order_by(CollegeClass.id.asc()).all()


@app.route("/student-dashboard")
@role_required("student")
def student_dashboard():
    enrolled_classes = _get_student_classes(session["user_id"])
    return render_template(
        "student.html",
        username=session.get("username", "Student"),
        enrolled_classes=enrolled_classes,
    )


@app.route("/student/classes/<int:class_id>")
@role_required("student")
def student_class_workspace(class_id):
    student_id = session["user_id"]
    enrollment = ClassStudent.query.filter_by(class_id=class_id, student_id=student_id).first()
    if not enrollment:
        flash("You are not enrolled in this class.", "danger")
        return redirect(url_for("student_dashboard"))

    cls = CollegeClass.query.get(class_id)
    if not cls:
        flash("Class not found.", "danger")
        return redirect(url_for("student_dashboard"))

    faculty = Faculty.query.get(cls.faculty_id) if cls.faculty_id else None
    enrolled_classes = _get_student_classes(student_id)
    return render_template(
        "student_class.html",
        username=session.get("username", "Student"),
        current_class=cls,
        faculty_name=faculty.name if faculty else "Unassigned",
        enrolled_classes=enrolled_classes,
    )


@app.route("/student/notices")
@role_required("student")
def student_notices_page():
    enrolled_classes = _get_student_classes(session["user_id"])
    return render_template(
        "student_notices.html",
        username=session.get("username", "Student"),
        enrolled_classes=enrolled_classes,
    )


@app.route("/student/routines")
@role_required("student")
def student_routines_page():
    enrolled_classes = _get_student_classes(session["user_id"])
    return render_template(
        "student_routines.html",
        username=session.get("username", "Student"),
        enrolled_classes=enrolled_classes,
    )


@app.route("/api/student/overview", methods=["GET"])
@role_required("student")
def student_overview():
    student_id = session["user_id"]
    student = Student.query.get(student_id)
    enrolled_classes = _get_student_classes(student_id)
    class_ids = [c.id for c in enrolled_classes]
    faculty_map = {f.id: f.name for f in Faculty.query.all()}

    att_records = Attendance.query.filter_by(student_id=student_id).all()
    total_att = len(att_records)
    present_att = sum(1 for r in att_records if r.status == "Present")
    att_pct = round((present_att / total_att) * 100, 1) if total_att else 0.0

    total_assignments = Assignment.query.filter(Assignment.class_id.in_(class_ids)).count() if class_ids else 0
    submitted_count = AssignmentSubmission.query.filter_by(student_id=student_id).count()
    notes_count = StudyNote.query.filter(StudyNote.class_id.in_(class_ids)).count() if class_ids else 0
    marks_count = ExamMark.query.filter_by(student_id=student_id).count()

    merged_admin_notices = _serialize_admin_notices_for_student(student_id)

    return jsonify({
        "profile": {
            "id": student.id,
            "name": student.name,
            "email": student.email,
            "department": student.department or "",
            "academic_year": student.academic_year or "",
            "year": student.year,
            "semester": student.semester,
            "section": student.section or "",
            "phoneno": "" if student.phoneno is None else str(student.phoneno),
        } if student else {},
        "counts": {
            "classes": len(enrolled_classes),
            "attendance_rate": att_pct,
            "assignments": total_assignments,
            "submitted_assignments": submitted_count,
            "notes": notes_count,
            "exam_marks": marks_count,
            "notices": len(merged_admin_notices),
        },
        "classes": [
            {
                "id": c.id,
                "class_code": c.class_code,
                "class_name": c.class_name,
                "department": c.department or "",
                "semester": c.semester,
                "room_no": c.room_no or "",
                "faculty_name": faculty_map.get(c.faculty_id, "Unassigned") if c.faculty_id else "Unassigned",
            }
            for c in enrolled_classes
        ],
        "recent_notices": merged_admin_notices[:3],
    })


# --- STUDENT ATTENDANCE (VIEW ONLY) ---

@app.route("/api/student/attendance", methods=["GET"])
@role_required("student")
def student_attendance():
    student_id = session["user_id"]
    enrolled_classes = _get_student_classes(student_id)
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in enrolled_classes}

    class_id = _parse_int(request.args.get("class_id"))
    date_filter = (request.args.get("date") or "").strip()

    query = Attendance.query.filter_by(student_id=student_id)
    if class_id is not None:
        query = query.filter_by(class_id=class_id)
    if date_filter:
        query = query.filter_by(date=date_filter)

    records = query.order_by(Attendance.date.desc(), Attendance.id.desc()).all()
    total = len(records)
    present = sum(1 for r in records if r.status == "Present")
    absent = sum(1 for r in records if r.status == "Absent")
    percentage = round((present / total) * 100, 1) if total else 0.0

    # Class-wise summary
    by_class = {}
    for r in records:
        entry = by_class.setdefault(r.class_id, {
            "class_id": r.class_id,
            "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
            "present": 0,
            "absent": 0,
            "total": 0,
        })
        entry["total"] += 1
        if r.status == "Present":
            entry["present"] += 1
        elif r.status == "Absent":
            entry["absent"] += 1

    class_summary = []
    for entry in by_class.values():
        entry["percentage"] = round((entry["present"] / entry["total"]) * 100, 1) if entry["total"] else 0.0
        class_summary.append(entry)

    return jsonify({
        "stats": {
            "total": total,
            "present": present,
            "absent": absent,
            "percentage": percentage,
        },
        "class_summary": class_summary,
        "records": [
            {
                "id": r.id,
                "class_id": r.class_id,
                "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
                "date": r.date,
                "status": r.status,
                "marked_by": r.marked_by or "Faculty",
            }
            for r in records
        ],
    })


# --- STUDENT ASSIGNMENTS (VIEW & SUBMIT) ---

@app.route("/api/student/assignments", methods=["GET"])
@role_required("student")
def student_assignments():
    student_id = session["user_id"]
    enrolled_classes = _get_student_classes(student_id)
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in enrolled_classes}
    class_ids = list(class_map.keys())
    if not class_ids:
        return jsonify([])

    faculty_map = {f.id: f.name for f in Faculty.query.all()}
    assignments = Assignment.query.filter(Assignment.class_id.in_(class_ids)).order_by(Assignment.id.desc()).all()
    submissions = {
        sub.assignment_id: sub
        for sub in AssignmentSubmission.query.filter_by(student_id=student_id).all()
    }

    result = []
    for a in assignments:
        sub = submissions.get(a.id)
        result.append({
            "id": a.id,
            "class_id": a.class_id,
            "class_label": class_map.get(a.class_id, f"Class #{a.class_id}"),
            "faculty_name": faculty_map.get(a.faculty_id, "Faculty"),
            "title": a.title,
            "description": a.description or "",
            "due_date": a.due_date or "",
            "file_name": a.file_name or "",
            "file_url": f"/uploads/{a.file_path}" if a.file_path else "",
            "created_at": a.created_at,
            "submitted": sub is not None,
            "submission": {
                "id": sub.id,
                "note": sub.note or "",
                "file_name": sub.file_name or "",
                "file_url": f"/uploads/{sub.file_path}" if sub.file_path else "",
                "submitted_at": sub.submitted_at,
            } if sub else None,
        })
    return jsonify(result)


@app.route("/api/student/assignments/<int:assignment_id>/submit", methods=["POST"])
@role_required("student")
def student_submit_assignment(assignment_id):
    student_id = session["user_id"]
    assignment = Assignment.query.get(assignment_id)
    if not assignment:
        return jsonify({"error": "Assignment not found."}), 404

    if not ClassStudent.query.filter_by(class_id=assignment.class_id, student_id=student_id).first():
        return jsonify({"error": "You are not enrolled in this assignment's class."}), 403

    note = (request.form.get("note") or "").strip() or None
    file_obj = request.files.get("file")

    existing = AssignmentSubmission.query.filter_by(
        assignment_id=assignment_id, student_id=student_id
    ).first()

    if not note and (not file_obj or not file_obj.filename) and not (existing and existing.file_path):
        return jsonify({"error": "Please upload a submission file or enter submission notes."}), 400

    new_path, new_name = None, None
    if file_obj and file_obj.filename:
        try:
            new_path, new_name = _save_uploaded_file(file_obj, "submissions")
        except ValueError as err:
            return jsonify({"error": str(err)}), 400

    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
    if existing:
        if new_path:
            _remove_uploaded_file(existing.file_path)
            existing.file_path = new_path
            existing.file_name = new_name
        existing.note = note
        existing.submitted_at = now_str
        db.session.commit()
        return jsonify({"message": "Assignment submission updated successfully."})

    submission = AssignmentSubmission(
        assignment_id=assignment_id,
        student_id=student_id,
        note=note,
        file_path=new_path,
        file_name=new_name,
        submitted_at=now_str,
    )
    db.session.add(submission)
    stu_name = session.get("username", f"Student #{student_id}")
    if assignment.faculty_id:
        _emit_notifications(
            recipients=[("faculty", assignment.faculty_id)],
            category="submission",
            title=f"Assignment Submitted — {assignment.title}",
            message=f"{stu_name} submitted '{assignment.title}'.",
            link_url=f"/faculty/classes/{assignment.class_id}#assignments",
            class_id=assignment.class_id,
        )
    db.session.commit()
    return jsonify({"message": "Assignment submitted successfully.", "id": submission.id}), 201


# --- STUDENT NOTES ---

@app.route("/api/student/notes", methods=["GET"])
@role_required("student")
def student_notes():
    student_id = session["user_id"]
    enrolled_classes = _get_student_classes(student_id)
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in enrolled_classes}
    class_ids = list(class_map.keys())
    if not class_ids:
        return jsonify([])

    faculty_map = {f.id: f.name for f in Faculty.query.all()}
    notes = StudyNote.query.filter(StudyNote.class_id.in_(class_ids)).order_by(StudyNote.id.desc()).all()
    return jsonify([
        {
            "id": n.id,
            "class_id": n.class_id,
            "class_label": class_map.get(n.class_id, f"Class #{n.class_id}"),
            "faculty_name": faculty_map.get(n.faculty_id, "Faculty"),
            "title": n.title,
            "description": n.description or "",
            "file_name": n.file_name,
            "file_url": f"/uploads/{n.file_path}",
            "uploaded_at": n.uploaded_at,
        }
        for n in notes
    ])


# --- STUDENT EXAM MARKS & EXAM COPIES ---

@app.route("/api/student/exam-marks", methods=["GET"])
@role_required("student")
def student_exam_marks():
    student_id = session["user_id"]
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in CollegeClass.query.all()}
    faculty_map = {f.id: f.name for f in Faculty.query.all()}
    marks = ExamMark.query.filter_by(student_id=student_id).order_by(ExamMark.id.desc()).all()
    return jsonify([
        {
            "id": m.id,
            "class_id": m.class_id,
            "class_label": class_map.get(m.class_id, f"Class #{m.class_id}"),
            "faculty_name": faculty_map.get(m.faculty_id, "Faculty"),
            "exam_name": m.exam_name,
            "subject": m.subject,
            "marks_obtained": m.marks_obtained,
            "max_marks": m.max_marks,
            "percentage": round((m.marks_obtained / m.max_marks) * 100, 1) if m.max_marks else 0.0,
            "remarks": m.remarks or "",
            "copy_file_name": m.copy_file_name or "",
            "copy_file_url": f"/uploads/{m.copy_file_path}" if m.copy_file_path else "",
            "updated_at": m.updated_at,
        }
        for m in marks
    ])


# --- STUDENT NOTICES (STRICT SEPARATION: ADMIN vs CLASS FACULTY) ---

def _is_iso_date(val):
    if not val or len(str(val).strip()) != 10:
        return False
    try:
        datetime.strptime(str(val).strip(), "%Y-%m-%d")
        return True
    except ValueError:
        return False


def _serialize_admin_notices_for_student(student_id=None):
    admin_notices = Notice.query.filter(
        Notice.faculty_id.is_(None),
        Notice.target_audience.in_(["All", "Students"])
    ).order_by(Notice.id.desc()).all()

    items = [
        {
            "id": n.id,
            "title": n.title,
            "content": n.content,
            "source": "Admin",
            "class_id": None,
            "class_label": "",
            "target_audience": n.target_audience,
            "posted_by": n.posted_by or "Admin",
            "created_at": n.created_at,
            "is_timetable": False,
            "timetable_url": "",
            "affected_date": "",
            "is_read": True,
        }
        for n in admin_notices
    ]

    if student_id is not None:
        tt_notifs = TimetableNotification.query.filter_by(
            recipient_role="student",
            recipient_id=student_id,
        ).order_by(TimetableNotification.id.desc()).limit(30).all()

        for t in tt_notifs:
            eff_date = (t.affected_date or "").strip()
            is_exam_notif = t.change_type in {"exam_published", "exam_update"}
            if is_exam_notif:
                tt_url = "/student/routines#exam-routine"
                aud_label = f"Exam Schedule ({t.section_code})" if t.section_code else "Exam Schedule"
            else:
                tt_url = f"/student/routines?date={eff_date}" if _is_iso_date(eff_date) else "/student/routines"
                aud_label = f"Timetable ({t.section_code})" if t.section_code else "Timetable"
            items.append({
                "id": f"tt-{t.id}",
                "notif_id": t.id,
                "title": t.title,
                "content": t.message,
                "source": "Admin",
                "class_id": t.class_id,
                "class_label": t.section_code or "",
                "target_audience": aud_label,
                "posted_by": "Administration",
                "created_at": t.created_at,
                "is_timetable": True,
                "is_exam_schedule": is_exam_notif,
                "timetable_url": tt_url,
                "affected_date": eff_date,
                "is_read": t.is_read,
            })

    items.sort(
        key=lambda x: (
            x.get("created_at") or "",
            x.get("notif_id") if x.get("notif_id") is not None else (x.get("id") if isinstance(x.get("id"), int) else 0),
        ),
        reverse=True,
    )
    return items


def _serialize_class_notices_for_student(student_id, class_id):
    enrollment = ClassStudent.query.filter_by(class_id=class_id, student_id=student_id).first()
    if not enrollment:
        return None, 403

    cls = CollegeClass.query.get(class_id)
    if not cls:
        return None, 404

    if cls.faculty_id is None:
        return [], 200

    class_label = f"{cls.class_code} - {cls.class_name}"
    faculty_notices = Notice.query.filter(
        Notice.class_id == class_id,
        Notice.faculty_id == cls.faculty_id,
    ).order_by(Notice.id.desc()).all()

    return [
        {
            "id": n.id,
            "title": n.title,
            "content": n.content,
            "source": "Faculty",
            "class_id": n.class_id,
            "class_label": class_label,
            "target_audience": n.target_audience,
            "posted_by": n.posted_by or "Faculty",
            "created_at": n.created_at,
        }
        for n in faculty_notices
    ], 200


@app.route("/api/student/admin-notices", methods=["GET"])
@role_required("student")
def student_admin_notices():
    return jsonify(_serialize_admin_notices_for_student(session["user_id"]))


@app.route("/api/student/classes/<int:class_id>/notices", methods=["GET"])
@role_required("student")
def student_class_notices(class_id):
    data, status_code = _serialize_class_notices_for_student(session["user_id"], class_id)
    if status_code == 403:
        return jsonify({"error": "You are not enrolled in this class."}), 403
    if status_code == 404:
        return jsonify({"error": "Class not found."}), 404
    return jsonify(data)


@app.route("/api/student/notices", methods=["GET"])
@role_required("student")
def student_notices():
    class_id = _parse_int(request.args.get("class_id"))
    if class_id is not None:
        data, status_code = _serialize_class_notices_for_student(session["user_id"], class_id)
        if status_code == 403:
            return jsonify({"error": "You are not enrolled in this class."}), 403
        if status_code == 404:
            return jsonify({"error": "Class not found."}), 404
        return jsonify(data)

    # Default header / global notices endpoint returns ONLY Admin & Timetable notices
    return jsonify(_serialize_admin_notices_for_student(session["user_id"]))


# --- STUDENT ROUTINES (CLASS & EXAM) ---

@app.route("/api/student/routines", methods=["GET"])
@role_required("student")
def student_routines():
    student_id = session["user_id"]
    student = Student.query.get(student_id)
    enrolled_classes = _get_student_classes(student_id)
    enrolled_class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in enrolled_classes}
    enrolled_class_ids = set(enrolled_class_map.keys())

    all_classes = {c.id: c for c in CollegeClass.query.all()}
    all_class_map = {cid: f"{c.class_code} - {c.class_name}" for cid, c in all_classes.items()}
    faculty_map = {f.id: f.name for f in Faculty.query.all()}

    class_routines = (
        ClassRoutine.query.filter(ClassRoutine.class_id.in_(list(enrolled_class_ids))).order_by(
            ClassRoutine.day_of_week.asc(), ClassRoutine.start_time.asc()
        ).all()
        if enrolled_class_ids else []
    )

    # Admin-published exam routines strictly for this student's classes / department-semester & section
    stu_dept = (student.department or "").strip().lower() if student else ""
    stu_year = student.year if student else None
    stu_sem = student.semester if student else None
    stu_ay = (student.academic_year or "").strip().lower() if student else ""
    stu_sec = _norm_sec_key(student.section) if student else ""

    all_pub_exams = ExamRoutine.query.filter(
        db.or_(ExamRoutine.status == "Published", ExamRoutine.status.is_(None))
    ).order_by(ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc()).all()

    import json as _json
    exam_routines = []
    for ex in all_pub_exams:
        cls_obj = all_classes.get(ex.class_id) if ex.class_id else None
        ex_dept = (ex.department or (cls_obj.department if cls_obj else "") or "").strip().lower()
        ex_sem = ex.semester if ex.semester is not None else (cls_obj.semester if cls_obj else None)
        in_class = bool(ex.class_id and ex.class_id in enrolled_class_ids)
        matches_dept_sem = (
            bool(stu_dept and ex_dept and ex_dept == stu_dept)
            and stu_sem is not None
            and ex_sem == stu_sem
            and (ex.year is None or stu_year is None or ex.year == stu_year)
            and (not ex.academic_year or not stu_ay or ex.academic_year.strip().lower() == stu_ay)
        )
        if not (in_class or matches_dept_sem):
            continue
        ex_sec = _norm_sec_key(ex.section)
        if ex_sec and stu_sec != ex_sec:
            continue
        try:
            fac_ids = _json.loads(ex.faculty_ids_json or "[]")
        except (TypeError, ValueError):
            fac_ids = []
        fac_names = [faculty_map[int(fid)] for fid in fac_ids if int(fid) in faculty_map]
        exam_routines.append((ex, fac_names))

    return jsonify({
        "class_routines": [
            {
                "id": r.id,
                "class_id": r.class_id,
                "class_label": enrolled_class_map.get(r.class_id, f"Class #{r.class_id}"),
                "day_of_week": r.day_of_week,
                "start_time": r.start_time,
                "end_time": r.end_time,
                "subject": r.subject,
                "faculty_name": faculty_map.get(r.faculty_id, "Unassigned") if r.faculty_id else "Unassigned",
                "room_no": r.room_no or "",
            }
            for r in class_routines
        ],
        "exam_routines": [
            {
                "id": r.id,
                "batch_id": r.batch_id,
                "class_id": r.class_id,
                "class_label": all_class_map.get(r.class_id, f"{r.department or ''} Sem {r.semester or ''}".strip()) if r.class_id else f"{r.department or ''} Sem {r.semester or ''}".strip(),
                "exam_name": r.exam_name,
                "subject_code": r.subject_code or "",
                "subject": r.subject,
                "section": r.section or "All Sections",
                "exam_date": r.exam_date,
                "start_time": r.start_time,
                "end_time": r.end_time,
                "room_no": r.room_no or "",
                "faculty_names": fnames,
            }
            for r, fnames in exam_routines
        ],
    })


# ==============================
# UNIFIED DYNAMIC NOTIFICATIONS API (ALL ROLES)
# ==============================

def _user_notifications_query(role, user_id):
    q = UserNotification.query.filter_by(recipient_role=role)
    if role == "admin":
        q = q.filter(db.or_(UserNotification.recipient_id.is_(None), UserNotification.recipient_id == user_id))
    else:
        q = q.filter_by(recipient_id=user_id)
    return q


@app.route("/api/notifications", methods=["GET"])
@login_required
def list_user_notifications():
    role = session.get("role")
    user_id = session.get("user_id")
    unread_only = request.args.get("unread_only") in {"1", "true", "yes"}

    base_q = _user_notifications_query(role, user_id)
    unread_count = base_q.filter_by(is_read=False).count()

    q = base_q.filter_by(is_read=False) if unread_only else base_q
    rows = q.order_by(UserNotification.id.desc()).limit(30).all()

    return jsonify({
        "unread_count": unread_count,
        "notifications": [
            {
                "id": n.id,
                "category": n.category,
                "title": n.title,
                "message": n.message,
                "link_url": n.link_url or "",
                "class_id": n.class_id,
                "is_read": n.is_read,
                "read_at": n.read_at or "",
                "created_at": n.created_at,
            }
            for n in rows
        ],
    })


@app.route("/api/notifications/<int:notif_id>/read", methods=["POST"])
@login_required
def mark_single_notification_read(notif_id):
    role = session.get("role")
    user_id = session.get("user_id")
    notif = _user_notifications_query(role, user_id).filter_by(id=notif_id).first()
    if not notif:
        return jsonify({"error": "Notification not found."}), 404

    if not notif.is_read:
        notif.is_read = True
        notif.read_at = datetime.now().strftime("%Y-%m-%d %H:%M")
        # Keep TimetableNotification in sync when a timetable notification is clicked
        if notif.category in {"timetable", "absence"}:
            tq = TimetableNotification.query.filter_by(recipient_role=role, title=notif.title, is_read=False)
            if role != "admin":
                tq = tq.filter_by(recipient_id=user_id)
            tq.update({"is_read": True}, synchronize_session=False)
        db.session.commit()

    unread_count = _user_notifications_query(role, user_id).filter_by(is_read=False).count()
    return jsonify({"message": "Notification marked as read.", "unread_count": unread_count})


@app.route("/api/notifications/mark-all-read", methods=["POST"])
@login_required
def mark_all_notifications_read():
    role = session.get("role")
    user_id = session.get("user_id")
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M")

    _user_notifications_query(role, user_id).filter_by(is_read=False).update(
        {"is_read": True, "read_at": now_str}, synchronize_session=False
    )
    tq = TimetableNotification.query.filter_by(recipient_role=role, is_read=False)
    if role != "admin":
        tq = tq.filter_by(recipient_id=user_id)
    tq.update({"is_read": True}, synchronize_session=False)
    db.session.commit()
    return jsonify({"message": "All notifications marked as read.", "unread_count": 0})


# ==============================
# LOGOUT ROUTE
# ==============================

@app.route("/logout")
@login_required
def logout():

    session.clear()

    flash("You have been logged out successfully!", "success")

    return redirect(url_for("login"))


# ==============================
# HOME ROUTE
# ==============================

@app.route("/")
def home():
    return render_template("dashboard.html")


# Register Automatic Timetable Generator & Substitution routes
from timetable_routes import register_timetable_routes
register_timetable_routes(
    app=app,
    db=db,
    role_required=role_required,
    login_required=login_required,
    parse_int=_parse_int,
    models={
        "Admin": Admin,
        "Faculty": Faculty,
        "Student": Student,
        "Department": Department,
        "Classroom": Classroom,
        "CollegeClass": CollegeClass,
        "ClassStudent": ClassStudent,
        "ClassRoutine": ClassRoutine,
        "TimetableConfig": TimetableConfig,
        "TimetableSubjectAssignment": TimetableSubjectAssignment,
        "FacultyAvailability": FacultyAvailability,
        "TimetableEntry": TimetableEntry,
        "FacultyAbsence": FacultyAbsence,
        "TimetableOverride": TimetableOverride,
        "TimetableNotification": TimetableNotification,
        "UserNotification": UserNotification,
    },
    emit_notifications=_emit_notifications,
)


# Register Dedicated Examination Schedule Management routes
from exam_routes import register_exam_routes
register_exam_routes(
    app=app,
    db=db,
    role_required=role_required,
    parse_int=_parse_int,
    models={
        "Faculty": Faculty,
        "Student": Student,
        "Classroom": Classroom,
        "CollegeClass": CollegeClass,
        "ClassStudent": ClassStudent,
        "ExamScheduleBatch": ExamScheduleBatch,
        "ExamRoutine": ExamRoutine,
        "TimetableNotification": TimetableNotification,
        "UserNotification": UserNotification,
    },
    emit_notifications=_emit_notifications,
)


# ==============================
# RUN APPLICATION
# ==============================

def _ensure_student_section_columns():
    """Ensure SQLite student & exam_routine tables have all latest columns on existing databases."""
    try:
        from sqlalchemy import inspect, text
        insp = inspect(db.engine)
        tables = set(insp.get_table_names())
        if "student" in tables:
            cols = {c["name"] for c in insp.get_columns("student")}
            if "academic_year" not in cols:
                db.session.execute(text("ALTER TABLE student ADD COLUMN academic_year VARCHAR(30)"))
            if "section" not in cols:
                db.session.execute(text("ALTER TABLE student ADD COLUMN section VARCHAR(30)"))
        if "exam_routine" in tables:
            ecols = {c["name"] for c in insp.get_columns("exam_routine")}
            for col_name, col_def in [
                ("batch_id", "INTEGER"),
                ("subject_code", "VARCHAR(50)"),
                ("academic_year", "VARCHAR(30)"),
                ("department", "VARCHAR(100)"),
                ("year", "INTEGER"),
                ("semester", "INTEGER"),
                ("section", "VARCHAR(30)"),
                ("faculty_ids_json", "TEXT NOT NULL DEFAULT '[]'"),
                ("notes", "TEXT"),
                ("status", "VARCHAR(20) NOT NULL DEFAULT 'Published'"),
                ("updated_at", "VARCHAR(30)"),
            ]:
                if col_name not in ecols:
                    db.session.execute(text(f"ALTER TABLE exam_routine ADD COLUMN {col_name} {col_def}"))
        db.session.commit()
    except Exception:
        db.session.rollback()


if __name__ == "__main__":
    with app.app_context():
        db.create_all()
        _ensure_student_section_columns()

    print("Campus OS database tables created successfully!")

    debug_mode = os.getenv("DEBUG", "False").lower() == "true"
    app.run(debug=debug_mode)
