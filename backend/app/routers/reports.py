from pathlib import Path, PurePosixPath

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.database import get_db
from app.geocoding import reverse_geocode
from app.models import ACTIVE_ASSIGNMENT_STATUSES, PotholeReport, ReportImage, StatusHistory, User
from app.schemas import ReportCreate, ReportOut, StatusUpdate
from app.security import get_current_user, require_roles
from app.services import assess_severity, nearby_open_report
from app.uploads import save_upload

router = APIRouter(prefix="/reports", tags=["Pothole reports"])


def fetch_report(db: Session, report_id: int) -> PotholeReport:
    report = db.query(PotholeReport).options(
        joinedload(PotholeReport.images), joinedload(PotholeReport.history),
        joinedload(PotholeReport.assignments),
    ).filter(PotholeReport.report_id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    return report


@router.post("", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
async def create_report(data: ReportCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    duplicate = nearby_open_report(db, data.latitude, data.longitude, radius_m=200)
    if duplicate:
        existing_report, distance = duplicate
        report_label = f"PH-{existing_report.report_id:04d}"
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An unresolved report ({report_label}) is already {round(distance)} m away. New reports are blocked within 200 m until that issue is repaired or rejected.",
        )
    score, level = assess_severity(db, data.latitude, data.longitude)
    address = await reverse_geocode(data.latitude, data.longitude)
    if not address:
        address = f"{data.latitude:.5f}, {data.longitude:.5f}"
    report = PotholeReport(citizen_id=user.user_id, description=data.description.strip(), latitude=data.latitude,
        longitude=data.longitude, address=address, priority_score=score, priority_level=level, status="reported")
    db.add(report)
    db.flush()
    db.add(StatusHistory(report_id=report.report_id, status="reported", changed_by=user.user_id, note="Report submitted"))
    db.commit()
    return fetch_report(db, report.report_id)


@router.get("", response_model=list[ReportOut])
def list_reports(
    status_filter: str | None = Query(default=None, alias="status"),
    priority: str | None = None,
    min_lat: float | None = Query(default=None, ge=-90, le=90),
    max_lat: float | None = Query(default=None, ge=-90, le=90),
    min_lon: float | None = Query(default=None, ge=-180, le=180),
    max_lon: float | None = Query(default=None, ge=-180, le=180),
    limit: int = Query(default=100, ge=1, le=500), offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    query = db.query(PotholeReport).options(joinedload(PotholeReport.images), joinedload(PotholeReport.history), joinedload(PotholeReport.assignments))
    if status_filter:
        query = query.filter(PotholeReport.status == status_filter)
    if priority:
        query = query.filter(PotholeReport.priority_level == priority)
    if min_lat is not None: query = query.filter(PotholeReport.latitude >= min_lat)
    if max_lat is not None: query = query.filter(PotholeReport.latitude <= max_lat)
    if min_lon is not None: query = query.filter(PotholeReport.longitude >= min_lon)
    if max_lon is not None: query = query.filter(PotholeReport.longitude <= max_lon)
    return query.order_by(PotholeReport.created_at.desc()).offset(offset).limit(limit).all()


@router.get("/mine", response_model=list[ReportOut])
def my_reports(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return db.query(PotholeReport).options(joinedload(PotholeReport.images), joinedload(PotholeReport.history), joinedload(PotholeReport.assignments)).filter(
        PotholeReport.citizen_id == user.user_id).order_by(PotholeReport.created_at.desc()).all()


@router.get("/{report_id}", response_model=ReportOut)
def get_report(report_id: int, db: Session = Depends(get_db)):
    return fetch_report(db, report_id)


@router.delete("/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_report(report_id: int, db: Session = Depends(get_db), _: User = Depends(require_roles("admin"))):
    report = db.query(PotholeReport).filter(PotholeReport.report_id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    upload_paths = [image.image_path for image in report.images]
    for assignment in report.assignments:
        upload_paths.extend(evidence.filepath for evidence in assignment.evidence)

    db.delete(report)
    db.commit()

    upload_root = Path(settings.upload_dir).resolve()
    for stored_path in upload_paths:
        parts = PurePosixPath(stored_path).parts
        if len(parts) != 4 or parts[:2] != ("/", "uploads") or parts[2] not in {"reports", "repairs"}:
            continue
        file_path = (upload_root / parts[2] / parts[3]).resolve()
        if file_path.is_relative_to(upload_root):
            try:
                file_path.unlink(missing_ok=True)
            except OSError:
                pass
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{report_id}/images", response_model=ReportOut)
def add_report_image(report_id: int, image: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    report = db.get(PotholeReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if report.citizen_id != user.user_id and user.role != "admin":
        raise HTTPException(status_code=403, detail="Only the report owner can add report images")
    path = save_upload(image, "reports")
    db.add(ReportImage(report_id=report_id, image_path=path))
    db.commit()
    return fetch_report(db, report_id)


@router.patch("/{report_id}/status", response_model=ReportOut)
def update_report_status(report_id: int, data: StatusUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    report = db.get(PotholeReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if user.role not in {"admin", "authority"}:
        raise HTTPException(status_code=403, detail="Only administrators and assigned authorities can update report status")
    if user.role == "authority":
        raise HTTPException(status_code=403, detail="Use your active assignment to update repair progress")
    if data.status == "repaired":
        raise HTTPException(status_code=409, detail="Complete the active repair assignment with photo evidence to mark this report repaired")
    if data.status in {"assigned", "in_progress"}:
        raise HTTPException(status_code=409, detail="Use the assignment actions to update repair progress")
    report.status = data.status
    history_note = data.note
    if user.role == "admin" and data.status == "rejected":
        cancelled_authorities = []
        for assignment in report.assignments:
            if assignment.assignment_status in ACTIVE_ASSIGNMENT_STATUSES:
                assignment.assignment_status = "cancelled"
                cancelled_authorities.append(assignment.authority.authority_name)
        if cancelled_authorities:
            cancellation_note = f"Active assignments cancelled for {', '.join(cancelled_authorities)}"
            history_note = f"{data.note.strip()} · {cancellation_note}" if data.note and data.note.strip() else cancellation_note
    db.add(StatusHistory(report_id=report_id, status=data.status, changed_by=user.user_id, note=history_note))
    db.commit()
    return fetch_report(db, report_id)
