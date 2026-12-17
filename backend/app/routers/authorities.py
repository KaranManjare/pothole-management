from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import ACTIVE_ASSIGNMENT_STATUSES, Authority, AuthorityAssignment, PotholeReport, RepairEvidence, StatusHistory, User
from app.schemas import AssignmentAction, AssignmentCreate, AssignmentOut, AssignmentReassign, AssignmentStatusUpdate, AuthorityCreate, AuthorityOut, AuthorityUpdate, ReportOut
from app.security import hash_password, require_roles
from app.uploads import save_upload
from app.routers.reports import fetch_report

router = APIRouter(tags=["Authorities and repairs"])


def get_assignment_for_user(assignment_id: int, user: User, db: Session) -> AuthorityAssignment:
    assignment = db.get(AuthorityAssignment, assignment_id)
    if not assignment:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if user.role == "authority" and (not assignment.authority.email or assignment.authority.email.lower() != user.email.lower()):
        raise HTTPException(status_code=403, detail="This assignment belongs to another authority")
    return assignment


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

    for assignment in list(authority.assignments):
        if assignment.assignment_status not in ACTIVE_ASSIGNMENT_STATUSES:
            continue
        assignment.assignment_status = "cancelled"
        report = assignment.report
        other_active_assignment = any(
            other.assignment_id != assignment.assignment_id
            and other.assignment_status in ACTIVE_ASSIGNMENT_STATUSES
            for other in report.assignments
        )
        if not other_active_assignment and report.status not in {"repaired", "rejected"}:
            report.status = "under_review"
            db.add(StatusHistory(
                report_id=report.report_id,
                status="under_review",
                changed_by=admin.user_id,
                note=f"{authority.authority_name} was deactivated; assignment cancelled and report returned to review",
            ))

    if authority.email:
        account = db.query(User).filter(func.lower(User.email) == authority.email.lower()).first()
        if account and account.role == "authority":
            account.role = "citizen"

    authority.active = False
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/reports/{report_id}/assignments", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
def assign_report(report_id: int, data: AssignmentCreate, db: Session = Depends(get_db), admin: User = Depends(require_roles("admin"))):
    report = db.get(PotholeReport, report_id)
    authority = db.get(Authority, data.authority_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    if not authority or not authority.active:
        raise HTTPException(status_code=404, detail="Active authority not found")
    if report.status in {"repaired", "rejected"}:
        raise HTTPException(status_code=409, detail="Closed reports cannot be assigned")
    current_assignment = db.query(AuthorityAssignment).filter(
        AuthorityAssignment.report_id == report_id,
        AuthorityAssignment.assignment_status.in_(ACTIVE_ASSIGNMENT_STATUSES),
    ).first()
    if current_assignment:
        raise HTTPException(status_code=409, detail="This report already has an active assignment. Reassign the current assignment instead.")
    assignment = AuthorityAssignment(report_id=report_id, authority_id=authority.authority_id, assigned_by=admin.user_id)
    db.add(assignment)
    report.status = "assigned"
    db.add(StatusHistory(report_id=report_id, status="assigned", changed_by=admin.user_id, note=f"Assigned to {authority.authority_name}"))
    db.commit()
    return fetch_report(db, report_id)


@router.post("/assignments/{assignment_id}/reassign", response_model=ReportOut)
def reassign_report(assignment_id: int, data: AssignmentReassign, db: Session = Depends(get_db), admin: User = Depends(require_roles("admin"))):
    assignment = db.get(AuthorityAssignment, assignment_id)
    if not assignment:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if assignment.assignment_status not in ACTIVE_ASSIGNMENT_STATUSES:
        raise HTTPException(status_code=409, detail="Only an active assignment can be reassigned")

    report = assignment.report
    if report.status in {"repaired", "rejected"}:
        raise HTTPException(status_code=409, detail="Closed reports cannot be reassigned")
    authority = db.get(Authority, data.authority_id)
    if not authority or not authority.active:
        raise HTTPException(status_code=404, detail="Active authority not found")
    if authority.authority_id == assignment.authority_id:
        raise HTTPException(status_code=422, detail="Choose a different authority to reassign this report")

    old_authority_name = assignment.authority.authority_name
    assignment.assignment_status = "reassigned"
    new_assignment = AuthorityAssignment(
        report_id=report.report_id,
        authority_id=authority.authority_id,
        assigned_by=admin.user_id,
    )
    db.add(new_assignment)
    report.status = "assigned"
    reason = f"Reassigned from {old_authority_name} to {authority.authority_name}"
    if data.note and data.note.strip():
        reason = f"{reason}: {data.note.strip()}"
    db.add(StatusHistory(report_id=report.report_id, status="assigned", changed_by=admin.user_id, note=reason))
    db.commit()
    return fetch_report(db, report.report_id)


@router.post("/assignments/{assignment_id}/cancel", response_model=AssignmentOut)
def cancel_assignment(assignment_id: int, data: AssignmentAction, db: Session = Depends(get_db), admin: User = Depends(require_roles("admin"))):
    assignment = db.get(AuthorityAssignment, assignment_id)
    if not assignment:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if assignment.assignment_status not in ACTIVE_ASSIGNMENT_STATUSES:
        raise HTTPException(status_code=409, detail="Only an active assignment can be cancelled")

    report = assignment.report
    if report.status in {"repaired", "rejected"}:
        raise HTTPException(status_code=409, detail="Closed reports cannot have their assignments cancelled")
    assignment.assignment_status = "cancelled"
    report.status = "under_review"
    note = f"Assignment to {assignment.authority.authority_name} was cancelled"
    if data.note and data.note.strip():
        note = f"{note}: {data.note.strip()}"
    db.add(StatusHistory(report_id=report.report_id, status="under_review", changed_by=admin.user_id, note=note))
    db.commit()
    db.refresh(assignment)
    return assignment


@router.patch("/assignments/{assignment_id}/status", response_model=AssignmentOut)
def update_assignment(assignment_id: int, data: AssignmentStatusUpdate, db: Session = Depends(get_db), user: User = Depends(require_roles("admin", "authority"))):
    assignment = get_assignment_for_user(assignment_id, user, db)
    if assignment.assignment_status not in ACTIVE_ASSIGNMENT_STATUSES:
        raise HTTPException(status_code=409, detail="This assignment is no longer active")
    allowed_transitions = {
        "assigned": {"accepted", "in_progress", "declined"},
        "accepted": {"in_progress", "declined"},
        "in_progress": set(),
    }
    if data.assignment_status not in allowed_transitions[assignment.assignment_status]:
        raise HTTPException(status_code=409, detail=f"Cannot change an assignment from {assignment.assignment_status} to {data.assignment_status}")

    report = assignment.report
    if report.status in {"repaired", "rejected"}:
        raise HTTPException(status_code=409, detail="Closed reports cannot have their assignments updated")
    assignment.assignment_status = data.assignment_status
    if data.assignment_status == "in_progress":
        report.status = "in_progress"
        history_status = "in_progress"
        default_note = f"{assignment.authority.authority_name} started repair work"
    elif data.assignment_status == "declined":
        report.status = "under_review"
        history_status = "under_review"
        default_note = f"{assignment.authority.authority_name} declined the assignment"
    else:
        history_status = report.status
        default_note = f"{assignment.authority.authority_name} accepted the assignment"
    db.add(StatusHistory(
        report_id=report.report_id,
        status=history_status,
        changed_by=user.user_id,
        note=data.note.strip() if data.note and data.note.strip() else default_note,
    ))
    db.commit()
    db.refresh(assignment)
    return assignment


@router.post("/assignments/{assignment_id}/complete", response_model=AssignmentOut, status_code=status.HTTP_200_OK)
def complete_assignment(
    assignment_id: int,
    image: UploadFile = File(...),
    note: str | None = Form(default=None, max_length=500),
    db: Session = Depends(get_db),
    user: User = Depends(require_roles("admin", "authority")),
):
    assignment = get_assignment_for_user(assignment_id, user, db)
    if assignment.assignment_status != "in_progress":
        raise HTTPException(status_code=409, detail="Start the repair before marking it complete")
    report = assignment.report
    if report.status in {"repaired", "rejected"}:
        raise HTTPException(status_code=409, detail="This report is already closed")

    filepath = save_upload(image, "repairs")
    assignment.assignment_status = "completed"
    report.status = "repaired"
    completion_note = note.strip() if note and note.strip() else "Repair completed"
    db.add(RepairEvidence(assignment_id=assignment.assignment_id, filepath=filepath))
    db.add(StatusHistory(report_id=report.report_id, status="repaired", changed_by=user.user_id, note=completion_note))
    try:
        db.commit()
    except Exception:
        db.rollback()
        (Path(settings.upload_dir) / "repairs" / Path(filepath).name).unlink(missing_ok=True)
        raise
    db.refresh(assignment)
    return assignment


@router.post("/assignments/{assignment_id}/evidence", response_model=AssignmentOut, status_code=status.HTTP_201_CREATED)
def upload_repair_evidence(assignment_id: int, image: UploadFile = File(...), db: Session = Depends(get_db),
                           user: User = Depends(require_roles("admin", "authority"))):
    assignment = get_assignment_for_user(assignment_id, user, db)
    if assignment.assignment_status not in ACTIVE_ASSIGNMENT_STATUSES:
        raise HTTPException(status_code=409, detail="Repair evidence can only be added to an active assignment")
    path = save_upload(image, "repairs")
    db.add(RepairEvidence(assignment_id=assignment_id, filepath=path))
    db.commit()
    db.refresh(assignment)
    return assignment
