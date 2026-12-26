# Campus OS

Campus OS is a role-based academic management and scheduling web application designed for engineering colleges. It brings administrators, faculty, and students into a single platform to manage classes, attendance, coursework, notices, examination schedules, and conflict-free class timetables.

---

## About the Project

Engineering colleges often rely on disconnected spreadsheets, manual timetables, and paper notices to coordinate daily academic operations. This fragmentation leads to scheduling clashes, delayed communication, and scattered academic records.

Campus OS addresses these challenges by providing a unified web portal with separate role-based workspaces for Administrators, Faculty, and Students. It automates multi-section class timetable generation using constraint programming (Google OR-Tools CP-SAT), validates examination schedules for exact time-overlap conflicts, and delivers targeted updates to affected students and faculty.

---

## Key Features

### Student Features
- View assigned classes and open dedicated class workspaces.
- Check overall and subject-wise attendance percentages along with date-by-date records.
- View faculty assignments, download instructions, and submit or resubmit coursework.
- Browse and download study notes and reference materials uploaded for enrolled classes.
- View recorded exam marks, faculty remarks, and download checked exam copies.
- Read class-specific notices posted by assigned faculty inside each class workspace.
- View official administrative notices along with section-specific class timetable and examination schedule updates.
- Access the latest published box-grid class timetable and examination schedule with print/PDF support.

### Faculty Features
- Access dedicated workspaces for every assigned class.
- Record and update daily student attendance (`Present` / `Absent`) and review attendance summaries.
- Create, edit, and delete assignments with attachments, and review or download student submissions.
- Upload and manage downloadable study notes for enrolled students.
- Create class exams with configured full marks, enter student-wise marks and remarks, and upload checked exam copies.
- Publish, edit, and delete notices targeted specifically to students enrolled in an assigned class.
- View published class timetables for assigned sections (with own teaching periods highlighted) and assigned examination duties.
- Receive administrative notices and targeted notifications whenever assigned timetables or examination schedules are published or updated.

### Administrator Features
- Manage Student, Faculty, Department, Classroom/Lab, Class, and Student Enrollment records (full CRUD).
- Assign students to academic years, years, semesters, and specific sections (`SEC-A`, `SEC-B`, etc.).
- Generate conflict-free multi-section weekly class timetables automatically using Google OR-Tools CP-SAT based on subjects, lectures per week, sections, working days, period timings, and breaks.
- Edit published class timetables directly in the timetable grid with real-time room and faculty conflict validation, print/PDF export, and change-only notifications to affected students and faculty.
- Create, edit, publish, and delete examination schedules supporting multiple same-day exams, multiple invigilating faculty per exam, and exact start/end time-overlap validation.
- Review college-wide attendance records and recorded student exam marks.
- Publish, edit, and delete official notices targeted to Students or Faculty.

---

## Technology Stack

| Layer | Technologies & Libraries |
| :--- | :--- |
| **Frontend** | HTML5, CSS3, Bootstrap 5, Bootstrap Icons, Vanilla JavaScript, Jinja2 Templates |
| **Backend Framework** | Python, Flask |
| **Database** | SQLite |
| **ORM** | SQLAlchemy, Flask-SQLAlchemy |
| **Timetable Optimization** | Google OR-Tools (CP-SAT Solver) |
| **Supporting Libraries** | Werkzeug, python-dotenv, Gunicorn |

---

## System Architecture

