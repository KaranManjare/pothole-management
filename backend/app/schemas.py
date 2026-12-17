from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class UserOut(ORMModel):
    user_id: int
    full_name: str
    email: EmailStr
    phone: str | None
    role: str
    created_at: datetime


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class ReportCreate(BaseModel):
    description: str = Field(min_length=5, max_length=4000)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    address: str | None = Field(default=None, max_length=400)


class ImageOut(ORMModel):
    image_id: int
    image_path: str
    uploaded_at: datetime


class StatusOut(ORMModel):
    history_id: int
    status: str
    changed_at: datetime
    note: str | None


class EvidenceOut(ORMModel):
    evidence_id: int
    filepath: str
    uploaded_at: datetime


class AssignmentOut(ORMModel):
    assignment_id: int
    report_id: int
    authority_id: int
    assigned_by: int | None
    assigned_at: datetime
    assignment_status: str
    evidence: list[EvidenceOut] = Field(default_factory=list)


class ReportOut(ORMModel):
    report_id: int
    description: str
    latitude: float
    longitude: float
    address: str | None
    priority_score: float
    priority_level: str
    status: str
    created_at: datetime
    updated_at: datetime
    images: list[ImageOut] = Field(default_factory=list)
    history: list[StatusOut] = Field(default_factory=list)
    assignments: list[AssignmentOut] = Field(default_factory=list)


class FacilityCreate(BaseModel):
    name: str = Field(min_length=2, max_length=180)
    facility_type: str = Field(min_length=2, max_length=50)
    address: str | None = None
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    email: EmailStr | None = None


class FacilityOut(ORMModel):
    facility_id: int
    name: str
    facility_type: str
    address: str | None
    latitude: float
    longitude: float
    email: str | None


class SeverityRuleCreate(BaseModel):
    facility_type: str = Field(min_length=2, max_length=50)
    weight: float = Field(gt=0, le=100)
    max_distance_m: float = Field(gt=0, le=100000)


class SeverityRuleOut(ORMModel):
    rule_id: int
    facility_type: str
    weight: float
    max_distance_m: float


class AuthorityCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    authority_name: str = Field(min_length=2, max_length=180)
    authority_type: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    jurisdiction: str | None = Field(default=None, max_length=300)


class AuthorityOut(ORMModel):
    authority_id: int
    authority_name: str
    authority_type: str
    email: str | None
    jurisdiction: str | None
    active: bool


class AuthorityUpdate(BaseModel):
    authority_name: str = Field(min_length=2, max_length=180)
    authority_type: str = Field(min_length=2, max_length=80)
    email: EmailStr | None = None
    jurisdiction: str | None = Field(default=None, max_length=300)
    active: bool = True


class AssignmentCreate(BaseModel):
    authority_id: int


class AssignmentReassign(BaseModel):
    authority_id: int
    note: str | None = Field(default=None, max_length=500)


class AssignmentStatusUpdate(BaseModel):
    assignment_status: Literal["accepted", "in_progress", "declined"]
    note: str | None = Field(default=None, max_length=500)


class AssignmentAction(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class StatusUpdate(BaseModel):
    status: Literal["reported", "under_review", "assigned", "in_progress", "repaired", "rejected"]
    note: str | None = Field(default=None, max_length=500)


class NearbyFacilityOut(FacilityOut):
    distance_m: float
