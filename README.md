# DocsDrafter 2.0

DocsDrafter 2.0 is a multi-tenant Human Resource Management System (HRMS) and AI-powered document drafting workspace.

## Core Modules

- **Company & Platform Administration:** Multi-tenant company registration, approval workflow, user & role management, and platform-wide oversight.
- **Employee Management:** Employee directory, department management, and employment records.
- **Recruitment & ATS:** Job postings, public career portal (`/careers`), candidate pipeline, interview scheduling & feedback, offer letter generation, and candidate-to-employee conversion.
- **Employee Onboarding:** New-hire checklists, task tracking, document uploads, and invitation/activation (`/activate`).
- **Leave Management:** Leave types, employee balances, leave requests, approval/rejection workflows, and absence calendar.
- **Centralized Document Repository:** Folders, categories, file uploads, inline previews, version history & restore, role-based permissions, and shareable links.
- **AI Document Drafter:** Tiptap rich-text editor, AI drafting & rewrite assistance, template library, version history, and DOCX/PDF export with company letterhead selection.
- **Company Branding & Letterheads:** Logo upload, brand colors, and letterhead templates with live document preview.
- **Employee Self-Service (ESS) & Notifications:** Personal profile (`/profile`), leave & onboarding tracking, and a centralized in-app notification center.
- **Reporting & Analytics:** Workforce, recruitment, leave, onboarding, and repository metrics with CSV export.

## Tech Stack

- **Backend:** FastAPI (Python), SQLAlchemy, Alembic, Celery workers
- **Frontend:** Next.js 16.5.3 (App Router, Turbopack), TypeScript, Tailwind CSS v4, Tiptap

## Project Structure

```
backend/   FastAPI application, services, workers, tests
frontend/  Next.js web application
```

## Getting Started

### Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload
```

Copy `backend/.env.example` to `backend/.env` and fill in the required values.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

To create a production build:

```bash
cd frontend
npm run build
```

### Run Backend Tests

```bash
cd backend
pytest
```

## License

All rights reserved.
