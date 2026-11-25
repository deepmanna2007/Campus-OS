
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
    year = db.Column(db.Integer, nullable=True)
    semester = db.Column(db.Integer, nullable=True)
    phoneno = db.Column(db.String(20), nullable=True)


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


class ExamRoutine(db.Model):
    __tablename__ = "exam_routine"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    exam_name = db.Column(db.String(120), nullable=False)
    subject = db.Column(db.String(120), nullable=False)
    exam_date = db.Column(db.String(20), nullable=False)
    start_time = db.Column(db.String(10), nullable=False)
    end_time = db.Column(db.String(10), nullable=False)
    room_no = db.Column(db.String(50), nullable=True)


class Attendance(db.Model):
    __tablename__ = "attendance"

    id = db.Column(db.Integer, primary_key=True)
    class_id = db.Column(db.Integer, db.ForeignKey("college_class.id", ondelete="CASCADE"), nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("student.id", ondelete="CASCADE"), nullable=False)
    date = db.Column(db.String(20), nullable=False)
    status = db.Column(db.String(20), nullable=False)  # Present, Absent, Late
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

    if request.method == "POST":

        user_id = request.form.get("id", "").strip()
        password = request.form.get("password", "")

        # Validate input
        if not user_id or not password:
            flash("Please enter ID and password!", "danger")
            return render_template("login.html")

        # Check Admin
        user = Admin.query.filter_by(id=user_id).first()
        role = "admin"

        # Check Faculty
        if user is None:
            user = Faculty.query.filter_by(id=user_id).first()
            role = "faculty"

        # Check Student
        if user is None:
            user = Student.query.filter_by(id=user_id).first()
            role = "student"

        # Verify password (plain-text for now; switch back to check_password_hash later)
        if user is not None:

            if user.password_hash == password:

                session.clear()

                session["user_id"] = user.id
                session["username"] = user.name
                session["role"] = role

                print(f"{role.capitalize()} login successful")

                flash("Login successful!", "success")

                return redirect(url_for(dashboards[role]))

        flash("Invalid ID or password!", "danger")

    return render_template("login.html")




# ==============================
# ADMIN DASHBOARD & API ROUTES
# ==============================

