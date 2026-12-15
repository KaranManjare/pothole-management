from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.models import SeverityRule
from app.routers import auth, authorities, locations, reports


def seed_default_rules() -> None:
    defaults = [
        ("school", 3.0, 500.0),
        ("college", 2.5, 500.0),
        ("university", 2.5, 750.0),
        ("hospital", 3.0, 1000.0),
        ("clinic", 2.0, 500.0),
        ("police", 2.0, 750.0),
        ("fire_station", 2.0, 750.0),
        ("railway_station", 2.5, 1000.0),
        ("police_station", 2.0, 750.0),
    ]
    with SessionLocal() as db:
        for facility_type, weight, max_distance in defaults:
            if not db.query(SeverityRule).filter(SeverityRule.facility_type == facility_type).first():
                db.add(SeverityRule(facility_type=facility_type, weight=weight, max_distance_m=max_distance))
        db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    seed_default_rules()
    yield


app = FastAPI(title=settings.app_name, version="1.0.0", description="API for public road hazard reporting, severity scoring, and repair tracking.", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origin_list, allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
app.mount("/uploads", StaticFiles(directory=settings.upload_dir, check_dir=False), name="uploads")

app.include_router(auth.router, prefix=settings.api_prefix)
app.include_router(reports.router, prefix=settings.api_prefix)
app.include_router(locations.router, prefix=settings.api_prefix)
app.include_router(authorities.router, prefix=settings.api_prefix)


@app.get("/health", tags=["System"])
def health():
    return {"status": "ok", "service": settings.app_name}
