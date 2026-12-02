from decimal import Decimal
from pathlib import Path
import os

from alembic import command
from alembic.config import Config
from dotenv import load_dotenv
from sqlalchemy import BigInteger, create_engine, event
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.types import TypeDecorator

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")

class Base(DeclarativeBase):
    pass

class Seconds(TypeDecorator):
    """Store exact thousandths, expose Decimal seconds on both databases."""
    impl = BigInteger
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        scaled = Decimal(value) * 1000
        if not scaled.is_finite() or scaled != scaled.to_integral_value():
            raise ValueError("秒数最多保留三位小数")
        return int(scaled)

    def process_result_value(self, value, dialect):
        return None if value is None else Decimal(value) / 1000

def make_engine(url=None):
    if not url:
        url = os.getenv("DATABASE_URL")
    if not url:
        folder = ROOT / "data"
        folder.mkdir(exist_ok=True)
        url = f"sqlite:///{(folder / 'standard_time.db').as_posix()}"
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            url = "postgresql+psycopg://" + url[len(prefix):]
    engine = create_engine(url, pool_pre_ping=True)
    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def set_sqlite_pragmas(connection, record):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()
    return engine

def migrate(engine):
    config = Config()
    config.set_main_option("script_location", str(ROOT / "backend/migrations").replace("%", "%%"))
    with engine.connect() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")

