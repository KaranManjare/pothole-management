# Roadkind

Roadkind is a road hazard reporting app with a React frontend and FastAPI backend. It lets people report hazards and lets staff manage reports and repairs.

## Requirements

- Python 3.11 or newer
- PostgreSQL 14 or newer
- Node.js and npm

## Set up the database

Create a PostgreSQL role and database (for example, in pgAdmin's Query Tool):

```sql
CREATE ROLE pothole_user WITH LOGIN PASSWORD 'choose-a-strong-password';
CREATE DATABASE pothole_reporting OWNER pothole_user;
```

## Run locally on Windows

Clone the repository, open PowerShell in the project folder, then create the Python environment and configure the backend:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
cd backend
Copy-Item .env.example .env
```

Edit `backend/.env`: put the PostgreSQL password in `DATABASE_URL` and replace `JWT_SECRET_KEY` with a long random secret. Then install dependencies and start the API:

```powershell
pip install -r requirements.txt
uvicorn app.main:app --reload
```

For later runs, open PowerShell in `backend/`, activate the root `.venv` with `..\.venv\Scripts\Activate.ps1`, and run `uvicorn app.main:app --reload`.

In a second PowerShell window, set up and start the frontend:

```powershell
cd frontend
Copy-Item .env.example .env.local
npm ci
npm run dev
```

Open the local URL printed by Vite. The API is available at `http://127.0.0.1:8000`, with interactive documentation at `http://127.0.0.1:8000/docs`.

## Create the first administrator

With the Python environment activated, open PowerShell in `backend/` and run:

```powershell
$env:ADMIN_EMAIL = "admin@example.com"
$env:ADMIN_PASSWORD = "use-a-strong-password"
python -m app.create_admin
```

The password must be at least 12 characters. Sign in to the staff area at `/staff`. Public registration creates citizen accounts; administrators can create repair authority accounts from the staff dashboard.

Administrators can assign, reassign, or cancel repair work from the reports queue. Reassignment and cancellation keep the previous assignment and its evidence in the report history. Authorities start work from their assigned queue and mark a repair complete by attaching a completion photo; the app then records the completed assignment and report status together. Removing an authority deactivates its account and cancels active work while keeping its history.

## Mobile camera and location (optional)

Camera and GPS access on a phone requires HTTPS. From `frontend/`, run `npm run setup:https`, then restart `npm run dev`. On the phone, open the HTTPS address printed by the script while connected to the same Wi-Fi, and install `frontend/certs/roadkind-local-ca.crt` as a trusted certificate. If your computer's Wi-Fi IP changes, rerun the setup script and use the new address.

## Notes

- The API creates its tables and default severity rules when it starts.
- Local settings, dependencies, HTTPS certificates, and uploaded images are not stored in Git. Copy the example environment files and install dependencies on each computer.
- OpenStreetMap tiles and public Nominatim/Overpass services are used for maps, address lookup, and nearby facility imports; those public services may occasionally be unavailable.
- Local image storage is for development. A public deployment should use managed object storage and production secrets.
