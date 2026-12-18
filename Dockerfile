# Stage 1: Build do Frontend React (Vite)
FROM node:22-alpine AS frontend-builder
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Runtime Unificado (FastAPI + Build Estático do React)
FROM python:3.13-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    STATIC_FRONTEND_DIR=/app/frontend_dist \
    DATABASE_URL=sqlite:////app/data/app.db \
    LOCAL_UPLOAD_DIR=/app/data/uploads

WORKDIR /app
RUN pip install --no-cache-dir uv

COPY backend/pyproject.toml backend/uv.lock* ./
RUN uv sync --no-dev --frozen || uv sync --no-dev

COPY backend/ ./
COPY --from=frontend-builder /build/frontend/dist /app/frontend_dist

RUN mkdir -p /app/data/uploads

EXPOSE 8000

CMD ["sh", "-c", "uv run --no-sync alembic upgrade head && uv run --no-sync python -m app.seed && uv run --no-sync uvicorn app.main:app --host 0.0.0.0 --port 8000"]
