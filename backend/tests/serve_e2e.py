"""Start the production build against an isolated database for browser tests."""
from pathlib import Path
import os
import sys
from tempfile import TemporaryDirectory

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["COOKIE_SECURE"] = "false"
os.environ.setdefault("STANDARD_TIME_REQUIRE_LOGIN", "true")

from app.auth import put_user
from app.db import make_engine, migrate
from app.seed import load_seed

with TemporaryDirectory(prefix="fuel-time-e2e-") as folder:
    path = (Path(folder) / "test.db").as_posix()
    os.environ["DATABASE_URL"] = f"sqlite:///{path}"
    from app.main import app
    engine = app.state.engine
    migrate(engine)
    load_seed(engine)
    put_user(engine, "e2e", "BrowserTest-421!", "ADMIN")
    try:
        uvicorn.run(app, host="127.0.0.1", port=int(os.environ["STANDARD_TIME_E2E_PORT"]))
    finally:
        engine.dispose()

