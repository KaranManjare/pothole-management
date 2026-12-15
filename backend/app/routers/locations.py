import asyncio
import httpx
import math
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.geocoding import reverse_geocode
from app.models import Facility, SeverityRule, User
from app.schemas import FacilityCreate, FacilityOut, NearbyFacilityOut, SeverityRuleCreate, SeverityRuleOut
from app.security import require_roles
from app.services import distance_m, nearby_facilities, recalculate_report_severity, severity_assessment

router = APIRouter(tags=["Locations and severity"])


@router.get("/reverse-geocode")
async def get_reverse_geocode(latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180)):
    return {"address": await reverse_geocode(latitude, longitude)}


@router.get("/facilities/nearby", response_model=list[NearbyFacilityOut])
def get_nearby_facilities(latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180),
                          radius_m: float = Query(default=3000, gt=0, le=50000), db: Session = Depends(get_db)):
    return [{"facility_id": f.facility_id, "name": f.name, "facility_type": f.facility_type, "address": f.address,
             "latitude": f.latitude, "longitude": f.longitude, "email": f.email, "distance_m": round(distance, 1)}
            for f, distance in nearby_facilities(db, latitude, longitude, radius_m) if distance <= radius_m]


@router.get("/severity-assessment")
def get_severity_assessment(latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180),
                            db: Session = Depends(get_db)):
    return severity_assessment(db, latitude, longitude)


@router.get("/facilities", response_model=list[FacilityOut])
def list_facilities(facility_type: str | None = None, limit: int = Query(default=500, ge=1, le=2000), db: Session = Depends(get_db)):
    query = db.query(Facility)
    if facility_type:
        query = query.filter(Facility.facility_type == facility_type)
    return query.order_by(Facility.name).limit(limit).all()


@router.post("/facilities", response_model=FacilityOut, status_code=201)
def create_facility(data: FacilityCreate, db: Session = Depends(get_db), _: User = Depends(require_roles("admin"))):
    facility = Facility(**data.model_dump())
    db.add(facility)
    db.commit()
    db.refresh(facility)
    recalculate_report_severity(db)
    db.commit()
    return facility


