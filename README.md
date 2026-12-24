# Campus OS — Engineering College Automation & Scheduling System

Campus OS is a role-based academic management and scheduling web application built with **Flask**, **SQLAlchemy / SQLite**, and **Google OR-Tools (CP-SAT)**. It provides a public college portal and dedicated workspaces for **Administrators**, **Faculty**, and **Students**, including conflict-free automatic class timetable generation, examination scheduling, targeted notifications, and class-level academic workflows.

---

## Core Features & Modules

### Public Portal (`/`) & Role-Based Authentication (`/login`)
- Public single-page landing portal (**Home**, **About**, **Features**, **Contact Us**) with role-based feature previews.
- Separate authenticated sessions and role-based access control for **Admin**, **Faculty**, and **Student** accounts.

### Admin Portal (`/admin-dashboard`)
- **People & Academic Structure:** Full CRUD management for **Students** (including mandatory student ID, phone number, department, academic year, year, semester, and section assignment), **Faculty**, **Departments**, **Classrooms & Labs**, **Classes**, and **Enrollments**.
- **Automatic Class Timetable Generator (`/admin/timetable`):**
  - Powered by **Google OR-Tools CP-SAT Solver** for conflict-free multi-section scheduling.
  - Configurable academic year, branch, year, semester, multiple sections, working days, period timings, breaks, and subjects with required lectures per week.
  - Interactive box-grid timetable view supporting manual cell editing even after publication, room/faculty conflict validation, print/PDF export, and deletion.
  - Publishes section-targeted timetables and sends concise, change-only update notifications to affected students and assigned faculty.
- **Examination Schedule Management (`/admin/examinations`):**
  - Create, edit, publish, and delete examination schedules by academic year, branch, and semester.
  - Supports multiple examinations on the same day and multiple assigned faculty members per examination.
  - Uses exact start/end time-overlap conflict detection so rooms and faculty can be reused at non-overlapping times on the same date.
  - Sends targeted publication and change notifications only to affected students and assigned faculty.
- **Attendance & Examination Records:** Review college-wide attendance summaries and recorded student exam marks.
- **Admin Notices (`/admin/notices`):** Publish, edit, and delete official announcements targeted to `Students` or `Faculty`.

### Faculty Portal (`/faculty-dashboard`)
- **Dedicated Class Workspaces (`/faculty/classes/<id>`):**
  - **Take Attendance:** Mark and update daily `Present` / `Absent` attendance for enrolled students and view attendance percentages and history.
  - **Manage Assignments & Submissions:** Create, edit, and delete assignments with optional attachments, and review/download student submissions.
  - **Upload Study Notes:** Share downloadable study materials (PDF, DOC/DOCX, PPT/PPTX, XLS/XLSX, TXT, images, ZIP) with enrolled students.
  - **Evaluate Exam Marks:** Create exams with full marks once per class, enter student-wise marks and remarks, and upload checked exam copies.
  - **Post Class Notices:** Publish, edit, and delete notices visible only to students enrolled in that specific class.
- **Published Class Timetable & Exam Duties (`/faculty/timetable`):**
  - View published box-grid class timetables for all sections where the faculty member is assigned to teach (with own teaching periods highlighted).
  - View assigned examination duties with search and print/PDF export.
- **Admin Notices (`/faculty/admin-notices`):** View official administrative announcements along with targeted class timetable and examination schedule updates.

### Student Portal (`/student-dashboard`)
- **Dedicated Class Workspaces (`/student/classes/<id>`):**
  - **Attendance:** View overall and class-wise attendance percentages and date-by-date records.
  - **Assignments:** View faculty assignments, download instructions, and submit or resubmit work.
  - **Study Notes:** Browse and download class study materials.
  - **Class Notices:** View notices posted specifically by the faculty assigned to that class.
  - **Exam Marks & Copies:** View recorded exam scores, remarks, and download checked exam copies.
- **Timetable (`/student/timetable`):**
  - View the latest section-specific published class timetable in a structured box-grid layout.
  - View Admin-published examination schedules for the student's academic year/branch/semester, with print/PDF export.
- **Notices (`/student/notices`):** View official Admin notices and section/year-specific class timetable and examination schedule update cards with direct links to the Timetable page.

---

## Technologies & Tools

- **Backend:** Python 3, Flask, Flask-SQLAlchemy, SQLAlchemy, SQLite, Google OR-Tools (`ortools`), python-dotenv, Werkzeug
- **Frontend:** HTML5, CSS3, Bootstrap 5, Bootstrap Icons, Vanilla JavaScript

---

## Project Structure

