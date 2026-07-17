# Development Guide

## Local Setup

1. Copy environment: `cp .env.example .env`
2. Start infra: `docker compose -f infra/compose/docker-compose.yml up -d`
3. Install deps: `npm install`
4. Migrate DB: `npm run db:migrate && npm run db:seed`
5. Setup Python API (see README)
6. Run all services: `npm run dev`

## Database

Schema lives in `packages/database/prisma/schema.prisma`.

```bash
# Generate clients (JS + Python)
npm run db:generate

# Create migration
npm run db:migrate

# Open Prisma Studio
npm run db:studio
```

## API Development

```bash
cd apps/api
source .venv/bin/activate
PYTHONPATH=. uvicorn src.main:app --reload --port 8000
```

OpenAPI docs: http://localhost:8000/docs

## Worker Development

```bash
npm run dev --workspace=@voxstudio/workers
```

Workers require FFmpeg installed locally for metadata/thumbnail/proxy jobs.

## Frontend Development

```bash
npm run dev --workspace=web
```

Set `NEXT_PUBLIC_API_URL=http://localhost:8000` in `.env`.

## Testing

```bash
# API tests
cd apps/api && pytest tests/ -v

# Web lint
npm run lint --workspace=web
```

## Adding a New Module

1. Create Prisma models in `schema.prisma`
2. Run migration
3. Add `application/{module}/` handlers and DTOs
4. Add `presentation/routers/{module}.py`
5. Register router in `main.py`
6. Add frontend feature under `apps/web/src/features/`
7. Add worker queue if async processing needed
