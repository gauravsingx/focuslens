#!/bin/sh
# Wait for Postgres to accept connections, then migrate and serve.
set -e

echo "FocusLens API: waiting for the database..."
python - <<'PY'
import sys
import time

from sqlalchemy import create_engine, text

from app.config import settings

engine = create_engine(settings.database_url, pool_pre_ping=True)
for attempt in range(1, 31):
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        print(f"Database reachable after {attempt} attempt(s).")
        break
    except Exception as exc:  # noqa: BLE001 - any connection problem is a retry
        print(f"  attempt {attempt}/30 failed: {type(exc).__name__}")
        time.sleep(2)
else:
    print("Database never became reachable.", file=sys.stderr)
    sys.exit(1)
PY

echo "FocusLens API: applying migrations..."
alembic upgrade head

echo "FocusLens API: starting uvicorn..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 "$@"
