# Architecture

## System Overview

VoxStudio AI is a monorepo with three application services sharing PostgreSQL, Redis, and MinIO.

```mermaid
flowchart TB
  Web[Nextjs15_Web] --> API[FastAPI]
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis)]
  API --> MinIO[(MinIO)]
  Redis --> Workers[BullMQ_Workers]
  Workers --> PG
  Workers --> MinIO
  Workers --> AI[VoxCPM_Whisper_FFmpeg]
```

## Backend Modules (FastAPI)

| Module | Responsibility |
|--------|---------------|
| `auth` | JWT, sessions, user management |
| `organizations` | Orgs, workspaces, teams |
| `projects` | Project CRUD, RBAC |
| `uploads` | Chunked upload, URL import |
| `videos` | Video metadata, assets, jobs |
| `translations` | Translation pipeline orchestration |
| `subtitles` | Subtitle CRUD, SRT/VTT/ASS export |
| `voices` | Voice library, VoxCPM adapter |
| `timelines` | Timeline JSON with versioning |
| `assistant` | NL command → workflow dispatch |
| `billing` | Credits ledger (Stripe Phase 5) |
| `admin` | Admin panel, audit logs |
| `analytics` | Project and dashboard metrics |

## Clean Architecture Layers

```
presentation/  → Routers, WebSocket, middleware
application/   → Commands, queries, DTOs, handlers (CQRS)
domain/        → Entities, value objects, repository interfaces
infrastructure/→ Prisma, S3, Redis, AI adapters
core/          → Config, security, deps, exceptions
```

## Worker Queues

| Queue | Job |
|-------|-----|
| `metadata` | FFprobe video metadata |
| `thumbnail` | FFmpeg frame extract |
| `proxy` | 720p proxy generation |
| `speech-extract` | Audio track extraction |
| `download` | URL import download |
| `speech` | Whisper ASR |
| `translation` | Text translation |
| `voice` | VoxCPM voice transfer |
| `subtitle` | Subtitle generation |
| `render` | Final video render |
| `notification` | User notifications |
| `cleanup` | Temp file cleanup |

## AI Adapter Pattern

All AI services use port/adapter interfaces:

- `VoxCPMPort` → `VoxCPMStubAdapter` / `VoxCPMLocalAdapter`
- `WhisperPort` → `WhisperStubAdapter` / `WhisperLocalAdapter`
- `TranslationPort` → `TranslationStubAdapter` / `DeepLAdapter`

Swap adapters via environment variables without code changes.

## Frontend Architecture

Feature-first structure under `apps/web/src/`:

- `app/` — Next.js App Router pages
- `features/` — Feature modules (auth, projects, upload, etc.)
- `components/ui/` — shadcn-style UI primitives
- `components/layout/` — Dashboard shell, sidebar
- `lib/` — API client, utilities
- `stores/` — Zustand state management
