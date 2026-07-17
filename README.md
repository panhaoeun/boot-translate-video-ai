# VoxStudio AI

Enterprise AI Video Editor, AI Video Translator, Voice Transfer, Voice Cloning and AI Content Creation Platform.

## Quick Start

### Prerequisites

- Node.js 20+
- Python 3.11+
- Docker & Docker Compose
- FFmpeg (for workers)

### 1. Clone and install

```bash
cp .env.example .env
npm install
```

### 2. Start infrastructure

```bash
docker compose -f infra/compose/docker-compose.yml up -d postgres redis
```

### 3. Database setup

```bash
npm run db:generate        # JS client (workers)
npm run db:migrate
npm run db:seed
```

### 4. Python API setup

```bash
cd apps/api
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
npm run db:generate:py     # Python client (FastAPI) — uses Prisma 5.17.0 via prisma-client-py
```

### 5. Run development servers

```bash
# Terminal 1: API
cd apps/api && source .venv/bin/activate
PYTHONPATH=. uvicorn src.main:app --reload --port 8000
```

The API automatically loads `.env` from the monorepo root (no need to copy it into `apps/api/`).

# Terminal 2: Workers
npm run dev --workspace=@voxstudio/workers

# Terminal 3: Web
npm run dev --workspace=web
```

- **Web:** http://localhost:3000
- **API:** http://localhost:8000/docs
- **MinIO Console:** http://localhost:9001

## Architecture

```
apps/
├── web/       Next.js 15 frontend
├── api/       FastAPI backend (DDD/CQRS)
└── workers/   BullMQ job processors (Node.js)

packages/
└── database/  Prisma schema (PostgreSQL)

infra/
├── compose/   Docker Compose
├── docker/    Dockerfiles
└── monitoring/ Prometheus, Grafana, Loki
```

## Features

- **Auth:** JWT register/login/refresh with session management
- **Projects:** Organizations, workspaces, projects with RBAC
- **Upload:** Chunked upload with resume, URL import
- **Translation:** ASR → Translate → VoxCPM voice → Subtitles → Render
- **Timeline Editor:** 3-track editor with split/trim/undo/autosave
- **Voice Library:** Design, clone, preview voices (VoxCPM adapter)
- **AI Assistant:** Natural language command → workflow dispatch
- **Admin:** User management, audit logs, stats

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 15, React 19, TailwindCSS, shadcn/ui, Zustand, TanStack Query |
| Backend | FastAPI, Pydantic v2, Prisma (Python) |
| Workers | BullMQ, Node.js, FFmpeg |
| Database | PostgreSQL 16 |
| Cache/Queue | Redis 7 |
| Storage | MinIO (S3-compatible) |
| AI | VoxCPM (stub), Whisper (stub), Translation (stub) |

## Documentation

- [Architecture](docs/architecture.md)
- [Development Guide](docs/development.md)
- [Deployment Guide](docs/deployment.md)
- [Environment Variables](docs/env.md)
- [ER Diagram](docs/er-diagram.md)

## License

Proprietary — VoxStudio AI