@app.route("/admin-dashboard")
@role_required("admin")
def admin_dashboard():
    return render_template("admin.html", username=session.get("username", "Admin"))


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

    recent_notices = Notice.query.order_by(Notice.id.desc()).limit(5).all()
    return jsonify({
        "counts": {
            "faculty": Faculty.query.count(),
            "students": Student.query.count(),
            "classes": CollegeClass.query.count(),
            "class_routines": ClassRoutine.query.count(),
            "exam_routines": ExamRoutine.query.count(),
            "notices": Notice.query.count(),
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
                "year": s.year,
                "semester": s.semester,
                "phoneno": "" if s.phoneno is None else str(s.phoneno),
            }
            for s in rows
        ])

    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip()
    password = (data.get("password") or "").strip()
    department = (data.get("department") or "").strip() or None
    year = _parse_int(data.get("year"))
    semester = _parse_int(data.get("semester"))
    phoneno = (data.get("phoneno") or "").strip() or None
    custom_id = _parse_int(data.get("id"))

    if not name or not email or not password:
        return jsonify({"error": "Name, email, and password are required."}), 400
    if data.get("id") and custom_id is None:
        return jsonify({"error": "Student ID must be a valid number."}), 400
    if custom_id is not None and Student.query.get(custom_id):
        return jsonify({"error": f"Student ID {custom_id} already exists."}), 409
    if Student.query.filter_by(email=email).first():
        return jsonify({"error": "A student with this email already exists."}), 409

    student = Student(
        id=custom_id,
        name=name,
        email=email,
        password_hash=password,
        department=department,
        year=year,
        semester=semester,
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
    if not name or not email:
        return jsonify({"error": "Name and email are required."}), 400

    existing = Student.query.filter(Student.email == email, Student.id != student_id).first()
    if existing:
        return jsonify({"error": "Another student already uses this email."}), 409

    student.name = name
    student.email = email
    student.department = (data.get("department") or "").strip() or None
    student.year = _parse_int(data.get("year"))
    student.semester = _parse_int(data.get("semester"))
    student.phoneno = (data.get("phoneno") or "").strip() or None
    new_password = (data.get("password") or "").strip()
    if new_password:
        student.password_hash = new_password

    db.session.commit()
    return jsonify({"message": "Student profile updated successfully."})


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

    routine.class_id = class_id
    routine.day_of_week = day_of_week
    routine.start_time = start_time
    routine.end_time = end_time
    routine.subject = subject
    routine.faculty_id = _parse_int(data.get("faculty_id"))
    routine.room_no = (data.get("room_no") or "").strip() or None
    db.session.commit()
    return jsonify({"message": "Class routine entry updated."})


# --- EXAM ROUTINE CRUD ---

@app.route("/api/admin/exam-routines", methods=["GET", "POST"])
@role_required("admin")
def admin_exam_routines():
    if request.method == "GET":
        class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in CollegeClass.query.all()}
        rows = ExamRoutine.query.order_by(ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc()).all()
        return jsonify([
            {
                "id": r.id,
                "class_id": r.class_id,
                "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
                "exam_name": r.exam_name,
                "subject": r.subject,
                "exam_date": r.exam_date,
                "start_time": r.start_time,
                "end_time": r.end_time,
                "room_no": r.room_no or "",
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

    if not class_id or not exam_name or not subject or not exam_date or not start_time or not end_time:
        return jsonify({"error": "Class, exam name, subject, date, and times are required."}), 400
    if start_time >= end_time:
        return jsonify({"error": "End time must be after start time."}), 400
    if not CollegeClass.query.get(class_id):
        return jsonify({"error": "Selected class does not exist."}), 400

    exam = ExamRoutine(
        class_id=class_id,
        exam_name=exam_name,
        subject=subject,
        exam_date=exam_date,
        start_time=start_time,
        end_time=end_time,
        room_no=room_no,
    )
    db.session.add(exam)
    db.session.commit()
    return jsonify({"message": "Exam routine entry created.", "id": exam.id}), 201


@app.route("/api/admin/exam-routines/<int:exam_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_exam_routine_item(exam_id):
    exam = ExamRoutine.query.get(exam_id)
    if not exam:
        return jsonify({"error": "Exam routine entry not found."}), 404

    if request.method == "DELETE":
        db.session.delete(exam)
        db.session.commit()
        return jsonify({"message": "Exam routine entry deleted."})

    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    exam_name = (data.get("exam_name") or "").strip()
    subject = (data.get("subject") or "").strip()
    exam_date = (data.get("exam_date") or "").strip()
    start_time = (data.get("start_time") or "").strip()
    end_time = (data.get("end_time") or "").strip()

    if not class_id or not exam_name or not subject or not exam_date or not start_time or not end_time:
        return jsonify({"error": "All required fields must be filled."}), 400
    if start_time >= end_time:
        return jsonify({"error": "End time must be after start time."}), 400

    exam.class_id = class_id
    exam.exam_name = exam_name
    exam.subject = subject
    exam.exam_date = exam_date
    exam.start_time = start_time
    exam.end_time = end_time
    exam.room_no = (data.get("room_no") or "").strip() or None
    db.session.commit()
    return jsonify({"message": "Exam routine entry updated."})


# --- ATTENDANCE DATA & MANAGEMENT ---

@app.route("/api/admin/attendance", methods=["GET", "POST"])
@role_required("admin")
def admin_attendance():
    if request.method == "GET":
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
        late = sum(1 for r in records if r.status == "Late")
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
                "late": 0,
            })
            st["total"] += 1
            if r.status == "Present":
                st["present"] += 1
            elif r.status == "Absent":
                st["absent"] += 1
            elif r.status == "Late":
                st["late"] += 1

        summary_list = []
        for st in student_stats.values():
            st["percentage"] = round((st["present"] / st["total"]) * 100, 1) if st["total"] else 0.0
            summary_list.append(st)

        return jsonify({
            "stats": {
                "total": total,
                "present": present,
                "absent": absent,
                "late": late,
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

    # Bulk save/update attendance for a class & date
    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    att_date = (data.get("date") or "").strip()
    entries = data.get("entries", [])

    if not class_id or not att_date or not entries:
        return jsonify({"error": "Class, date, and at least one student attendance entry are required."}), 400
    if not CollegeClass.query.get(class_id):
        return jsonify({"error": "Selected class does not exist."}), 400

    valid_statuses = {"Present", "Absent", "Late"}
    marker = f"Admin ({session.get('username', 'Admin')})"

    saved = 0
    for item in entries:
        student_id = _parse_int(item.get("student_id"))
        status = (item.get("status") or "").strip()
        if not student_id or status not in valid_statuses:
            continue

        existing = Attendance.query.filter_by(
            class_id=class_id, student_id=student_id, date=att_date
        ).first()
        if existing:
            existing.status = status
            existing.marked_by = marker
        else:
            db.session.add(Attendance(
                class_id=class_id,
                student_id=student_id,
                date=att_date,
                status=status,
                marked_by=marker,
            ))
        saved += 1

    db.session.commit()
    return jsonify({"message": f"Saved attendance for {saved} student(s)."})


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
        rows = Notice.query.order_by(Notice.id.desc()).all()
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
    db.session.commit()
    return jsonify({"message": "Notice published successfully.", "id": notice.id}), 201


@app.route("/api/admin/notices/<int:notice_id>", methods=["PUT", "DELETE"])
@role_required("admin")
def admin_notice_item(notice_id):
    notice = Notice.query.get(notice_id)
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
    return render_template("faculty.html", username=session.get("username", "Faculty"))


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

    admin_notices = Notice.query.filter(
        Notice.faculty_id.is_(None),
        Notice.target_audience.in_(["All", "Faculty"])
    ).order_by(Notice.id.desc()).limit(5).all()

    return jsonify({
        "counts": {
            "classes": len(assigned_classes),
            "students": len(enrolled_student_ids),
            "assignments": Assignment.query.filter_by(faculty_id=faculty_id).count(),
            "notes": StudyNote.query.filter_by(faculty_id=faculty_id).count(),
            "exam_marks": ExamMark.query.filter_by(faculty_id=faculty_id).count(),
            "admin_notices": Notice.query.filter(
                Notice.faculty_id.is_(None),
                Notice.target_audience.in_(["All", "Faculty"])
            ).count(),
        },
        "recent_admin_notices": [
            {
                "id": n.id,
                "title": n.title,
                "content": n.content,
                "target_audience": n.target_audience,
                "posted_by": n.posted_by or "Admin",
                "created_at": n.created_at,
            }
            for n in admin_notices
        ],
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
                "stats": {"total": 0, "present": 0, "absent": 0, "late": 0, "percentage": 0.0},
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
        late = sum(1 for r in records if r.status == "Late")
        percentage = round((present / total) * 100, 1) if total else 0.0

        summary = {}
        for r in records:
            st = summary.setdefault(r.student_id, {
                "student_id": r.student_id,
                "student_name": student_map.get(r.student_id, f"Student #{r.student_id}"),
                "total": 0,
                "present": 0,
                "absent": 0,
                "late": 0,
            })
            st["total"] += 1
            if r.status == "Present":
                st["present"] += 1
            elif r.status == "Absent":
                st["absent"] += 1
            elif r.status == "Late":
                st["late"] += 1

        summary_list = []
        for st in summary.values():
            st["percentage"] = round((st["present"] / st["total"]) * 100, 1) if st["total"] else 0.0
            summary_list.append(st)

        return jsonify({
            "stats": {
                "total": total,
                "present": present,
                "absent": absent,
                "late": late,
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
    valid_statuses = {"Present", "Absent", "Late"}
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
        rows = Assignment.query.filter_by(faculty_id=faculty_id).order_by(Assignment.id.desc()).all()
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


# --- FACULTY EXAM MARKS & EXAM COPIES ---

@app.route("/api/faculty/exam-marks", methods=["GET", "POST"])
@role_required("faculty")
def faculty_exam_marks():
    faculty_id = session["user_id"]
    assigned_map = {c.id: f"{c.class_code} - {c.class_name}" for c in _get_faculty_classes(faculty_id)}

    if request.method == "GET":
        rows = ExamMark.query.filter_by(faculty_id=faculty_id).order_by(ExamMark.id.desc()).all()
        student_map = {s.id: s.name for s in Student.query.all()}
        return jsonify([
            {
                "id": m.id,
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
    student_id = _parse_int(request.form.get("student_id"))
    exam_name = (request.form.get("exam_name") or "").strip()
    subject = (request.form.get("subject") or "").strip()
    marks_obtained = _parse_float(request.form.get("marks_obtained"))
    max_marks = _parse_float(request.form.get("max_marks"))
    remarks = (request.form.get("remarks") or "").strip() or None

    if not class_id or not student_id or not exam_name or not subject or marks_obtained is None or max_marks is None:
        return jsonify({"error": "Class, student, exam name, subject, marks obtained, and max marks are required."}), 400
    if class_id not in assigned_map:
        return jsonify({"error": "You can only enter marks for classes assigned to you."}), 403
    if max_marks <= 0 or marks_obtained < 0 or marks_obtained > max_marks:
        return jsonify({"error": "Marks obtained must be between 0 and max marks."}), 400
    if not ClassStudent.query.filter_by(class_id=class_id, student_id=student_id).first():
        return jsonify({"error": "Selected student is not enrolled in this class."}), 400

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

    exam_name = (request.form.get("exam_name") or "").strip()
    subject = (request.form.get("subject") or "").strip()
    marks_obtained = _parse_float(request.form.get("marks_obtained"))
    max_marks = _parse_float(request.form.get("max_marks"))

    if not exam_name or not subject or marks_obtained is None or max_marks is None:
        return jsonify({"error": "Exam name, subject, marks obtained, and max marks are required."}), 400
    if max_marks <= 0 or marks_obtained < 0 or marks_obtained > max_marks:
        return jsonify({"error": "Marks obtained must be between 0 and max marks."}), 400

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


@app.route("/api/faculty/admin-notices", methods=["GET"])
@role_required("faculty")
def faculty_admin_notices():
    rows = Notice.query.filter(
        Notice.faculty_id.is_(None),
        Notice.target_audience.in_(["All", "Faculty"])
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
    return render_template("student.html", username=session.get("username", "Student"))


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

    admin_notices = Notice.query.filter(
        Notice.faculty_id.is_(None),
        Notice.target_audience.in_(["All", "Students"])
    ).all()
    faculty_notices = (
        Notice.query.filter(Notice.faculty_id.isnot(None), Notice.class_id.in_(class_ids)).all()
        if class_ids else []
    )
    all_notices = sorted(admin_notices + faculty_notices, key=lambda n: n.id, reverse=True)

    return jsonify({
        "profile": {
            "id": student.id,
            "name": student.name,
            "email": student.email,
            "department": student.department or "",
            "year": student.year,
            "semester": student.semester,
            "phoneno": "" if student.phoneno is None else str(student.phoneno),
        } if student else {},
        "counts": {
            "classes": len(enrolled_classes),
            "attendance_rate": att_pct,
            "assignments": total_assignments,
            "submitted_assignments": submitted_count,
            "notes": notes_count,
            "exam_marks": marks_count,
            "notices": len(all_notices),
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
        "recent_notices": [
            {
                "id": n.id,
                "title": n.title,
                "content": n.content,
                "source": "Faculty" if n.faculty_id else "Admin",
                "target_audience": n.target_audience,
                "posted_by": n.posted_by or ("Faculty" if n.faculty_id else "Admin"),
                "created_at": n.created_at,
            }
            for n in all_notices[:5]
        ],
    })


# --- STUDENT ATTENDANCE (VIEW & SELF CHECK-IN) ---

@app.route("/api/student/attendance", methods=["GET", "POST"])
@role_required("student")
def student_attendance():
    student_id = session["user_id"]
    enrolled_classes = _get_student_classes(student_id)
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in enrolled_classes}

    if request.method == "GET":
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
        late = sum(1 for r in records if r.status == "Late")
        percentage = round((present / total) * 100, 1) if total else 0.0

        # Class-wise summary
        by_class = {}
        for r in records:
            entry = by_class.setdefault(r.class_id, {
                "class_id": r.class_id,
                "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
                "present": 0,
                "absent": 0,
                "late": 0,
                "total": 0,
            })
            entry["total"] += 1
            if r.status == "Present":
                entry["present"] += 1
            elif r.status == "Absent":
                entry["absent"] += 1
            elif r.status == "Late":
                entry["late"] += 1

        class_summary = []
        for entry in by_class.values():
            entry["percentage"] = round((entry["present"] / entry["total"]) * 100, 1) if entry["total"] else 0.0
            class_summary.append(entry)

        return jsonify({
            "stats": {
                "total": total,
                "present": present,
                "absent": absent,
                "late": late,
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

    # Self-attendance submission for an enrolled class
    data = request.get_json(silent=True) or {}
    class_id = _parse_int(data.get("class_id"))
    att_date = (data.get("date") or datetime.now().strftime("%Y-%m-%d")).strip()

    if not class_id or not att_date:
        return jsonify({"error": "Class and date are required."}), 400
    if class_id not in class_map:
        return jsonify({"error": "You are not enrolled in this class."}), 403

    existing = Attendance.query.filter_by(class_id=class_id, student_id=student_id, date=att_date).first()
    if existing:
        if existing.marked_by and (existing.marked_by.startswith("Faculty") or existing.marked_by.startswith("Admin")):
            return jsonify({"error": f"Attendance for {att_date} was already recorded by {existing.marked_by}."}), 409
        return jsonify({"message": f"You already marked attendance for this class on {att_date}."}), 200

    db.session.add(Attendance(
        class_id=class_id,
        student_id=student_id,
        date=att_date,
        status="Present",
        marked_by=f"Student ({session.get('username', 'Student')})",
    ))
    db.session.commit()
    return jsonify({"message": "Attendance marked as Present successfully."}), 201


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


# --- STUDENT NOTICES (BOTH ADMIN & FACULTY) ---

@app.route("/api/student/notices", methods=["GET"])
@role_required("student")
def student_notices():
    student_id = session["user_id"]
    enrolled_classes = _get_student_classes(student_id)
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in enrolled_classes}
    class_ids = list(class_map.keys())

    admin_notices = Notice.query.filter(
        Notice.faculty_id.is_(None),
        Notice.target_audience.in_(["All", "Students"])
    ).all()

    faculty_notices = (
        Notice.query.filter(Notice.faculty_id.isnot(None), Notice.class_id.in_(class_ids)).all()
        if class_ids else []
    )

    combined = sorted(admin_notices + faculty_notices, key=lambda n: n.id, reverse=True)
    return jsonify([
        {
            "id": n.id,
            "title": n.title,
            "content": n.content,
            "source": "Faculty" if n.faculty_id else "Admin",
            "class_id": n.class_id,
            "class_label": class_map.get(n.class_id, "") if n.class_id else "",
            "target_audience": n.target_audience,
            "posted_by": n.posted_by or ("Faculty" if n.faculty_id else "Admin"),
            "created_at": n.created_at,
        }
        for n in combined
    ])


# --- STUDENT ROUTINES (CLASS & EXAM) ---

@app.route("/api/student/routines", methods=["GET"])
@role_required("student")
def student_routines():
    student_id = session["user_id"]
    enrolled_classes = _get_student_classes(student_id)
    class_map = {c.id: f"{c.class_code} - {c.class_name}" for c in enrolled_classes}
    class_ids = list(class_map.keys())
    if not class_ids:
        return jsonify({"class_routines": [], "exam_routines": []})

    faculty_map = {f.id: f.name for f in Faculty.query.all()}
    class_routines = ClassRoutine.query.filter(ClassRoutine.class_id.in_(class_ids)).order_by(
        ClassRoutine.day_of_week.asc(), ClassRoutine.start_time.asc()
    ).all()
    exam_routines = ExamRoutine.query.filter(ExamRoutine.class_id.in_(class_ids)).order_by(
        ExamRoutine.exam_date.asc(), ExamRoutine.start_time.asc()
    ).all()

    return jsonify({
        "class_routines": [
            {
                "id": r.id,
                "class_id": r.class_id,
                "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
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
                "class_id": r.class_id,
                "class_label": class_map.get(r.class_id, f"Class #{r.class_id}"),
                "exam_name": r.exam_name,
                "subject": r.subject,
                "exam_date": r.exam_date,
                "start_time": r.start_time,
                "end_time": r.end_time,
                "room_no": r.room_no or "",
            }
            for r in exam_routines
        ],
    })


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


# ==============================
# RUN APPLICATION
# ==============================

if __name__ == "__main__":
    with app.app_context():
        db.create_all()

    print("Campus OS database tables created successfully!")

    debug_mode = os.getenv("DEBUG", "False").lower() == "true"
    app.run(debug=debug_mode)