@router.post("/facilities/import-osm", response_model=dict)
async def import_osm_facilities(latitude: float = Query(ge=-90, le=90), longitude: float = Query(ge=-180, le=180),
                                radius_m: int = Query(default=1000, gt=0, le=10000), db: Session = Depends(get_db),
                                _: User = Depends(require_roles("admin"))):
    amenity_pattern = "school|college|university|hospital|clinic|police|fire_station"

    def build_query(search_radius: int) -> str:
        # Bbox scans are cheaper than repeated around() searches; filter to the
        # requested circular radius locally after fetching the compact centers.
        lat_delta = search_radius / 111_000
        lon_delta = search_radius / max(1_000, 111_000 * abs(math.cos(math.radians(latitude))))
        bbox = f"{latitude - lat_delta},{longitude - lon_delta},{latitude + lat_delta},{longitude + lon_delta}"
        return (
            f"[out:json][timeout:12][maxsize:134217728];("
            f"nwr({bbox})[amenity~\"^({amenity_pattern})$\"];"
            f"nwr({bbox})[railway~\"^(station|halt)$\"];"
            ");out center tags;"
        )

    async def fetch_from_endpoint(client: httpx.AsyncClient, endpoint: str, search_radius: int):
        try:
            response = await client.post(endpoint, data={"data": build_query(search_radius)}, headers={
                "Accept": "application/json",
                "User-Agent": "Roadkind/1.0 (Pune pothole reporting facility import)",
            })
            body = " ".join(response.text.split())[:120]
            retry_after = 3
            try:
                retry_after = min(30, max(1, int(response.headers.get("Retry-After", "3"))))
            except ValueError:
                pass
            if response.status_code >= 400:
                error = f"HTTP {response.status_code}" + (f" ({body})" if body else "")
                return None, error, response.status_code in {429, 502, 503, 504}, retry_after
            try:
                payload = response.json()
            except ValueError:
                content_type = response.headers.get("content-type", "unknown content type")
                error = f"invalid JSON ({content_type})" + (f" ({body})" if body else "")
                retryable = any(word in body.casefold() for word in ("busy", "capacity", "gateway", "timeout"))
                return None, error, retryable, retry_after
            if not isinstance(payload, dict):
                return None, "unexpected response format", False, retry_after
            if payload.get("remark"):
                remark = " ".join(str(payload["remark"]).split())[:120]
                retryable = any(word in remark.casefold() for word in ("timeout", "busy", "capacity", "memory"))
                return None, remark, retryable, retry_after
            elements = payload.get("elements")
            if not isinstance(elements, list):
                return None, "response did not contain a facilities list", False, retry_after
            return elements, None, False, retry_after
        except httpx.HTTPError as exc:
            kind = "timeout" if isinstance(exc, httpx.TimeoutException) else type(exc).__name__
            return None, kind, True, 3

    elements = None
    radius_used = radius_m
    failures = []
    retry_endpoints: list[tuple[str, int]] = []
    async with httpx.AsyncClient(timeout=httpx.Timeout(18, connect=5), follow_redirects=True) as client:
        for endpoint in settings.overpass_endpoint_list:
            response_elements, error, retryable, retry_after = await fetch_from_endpoint(client, endpoint, radius_m)
            if response_elements is not None:
                elements = response_elements
                break
            failures.append(f"{endpoint}: {error}")
            if retryable:
                retry_endpoints.append((endpoint, retry_after))
        if elements is None and retry_endpoints:
            radius_used = max(250, radius_m // 2)
            await asyncio.sleep(max(delay for _, delay in retry_endpoints))
            for endpoint, _ in retry_endpoints:
                response_elements, error, _, _ = await fetch_from_endpoint(client, endpoint, radius_used)
                if response_elements is not None:
                    elements = response_elements
                    break
                failures.append(f"{endpoint} retry ({radius_used} m): {error}")
    if elements is None:
        raise HTTPException(status_code=502, detail="OpenStreetMap services are temporarily unavailable or at capacity. The importer tried a smaller area and backed off; try again later. " + "; ".join(failures[:6]))

    parsed = []
    external_ids = []
    added = 0
    for item in elements:
        tags = item.get("tags", {})
        point = item.get("center", item)
        if point.get("lat") is None or point.get("lon") is None:
            continue
        if distance_m(latitude, longitude, point["lat"], point["lon"]) > radius_used:
            continue
        amenity = tags.get("amenity")
        if not amenity and tags.get("railway") in {"station", "halt"}:
            amenity = "railway_station"
        if not amenity:
            continue
        external_id = f"osm:{item.get('type')}:{item.get('id')}"
        external_ids.append(external_id)
        parsed.append((external_id, amenity, tags, point))
    existing_ids = set()
    if external_ids:
        existing_ids = {row[0] for row in db.query(Facility.external_id).filter(Facility.external_id.in_(external_ids)).all()}
    for external_id, amenity, tags, point in parsed:
        if external_id in existing_ids:
            continue
        db.add(Facility(name=tags.get("name", f"{amenity.replace('_', ' ').title()} (OpenStreetMap)"), facility_type=amenity,
            address=", ".join(filter(None, [tags.get("addr:street"), tags.get("addr:city")])),
            latitude=point["lat"], longitude=point["lon"], email=tags.get("email"), external_id=external_id))
        added += 1
    db.flush()
    recalculated = recalculate_report_severity(db)
    db.commit()
    return {"imported": added, "examined": len(elements), "reports_recalculated": recalculated, "radius_m": radius_used}


@router.get("/severity-rules", response_model=list[SeverityRuleOut])
def list_severity_rules(db: Session = Depends(get_db)):
    return db.query(SeverityRule).order_by(SeverityRule.facility_type).all()


@router.put("/severity-rules", response_model=SeverityRuleOut)
def upsert_severity_rule(data: SeverityRuleCreate, db: Session = Depends(get_db), _: User = Depends(require_roles("admin"))):
    rule = db.query(SeverityRule).filter(SeverityRule.facility_type == data.facility_type).first()
    if rule is None:
        rule = SeverityRule(**data.model_dump())
        db.add(rule)
    else:
        rule.weight, rule.max_distance_m = data.weight, data.max_distance_m
    db.commit()
    db.refresh(rule)
    recalculate_report_severity(db)
    db.commit()
    return rule
