import os

from sqlalchemy import func

from app.database import Base, SessionLocal, engine
from app.models import User
from app.security import hash_password


def main() -> None:
    email = os.getenv("ADMIN_EMAIL", "").strip().lower()
    password = os.getenv("ADMIN_PASSWORD", "")
    name = os.getenv("ADMIN_NAME", "System Administrator").strip()
    if not email or len(password) < 12:
        raise SystemExit("Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) before running this command.")
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        user = db.query(User).filter(func.lower(User.email) == email).first()
        if user:
            user.role = "admin"
            user.password_hash = hash_password(password)
            user.full_name = name
            print(f"Updated administrator account: {email}")
        else:
            db.add(User(full_name=name, email=email, password_hash=hash_password(password), role="admin"))
            print(f"Created administrator account: {email}")
        db.commit()


if __name__ == "__main__":
    main()
