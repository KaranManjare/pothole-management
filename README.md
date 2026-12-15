# Road Hazard Reporting API

FastAPI backend for the Pothole Reporting and Location-Based Road Hazard Management System. It implements the supplied scope modules: user accounts and roles, pothole reports and images, nearby facilities and weighted severity, authority assignment, status history, and repair evidence.

Project folders: `backend/` contains the API, Python requirements, backend environment files, and uploaded report images; `frontend/` contains the React/Vite application.

## Requirements

- Python 3.11 or newer
- PostgreSQL 14 or newer

## Run locally

```powershell
# Run these commands from the project root the first time only.
python -m venv .venv
.\.venv\Scripts\Activate.ps1
Set-Location backend
pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
uvicorn app.main:app --reload
```

For later runs, activate the root `.venv`, change to `backend/`, then start Uvicorn from there so it reads `backend/.env` and stores uploads in `backend/uploads/`.

Create a PostgreSQL role and database before starting the API. For example, connect to PostgreSQL as an administrator and run:

```sql
CREATE ROLE pothole_user WITH LOGIN PASSWORD 'choose-a-strong-password';
CREATE DATABASE pothole_reporting OWNER pothole_user;
```

Replace `CHANGE_ME` in `backend/.env` with that role's password. If the password contains reserved URL characters such as `@`, `:`, `/`, or `#`, percent-encode them in the connection URL. Set `JWT_SECRET_KEY` to a separate long random secret. The API creates its tables and default severity rules on startup. Open `http://127.0.0.1:8000/docs` for the interactive API reference. `GET /health` checks that the service is running.

## Frontend

The React/Vite client lives in `frontend/` and uses OpenStreetMap tiles for public and staff maps. New report locations are reverse-geocoded to the nearest mapped street and locality through Nominatim; `NOMINATIM_URL` can point to another compatible service. If lookup is unavailable or the map has no street-level data, the report keeps its coordinates. Start the API first, then in a second PowerShell window:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Public reports, maps, and updates are available without an account. Selecting **Report a road issue** opens sign-in or registration. Staff sign in at `/staff`; admin and repair authority dashboards remain protected by their account roles. The Vite server proxies API and uploaded-image requests to the local FastAPI server, avoiding browser cross-origin and mixed-content errors.

To enable mobile camera and GPS over the same Wi-Fi, run `npm run setup:https` from `frontend/`, then restart `npm run dev`. The setup creates a local certificate authority and an HTTPS certificate for the computer's current Wi-Fi IP, and trusts that authority for the current Windows user. Open `https://<computer-LAN-IP>:5173` on the phone after importing `frontend/certs/roadkind-local-ca.crt` as a trusted certificate authority. The phone and computer must be on the same Wi-Fi; this does not create remote access or a tunnel. Browsers require a secure origin (HTTPS or `localhost`) for camera and location. The report form only captures through the live camera and has no gallery picker. When the Wi-Fi IP changes, rerun `npm run setup:https` and restart Vite; the same local CA is reused.

## First administrator

Set `ADMIN_EMAIL`, `ADMIN_PASSWORD` (at least 12 characters), and optionally `ADMIN_NAME` in the environment, then from `backend/` run:

```powershell
python -m app.create_admin
```

Public registration creates citizen accounts. An administrator can create or promote a repair authority from the staff dashboard by entering the contact name, sign-in email, and initial password. The authority signs in at `/staff`; creating the authority again for the same email resets its password. Never use the sample JWT secret in a deployed environment.

## Main endpoints

All application routes use the `/api/v1` prefix. Login accepts OAuth2 form fields (`username` is the email, `password` is the password); use the returned bearer token for protected routes.

| Area | Routes |
| --- | --- |
| Accounts | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Reports | `POST /reports`, `GET /reports`, `GET /reports/{id}`, `GET /reports/mine`, `POST /reports/{id}/images`, `PATCH /reports/{id}/status`, admin-only `DELETE /reports/{id}` |
| Facilities | `GET /facilities`, `GET /facilities/nearby`, `POST /facilities`, `POST /facilities/import-osm` |
| Severity | `GET /severity-assessment`, `GET /severity-rules`, `PUT /severity-rules` |
| Authorities | `GET /authorities`, `POST /authorities`, `PATCH /authorities/{id}`, admin-only `DELETE /authorities/{id}` |
| Repair workflow | `POST /reports/{id}/assignments`, `PATCH /assignments/{id}/status`, `POST /assignments/{id}/evidence` |

The public report list supports status, priority, and latitude/longitude bounds for map views. New submissions are rejected with HTTP 409 if an unresolved report is within 200 m; repaired or rejected reports do not block future submissions. Image uploads accept JPEG, PNG, or WebP up to 8 MB by default; files are stored under `UPLOAD_DIR` and served at `/uploads/`. Severity is calculated at submission from facility weights and distance thresholds. The report screen previews that score, and adding facilities or changing a rule recalculates existing scores. Administrators can import schools, colleges, universities, hospitals, clinics, police and fire stations, and railway stops from OpenStreetMap Overpass. Imports search a 1 km radius by default using compact bounding-box queries and three global Overpass endpoints. If providers report capacity or timeout errors, the importer backs off once and retries the affected endpoints at 500 m; the dashboard reports when it used that reduced radius. Public Overpass services can still be temporarily unavailable.

## Data model

The tables follow the supplied ER diagram: `users`, `pothole_reports`, `report_images`, `facilities`, `severity_rules`, `authorities`, `authority_assignments`, `status_history`, and `repair_evidence`. The implementation also records who changed a status and an optional status note for audit history.

For a public deployment, put uploaded images in managed object storage and serve them through an appropriate access policy; the local filesystem storage is intended for development and demonstration.
