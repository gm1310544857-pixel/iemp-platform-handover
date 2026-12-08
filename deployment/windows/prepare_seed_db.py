"""Create a clean, consistent SQLite seed database snapshot for the Windows installer."""
import argparse
from contextlib import closing
from pathlib import Path
import sqlite3
import sys


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--admin-user", default="admin")
    parser.add_argument("--admin-password", default="abc123123")
    args = parser.parse_args()

    source = args.source.resolve()
    destination = args.destination.resolve()
    if not source.is_file():
        raise FileNotFoundError(f"Source database not found: {source}")

    root = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(root / "backend"))

    from sqlalchemy import delete
    from sqlalchemy.orm import Session
    from app.auth import put_user
    from app.db import make_engine, migrate
    from app.models import LoginSession, User
    from app.projects import upgrade_saved_results

    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        destination.unlink()

    # Copy via SQLite online backup API so WAL transactions are cleanly merged without touching source.
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as src:
        with closing(sqlite3.connect(destination)) as dst:
            src.backup(dst)

    engine = make_engine("sqlite:///" + destination.as_posix())
    try:
        migrate(engine)
        upgrade_saved_results(engine)
        with Session(engine) as db:
            db.execute(delete(LoginSession))
            db.execute(delete(User).where(User.username != args.admin_user))
            db.commit()
        put_user(engine, args.admin_user, args.admin_password, "ADMIN")
    finally:
        engine.dispose()

    with closing(sqlite3.connect(destination)) as conn:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        conn.execute("PRAGMA journal_mode=DELETE")
        conn.execute("VACUUM")
        quick = conn.execute("PRAGMA quick_check").fetchone()[0]
        if quick != "ok":
            raise RuntimeError(f"Seed database quick_check failed: {quick}")
        fk_errors = conn.execute("PRAGMA foreign_key_check").fetchall()
        if fk_errors:
            raise RuntimeError(f"Seed database foreign_key_check failed: {fk_errors}")
        ver = conn.execute("SELECT version_num FROM alembic_version").fetchone()[0]
        ops = conn.execute("SELECT count(*) FROM standard_operations").fetchone()[0]
        cats = conn.execute("SELECT count(*) FROM operation_categories").fetchone()[0]
        projs = conn.execute("SELECT count(*) FROM projects").fetchone()[0]
        pkgs = conn.execute("SELECT count(*) FROM packaging_plans").fetchone()[0]
        users = conn.execute("SELECT username, role, active FROM users").fetchall()
    for sidecar in (Path(str(destination) + "-wal"), Path(str(destination) + "-shm")):
        sidecar.unlink(missing_ok=True)
    print(f"Seed DB ready: {destination} (alembic={ver}, categories={cats}, operations={ops}, projects={projs}, packaging_plans={pkgs}, users={users})")


if __name__ == "__main__":
    main()
