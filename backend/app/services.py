import math

from sqlalchemy.orm import Session

from app.models import Facility, PotholeReport, SeverityRule


def distance_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6_371_000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi, dlambda = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def nearby_facilities(db: Session, latitude: float, longitude: float, radius_m: float = 3000) -> list[tuple[Facility, float]]:
    lat_delta = radius_m / 111_000
    lon_delta = radius_m / max(1, 111_000 * math.cos(math.radians(latitude)))
    rows = db.query(Facility).filter(
        Facility.latitude.between(latitude - lat_delta, latitude + lat_delta),
        Facility.longitude.between(longitude - lon_delta, longitude + lon_delta),
    ).all()
    return sorted(((f, distance_m(latitude, longitude, f.latitude, f.longitude)) for f in rows), key=lambda row: row[1] if row[1] <= radius_m else float("inf"))


def nearby_open_report(db: Session, latitude: float, longitude: float, radius_m: float = 200) -> tuple[PotholeReport, float] | None:
    """Return the closest unresolved report within radius_m, if one exists."""
    lat_delta = radius_m / 111_000
    lon_delta = radius_m / max(1, 111_000 * abs(math.cos(math.radians(latitude))))
    rows = db.query(PotholeReport).filter(
        PotholeReport.status.in_(("reported", "under_review", "assigned", "in_progress")),
        PotholeReport.latitude.between(latitude - lat_delta, latitude + lat_delta),
        PotholeReport.longitude.between(longitude - lon_delta, longitude + lon_delta),
    ).all()
    matches = [(report, distance_m(latitude, longitude, report.latitude, report.longitude)) for report in rows]
    return min((match for match in matches if match[1] <= radius_m), key=lambda match: match[1], default=None)


def severity_assessment(db: Session, latitude: float, longitude: float) -> dict:
    rules = {rule.facility_type.casefold(): rule for rule in db.query(SeverityRule).all()}
    radius = max((rule.max_distance_m for rule in rules.values()), default=10000.0)
    facilities = nearby_facilities(db, latitude, longitude, radius)
    contributors = []
    score = 0.0
    for facility, distance in facilities:
        rule = rules.get(facility.facility_type.casefold())
        if not rule or distance > rule.max_distance_m:
            continue
        points = rule.weight * (1 - distance / rule.max_distance_m)
        score += points
        contributors.append({
            "facility_id": facility.facility_id,
            "name": facility.name,
            "facility_type": facility.facility_type,
            "distance_m": round(distance, 1),
            "points": round(points, 2),
        })
    score = round(score, 2)
    level = "Severe" if score >= 2.0 else "Moderate" if score >= 0.75 else "Minor"
    return {"priority_score": score, "priority_level": level, "nearby_facilities": contributors}


def assess_severity(db: Session, latitude: float, longitude: float) -> tuple[float, str]:
    result = severity_assessment(db, latitude, longitude)
    return result["priority_score"], result["priority_level"]


def recalculate_report_severity(db: Session) -> int:
    reports = db.query(PotholeReport).all()
    for report in reports:
        report.priority_score, report.priority_level = assess_severity(db, report.latitude, report.longitude)
    db.flush()
    return len(reports)


def report_to_dict(report: PotholeReport) -> dict:
    return {
        "report_id": report.report_id,
        "citizen_id": report.citizen_id,
        "description": report.description,
        "latitude": report.latitude,
        "longitude": report.longitude,
        "address": report.address,
        "priority_score": report.priority_score,
        "priority_level": report.priority_level,
        "status": report.status,
        "created_at": report.created_at,
        "updated_at": report.updated_at,
        "images": report.images,
        "history": report.history,
        "assignments": report.assignments,
    }
