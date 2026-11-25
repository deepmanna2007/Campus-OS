# Campus OS — Engineering College Automation & Scheduling System

Campus OS is a role-based web application built with **Flask** and **SQLite** to streamline academic operations across an engineering college. It provides a single-page public portal and dedicated dashboards for **Administrators**, **Faculty**, and **Students**.

---

## Features

### Public Home Page (`/`)
- Single-page scrollable landing page (**Home**, **About**, **Features**, **Contact Us**)
- Role-based feature explorer (**Admin**, **Faculty**, **Student**)
- Direct login entry in the header navbar

### Admin Dashboard (`/admin-dashboard`)
- **Faculty & Student Profiles (CRUD):** Create, view, search, update, and delete faculty and student records (including department, year, semester, phone number, designation).
- **Classes & Assignments (CRUD):** Create and manage classes, assign a faculty member, and enroll/unenroll students per class.
- **Class Routine & Exam Routine (CRUD):** Create, filter, update, and delete weekly class schedules and examination timetables.
- **Attendance Overview & Management:** View attendance records, class/date filters, student attendance percentages, and mark/update class attendance.
- **Notices (CRUD):** Publish, edit, and delete announcements targeted to `All`, `Faculty`, or `Students`.

### Faculty Dashboard (`/faculty-dashboard`)
- **Take Attendance:** Mark and update daily `Present` / `Absent` / `Late` attendance for assigned classes, plus view attendance history and student percentage summaries.
- **Assignments:** Create, edit, and delete assignments with due dates and optional file attachments.
- **Upload Study Notes:** Upload downloadable study materials (PDF, DOC/DOCX, PPT/PPTX, images, ZIP) for assigned classes.
- **Exam Marks & Exam Copies:** Record and update student exam marks with remarks and upload evaluated exam copies.
- **Class Notices:** Publish, edit, and delete notices for specific classes assigned by Admin.
- **Admin Notices:** View official notices published by Admin for `All` or `Faculty`.

### Student Dashboard (`/student-dashboard`)
- **Attendance:** Give self check-in attendance for enrolled classes and view overall %, class-wise breakdown, and full date-by-date attendance records.
- **Assignments:** View assignments from faculty, download attachments, and upload/resubmit assignment solutions.
- **Study Notes:** Browse, search, and download study materials uploaded by faculty for enrolled classes.
- **Exam Marks & Exam Copies:** View exam scores, percentages, remarks, and download checked exam copies.
- **Notices:** Receive and filter notices from both **Admin** and **Faculty**.
- **Class & Exam Routine:** View scheduled class routines and exam timetables for enrolled classes.

---

## Tech Stack

- **Backend:** Python, Flask, Flask-SQLAlchemy, SQLite, python-dotenv
- **Frontend:** HTML5, CSS3, Bootstrap 5, Bootstrap Icons, Vanilla JavaScript

---

## Project Structure

```text
├── app.py                  # Flask application, SQLAlchemy models, auth & REST APIs
├── requirements.txt        # Python dependencies
├── .env.example            # Sample environment configuration
├── .gitignore              # Excludes .venv, .env, SQLite DB, and user uploads
├── templates/
│   ├── dashboard.html      # Public home page
│   ├── login.html          # Role-based login page
│   ├── admin.html          # Admin dashboard
│   ├── faculty.html        # Faculty dashboard
│   ├── student.html        # Student dashboard
│   ├── 404.html            # Not Found error page
│   └── 500.html            # Server Error page
└── static/
    ├── css/                # Page-specific stylesheets
    └── js/                 # Client-side dashboard controllers
```

---

## Local Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/deepmanna2007/Campus-OS.git
   cd Campus-OS
   ```

2. **Create and activate a virtual environment**
   ```bash
   python -m venv .venv
   # Windows (PowerShell)
   .\.venv\Scripts\Activate.ps1
   # macOS / Linux
   source .venv/bin/activate
   ```

3. **Install dependencies**
   ```bash
   pip install -r requirements.txt
   ```

4. **Configure environment variables**
   Copy `.env.example` to `.env` and set your own secret key:
   ```bash
   cp .env.example .env
   ```
   ```env
   SECRET_KEY="your-strong-random-secret-key"
   DATABASE_URL="sqlite:///app.db"
   DEBUG=True
   ```

5. **Run the application**
   ```bash
   python app.py
   ```
   Open `http://127.0.0.1:5000/` in your browser. On first run, `instance/app.db` and all database tables are created automatically.

---

## Security Notes

- Sensitive and local files (`.env`, `.venv/`, `instance/app.db`, `static/uploads/`) are excluded from Git via `.gitignore`.
- File downloads under `/uploads/` enforce authentication and per-student ownership/enrollment checks.
- Set `DEBUG=False` and use a strong `SECRET_KEY` (and password hashing via `werkzeug.security`) before deploying to production.
