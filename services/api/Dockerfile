FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
RUN useradd --create-home --uid 10001 api
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Local development: adds test tools, applies database migrations on start, reloads on code changes.
FROM base AS dev
COPY requirements-dev.txt .
RUN pip install --no-cache-dir -r requirements-dev.txt
COPY . .
USER api
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload"]

# Hosted: migrations run as a separate deploy step (alembic upgrade head), not on server start.
FROM base AS prod
COPY alembic.ini .
COPY migrations ./migrations
COPY app ./app
USER api
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
