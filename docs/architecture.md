# Architecture

## System Overview

VoxStudio AI is a monorepo with three application services sharing PostgreSQL, Redis, and Cloudinary.

```mermaid
flowchart TB
  Web[Nextjs15_Web] --> API[FastAPI]
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis)]
  API --> Cloudinary[(Cloudinary)]
  Redis --> Workers[BullMQ_Workers]
  Workers --> PG
  Workers --> Cloudinary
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
| `translations` | Starts ordered dubbing DAG (SPEECH first) |
| `dubbing` | Speakers, dialogue segments, regenerate |
| `exports` | MP4 / subtitle export jobs |
| `subtitles` | Subtitle CRUD, SRT/VTT/ASS export |
| `voices` | Voice library, VoxCPM adapter |
| `timelines` | Timeline JSON with versioning |
| `assistant` | NL dubbing commands → targeted jobs |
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
| `speech` | ASR + diarization (stub or Whisper) |
| `speaker-analysis` | Speaker profiles + DialogueSegments |
| `translation` | Per-segment text translation |
| `voice-segment` | VoxCPM2 TTS / voice transfer per segment |
| `voice` | Alias → voice-segment |
| `subtitle` | Subtitle generation + timeline sync |
| `audio-mix` | Duck original BGM under new dialogue |
| `lip-sync` | Phase 2 hook (no-op when `LIPSYNC_ENABLED=false`) |
| `render` | Mux dubbed audio into MP4 |
| `export` | On-demand export job |
| `notification` | User notifications |
| `cleanup` | Temp file cleanup |

### Ordered dubbing pipeline

```
SPEECH → SPEAKER_ANALYSIS → TRANSLATION → VOICE_SEGMENT → SUBTITLE → AUDIO_MIX → RENDER
```

Each worker enqueues the next step on success (`apps/workers/src/lib/pipeline.ts`). Single-segment regenerate sets `skipChain: true`.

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
