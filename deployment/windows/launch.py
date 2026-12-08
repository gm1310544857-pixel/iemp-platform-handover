"""Entry point for the offline IEMP Windows installation."""
import argparse
from contextlib import closing
from getpass import getpass
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
from tempfile import NamedTemporaryFile


def seed_initial_database(database):
    seed_db = Path(__file__).resolve().parent / "seed_database.db"
    if database.exists() or not seed_db.is_file():
        return
    with NamedTemporaryFile(dir=database.parent, delete=False) as target:
        temporary = Path(target.name)
    try:
        shutil.copy2(seed_db, temporary)
        temporary.replace(database)
    finally:
        temporary.unlink(missing_ok=True)


def prepare(data):
    from sqlalchemy import select
    from sqlalchemy.orm import Session

    from app.auth import put_user
    from app.db import make_engine, migrate
    from app.models import User
    from app.projects import upgrade_saved_results

    seed_initial_database(data / "standard_time.db")
    engine = make_engine()
    try:
        migrate(engine)
        upgrade_saved_results(engine)
        with Session(engine) as db:
            if db.scalar(select(User.id).where(User.active.is_(True), User.role == "ADMIN").limit(1)):
                return
            usernames = set(db.scalars(select(User.username)))

        first_login = data / "first-login.txt"
        existing = (dict(line.split("=", 1) for line in first_login.read_text(encoding="utf-8").splitlines() if "=" in line)
                    if first_login.exists() else {})
        username, password = existing.get("username"), existing.get("password")
        if not username or username in usernames or not password:
            username = "admin"
            while username in usernames:
                username = "admin-" + secrets.token_hex(4)
            password = secrets.token_urlsafe(24)
            with NamedTemporaryFile(mode="w", encoding="utf-8", dir=data, delete=False) as target:
                target.write(f"username={username}\npassword={password}\n")
            Path(target.name).replace(first_login)
        put_user(engine, username, password, "ADMIN", create_only=True)
    finally:
        engine.dispose()


def backup(database, destination):
    if not database.is_file():
        raise FileNotFoundError(database)
    destination = destination.resolve()
    if destination.exists():
        raise FileExistsError(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=destination.parent, delete=False) as target:
        temporary = Path(target.name)
    try:
        with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as source:
            with closing(sqlite3.connect(temporary)) as copy:
                source.backup(copy)
                if copy.execute("PRAGMA quick_check").fetchone()[0] != "ok":
                    raise ValueError("SQLite backup failed its integrity check")
        temporary.rename(destination)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description="IEMP Windows Server")
    parser.add_argument("--data-dir", type=Path,
                        default=Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "IEMP")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("prepare", help="Migrate the database and provision the first administrator")
    commands.add_parser("serve", help="Run the HTTP server")
    backup_command = commands.add_parser("backup", help="Make a consistent SQLite backup")
    backup_command.add_argument("destination", type=Path)
    user = commands.add_parser("user", help="Create an account or reset its password")
    user.add_argument("username")
    user.add_argument("--role", choices=("ADMIN", "READER"), default="ADMIN")
    args = parser.parse_args()
    data = args.data_dir.resolve()
    database = data / "standard_time.db"

    if args.command == "backup":
        backup(database, args.destination)
        return

    os.environ["DATABASE_URL"] = "sqlite:///" + database.as_posix()
    os.environ["STANDARD_TIME_REQUIRE_LOGIN"] = "true"
    os.environ["COOKIE_SECURE"] = "false"
    data.mkdir(parents=True, exist_ok=True)
    if args.command == "prepare":
        prepare(data)
        return
    if not database.is_file():
        parser.error("The service database has not been initialized.")
    if args.command == "user":
        from app.auth import put_user
        from app.db import make_engine

        password = getpass("Password (6 or more characters): ")
        if password != getpass("Repeat password: "):
            parser.error("Passwords do not match.")
        engine = make_engine()
        try:
            put_user(engine, args.username, password, args.role)
        except ValueError as error:
            parser.error(str(error))
        finally:
            engine.dispose()
        return

    import uvicorn

    config = json.loads((data / "settings.json").read_text(encoding="utf-8-sig"))
    if type(config["port"]) is not int or not 1 <= config["port"] <= 65535 or type(config["lan"]) is not bool:
        parser.error("Invalid HTTP port or LAN setting.")
    secure_cookie = config.get("secure_cookie", False)
    if type(secure_cookie) is not bool:
        parser.error("Invalid HTTPS cookie setting.")
    os.environ["COOKIE_SECURE"] = str(secure_cookie).lower()
    from app.main import app

    with app.state.engine.connect() as connection:
        connection.exec_driver_sql("BEGIN IMMEDIATE")
        connection.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
        connection.rollback()

    uvicorn.run(app, host="0.0.0.0" if config["lan"] else "127.0.0.1",
                port=config["port"], workers=1, timeout_graceful_shutdown=15, proxy_headers=False)


if __name__ == "__main__":
    main()
