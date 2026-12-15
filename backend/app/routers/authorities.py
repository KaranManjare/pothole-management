from pathlib import Path, PurePosixPath

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import Authority, AuthorityAssignment, PotholeReport, RepairEvidence, StatusHistory, User
from app.schemas import AssignmentCreate, AssignmentOut, AuthorityCreate, AuthorityOut, AuthorityUpdate, ReportOut
from app.security import hash_password, require_roles
from app.uploads import save_upload
from app.routers.reports import fetch_report

router = APIRouter(tags=["Authorities and repairs"])


@router.get("/authorities", response_model=list[AuthorityOut])
def list_authorities(active: bool = True, db: Session = Depends(get_db)):
    return db.query(Authority).filter(Authority.active == active).order_by(Authority.authority_name).all()


@router.post("/authorities", response_model=AuthorityOut, status_code=status.HTTP_201_CREATED)
def create_authority(data: AuthorityCreate, db: Session = Depends(get_db), _: User = Depends(require_roles("admin"))):
    email = str(data.email).lower()
    user = db.query(User).filter(func.lower(User.email) == email).first()
    if user is None:
        user = User(full_name=data.full_name, email=email, password_hash=hash_password(data.password), role="authority")
        db.add(user)
    else:
        user.full_name = data.full_name
        user.password_hash = hash_password(data.password)
        user.role = "authority"

    authority = db.query(Authority).filter(func.lower(Authority.email) == email).first()
    if authority is None:
        authority = Authority(email=email)
        db.add(authority)
    authority.authority_name = data.authority_name
    authority.authority_type = data.authority_type
    authority.jurisdiction = data.jurisdiction
    authority.active = True
    db.commit()
    db.refresh(authority)
    return authority


@router.patch("/authorities/{authority_id}", response_model=AuthorityOut)
def update_authority(authority_id: int, data: AuthorityUpdate, db: Session = Depends(get_db), _: User = Depends(require_roles("admin"))):
    authority = db.get(Authority, authority_id)
    if not authority:
        raise HTTPException(status_code=404, detail="Authority not found")
    for key, value in data.model_dump().items():
        setattr(authority, key, value)
    db.commit()
    db.refresh(authority)
    return authority


@router.delete("/authorities/{authority_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_authority(authority_id: int, db: Session = Depends(get_db), admin: User = Depends(require_roles("admin"))):
    authority = db.get(Authority, authority_id)
    if not authority:
        raise HTTPException(status_code=404, detail="Authority not found")

    assignments = list(authority.assignments)
    evidence_paths = [evidence.filepath for assignment in assignments for evidence in assignment.evidence]
    affected_report_ids = {assignment.report_id for assignment in assignments}
    for report_id in affected_report_ids:
        report = db.get(PotholeReport, report_id)
        if not report or report.status not in {"assigned", "in_progress"}:
            continue
        other_assignment = db.query(AuthorityAssignment.assignment_id).filter(
            AuthorityAssignment.report_id == report_id,
            AuthorityAssignment.authority_id != authority_id,
        ).first()
        if other_assignment is None:
            report.status = "under_review"
            db.add(StatusHistory(report_id=report_id, status="under_review", changed_by=admin.user_id,
                                 note=f"{authority.authority_name} was removed; report returned to review"))

    for assignment in assignments:
        db.delete(assignment)

    if authority.email:
        account = db.query(User).filter(func.lower(User.email) == authority.email.lower()).first()
        if account and account.role == "authority":
            account.role = "citizen"

    db.delete(authority)
    db.commit()

    upload_root = Path(settings.upload_dir).resolve()
    for stored_path in evidence_paths:
        parts = PurePosixPath(stored_path).parts
        if len(parts) != 4 or parts[:2] != ("/", "uploads") or parts[2] != "repairs":
            continue
        file_path = (upload_root / parts[2] / parts[3]).resolve()
        if file_path.is_relative_to(upload_root):
            try:
                file_path.unlink(missing_ok=True)
            except OSError:
                pass
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/reports/{report_id}/assignments", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
def assign_report(report_id: int, data: AssignmentCreate, db: Session = Depends(get_db), admin: User = Depends(require_roles("admin"))):
    report = db.get(PotholeReport, report_id)
    authority = db.get(Authority, data.authority_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if not authority or not authority.active:
        raise HTTPException(status_code=404, detail="Active authority not found")
    assignment = AuthorityAssignment(report_id=report_id, authority_id=authority.authority_id, assigned_by=admin.user_id)
    db.add(assignment)
    report.status = "assigned"
    db.add(StatusHistory(report_id=report_id, status="assigned", changed_by=admin.user_id, note=f"Assigned to {authority.authority_name}"))
    db.commit()
    return fetch_report(db, report_id)


@router.patch("/assignments/{assignment_id}/status", response_model=AssignmentOut)
def update_assignment(assignment_id: int, assignment_status: str, db: Session = Depends(get_db), user: User = Depends(require_roles("admin", "authority"))):
    assignment = db.get(AuthorityAssignment, assignment_id)
    if not assignment:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if user.role == "authority" and (not assignment.authority.email or assignment.authority.email.lower() != user.email.lower()):
        raise HTTPException(status_code=403, detail="This assignment belongs to another authority")
    allowed = {"assigned", "accepted", "in_progress", "completed", "declined"}
    if assignment_status not in allowed:
        raise HTTPException(status_code=422, detail=f"Status must be one of: {', '.join(sorted(allowed))}")
    assignment.assignment_status = assignment_status
    db.commit()
    db.refresh(assignment)
    return assignment


@router.post("/assignments/{assignment_id}/evidence", response_model=AssignmentOut, status_code=status.HTTP_201_CREATED)
def upload_repair_evidence(assignment_id: int, image: UploadFile = File(...), db: Session = Depends(get_db),
                           user: User = Depends(require_roles("admin", "authority"))):
    assignment = db.get(AuthorityAssignment, assignment_id)
    if not assignment:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if user.role == "authority" and (not assignment.authority.email or assignment.authority.email.lower() != user.email.lower()):
        raise HTTPException(status_code=403, detail="This assignment belongs to another authority")
    path = save_upload(image, "repairs")
    db.add(RepairEvidence(assignment_id=assignment_id, filepath=path))
    db.commit()
    db.refresh(assignment)
    return assignment