```text
├── app.py                              # Flask app, database models, auth, core routes & APIs
├── timetable_engine.py                 # Google OR-Tools CP-SAT automatic timetable solver
├── timetable_routes.py                 # Class timetable APIs, editing, publishing & notifications
├── exam_routes.py                      # Examination schedule APIs, overlap validation & notifications
├── requirements.txt                    # Python package dependencies
├── .env.example                        # Sample environment variable template
├── .gitignore                          # Excludes virtual envs, secrets, local DB & uploads
├── templates/
│   ├── saas_base.html                  # Shared authenticated portal layout & navbar
│   ├── dashboard.html                  # Public landing page
│   ├── login.html                      # Role-based login page
│   ├── admin.html                      # Admin overview dashboard
│   ├── admin_module.html               # Admin module views (students, faculty, timetable, exams, etc.)
│   ├── admin_class.html                # Admin class workspace
│   ├── _admin_modals.html              # Shared Admin CRUD modals
│   ├── _timetable_workspace.html       # Admin class timetable generator & editor workspace
│   ├── _exam_workspace.html            # Admin examination schedule workspace
│   ├── faculty.html                    # Faculty overview dashboard
│   ├── faculty_class.html              # Faculty class workspace
│   ├── faculty_notices.html            # Faculty admin notices & schedule updates view
│   ├── faculty_timetable.html          # Faculty published class timetable & exam duties view
│   ├── student.html                    # Student overview dashboard
│   ├── student_class.html              # Student class workspace
│   ├── student_notices.html            # Student admin notices & schedule updates view
│   ├── student_routines.html           # Student class timetable & exam schedule view
│   ├── 404.html                        # 404 error page
│   └── 500.html                        # 500 error page
└── static/
    ├── css/                            # Portal, dashboard, login, and timetable stylesheets
    └── js/                             # Client-side controllers (admin, faculty, student, timetable, exams, badges)
```

---

## Local Installation & Setup

### Prerequisites
- Python **3.10+** (recommended for `ortools` compatibility)
- `pip` and `git`

### 1. Clone the Repository
```bash
git clone https://github.com/deepmanna2007/Campus-OS.git
cd Campus-OS
```

### 2. Create and Activate a Virtual Environment
```bash
python -m venv .venv

# Windows (PowerShell)
.\.venv\Scripts\Activate.ps1

# macOS / Linux
source .venv/bin/activate
```

### 3. Install Dependencies
```bash
pip install -r requirements.txt
```

### 4. Configure Environment Variables
Copy `.env.example` to `.env` and replace the placeholder values with your own local settings:
```bash
cp .env.example .env
```

Example `.env`:
```env
SECRET_KEY="replace-with-a-strong-random-secret-key"
DATABASE_URL="sqlite:///app.db"
DEBUG=True
```

### 5. Run the Application Locally
```bash
python app.py
```
Visit `http://127.0.0.1:5000/` in your browser. On first run, `instance/app.db` and all required database tables are created automatically.

---

## Deployment Configuration

When deploying Campus OS to a production host (such as Render, Railway, Fly.io, or a Linux VPS):

1. **Environment Variables** — Configure these in your hosting provider's dashboard (never commit `.env` to Git):
   - `SECRET_KEY`: A long, cryptographically random string (required for stable user sessions across restarts and workers).
   - `DATABASE_URL`: Database connection URI (e.g., PostgreSQL URI or a persistent SQLite path). Defaults to `sqlite:///app.db`.
   - `DEBUG`: Set to `False` in production.

2. **Database Initialization** — Because `app.py` calls `db.create_all()` inside `if __name__ == "__main__":`, initialize the database schema once during release/startup when running under a WSGI server:
   ```bash
   python -c "from app import app, db, _ensure_student_section_columns; ctx = app.app_context(); ctx.push(); db.create_all(); _ensure_student_section_columns()"
   ```

3. **Running with a Production WSGI Server** — Use a WSGI server such as Gunicorn (`pip install gunicorn`) instead of Flask's built-in development server:
   ```bash
   gunicorn --bind 0.0.0.0:${PORT:-5000} app:app
   ```

4. **Persistent File Storage** — Uploaded study notes, assignments, student submissions, and checked exam copies are stored under `static/uploads/` (max upload size: `16 MB`). Ensure that directory is backed by persistent storage on ephemeral cloud platforms.

---

## Security Notes

- Local and sensitive files (`.env`, `.venv/`, `instance/`, `*.db`, `static/uploads/`, `__pycache__/`) are excluded from version control via `.gitignore`.
- File downloads under `/uploads/` enforce authentication and role/enrollment/ownership authorization checks.
- HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) and `HttpOnly` / `SameSite=Lax` session cookies are enabled by default.