```mermaid
flowchart TB
    subgraph Users["User Roles"]
        S["Student"]
        F["Faculty"]
        A["Administrator"]
    end

    subgraph Frontend["Presentation Layer"]
        UI["Jinja2 HTML Templates + Bootstrap 5 + CSS"]
        JS["Client-Side JS Controllers (Fetch API)"]
    end

    subgraph Backend["Flask Application Layer"]
        Core["app.py (Auth, Core Views & REST APIs)"]
        TT["timetable_routes.py (Class Timetable APIs)"]
        EX["exam_routes.py (Exam Schedule APIs)"]
    end

    subgraph Logic["Business Logic & Scheduling Engine"]
        Auth["Session & Role Access Control"]
        Solver["timetable_engine.py (OR-Tools CP-SAT Solver)"]
        Valid["Conflict Validation & Notification Dispatcher"]
    end

    subgraph Storage["Data & File Persistence"]
        ORM["SQLAlchemy / Flask-SQLAlchemy ORM"]
        DB[("SQLite Database (instance/app.db)")]
        Files[("Local File Storage (static/uploads/)")]
    end

    S --> UI
    F --> UI
    A --> UI
    UI <--> JS
    JS <--> Core
    JS <--> TT
    JS <--> EX

    Core --> Auth
    Core --> Valid
    TT --> Auth
    TT --> Solver
    TT --> Valid
    EX --> Auth
    EX --> Valid

    Core --> ORM
    TT --> ORM
    EX --> ORM
    ORM <--> DB
    Core <--> Files
```

Campus OS follows a modular three-tier web architecture:
- **Presentation Layer:** Server-rendered Jinja2 templates styled with Bootstrap 5 and custom CSS communicate asynchronously with backend REST endpoints through modular JavaScript controllers.
- **Application & Logic Layer:** `app.py` manages authentication, core academic CRUD endpoints, and file handling, while `timetable_routes.py` and `exam_routes.py` isolate class timetable and examination scheduling workflows. `timetable_engine.py` uses Google OR-Tools CP-SAT to solve conflict-free class schedules.
- **Persistence Layer:** Flask-SQLAlchemy maps relational academic records to SQLite (`instance/app.db`), while uploaded study notes, assignments, student submissions, and checked exam copies are stored under `static/uploads/` with authenticated access checks.

---

## Data Flow Diagram (DFD)

### DFD Level 0 – Context Diagram

```mermaid
flowchart LR
    Student["Student"]
    Faculty["Faculty"]
    Admin["Administrator"]
    System(("0.0 - Campus OS"))

    Admin -->|"Users, classes, enrollments, timetable/exam configs, notices"| System
    System -->|"Generated timetables, exam schedules, attendance & mark summaries"| Admin

    Faculty -->|"Attendance, assignments, notes, exam marks & copies, class notices"| System
    System -->|"Assigned classes, student submissions, timetables, exam duties, notices"| Faculty

    Student -->|"Login credentials, assignment submissions"| System
    System -->|"Attendance records, notes, marks & copies, timetables, exam schedules, notices"| Student
```

### DFD Level 1

```mermaid
flowchart TB
    Admin["Administrator"]
    Faculty["Faculty"]
    Student["Student"]

    P1(("1.0 Auth & Academic Structure"))
    P2(("2.0 Attendance & Class Management"))
    P3(("3.0 Assignments, Notes & Evaluation"))
    P4(("4.0 Timetable & Exam Scheduling"))
    P5(("5.0 Notices & Notifications"))

    D1[("D1: Users, Depts, Rooms & Classes")]
    D2[("D2: Attendance, Assignments & Marks")]
    D3[("D3: Timetables & Exam Schedules")]
    D4[("D4: Notices & Notifications")]
    D5[("D5: Uploaded Files Storage")]

    Admin -->|"Manage users, depts, rooms, classes"| P1
    Admin -->|"Configure, edit & publish schedules"| P4
    Admin -->|"Publish admin notices"| P5
    Admin -.->|"View attendance & marks"| P2

    Faculty -->|"Login"| P1
    Faculty -->|"Mark attendance"| P2
    Faculty -->|"Post assignments, notes, marks & copies"| P3
    Faculty -->|"Publish class notices"| P5
    P4 -->|"Assigned class & exam schedules"| Faculty
    P5 -->|"Admin & schedule alerts"| Faculty

    Student -->|"Login"| P1
    P2 -->|"Attendance history & stats"| Student
    Student -->|"Upload assignment submissions"| P3
    P3 -->|"Notes, assignments, marks & copies"| Student
    P4 -->|"Section timetable & exam schedule"| Student
    P5 -->|"Admin, class & schedule alerts"| Student

    P1 <--> D1
    P2 <--> D1
    P2 <--> D2
    P3 <--> D2
    P3 <--> D5
    P4 <--> D1
    P4 <--> D3
    P4 -->|"Schedule publish/diff events"| P5
    P3 -->|"New upload/evaluation events"| P5
    P5 <--> D4
```

