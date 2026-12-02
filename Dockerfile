FROM node:22-bookworm-slim AS packaging
WORKDIR /packaging
COPY packaging-frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY packaging-frontend/ ./
RUN npm run build -- --base=/assets/packaging/ --outDir /packaging/dist --emptyOutDir

FROM node:22-bookworm-slim AS frontend
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
COPY --from=packaging /packaging/dist ./public/assets/packaging
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home standardtime
COPY backend/app ./app
COPY backend/migrations ./migrations
COPY reference/standard_time_v1_seed.json /srv/reference/standard_time_v1_seed.json
COPY --from=frontend /build/dist /srv/frontend/dist
USER standardtime
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