### DFD Level 2 – Timetable & Examination Scheduling (Process 4.0)

```mermaid
flowchart TB
    Admin["Administrator"]
    Faculty["Faculty"]
    Student["Student"]

    P41(("4.1 Configure Batch, Sections & Subjects"))
    P42(("4.2 Generate Class Routine (OR-Tools)"))
    P43(("4.3 Edit & Validate Routine Cells"))
    P44(("4.4 Create & Validate Exam Schedule"))
    P45(("4.5 Publish Schedules & Dispatch Alerts"))
    P46(("4.6 Serve Role-Scoped Schedules"))

    D1[("D1: Faculty, Students & Rooms")]
    D3A[("D3a: TimetableConfig & Entries")]
    D3B[("D3b: ExamScheduleBatch & ExamRoutine")]
    D4[("D4: Timetable & User Notifications")]

    Admin -->|"Batch params, periods, lectures/week"| P41
    P41 -->|"Save config & subject rows"| D3A

    Admin -->|"Trigger automatic generation"| P42
    D1 -->|"Faculty & room constraints"| P42
    D3A -->|"Config & subjects"| P42
    P42 -->|"Conflict-free entries"| D3A

    Admin -->|"Edit slot faculty, room or timing"| P43
    D3A <-->|"Check clashes & save diff"| P43
    P43 -->|"Slot change summary"| P45

    Admin -->|"Add or edit exam papers & invigilators"| P44
    D1 -->|"Faculty & room list"| P44
    D3B <-->|"Exact time-overlap validation & save"| P44
    P44 -->|"Exam change summary"| P45

    Admin -->|"Publish timetable or exam batch"| P45
    D1 -->|"Target section students & assigned faculty"| P45
    P45 -->|"Update Published status"| D3A
    P45 -->|"Update Published status"| D3B
    P45 -->|"Store targeted notifications"| D4

    D3A -->|"Published section grid"| P46
    D3B -->|"Published exam schedule"| P46
    P46 -->|"Assigned timetables & exam duties"| Faculty
    P46 -->|"Section timetable & year exam schedule"| Student
    D4 -->|"Unread schedule updates"| Faculty
    D4 -->|"Unread schedule updates"| Student
```

---

## Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    DEPARTMENT ||--o{ CLASSROOM : contains
    FACULTY ||--o{ DEPARTMENT : heads
    FACULTY ||--o{ COLLEGE_CLASS : teaches
    COLLEGE_CLASS ||--o{ CLASS_STUDENT : enrolls
    STUDENT ||--o{ CLASS_STUDENT : joins

    COLLEGE_CLASS ||--o{ ATTENDANCE : tracks
    STUDENT ||--o{ ATTENDANCE : has

    COLLEGE_CLASS ||--o{ ASSIGNMENT : includes
    FACULTY ||--o{ ASSIGNMENT : creates
    ASSIGNMENT ||--o{ ASSIGNMENT_SUBMISSION : receives
    STUDENT ||--o{ ASSIGNMENT_SUBMISSION : submits

    COLLEGE_CLASS ||--o{ STUDY_NOTE : provides
    FACULTY ||--o{ STUDY_NOTE : uploads

    COLLEGE_CLASS ||--o{ CLASS_EXAM : defines
    FACULTY ||--o{ CLASS_EXAM : configures
    COLLEGE_CLASS ||--o{ EXAM_MARK : records
    STUDENT ||--o{ EXAM_MARK : earns
    FACULTY ||--o{ EXAM_MARK : evaluates

    COLLEGE_CLASS ||--o{ NOTICE : scopes
    FACULTY ||--o{ NOTICE : posts

    TIMETABLE_CONFIG ||--o{ TIMETABLE_ENTRY : generates
    COLLEGE_CLASS ||--o{ TIMETABLE_ENTRY : links
    FACULTY ||--o{ TIMETABLE_ENTRY : instructs

    EXAM_SCHEDULE_BATCH ||--o{ EXAM_ROUTINE : contains
    COLLEGE_CLASS ||--o{ EXAM_ROUTINE : associates

    DEPARTMENT {
        int id PK
        string code
        string name
        int hod_id FK
    }

    CLASSROOM {
        int id PK
        string room_number
        string room_type
        int capacity
        int department_id FK
    }

    FACULTY {
        int id PK
        string name
        string email
        string department
        string designation
    }

    STUDENT {
        int id PK
        string name
        string email
        string department
        string academic_year
        int year
        int semester
        string section
    }

    COLLEGE_CLASS {
        int id PK
        string class_code
        string class_name
        string department
        int semester
        int faculty_id FK
    }

    CLASS_STUDENT {
        int id PK
        int class_id FK
        int student_id FK
    }

    ATTENDANCE {
        int id PK
        int class_id FK
        int student_id FK
        string date
        string status
    }

    ASSIGNMENT {
        int id PK
        int class_id FK
        int faculty_id FK
        string title
        string due_date
    }

    ASSIGNMENT_SUBMISSION {
        int id PK
        int assignment_id FK
        int student_id FK
        string file_path
        string submitted_at
    }

    STUDY_NOTE {
        int id PK
        int class_id FK
        int faculty_id FK
        string title
        string file_path
    }

    CLASS_EXAM {
        int id PK
        int class_id FK
        int faculty_id FK
        string exam_name
        float max_marks
    }

    EXAM_MARK {
        int id PK
        int class_id FK
        int student_id FK
        int faculty_id FK
        string exam_name
        float marks_obtained
        float max_marks
    }

    NOTICE {
        int id PK
        string title
        string target_audience
        int class_id FK
        int faculty_id FK
    }

    TIMETABLE_CONFIG {
        int id PK
        string title
        string academic_year
        string branch
        int year
        int semester
        string status
    }

    TIMETABLE_ENTRY {
        int id PK
        int config_id FK
        int class_id FK
        int faculty_id FK
        string section_code
        string day_of_week
        int period_number
        string room_no
    }

    EXAM_SCHEDULE_BATCH {
        int id PK
        string title
        string academic_year
        string branch
        int year
        int semester
        string status
    }

    EXAM_ROUTINE {
        int id PK
        int batch_id FK
        int class_id FK
        string subject
        string exam_date
        string start_time
        string end_time
        string room_no
    }
```

The schema models core institutional entities (`Department`, `Classroom`, `Faculty`, `Student`, `CollegeClass`) alongside class-level academic tables (`Attendance`, `Assignment`, `AssignmentSubmission`, `StudyNote`, `ClassExam`, `ExamMark`, `Notice`) and scheduling tables (`TimetableConfig`, `TimetableEntry`, `ExamScheduleBatch`, `ExamRoutine`). Additional notification tables (`TimetableNotification`, `UserNotification`) store role-scoped read/unread alerts.

---

## UML Diagrams

### Use Case Diagram

```mermaid
flowchart LR
    Admin["Administrator"]
    Faculty["Faculty"]
    Student["Student"]

    subgraph System["Campus OS"]
        UC_Auth(["Authenticate by Role"])

        UC_Users(["Manage Students, Faculty, Depts & Rooms"])
        UC_Classes(["Manage Classes & Enrollments"])
        UC_TTGen(["Generate & Edit Class Timetables"])
        UC_ExamSched(["Create & Publish Exam Schedules"])
        UC_AdminNotice(["Publish Official Admin Notices"])
        UC_Records(["View Attendance & Exam Mark Records"])

        UC_Attend(["Record Daily Class Attendance"])
        UC_Assign(["Manage Assignments & Review Submissions"])
        UC_Notes(["Upload Study Notes"])
        UC_Marks(["Configure Exams & Evaluate Marks / Copies"])
        UC_ClassNotice(["Post Class-Specific Notices"])
        UC_FacSched(["View Assigned Timetables & Exam Duties"])

        UC_StuAttend(["View Attendance & Percentages"])
        UC_Submit(["Download & Submit Assignments"])
        UC_StuNotes(["Download Study Notes"])
        UC_StuMarks(["View Exam Marks & Checked Copies"])
        UC_StuSched(["View Section Timetable & Exam Schedule"])
        UC_StuNotice(["View Admin & Class Notices"])
    end

    Admin --- UC_Auth
    Admin --- UC_Users
    Admin --- UC_Classes
    Admin --- UC_TTGen
    Admin --- UC_ExamSched
    Admin --- UC_AdminNotice
    Admin --- UC_Records

    Faculty --- UC_Auth
    Faculty --- UC_Attend
    Faculty --- UC_Assign
    Faculty --- UC_Notes
    Faculty --- UC_Marks
    Faculty --- UC_ClassNotice
    Faculty --- UC_FacSched

    Student --- UC_Auth
    Student --- UC_StuAttend
    Student --- UC_Submit
    Student --- UC_StuNotes
    Student --- UC_StuMarks
    Student --- UC_StuSched
    Student --- UC_StuNotice
```

### Sequence Diagram – Timetable Generation, Publishing & Update Notification

```mermaid
sequenceDiagram
    actor Admin as Administrator
    participant UI as Admin Timetable UI
    participant Flask as Flask Backend (timetable_routes.py)
    participant Solver as OR-Tools CP-SAT (timetable_engine.py)
    participant DB as SQLite Database
    actor Faculty as Assigned Faculty
    actor Student as Section Student

    Admin->>UI: Configure academic year, sections, periods & subjects
    UI->>Flask: POST /api/admin/timetable/configs
    Flask->>DB: Save TimetableConfig & subject assignments
    DB-->>Flask: Config ID
    Flask-->>UI: Configuration saved

    UI->>Flask: POST /api/admin/timetable/configs/{id}/generate
    Flask->>DB: Load config, sections, faculty & rooms
    Flask->>Solver: Solve multi-section conflict-free schedule
    Solver-->>Flask: Validated weekly slot assignments
    Flask->>DB: Store TimetableEntry rows
    Flask-->>UI: Render box-grid timetable

    Admin->>UI: Click Publish Timetable
    UI->>Flask: POST /api/admin/timetable/configs/{id}/publish
    Flask->>DB: Mark entries Published & resolve section students + assigned faculty
    Flask->>DB: Insert targeted TimetableNotification & UserNotification records
    Flask-->>UI: Published confirmation

    Faculty->>Flask: GET /api/faculty/structured-timetable & /api/faculty/admin-notices
    Flask->>DB: Query assigned sections & unread faculty notices
    DB-->>Flask: Assigned routine & publish notice
    Flask-->>Faculty: Display class timetable & notice card

    Student->>Flask: GET /api/student/timetable & /api/student/admin-notices
    Flask->>DB: Query student's section routine & unread section notices
    DB-->>Flask: Section routine & publish notice
    Flask-->>Student: Display section timetable & notice card

    Admin->>UI: Edit a published slot (room, timing or faculty)
    UI->>Flask: PUT /api/admin/timetable/entries/{entry_id}
    Flask->>DB: Validate room/faculty conflicts & save change
    Flask->>DB: Create change-only diff notifications for affected students & faculty
    Flask-->>UI: Changes saved
```

---

## Project Folder Structure

```text
Campus-OS/
├── app.py
├── timetable_engine.py
├── timetable_routes.py
├── exam_routes.py
├── requirements.txt
├── .env.example
├── .gitignore
├── README.md
├── templates/
│   ├── base.html
│   ├── saas_base.html
│   ├── dashboard.html
│   ├── login.html
│   ├── admin.html
│   ├── admin_module.html
│   ├── admin_class.html
│   ├── _admin_modals.html
│   ├── _timetable_workspace.html
│   ├── _exam_workspace.html
│   ├── faculty.html
│   ├── faculty_class.html
│   ├── faculty_notices.html
│   ├── faculty_timetable.html
│   ├── student.html
│   ├── student_class.html
│   ├── student_notices.html
│   ├── student_routines.html
│   ├── 404.html
│   └── 500.html
└── static/
    ├── css/
    │   ├── admin.css
    │   ├── dashboard.css
    │   ├── faculty.css
    │   ├── login.css
    │   ├── saas.css
    │   ├── student.css
    │   ├── style.css
    │   └── timetable.css
    ├── js/
    │   ├── admin.js
    │   ├── dashboard.js
    │   ├── exam_schedule.js
    │   ├── faculty.js
    │   ├── login.js
    │   ├── notifications.js
    │   ├── script.js
    │   ├── student.js
    │   └── timetable.js
    └── images/
        ├── campus-aerial.webp
        ├── campus-auditorium.webp
        ├── campus-cst-block.jpg
        └── campus-gate.webp
```

---

## Local Installation and Setup

### Prerequisites
- **Python 3.10 or higher** (compatible with Flask 3.1 and Google OR-Tools)
- **pip** (bundled with Python)
- **Git**

### Step 1: Clone the repository
```bash
git clone https://github.com/deepmanna2007/Campus-OS.git
```

### Step 2: Navigate to the project directory
```bash
cd Campus-OS
```

### Step 3: Create a virtual environment

**Windows (PowerShell):**
```powershell
python -m venv .venv
```

**Linux / macOS:**
```bash
python3 -m venv .venv
```

### Step 4: Activate the virtual environment

**Windows (PowerShell):**
```powershell
.\.venv\Scripts\Activate.ps1
```

**Linux / macOS:**
```bash
source .venv/bin/activate
```

### Step 5: Install dependencies
```bash
pip install -r requirements.txt
```

### Step 6: Configure local environment
Create a local `.env` file in the project root by copying `.env.example`:

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env
```

**Linux / macOS:**
```bash
cp .env.example .env
```

Update `.env` with local values (replace `SECRET_KEY` with your own random string):
```env
SECRET_KEY="replace-with-a-long-random-secret-key"
DATABASE_URL="sqlite:///app.db"
DEBUG=True
```

- `SECRET_KEY` signs Flask user sessions (if omitted, Flask generates a temporary key on each restart).
- `DATABASE_URL` sets the SQLAlchemy database URI and defaults to `sqlite:///app.db` inside the `instance/` directory.
- `DEBUG` enables Flask debug mode locally when set to `True`.

### Step 7: Run the application
```bash
python app.py
```

On the first run, Campus OS automatically creates the SQLite database (`instance/app.db`) and initializes all required tables.

### Step 8: Open in browser
Open the following URL in your web browser:
```text
http://127.0.0.1:5000
```

---

## Requirements

All Python packages required by Campus OS are pinned in `requirements.txt` (including Flask, Flask-SQLAlchemy, SQLAlchemy, Google OR-Tools, python-dotenv, and Werkzeug). Install them inside your active virtual environment with:

```bash
pip install -r requirements.txt
```

---

## Running the Application

After completing the initial setup, launch Campus OS anytime from the `Campus-OS` directory by activating your virtual environment and starting the Flask server:

```bash
python app.py
```

Then navigate to `http://127.0.0.1:5000` in your browser to access the public home page and the Admin, Faculty, and Student login portals.
